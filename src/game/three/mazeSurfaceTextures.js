import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE } from '../world/worldCoords';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  applyMaterialTierToObject3D,
  disposeTextureSafely,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  getTextureAnisotropySyncers,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  runChunkedRowsAsync,
} from './sharedResources';

/**
 * Pure JavaScript procedural concrete surface texture generator for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/three/mazeSurfaceTextures.js
 * using Uint8Array-backed THREE.DataTexture resources exclusively (no browser
 * CanvasTexture, no external image files, no custom GLSL shader patches).
 *
 * Quality-tier texture resolutions are sourced directly from renderConfig.js:
 * - performance: 128px albedo, 64px bump/roughness, 64px cap, anisotropyCap 1
 * - balanced:    256px albedo, 128px bump/roughness, 128px cap, anisotropyCap 2
 * - high:        512px albedo, 256px bump/roughness, 256px cap, anisotropyCap 4
 */

const surfacePool = new Map();
const surfacePresetLastUsed = new Map();
const inFlightSurfaceWarmers = new Map();
let surfaceLruSeq = 0;

const SURFACE_PART_KEYS = Object.freeze(['floor', 'wall', 'cap', 'ceiling']);

function touchSurfacePresetLru(presetId) {
  surfaceLruSeq += 1;
  surfacePresetLastUsed.set(presetId, surfaceLruSeq);
}

function isSurfaceBundleUsable(entry) {
  if (!entry || entry.disposed) return false;
  if (entry.isTexture) return !isTextureDisposed(entry);
  if (!entry.map || isTextureDisposed(entry.map)) return false;
  if (entry.roughnessMap && isTextureDisposed(entry.roughnessMap)) return false;
  if (entry.bumpMap && isTextureDisposed(entry.bumpMap)) return false;
  return true;
}

function disposeSurfaceEntry(entry) {
  if (!entry || entry.disposed) return;
  entry.disposed = true;
  if (entry.isTexture) {
    disposeTextureSafely(entry);
  } else if (typeof entry === 'object') {
    disposeTextureSafely(entry.map);
    disposeTextureSafely(entry.roughnessMap);
    disposeTextureSafely(entry.bumpMap);
  }
}

export function resolveTextureQualityPreset(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
  return normalizeQualityPreset(qualityPreset);
}

export function shouldUseSurfaceDetailMaps(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  return resolveTextureQualityPreset(qualityPreset) !== 'performance';
}

export function getTexturePresetSpec(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
  const presetId = resolveTextureQualityPreset(qualityPreset);
  const preset = RENDER_QUALITY_PRESETS[presetId];
  return {
    id: presetId,
    surfaceAlbedoSize: preset.textures.surfaceAlbedoSize,
    surfaceDataSize: preset.textures.surfaceDataSize,
    capSize: preset.textures.capSize,
    anisotropyCap: preset.textures.anisotropyCap,
    generateMipmaps: preset.textures.generateMipmaps,
  };
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2i(ix, iy, seed = 1337) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/**
 * Tileable periodic 2D value noise over [0, 1) in u and optionally v.
 */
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
    ? (y0 < periodY ? y0 : y0 % periodY)
    : y0 < 0
      ? 0
      : y0 >= periodY
        ? periodY - 1
        : y0;
  const iy1 = periodicY
    ? (iy0 + 1 < periodY ? iy0 + 1 : 0)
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

function samplePeriodicFbm(u, v, basePeriod, octaves, seed, periodicY = true) {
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

function sampleGridBilinear(grid, gx, gy, dataMask, periodicY = true) {
  const x0 = Math.floor(gx) & dataMask;
  const x1 = (x0 + 1) & dataMask;
  const tx = gx - Math.floor(gx);
  let y0;
  let y1;
  let ty;
  if (periodicY) {
    const iy = Math.floor(gy);
    y0 = iy & dataMask;
    y1 = (y0 + 1) & dataMask;
    ty = gy - iy;
  } else {
    const iy = Math.floor(gy);
    y0 = iy < 0 ? 0 : iy > dataMask ? dataMask : iy;
    y1 = y0 >= dataMask ? dataMask : y0 + 1;
    ty = gy - iy;
  }
  const stride = dataMask + 1;
  const r0 = y0 * stride;
  const r1 = y1 * stride;
  const a = grid[r0 + x0];
  const b = grid[r0 + x1];
  const c = grid[r1 + x0];
  const d = grid[r1 + x1];
  const nx0 = a + (b - a) * tx;
  const nx1 = c + (d - c) * tx;
  return nx0 + (nx1 - nx0) * ty;
}

function sampleCellPinhole(
  u,
  v,
  gridX,
  gridY,
  seedBase,
  threshold,
  radiusScale,
  periodicY = true
) {
  const gx = u * gridX;
  const gy = v * gridY;
  const flX = Math.floor(gx);
  const flY = Math.floor(gy);
  const ix = flX >= 0 && flX < gridX ? flX : ((flX % gridX) + gridX) % gridX;
  const iy = periodicY
    ? flY >= 0 && flY < gridY
      ? flY
      : ((flY % gridY) + gridY) % gridY
    : flY < 0
      ? 0
      : flY >= gridY
        ? gridY - 1
        : flY;
  const fx = gx - flX;
  const fy = gy - flY;

  const present = hash2i(ix, iy, seedBase);
  if (present < threshold) return 0;
  const cx = 0.22 + hash2i(ix, iy, seedBase + 17) * 0.56;
  const cy = 0.22 + hash2i(ix, iy, seedBase + 43) * 0.56;
  const rad = (0.1 + hash2i(ix, iy, seedBase + 79) * 0.16) * radiusScale;
  const dx = fx - cx;
  const dy = fy - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq > rad * rad) return 0;
  const dist = Math.sqrt(distSq);
  return (1 - smoothstep(rad * 0.25, rad, dist)) * (0.65 + (present - threshold) * 2.5);
}

function createDataTexture(data, width, height, options = {}) {
  const tex = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = options.wrapS ?? THREE.RepeatWrapping;
  tex.wrapT = options.wrapT ?? THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  const useMipmaps = options.generateMipmaps !== false;
  tex.generateMipmaps = useMipmaps;
  tex.minFilter = useMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.flipY = false;
  tex.anisotropy = Math.max(1, options.anisotropy ?? 1);
  tex.userData = {
    ...(tex.userData || {}),
    ...(options.qualityPreset ? { qualityPreset: options.qualityPreset } : {}),
    isDisposed: false,
  };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function getPooledSurface(key, presetId, factory) {
  let entry = surfacePool.get(key);
  if (isSurfaceBundleUsable(entry)) {
    touchSurfacePresetLru(presetId);
    return entry;
  }
  if (entry) {
    surfacePool.delete(key);
  }
  entry = factory();
  surfacePool.set(key, entry);
  touchSurfacePresetLru(presetId);
  return entry;
}

function downsampleSurfaceMapRows(
  heightHi,
  roughHi,
  albedoSize,
  dataSize,
  roughBytes,
  bumpBytes,
  startY,
  endY
) {
  const ratio = Math.max(1, Math.floor(albedoSize / dataSize));
  for (let y = startY; y < endY; y += 1) {
    const sy = y * ratio;
    for (let x = 0; x < dataSize; x += 1) {
      const sx = x * ratio;
      const i00 = sy * albedoSize + sx;
      const i10 = i00 + (ratio > 1 ? 1 : 0);
      const i01 = i00 + (ratio > 1 ? albedoSize : 0);
      const i11 = i01 + (ratio > 1 ? 1 : 0);

      const rAvg = clamp(
        Math.round(
          (roughHi[i00] + roughHi[i10] + roughHi[i01] + roughHi[i11]) * 0.25 * 255
        ),
        0,
        255
      );
      const hMean =
        (heightHi[i00] + heightHi[i10] + heightHi[i01] + heightHi[i11]) * 0.25;
      const hMin = Math.min(
        heightHi[i00],
        heightHi[i10],
        heightHi[i01],
        heightHi[i11]
      );
      const bAvg = clamp(Math.round(lerp(hMean, hMin, 0.28) * 255), 0, 255);

      const p = (y * dataSize + x) * 4;
      roughBytes[p] = rAvg;
      roughBytes[p + 1] = rAvg;
      roughBytes[p + 2] = rAvg;
      roughBytes[p + 3] = 255;

      bumpBytes[p] = bAvg;
      bumpBytes[p + 1] = bAvg;
      bumpBytes[p + 2] = bAvg;
      bumpBytes[p + 3] = 255;
    }
  }
}

/**
 * Creates a stage-sliced procedural builder for poured-concrete floor maps so
 * both synchronous callers and bounded async preset preparation share identical
 * pixel math.
 */
function createFloorTexturesBuilder(presetSpec) {
  const albedoSize = presetSpec.surfaceAlbedoSize;
  const dataSize = presetSpec.surfaceDataSize;
  const scale = albedoSize / 512;
  const grooveScale = Math.max(0.5, scale);
  const texOpts = {
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };

  const heightHi = new Float32Array(albedoSize * albedoSize);
  const roughHi = new Float32Array(albedoSize * albedoSize);
  const albedoBytes = new Uint8Array(albedoSize * albedoSize * 4);
  const roughBytes = new Uint8Array(dataSize * dataSize * 4);
  const bumpBytes = new Uint8Array(dataSize * dataSize * 4);

  const coarseSize = Math.min(dataSize, 64);
  const fineSize = Math.min(dataSize, 128);
  const fineMask = fineSize - 1;
  const fineScale = fineSize / albedoSize;

  const macroGrid = new Float32Array(coarseSize * coarseSize);
  const midGrid = new Float32Array(coarseSize * coarseSize);
  const fineGrid = new Float32Array(fineSize * fineSize);

  const coarseShift = Math.round(Math.log2(albedoSize / coarseSize));
  const coarseMax = coarseSize - 1;

  return {
    stages: [
      {
        rows: coarseSize,
        maxRowsPerSlice: 32,
        run(startY, endY) {
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy / coarseSize;
            const rowOff = gy * coarseSize;
            for (let gx = 0; gx < coarseSize; gx += 1) {
              const u = gx / coarseSize;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 4, 101);
              midGrid[rowOff + gx] = samplePeriodicFbm(u, v, 10, 3, 211);
            }
          }
        },
      },
      {
        rows: fineSize,
        maxRowsPerSlice: 32,
        run(startY, endY) {
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy / fineSize;
            const rowOff = gy * fineSize;
            for (let gx = 0; gx < fineSize; gx += 1) {
              const u = gx / fineSize;
              fineGrid[rowOff + gx] = samplePeriodicFbm(u, v, 28, 3, 307);
            }
          }
        },
      },
      {
        rows: albedoSize,
        maxRowsPerSlice: 24,
        run(startY, endY) {
          for (let y = startY; y < endY; y += 1) {
            const v = y / albedoSize;
            const cRow = Math.min(coarseMax, y >> coarseShift) * coarseSize;
            const gyFine = y * fineScale;
            const vHalf = Math.min(v % 0.5, 0.5 - (v % 0.5)) * albedoSize;
            const vQuarter = Math.min(v % 0.25, 0.25 - (v % 0.25)) * albedoSize;
            const qV = ((v * 2) % 1) - 0.5;

            for (let x = 0; x < albedoSize; x += 1) {
              const u = x / albedoSize;
              const idx = y * albedoSize + x;
              const cIdx = cRow + Math.min(coarseMax, x >> coarseShift);

              const macro = macroGrid[cIdx];
              const midGrain = midGrid[cIdx];
              const fineGrain = sampleGridBilinear(
                fineGrid,
                x * fineScale,
                gyFine,
                fineMask,
                true
              );
              const gritNoise = samplePeriodicNoise(u, v, 76, 76, 367);

              const qU = ((u * 2) % 1) - 0.5;
              const trowelArc =
                Math.sin(Math.hypot(qU, qV) * Math.PI * 10 + macro * 2.1) *
                0.011 *
                (1 - smoothstep(0.32, 0.48, Math.max(Math.abs(qU), Math.abs(qV))));

              const airVoid = sampleCellPinhole(u, v, 56, 56, 409, 0.88, 0.95, true);
              const microVoid = sampleCellPinhole(u, v, 96, 96, 443, 0.89, 0.9, true);
              const silicaFleck = sampleCellPinhole(u, v, 84, 84, 479, 0.87, 0.85, true);
              const basaltFleck = sampleCellPinhole(u, v, 76, 76, 503, 0.87, 0.9, true);
              const microSpeck = hash2i(x, y, 521) > 0.96 ? 0.28 : 0;

              const poreDepth = clamp(
                airVoid * 0.82 + microVoid * 0.55 + microSpeck * 0.35,
                0,
                1
              );

              let lum =
                0.888 +
                (macro - 0.5) * 0.072 +
                (midGrain - 0.5) * 0.056 +
                (fineGrain - 0.5) * 0.062 +
                (gritNoise - 0.5) * 0.044 +
                trowelArc +
                silicaFleck * 0.048 -
                basaltFleck * 0.052 -
                poreDepth * 0.16;

              const jointJitter =
                ((fineGrain - 0.5) * 0.95 + (gritNoise - 0.5) * 0.45) * scale;
              const duPrimary =
                Math.min(u % 0.5, 0.5 - (u % 0.5)) * albedoSize + jointJitter;
              const dvPrimary = vHalf + jointJitter;
              const distPrimary = Math.max(0, Math.min(duPrimary, dvPrimary));

              const duSub =
                Math.min(u % 0.25, 0.25 - (u % 0.25)) * albedoSize +
                jointJitter * 0.65;
              const dvSub = vQuarter + jointJitter * 0.65;
              const distSub = Math.max(0, Math.min(duSub, dvSub));

              const jointChip =
                smoothstep(0.73, 0.9, midGrain) *
                (1 - smoothstep(1.8 * grooveScale, 4.4 * grooveScale, distPrimary)) *
                0.55;
              const primaryGroove = clamp(
                (1 - smoothstep(1.0 * grooveScale, 2.75 * grooveScale, distPrimary)) *
                  (0.76 + midGrain * 0.24) +
                  jointChip * 0.45,
                0,
                1
              );
              const primaryBevel =
                smoothstep(2.2 * grooveScale, 3.9 * grooveScale, distPrimary) *
                (1 - smoothstep(3.9 * grooveScale, 6.6 * grooveScale, distPrimary));
              const subGroove =
                (1 - smoothstep(0.55 * grooveScale, 1.75 * grooveScale, distSub)) *
                (0.34 + fineGrain * 0.16);

              const grooveMask = Math.max(primaryGroove, subGroove);
              lum *= 1 - grooveMask * 0.28;
              lum += primaryBevel * 0.036;

              let heightVal =
                0.65 +
                (macro - 0.5) * 0.08 +
                (midGrain - 0.5) * 0.11 +
                (fineGrain - 0.5) * 0.11 +
                (gritNoise - 0.5) * 0.07 +
                trowelArc * 1.4 +
                silicaFleck * 0.055 -
                basaltFleck * 0.045 -
                poreDepth * 0.34;
              heightVal -= grooveMask * 0.36;
              heightVal += primaryBevel * 0.05;

              let roughVal =
                0.918 +
                (0.5 - macro) * 0.035 +
                (fineGrain - 0.5) * 0.042 +
                poreDepth * 0.06 -
                silicaFleck * 0.03;
              roughVal = Math.min(0.99, roughVal + grooveMask * 0.065);

              const mineralTint =
                (midGrain - 0.5) * 0.015 + (silicaFleck - basaltFleck) * 0.011;
              heightHi[idx] = clamp(heightVal, 0, 1);
              roughHi[idx] = clamp(roughVal, 0.84, 0.99);

              const p = idx * 4;
              albedoBytes[p] = clamp(Math.round((lum + mineralTint) * 255), 0, 255);
              albedoBytes[p + 1] = clamp(Math.round(lum * 255), 0, 255);
              albedoBytes[p + 2] = clamp(
                Math.round((lum - mineralTint * 0.65) * 255),
                0,
                255
              );
              albedoBytes[p + 3] = 255;
            }
          }
        },
      },
      {
        rows: dataSize,
        maxRowsPerSlice: 64,
        run(startY, endY) {
          downsampleSurfaceMapRows(
            heightHi,
            roughHi,
            albedoSize,
            dataSize,
            roughBytes,
            bumpBytes,
            startY,
            endY
          );
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(albedoBytes, albedoSize, albedoSize, {
          ...texOpts,
          srgb: true,
        }),
        roughnessMap: createDataTexture(roughBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        bumpMap: createDataTexture(bumpBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        disposed: false,
      };
    },
  };
}

/**
 * Creates a stage-sliced procedural builder for board-formed concrete wall maps.
 */
function createWallTexturesBuilder(presetSpec) {
  const albedoSize = presetSpec.surfaceAlbedoSize;
  const dataSize = presetSpec.surfaceDataSize;
  const scale = albedoSize / 512;
  const grooveScale = Math.max(0.5, scale);
  const texOpts = {
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };

  const heightHi = new Float32Array(albedoSize * albedoSize);
  const roughHi = new Float32Array(albedoSize * albedoSize);
  const albedoBytes = new Uint8Array(albedoSize * albedoSize * 4);
  const roughBytes = new Uint8Array(dataSize * dataSize * 4);
  const bumpBytes = new Uint8Array(dataSize * dataSize * 4);

  const coarseSize = Math.min(dataSize, 64);
  const coarseDenom = Math.max(1, coarseSize - 1);
  const fineSize = Math.min(dataSize, 128);
  const fineMask = fineSize - 1;
  const fineScale = fineSize / albedoSize;
  const fineDenom = Math.max(1, fineSize - 1);

  const macroGrid = new Float32Array(coarseSize * coarseSize);
  const midGrid = new Float32Array(coarseSize * coarseSize);
  const fineGrid = new Float32Array(fineSize * fineSize);

  const coarseShift = Math.round(Math.log2(albedoSize / coarseSize));
  const coarseMax = coarseSize - 1;

  return {
    stages: [
      {
        rows: coarseSize,
        maxRowsPerSlice: 32,
        run(startY, endY) {
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy / coarseDenom;
            const rowOff = gy * coarseSize;
            for (let gx = 0; gx < coarseSize; gx += 1) {
              const u = gx / coarseSize;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 4, 509, false);
              midGrid[rowOff + gx] = samplePeriodicFbm(u, v, 10, 3, 617, false);
            }
          }
        },
      },
      {
        rows: fineSize,
        maxRowsPerSlice: 32,
        run(startY, endY) {
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy / fineDenom;
            const rowOff = gy * fineSize;
            for (let gx = 0; gx < fineSize; gx += 1) {
              const u = gx / fineSize;
              fineGrid[rowOff + gx] = samplePeriodicFbm(u, v, 28, 3, 733, false);
            }
          }
        },
      },
      {
        rows: albedoSize,
        maxRowsPerSlice: 24,
        run(startY, endY) {
          for (let y = startY; y < endY; y += 1) {
            const v = y / (albedoSize - 1);
            const cRow = Math.min(coarseMax, y >> coarseShift) * coarseSize;
            const gyFine = y * fineScale;
            const liftBand = v < 0.34 ? -0.016 : v < 0.72 ? 0.014 : -0.005;
            const dvLowBase = Math.abs(v - 0.34) * albedoSize;
            const dvHighBase = Math.abs(v - 0.72) * albedoSize;
            const lipBase = Math.min(
              Math.max(0, (v - 0.34) * albedoSize),
              Math.max(0, (v - 0.72) * albedoSize)
            );
            const topCapShadow = smoothstep(0.94, 1.0, v);
            const floorDampShadow = 1 - smoothstep(0.0, 0.11, v);

            for (let x = 0; x < albedoSize; x += 1) {
              const u = x / albedoSize;
              const idx = y * albedoSize + x;
              const cIdx = cRow + Math.min(coarseMax, x >> coarseShift);

              const macro = macroGrid[cIdx];
              const midGrain = midGrid[cIdx];
              const fineGrain = sampleGridBilinear(
                fineGrid,
                x * fineScale,
                gyFine,
                fineMask,
                false
              );
              const gritNoise = samplePeriodicNoise(u, v, 72, 72, 787, false);

              const boardGrain =
                (Math.sin(v * Math.PI * 22 + macro * 1.45) * 0.5 + 0.5 - 0.5) *
                0.018;

              const bugHole = sampleCellPinhole(u, v, 56, 48, 823, 0.87, 1.0, false);
              const microVoid = sampleCellPinhole(u, v, 96, 84, 863, 0.89, 0.95, false);
              const lightSilicaFleck = sampleCellPinhole(
                u,
                v,
                84,
                72,
                911,
                0.88,
                0.85,
                false
              );
              const darkBasaltFleck = sampleCellPinhole(
                u,
                v,
                76,
                64,
                947,
                0.88,
                0.9,
                false
              );

              const poreDepth = clamp(bugHole * 0.85 + microVoid * 0.55, 0, 1);

              let lum =
                0.89 +
                liftBand +
                (macro - 0.5) * 0.068 +
                (midGrain - 0.5) * 0.056 +
                (fineGrain - 0.5) * 0.062 +
                (gritNoise - 0.5) * 0.045 +
                boardGrain +
                lightSilicaFleck * 0.045 -
                darkBasaltFleck * 0.05 -
                poreDepth * 0.16;

              const edgeBreak =
                ((fineGrain - 0.5) * 0.95 + (gritNoise - 0.5) * 0.45) * scale;
              const duPanel = Math.max(
                0,
                Math.min(u % 0.5, 0.5 - (u % 0.5)) * albedoSize + edgeBreak
              );
              const vertGroove =
                (1 - smoothstep(0.85 * grooveScale, 2.45 * grooveScale, duPanel)) *
                (0.72 + midGrain * 0.28);
              const vertHighlight =
                smoothstep(2.1 * grooveScale, 3.6 * grooveScale, duPanel) *
                (1 - smoothstep(3.6 * grooveScale, 5.8 * grooveScale, duPanel));

              const dvNearest = Math.max(
                0,
                Math.min(dvLowBase + edgeBreak * 0.8, dvHighBase + edgeBreak * 0.8)
              );
              const horizGroove =
                (1 - smoothstep(0.8 * grooveScale, 2.2 * grooveScale, dvNearest)) *
                (0.7 + midGrain * 0.3);
              const horizLip =
                smoothstep(1.7 * grooveScale, 3.1 * grooveScale, lipBase) *
                (1 - smoothstep(3.1 * grooveScale, 5.0 * grooveScale, dvNearest));

              const seamGroove = Math.max(vertGroove, horizGroove);
              lum *= 1 - seamGroove * 0.26;
              lum += (vertHighlight + horizLip) * 0.036;
              lum *= 1 - topCapShadow * 0.11;
              lum *= 1 - floorDampShadow * (0.06 + (1 - macro) * 0.05);

              const heightVal =
                0.66 +
                (macro - 0.5) * 0.08 +
                (midGrain - 0.5) * 0.11 +
                (fineGrain - 0.5) * 0.11 +
                (gritNoise - 0.5) * 0.07 +
                boardGrain * 1.4 +
                lightSilicaFleck * 0.05 -
                darkBasaltFleck * 0.04 -
                poreDepth * 0.34 -
                seamGroove * 0.36 +
                (vertHighlight + horizLip) * 0.055;

              const roughVal =
                0.92 +
                (0.5 - macro) * 0.035 +
                (fineGrain - 0.5) * 0.045 +
                poreDepth * 0.06 +
                seamGroove * 0.06 -
                floorDampShadow * 0.04;

              const mineralTint =
                (midGrain - 0.5) * 0.016 +
                (lightSilicaFleck - darkBasaltFleck) * 0.01;
              heightHi[idx] = clamp(heightVal, 0, 1);
              roughHi[idx] = clamp(roughVal, 0.85, 0.99);

              const p = idx * 4;
              albedoBytes[p] = clamp(Math.round((lum + mineralTint) * 255), 0, 255);
              albedoBytes[p + 1] = clamp(Math.round(lum * 255), 0, 255);
              albedoBytes[p + 2] = clamp(
                Math.round((lum - mineralTint * 0.65) * 255),
                0,
                255
              );
              albedoBytes[p + 3] = 255;
            }
          }
        },
      },
      {
        rows: dataSize,
        maxRowsPerSlice: 64,
        run(startY, endY) {
          downsampleSurfaceMapRows(
            heightHi,
            roughHi,
            albedoSize,
            dataSize,
            roughBytes,
            bumpBytes,
            startY,
            endY
          );
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(albedoBytes, albedoSize, albedoSize, {
          ...texOpts,
          srgb: true,
        }),
        roughnessMap: createDataTexture(roughBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        bumpMap: createDataTexture(bumpBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        disposed: false,
      };
    },
  };
}

/**
 * Creates a stage-sliced procedural builder for precast concrete coping cap maps.
 */
function createCapTexturesBuilder(presetSpec) {
  const size = presetSpec.capSize;
  const texOpts = {
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };
  const albedoBytes = new Uint8Array(size * size * 4);
  const bumpBytes = new Uint8Array(size * size * 4);
  const gridSize = Math.min(size, 64);
  const gridMask = gridSize - 1;
  const gridScale = gridSize / size;
  const macroGrid = new Float32Array(gridSize * gridSize);
  const grainGrid = new Float32Array(gridSize * gridSize);

  return {
    stages: [
      {
        rows: gridSize,
        maxRowsPerSlice: 16,
        run(startY, endY) {
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy / gridSize;
            const rowOff = gy * gridSize;
            for (let gx = 0; gx < gridSize; gx += 1) {
              const u = gx / gridSize;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 3, 1201);
              grainGrid[rowOff + gx] = samplePeriodicFbm(u, v, 24, 2, 1409);
            }
          }
        },
      },
      {
        rows: size,
        maxRowsPerSlice: 24,
        run(startY, endY) {
          for (let y = startY; y < endY; y += 1) {
            const v = y / size;
            const gy = y * gridScale;
            for (let x = 0; x < size; x += 1) {
              const u = x / size;
              const gx = x * gridScale;
              const macro = sampleGridBilinear(macroGrid, gx, gy, gridMask, true);
              const grain = sampleGridBilinear(grainGrid, gx, gy, gridMask, true);
              const edgeDist = Math.min(u, 1 - u, v, 1 - v);
              const edgeWear =
                (1 - smoothstep(0.02, 0.14, edgeDist)) * (0.35 + grain * 0.65);
              const lum = clamp(
                0.92 +
                  (macro - 0.5) * 0.14 +
                  (grain - 0.5) * 0.08 -
                  edgeWear * 0.2,
                0.4,
                1.0
              );
              const bump = clamp(
                0.65 +
                  (macro - 0.5) * 0.18 +
                  (grain - 0.5) * 0.16 -
                  edgeWear * 0.28,
                0,
                1
              );
              const p = (y * size + x) * 4;
              const c = Math.round(lum * 255);
              const b = Math.round(bump * 255);
              albedoBytes[p] = c;
              albedoBytes[p + 1] = c;
              albedoBytes[p + 2] = c;
              albedoBytes[p + 3] = 255;
              bumpBytes[p] = b;
              bumpBytes[p + 1] = b;
              bumpBytes[p + 2] = b;
              bumpBytes[p + 3] = 255;
            }
          }
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(albedoBytes, size, size, { ...texOpts, srgb: true }),
        bumpMap: createDataTexture(bumpBytes, size, size, {
          ...texOpts,
          srgb: false,
        }),
        disposed: false,
      };
    },
  };
}

/**
 * Creates a stage-sliced procedural builder for cast-concrete ceiling soffit maps.
 */
function createCeilingTexturesBuilder(presetSpec) {
  const albedoSize = presetSpec.surfaceAlbedoSize;
  const dataSize = presetSpec.surfaceDataSize;
  const scale = albedoSize / 512;
  const grooveScale = Math.max(0.5, scale);
  const texOpts = {
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };

  const heightHi = new Float32Array(albedoSize * albedoSize);
  const roughHi = new Float32Array(albedoSize * albedoSize);
  const albedoBytes = new Uint8Array(albedoSize * albedoSize * 4);
  const roughBytes = new Uint8Array(dataSize * dataSize * 4);
  const bumpBytes = new Uint8Array(dataSize * dataSize * 4);

  const coarseSize = Math.min(dataSize, 64);
  const macroGrid = new Float32Array(coarseSize * coarseSize);
  const grainGrid = new Float32Array(coarseSize * coarseSize);

  const socketMaxDist = 6.2 * grooveScale;
  const socketCheckLimit = socketMaxDist + 0.3;
  const coarseShift = Math.round(Math.log2(albedoSize / coarseSize));
  const coarseMax = coarseSize - 1;

  return {
    stages: [
      {
        rows: coarseSize,
        maxRowsPerSlice: 32,
        run(startY, endY) {
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy / coarseSize;
            const rowOff = gy * coarseSize;
            for (let gx = 0; gx < coarseSize; gx += 1) {
              const u = gx / coarseSize;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 3, 1511);
              grainGrid[rowOff + gx] = samplePeriodicFbm(u, v, 18, 2, 1609);
            }
          }
        },
      },
      {
        rows: albedoSize,
        maxRowsPerSlice: 24,
        run(startY, endY) {
          for (let y = startY; y < endY; y += 1) {
            const v = y / albedoSize;
            const cRow = Math.min(coarseMax, y >> coarseShift) * coarseSize;
            const bv = (v + 0.09) % 0.25;
            const dvSocket = Math.abs(bv - 0.125) * albedoSize;

            for (let x = 0; x < albedoSize; x += 1) {
              const u = x / albedoSize;
              const idx = y * albedoSize + x;
              const cIdx = cRow + Math.min(coarseMax, x >> coarseShift);

              const macro = macroGrid[cIdx];
              const fineGrain = grainGrid[cIdx];
              const gritNoise = hash2i(x, y, 1693);

              const formGrain =
                (Math.sin(u * Math.PI * 26 + macro * 1.6) * 0.5 + 0.5 - 0.5) *
                  0.016 +
                (Math.sin(v * Math.PI * 12 + fineGrain * 1.1) * 0.5 + 0.5 - 0.5) *
                  0.009;

              const airVoid = sampleCellPinhole(u, v, 56, 56, 1741, 0.88, 0.95, true);
              const silicaFleck = sampleCellPinhole(
                u,
                v,
                84,
                84,
                1787,
                0.87,
                0.88,
                true
              );
              const basaltFleck = gritNoise < 0.048 ? 0.55 : 0;
              const microSpeck = gritNoise > 0.962 ? 0.26 : 0;
              const poreDepth = clamp(airVoid * 0.86 + microSpeck * 0.35, 0, 1);

              let lum =
                0.875 +
                (macro - 0.5) * 0.072 +
                (fineGrain - 0.5) * 0.068 +
                (gritNoise - 0.5) * 0.042 +
                formGrain +
                silicaFleck * 0.044 -
                basaltFleck * 0.048 -
                poreDepth * 0.16;

              const jitter =
                ((fineGrain - 0.5) * 0.9 + (gritNoise - 0.5) * 0.45) * scale;
              const duPanel = Math.max(
                0,
                Math.min(u % 0.5, 0.5 - (u % 0.5)) * albedoSize + jitter
              );
              const dvPanel = Math.max(
                0,
                Math.min(v % 0.25, 0.25 - (v % 0.25)) * albedoSize + jitter
              );
              const distSeam = Math.min(duPanel, dvPanel);

              const seamGroove =
                (1 - smoothstep(0.85 * grooveScale, 2.35 * grooveScale, distSeam)) *
                (0.72 + macro * 0.28);
              const flashLip =
                smoothstep(1.9 * grooveScale, 3.3 * grooveScale, distSeam) *
                (1 - smoothstep(3.3 * grooveScale, 5.4 * grooveScale, distSeam)) *
                (0.45 + fineGrain * 0.55);

              lum *= 1 - seamGroove * 0.26;
              lum += flashLip * 0.042;

              let socketIndent = 0;
              if (dvSocket < socketCheckLimit) {
                const duSocket =
                  Math.min(Math.abs(u - 0.18), Math.abs(u - 0.82)) * albedoSize;
                if (duSocket < socketCheckLimit) {
                  const dPx = Math.hypot(duSocket, dvSocket);
                  if (dPx < socketMaxDist) {
                    socketIndent =
                      1 - smoothstep(1.8 * grooveScale, 5.8 * grooveScale, dPx);
                  }
                }
              }
              lum *= 1 - socketIndent * 0.16;

              const heightVal =
                0.65 +
                (macro - 0.5) * 0.09 +
                (fineGrain - 0.5) * 0.13 +
                (gritNoise - 0.5) * 0.075 +
                formGrain * 1.45 +
                silicaFleck * 0.05 -
                basaltFleck * 0.045 -
                poreDepth * 0.34 -
                seamGroove * 0.34 +
                flashLip * 0.08 -
                socketIndent * 0.28;

              const roughVal =
                0.925 +
                (0.5 - macro) * 0.036 +
                (fineGrain - 0.5) * 0.042 +
                poreDepth * 0.06 +
                seamGroove * 0.05;

              const mineralTint =
                (fineGrain - 0.5) * 0.014 + (silicaFleck - basaltFleck) * 0.01;
              heightHi[idx] = clamp(heightVal, 0, 1);
              roughHi[idx] = clamp(roughVal, 0.86, 0.99);

              const p = idx * 4;
              albedoBytes[p] = clamp(Math.round((lum + mineralTint) * 255), 0, 255);
              albedoBytes[p + 1] = clamp(Math.round(lum * 255), 0, 255);
              albedoBytes[p + 2] = clamp(
                Math.round((lum - mineralTint * 0.65) * 255),
                0,
                255
              );
              albedoBytes[p + 3] = 255;
            }
          }
        },
      },
      {
        rows: dataSize,
        maxRowsPerSlice: 64,
        run(startY, endY) {
          downsampleSurfaceMapRows(
            heightHi,
            roughHi,
            albedoSize,
            dataSize,
            roughBytes,
            bumpBytes,
            startY,
            endY
          );
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(albedoBytes, albedoSize, albedoSize, {
          ...texOpts,
          srgb: true,
        }),
        roughnessMap: createDataTexture(roughBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        bumpMap: createDataTexture(bumpBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        disposed: false,
      };
    },
  };
}

function createSurfacePartBuilder(part, presetSpec) {
  if (part === 'floor') return createFloorTexturesBuilder(presetSpec);
  if (part === 'wall') return createWallTexturesBuilder(presetSpec);
  if (part === 'cap') return createCapTexturesBuilder(presetSpec);
  if (part === 'ceiling') return createCeilingTexturesBuilder(presetSpec);
  return null;
}

function runSurfaceBuilderSync(builder) {
  for (let i = 0; i < builder.stages.length; i += 1) {
    const stage = builder.stages[i];
    stage.run(0, stage.rows);
  }
  return builder.finalize();
}

async function runSurfaceBuilderAsync(
  builder,
  { shouldCancel = null, budgetMs = 8 } = {}
) {
  for (let i = 0; i < builder.stages.length; i += 1) {
    const stage = builder.stages[i];
    const ok = await runChunkedRowsAsync(stage.rows, stage.run, {
      shouldCancel,
      budgetMs,
      maxRowsPerSlice: stage.maxRowsPerSlice || 24,
      stepRows: 8,
    });
    if (!ok) {
      return null;
    }
  }
  if (typeof shouldCancel === 'function' && shouldCancel()) {
    return null;
  }
  return builder.finalize();
}

export function normalizeWeatherSeed(seedInput) {
  const str = String(seedInput ?? 'maze-default');
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 9700) / 100;
}

export function isMazeSurfacePresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const preset = resolveTextureQualityPreset(qualityPreset);
  for (let i = 0; i < SURFACE_PART_KEYS.length; i += 1) {
    const key = `${preset}:${SURFACE_PART_KEYS[i]}:set`;
    if (!isSurfaceBundleUsable(surfacePool.get(key))) {
      return false;
    }
  }
  return true;
}

/**
 * Generates and caches a single procedural concrete surface family ('floor',
 * 'wall', 'cap', or 'ceiling') synchronously.
 */
export function warmMazeSurfaceTexturePart(part, options = {}) {
  const presetSpec = getTexturePresetSpec(options?.qualityPreset);
  const preset = presetSpec.id;
  if (!SURFACE_PART_KEYS.includes(part)) return null;

  return getPooledSurface(`${preset}:${part}:set`, preset, () => {
    const builder = createSurfacePartBuilder(part, presetSpec);
    return builder ? runSurfaceBuilderSync(builder) : null;
  });
}

/**
 * Cooperatively generates and caches a single concrete surface family in
 * genuinely bounded row slices without blocking the Hermes UI thread.
 * Deduplicates concurrent warm requests and skips GL texture allocation if
 * cancelled before completion.
 */
export async function warmMazeSurfaceTexturePartAsync(part, options = {}) {
  if (!SURFACE_PART_KEYS.includes(part)) return null;
  const presetSpec = getTexturePresetSpec(options?.qualityPreset);
  const preset = presetSpec.id;
  const key = `${preset}:${part}:set`;
  const shouldCancel =
    typeof options?.shouldCancel === 'function' ? options.shouldCancel : null;
  const budgetMs = options?.budgetMs ?? 8;

  const existing = surfacePool.get(key);
  if (isSurfaceBundleUsable(existing)) {
    touchSurfacePresetLru(preset);
    return existing;
  }

  while (inFlightSurfaceWarmers.has(key)) {
    const res = await inFlightSurfaceWarmers.get(key);
    if (isSurfaceBundleUsable(res)) {
      touchSurfacePresetLru(preset);
      return res;
    }
    if (shouldCancel?.()) return null;
  }

  const cachedAfterWait = surfacePool.get(key);
  if (isSurfaceBundleUsable(cachedAfterWait)) {
    touchSurfacePresetLru(preset);
    return cachedAfterWait;
  }
  if (shouldCancel?.()) return null;

  const task = (async () => {
    const builder = createSurfacePartBuilder(part, presetSpec);
    if (!builder) return null;
    const entry = await runSurfaceBuilderAsync(builder, {
      shouldCancel,
      budgetMs,
    });
    if (!entry) return null;

    const latestCached = surfacePool.get(key);
    if (isSurfaceBundleUsable(latestCached)) {
      disposeSurfaceEntry(entry);
      touchSurfacePresetLru(preset);
      return latestCached;
    }

    surfacePool.set(key, entry);
    touchSurfacePresetLru(preset);
    return entry;
  })().finally(() => {
    if (inFlightSurfaceWarmers.get(key) === task) {
      inFlightSurfaceWarmers.delete(key);
    }
  });

  inFlightSurfaceWarmers.set(key, task);
  return task;
}

/**
 * Returns the cached procedural concrete DataTexture set for the active quality
 * preset without regenerating textures across renders or resizes.
 */
export function getMazeSurfaceTextureSet(options = {}) {
  const presetSpec = getTexturePresetSpec(options?.qualityPreset);
  const preset = presetSpec.id;

  const floor = warmMazeSurfaceTexturePart('floor', { qualityPreset: preset });
  const wall = warmMazeSurfaceTexturePart('wall', { qualityPreset: preset });
  const cap = warmMazeSurfaceTexturePart('cap', { qualityPreset: preset });
  const ceiling = warmMazeSurfaceTexturePart('ceiling', { qualityPreset: preset });

  return {
    qualityPreset: preset,
    spec: presetSpec,
    floor,
    wall,
    cap,
    ceiling,
  };
}

export function syncMaterialSurfaceBundle(
  mat,
  bundle,
  includeRoughness = true,
  includeDetailMaps = true,
  includeBumpMaps = includeDetailMaps
) {
  if (!mat || !bundle) return;
  let defineChanged = false;
  if (mat.map !== bundle.map) {
    if (Boolean(mat.map) !== Boolean(bundle.map)) {
      defineChanged = true;
    }
    mat.map = bundle.map;
  }
  const supportsDetailMaps = !mat.isMeshLambertMaterial;
  const targetRoughnessMap =
    supportsDetailMaps && includeDetailMaps && includeRoughness
      ? bundle.roughnessMap || null
      : null;
  if ('roughnessMap' in mat && mat.roughnessMap !== targetRoughnessMap) {
    if (Boolean(mat.roughnessMap) !== Boolean(targetRoughnessMap)) {
      defineChanged = true;
    }
    mat.roughnessMap = targetRoughnessMap;
  }
  const targetBumpMap =
    supportsDetailMaps && includeDetailMaps && includeBumpMaps
      ? bundle.bumpMap || null
      : null;
  if ('bumpMap' in mat && mat.bumpMap !== targetBumpMap) {
    if (Boolean(mat.bumpMap) !== Boolean(targetBumpMap)) {
      defineChanged = true;
    }
    mat.bumpMap = targetBumpMap;
  }
  if (defineChanged) {
    mat.needsUpdate = true;
  }
}

/**
 * Rebinds concrete surface texture bundles and material shader tier on an
 * existing maze group when the graphics quality preset changes live, without
 * rebuilding geometry.
 */
export function syncMazeGroupSurfaceTextures(
  mazeGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!mazeGroup) return null;
  const preset = resolveTextureQualityPreset(qualityPreset);
  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: preset });
  const useDetailMaps = shouldUseSurfaceDetailMaps(preset);
  const useRoughnessMaps = shouldUseRoughnessMaps(preset);
  const useHeroBumpMaps = shouldUseBumpMaps(preset);
  const useLambert = !useDetailMaps;
  const ud = mazeGroup.userData || {};

  applyMaterialTierToObject3D(mazeGroup, useLambert);
  if (ud.floorMat) ud.floorMat = getMaterialForQualityTier(ud.floorMat, useLambert);
  if (ud.wallMat) ud.wallMat = getMaterialForQualityTier(ud.wallMat, useLambert);
  if (ud.capMat) ud.capMat = getMaterialForQualityTier(ud.capMat, useLambert);
  if (ud.ceilingMat) {
    ud.ceilingMat = getMaterialForQualityTier(ud.ceilingMat, useLambert);
  }
  if (ud.beamMat) ud.beamMat = getMaterialForQualityTier(ud.beamMat, useLambert);
  if (ud.pillarMat) ud.pillarMat = getMaterialForQualityTier(ud.pillarMat, useLambert);

  if (ud.ceilingGroup?.userData) {
    ud.ceilingGroup.userData.ceilingMat = ud.ceilingMat;
    ud.ceilingGroup.userData.beamMat = ud.beamMat;
    ud.ceilingGroup.userData.pillarMat = ud.pillarMat;
  }

  syncMaterialSurfaceBundle(
    ud.floorMat,
    surfaceSet.floor,
    useRoughnessMaps,
    useDetailMaps,
    useHeroBumpMaps
  );
  syncMaterialSurfaceBundle(
    ud.wallMat,
    surfaceSet.wall,
    useRoughnessMaps,
    useDetailMaps,
    useHeroBumpMaps
  );
  syncMaterialSurfaceBundle(ud.capMat, surfaceSet.cap, false, useDetailMaps, false);
  syncMaterialSurfaceBundle(
    ud.ceilingMat,
    surfaceSet.ceiling,
    useRoughnessMaps,
    useDetailMaps,
    false
  );
  syncMaterialSurfaceBundle(
    ud.beamMat,
    surfaceSet.ceiling,
    useRoughnessMaps,
    useDetailMaps,
    false
  );
  syncMaterialSurfaceBundle(
    ud.pillarMat,
    surfaceSet.ceiling,
    useRoughnessMaps,
    useDetailMaps,
    false
  );

  return surfaceSet;
}

/**
 * Clamps cached surface texture anisotropy to the active GPU's capability limit
 * and each quality preset's mobile budget.
 */
export function syncMazeSurfaceTextureAnisotropy(renderer) {
  let maxAniso = 1;
  if (typeof renderer?.capabilities?.getMaxAnisotropy === 'function') {
    try {
      const hardwareMax = renderer.capabilities.getMaxAnisotropy();
      if (Number.isFinite(hardwareMax) && hardwareMax >= 1) {
        maxAniso = Math.min(8, Math.floor(hardwareMax));
      }
    } catch {
      maxAniso = 1;
    }
  }

  const updateTex = (tex) => {
    if (!tex || !tex.isTexture || isTextureDisposed(tex)) return;
    const spec = getTexturePresetSpec(tex.userData?.qualityPreset);
    const targetAniso = Math.max(1, Math.min(maxAniso, spec.anisotropyCap));
    if (tex.anisotropy !== targetAniso) {
      tex.anisotropy = targetAniso;
      tex.needsUpdate = true;
    }
  };

  for (const entry of surfacePool.values()) {
    if (!isSurfaceBundleUsable(entry)) continue;
    if (entry.isTexture) {
      updateTex(entry);
    } else if (typeof entry === 'object') {
      updateTex(entry.map);
      updateTex(entry.roughnessMap);
      updateTex(entry.bumpMap);
    }
  }

  for (const syncFn of getTextureAnisotropySyncers()) {
    syncFn(updateTex);
  }
}

export function disposeMazeSurfacePools() {
  for (const entry of surfacePool.values()) {
    disposeSurfaceEntry(entry);
  }
  surfacePool.clear();
  surfacePresetLastUsed.clear();
  inFlightSurfaceWarmers.clear();
}

export function pruneUnusedMazeSurfacePools(
  keepPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const resolvedKeep = resolveTextureQualityPreset(keepPreset);
  touchSurfacePresetLru(resolvedKeep);

  const safeCap = Math.max(1, Math.floor(Number(maxPresets) || 1));
  const cachedPresets = new Set();
  for (const key of surfacePool.keys()) {
    const colonIdx = key.indexOf(':');
    if (colonIdx > 0) {
      cachedPresets.add(key.slice(0, colonIdx));
    }
  }
  if (cachedPresets.size <= safeCap) {
    return 0;
  }

  const evictable = [];
  for (const presetId of cachedPresets) {
    if (presetId === resolvedKeep) continue;
    evictable.push({
      presetId,
      lastUsed: surfacePresetLastUsed.get(presetId) || 0,
    });
  }
  evictable.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let remainingPresetCount = cachedPresets.size;
  for (let i = 0; i < evictable.length && remainingPresetCount > safeCap; i += 1) {
    const evictPreset = evictable[i].presetId;
    const evictPrefix = `${evictPreset}:`;
    for (const [key, entry] of surfacePool.entries()) {
      if (!key.startsWith(evictPrefix)) continue;
      disposeSurfaceEntry(entry);
      surfacePool.delete(key);
      pruned += 1;
    }
    surfacePresetLastUsed.delete(evictPreset);
    remainingPresetCount -= 1;
  }

  return pruned;
}

export function getMazeSurfacePoolStats() {
  return {
    entries: surfacePool.size,
  };
}

registerSharedPoolClearer(disposeMazeSurfacePools);

/**
 * Scales floor UVs to canonical world-meter tiles (2×2 grid cells per repeat)
 * and bakes vertex colors for soft wall-base contact AO + deterministic macro
 * concrete tone variation so floors read crisply without shadow maps or custom shaders.
 */
export function applyFloorGeometrySurfaceDetails(
  floorGeo,
  maze,
  floorWidth,
  floorDepth,
  offsetX = 0,
  offsetZ = 0
) {
  const grid = maze?.grid;
  const rows = grid?.length || 1;
  const cols = grid?.[0]?.length || 1;
  const posAttr = floorGeo.attributes.position;
  const normAttr = floorGeo.attributes.normal;
  const uvAttr = floorGeo.attributes.uv;

  if (!posAttr || !uvAttr) return;

  const tileCells = 2;
  const vertexCount = posAttr.count;
  const colors = new Float32Array(vertexCount * 3);
  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  const isWallAt = (r, c) => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return false;
    return grid[r][c] === CELL_TYPES.WALL;
  };

  const geoSeed =
    Math.round(normalizeWeatherSeed(maze?.seed ?? maze?.id ?? 0) * 97) + 2309;

  for (let i = 0; i < vertexCount; i += 1) {
    const vx = posAttr.getX(i) + offsetX;
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i) + offsetZ;
    const nx = normAttr ? normAttr.getX(i) : 0;
    const ny = normAttr ? normAttr.getY(i) : 0;

    if (Math.abs(ny) > 0.5) {
      uvAttr.setXY(
        i,
        (vx + floorWidth * 0.5) / (CELL_SIZE * tileCells),
        (vz + floorDepth * 0.5) / (CELL_SIZE * tileCells)
      );
    } else if (Math.abs(nx) > 0.5) {
      uvAttr.setXY(
        i,
        (vz + floorDepth * 0.5) / (CELL_SIZE * tileCells),
        (vy + 0.125) / CELL_SIZE
      );
    } else {
      uvAttr.setXY(
        i,
        (vx + floorWidth * 0.5) / (CELL_SIZE * tileCells),
        (vy + 0.125) / CELL_SIZE
      );
    }

    let shade = 0.96;
    let warmShift = 0;
    if (ny > 0.5) {
      const fx = (vx - originX) / CELL_SIZE;
      const fz = (vz - originZ) / CELL_SIZE;
      const col = Math.floor(clamp(fx, 0, cols - 1e-4));
      const row = Math.floor(clamp(fz, 0, rows - 1e-4));
      const fracX = fx - col;
      const fracZ = fz - row;

      let wallProximity = 0;
      if (fracX < 0.08 && isWallAt(row, col - 1)) wallProximity += 1;
      if (fracX > 0.92 && isWallAt(row, col + 1)) wallProximity += 1;
      if (fracZ < 0.08 && isWallAt(row - 1, col)) wallProximity += 1;
      if (fracZ > 0.92 && isWallAt(row + 1, col)) wallProximity += 1;

      if (fracX < 0.08 && fracZ < 0.08 && isWallAt(row - 1, col - 1)) {
        wallProximity += 0.5;
      }
      if (fracX > 0.92 && fracZ < 0.08 && isWallAt(row - 1, col + 1)) {
        wallProximity += 0.5;
      }
      if (fracX < 0.08 && fracZ > 0.92 && isWallAt(row + 1, col - 1)) {
        wallProximity += 0.5;
      }
      if (fracX > 0.92 && fracZ > 0.92 && isWallAt(row + 1, col + 1)) {
        wallProximity += 0.5;
      }

      const aoDrop = Math.min(0.24, wallProximity * 0.095);
      const macroVar =
        (samplePeriodicFbm(fx / 11.5, fz / 11.5, 4, 2, geoSeed, false) - 0.5) *
        0.13;
      shade = clamp(1.0 - aoDrop + macroVar, 0.74, 1.07);
      warmShift =
        (hash2i(Math.round(fx * 2), Math.round(fz * 2), geoSeed + 194) - 0.5) *
        0.03;
    }

    colors[i * 3] = clamp(shade + warmShift, 0.7, 1.08);
    colors[i * 3 + 1] = clamp(shade, 0.7, 1.08);
    colors[i * 3 + 2] = clamp(shade - warmShift * 0.6, 0.7, 1.08);
  }

  uvAttr.needsUpdate = true;
  floorGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}
