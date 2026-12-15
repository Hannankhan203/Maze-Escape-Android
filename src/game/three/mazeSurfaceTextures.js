import * as THREE from 'three';
import { createRng } from '../../utils/rng';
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
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  disposeTextureSafely,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  getTextureAnisotropySyncers,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  runChunkedRowsAsync,
} from './sharedResources';
import { getLayerMeshes } from './spatialChunking';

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
const decalMaterialPool = new Map();
const surfacePresetLastUsed = new Map();
const inFlightSurfaceWarmers = new Map();
let surfaceLruSeq = 0;

export const SURFACE_PART_KEYS = Object.freeze([
  'floor',
  'wall',
  'cap',
  'ceiling',
  'graffiti',
  'wallDetail',
  'floorDetail',
]);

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
    atlasSize: preset.textures.surfaceAlbedoSize,
    atlasDataSize: preset.textures.surfaceDataSize,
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
  const invAlbedoSize = 1 / albedoSize;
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
  const fineStride = fineMask + 1;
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
        maxRowsPerSlice: 64,
        stepRows: 8,
        run(startY, endY) {
          const invCoarse = 1 / coarseSize;
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy * invCoarse;
            const rowOff = gy * coarseSize;
            for (let gx = 0; gx < coarseSize; gx += 1) {
              const u = gx * invCoarse;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 4, 101);
              midGrid[rowOff + gx] = samplePeriodicFbm(u, v, 10, 3, 211);
            }
          }
        },
      },
      {
        rows: fineSize,
        maxRowsPerSlice: 64,
        stepRows: 8,
        run(startY, endY) {
          const invFine = 1 / fineSize;
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy * invFine;
            const rowOff = gy * fineSize;
            for (let gx = 0; gx < fineSize; gx += 1) {
              const u = gx * invFine;
              fineGrid[rowOff + gx] = samplePeriodicFbm(u, v, 28, 3, 307);
            }
          }
        },
      },
      {
        rows: albedoSize,
        maxRowsPerSlice: 128,
        stepRows: albedoSize >= 512 ? 4 : 8,
        run(startY, endY) {
          const groove1 = 1.0 * grooveScale;
          const groove2 = 2.75 * grooveScale;
          const groove3 = 1.8 * grooveScale;
          const groove4 = 4.4 * grooveScale;
          const groove5 = 2.2 * grooveScale;
          const groove6 = 3.9 * grooveScale;
          const groove7 = 6.6 * grooveScale;
          const groove8 = 0.55 * grooveScale;
          const groove9 = 1.75 * grooveScale;

          for (let y = startY; y < endY; y += 1) {
            const v = y * invAlbedoSize;
            const cRow = Math.min(coarseMax, y >> coarseShift) * coarseSize;

            // Hoisted fineGrid row interpolation
            const gyFine = y * fineScale;
            const fineIy = Math.floor(gyFine);
            const fineY0 = fineIy & fineMask;
            const fineY1 = (fineY0 + 1) & fineMask;
            const fineTy = gyFine - fineIy;
            const fineR0 = fineY0 * fineStride;
            const fineR1 = fineY1 * fineStride;

            // Hoisted gritNoise Y parameters (periodY = 76, seed = 367, periodicY = true)
            const gritFy = v * 76;
            const gritY0 = Math.floor(gritFy);
            const gritTy = gritFy - gritY0;
            const gritSy = gritTy * gritTy * (3 - 2 * gritTy);
            const gritIy0 = gritY0 < 76 ? gritY0 : gritY0 % 76;
            const gritIy1 = gritIy0 + 1 < 76 ? gritIy0 + 1 : 0;

            const vHalf = Math.min(v % 0.5, 0.5 - (v % 0.5)) * albedoSize;
            const vQuarter = Math.min(v % 0.25, 0.25 - (v % 0.25)) * albedoSize;
            const qV = ((v * 2) % 1) - 0.5;
            const absQv = Math.abs(qV);

            // Hoisted pinhole row parameters & per-cell state caches (eliminates ~88% of hash2i calls)
            const airGy = v * 56;
            const airFlY = Math.floor(airGy);
            const airIy = airFlY >= 0 && airFlY < 56 ? airFlY : ((airFlY % 56) + 56) % 56;
            const airFy = airGy - airFlY;
            let airLastIx = -1;
            let airActive = false;
            let airCx = 0;
            let airDy = 0;
            let airDySq = 0;
            let airRad = 0;
            let airRadSq = 0;
            let airGain = 0;

            const microGy = v * 96;
            const microFlY = Math.floor(microGy);
            const microIy = microFlY >= 0 && microFlY < 96 ? microFlY : ((microFlY % 96) + 96) % 96;
            const microFy = microGy - microFlY;
            let microLastIx = -1;
            let microActive = false;
            let microCx = 0;
            let microDy = 0;
            let microDySq = 0;
            let microRad = 0;
            let microRadSq = 0;
            let microGain = 0;

            const silicaGy = v * 84;
            const silicaFlY = Math.floor(silicaGy);
            const silicaIy = silicaFlY >= 0 && silicaFlY < 84 ? silicaFlY : ((silicaFlY % 84) + 84) % 84;
            const silicaFy = silicaGy - silicaFlY;
            let silicaLastIx = -1;
            let silicaActive = false;
            let silicaCx = 0;
            let silicaDy = 0;
            let silicaDySq = 0;
            let silicaRad = 0;
            let silicaRadSq = 0;
            let silicaGain = 0;

            const basaltGy = v * 76;
            const basaltFlY = Math.floor(basaltGy);
            const basaltIy = basaltFlY >= 0 && basaltFlY < 76 ? basaltFlY : ((basaltFlY % 76) + 76) % 76;
            const basaltFy = basaltGy - basaltFlY;
            let basaltLastIx = -1;
            let basaltActive = false;
            let basaltCx = 0;
            let basaltDy = 0;
            let basaltDySq = 0;
            let basaltRad = 0;
            let basaltRadSq = 0;
            let basaltGain = 0;

            const rowBase = y * albedoSize;

            for (let x = 0; x < albedoSize; x += 1) {
              const u = x * invAlbedoSize;
              const idx = rowBase + x;
              const cIdx = cRow + Math.min(coarseMax, x >> coarseShift);

              const macro = macroGrid[cIdx];
              const midGrain = midGrid[cIdx];

              const gxFine = x * fineScale;
              const fineX0 = Math.floor(gxFine) & fineMask;
              const fineX1 = (fineX0 + 1) & fineMask;
              const fineTx = gxFine - Math.floor(gxFine);
              const fA = fineGrid[fineR0 + fineX0];
              const fB = fineGrid[fineR0 + fineX1];
              const fC = fineGrid[fineR1 + fineX0];
              const fD = fineGrid[fineR1 + fineX1];
              const fNx0 = fA + (fB - fA) * fineTx;
              const fNx1 = fC + (fD - fC) * fineTx;
              const fineGrain = fNx0 + (fNx1 - fNx0) * fineTy;

              const gritFx = u * 76;
              const gritX0 = Math.floor(gritFx);
              const gritTx = gritFx - gritX0;
              const gritSx = gritTx * gritTx * (3 - 2 * gritTx);
              const gritIx0 = gritX0 < 76 ? gritX0 : gritX0 % 76;
              const gritIx1 = gritIx0 + 1 < 76 ? gritIx0 + 1 : 0;
              const gN00 = hash2i(gritIx0, gritIy0, 367);
              const gN10 = hash2i(gritIx1, gritIy0, 367);
              const gN01 = hash2i(gritIx0, gritIy1, 367);
              const gN11 = hash2i(gritIx1, gritIy1, 367);
              const gNx0 = gN00 + (gN10 - gN00) * gritSx;
              const gNx1 = gN01 + (gN11 - gN01) * gritSx;
              const gritNoise = gNx0 + (gNx1 - gNx0) * gritSy;

              const qU = ((u * 2) % 1) - 0.5;
              const maxAbsQ = Math.max(Math.abs(qU), absQv);
              const trowelArc =
                Math.sin(Math.sqrt(qU * qU + qV * qV) * Math.PI * 10 + macro * 2.1) *
                0.011 *
                (1 - smoothstep(0.32, 0.48, maxAbsQ));

              // Inline cached pinholes
              const airGx = u * 56;
              const airFlX = Math.floor(airGx);
              const airIx = airFlX >= 0 && airFlX < 56 ? airFlX : ((airFlX % 56) + 56) % 56;
              if (airIx !== airLastIx) {
                airLastIx = airIx;
                const present = hash2i(airIx, airIy, 409);
                if (present >= 0.88) {
                  airActive = true;
                  airCx = 0.22 + hash2i(airIx, airIy, 426) * 0.56;
                  const cy = 0.22 + hash2i(airIx, airIy, 452) * 0.56;
                  airDy = airFy - cy;
                  airDySq = airDy * airDy;
                  airRad = (0.1 + hash2i(airIx, airIy, 488) * 0.16) * 0.95;
                  airRadSq = airRad * airRad;
                  airGain = 0.65 + (present - 0.88) * 2.5;
                } else {
                  airActive = false;
                }
              }
              let airVoid = 0;
              if (airActive && airDySq <= airRadSq) {
                const dx = airGx - airFlX - airCx;
                const distSq = dx * dx + airDySq;
                if (distSq <= airRadSq) {
                  airVoid = (1 - smoothstep(airRad * 0.25, airRad, Math.sqrt(distSq))) * airGain;
                }
              }

              const microGx = u * 96;
              const microFlX = Math.floor(microGx);
              const microIx = microFlX >= 0 && microFlX < 96 ? microFlX : ((microFlX % 96) + 96) % 96;
              if (microIx !== microLastIx) {
                microLastIx = microIx;
                const present = hash2i(microIx, microIy, 443);
                if (present >= 0.89) {
                  microActive = true;
                  microCx = 0.22 + hash2i(microIx, microIy, 460) * 0.56;
                  const cy = 0.22 + hash2i(microIx, microIy, 486) * 0.56;
                  microDy = microFy - cy;
                  microDySq = microDy * microDy;
                  microRad = (0.1 + hash2i(microIx, microIy, 522) * 0.16) * 0.9;
                  microRadSq = microRad * microRad;
                  microGain = 0.65 + (present - 0.89) * 2.5;
                } else {
                  microActive = false;
                }
              }
              let microVoid = 0;
              if (microActive && microDySq <= microRadSq) {
                const dx = microGx - microFlX - microCx;
                const distSq = dx * dx + microDySq;
                if (distSq <= microRadSq) {
                  microVoid = (1 - smoothstep(microRad * 0.25, microRad, Math.sqrt(distSq))) * microGain;
                }
              }

              const silicaGx = u * 84;
              const silicaFlX = Math.floor(silicaGx);
              const silicaIx = silicaFlX >= 0 && silicaFlX < 84 ? silicaFlX : ((silicaFlX % 84) + 84) % 84;
              if (silicaIx !== silicaLastIx) {
                silicaLastIx = silicaIx;
                const present = hash2i(silicaIx, silicaIy, 479);
                if (present >= 0.87) {
                  silicaActive = true;
                  silicaCx = 0.22 + hash2i(silicaIx, silicaIy, 496) * 0.56;
                  const cy = 0.22 + hash2i(silicaIx, silicaIy, 522) * 0.56;
                  silicaDy = silicaFy - cy;
                  silicaDySq = silicaDy * silicaDy;
                  silicaRad = (0.1 + hash2i(silicaIx, silicaIy, 558) * 0.16) * 0.85;
                  silicaRadSq = silicaRad * silicaRad;
                  silicaGain = 0.65 + (present - 0.87) * 2.5;
                } else {
                  silicaActive = false;
                }
              }
              let silicaFleck = 0;
              if (silicaActive && silicaDySq <= silicaRadSq) {
                const dx = silicaGx - silicaFlX - silicaCx;
                const distSq = dx * dx + silicaDySq;
                if (distSq <= silicaRadSq) {
                  silicaFleck = (1 - smoothstep(silicaRad * 0.25, silicaRad, Math.sqrt(distSq))) * silicaGain;
                }
              }

              const basaltGx = u * 76;
              const basaltFlX = Math.floor(basaltGx);
              const basaltIx = basaltFlX >= 0 && basaltFlX < 76 ? basaltFlX : ((basaltFlX % 76) + 76) % 76;
              if (basaltIx !== basaltLastIx) {
                basaltLastIx = basaltIx;
                const present = hash2i(basaltIx, basaltIy, 503);
                if (present >= 0.87) {
                  basaltActive = true;
                  basaltCx = 0.22 + hash2i(basaltIx, basaltIy, 520) * 0.56;
                  const cy = 0.22 + hash2i(basaltIx, basaltIy, 546) * 0.56;
                  basaltDy = basaltFy - cy;
                  basaltDySq = basaltDy * basaltDy;
                  basaltRad = (0.1 + hash2i(basaltIx, basaltIy, 582) * 0.16) * 0.9;
                  basaltRadSq = basaltRad * basaltRad;
                  basaltGain = 0.65 + (present - 0.87) * 2.5;
                } else {
                  basaltActive = false;
                }
              }
              let basaltFleck = 0;
              if (basaltActive && basaltDySq <= basaltRadSq) {
                const dx = basaltGx - basaltFlX - basaltCx;
                const distSq = dx * dx + basaltDySq;
                if (distSq <= basaltRadSq) {
                  basaltFleck = (1 - smoothstep(basaltRad * 0.25, basaltRad, Math.sqrt(distSq))) * basaltGain;
                }
              }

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
              const uModHalf = u % 0.5;
              const duPrimary =
                Math.min(uModHalf, 0.5 - uModHalf) * albedoSize + jointJitter;
              const dvPrimary = vHalf + jointJitter;
              const distPrimary = Math.max(0, Math.min(duPrimary, dvPrimary));

              const uModQuarter = u % 0.25;
              const duSub =
                Math.min(uModQuarter, 0.25 - uModQuarter) * albedoSize +
                jointJitter * 0.65;
              const dvSub = vQuarter + jointJitter * 0.65;
              const distSub = Math.max(0, Math.min(duSub, dvSub));

              const jointChip =
                smoothstep(0.73, 0.9, midGrain) *
                (1 - smoothstep(groove3, groove4, distPrimary)) *
                0.55;
              const primaryGroove = clamp(
                (1 - smoothstep(groove1, groove2, distPrimary)) *
                  (0.76 + midGrain * 0.24) +
                  jointChip * 0.45,
                0,
                1
              );
              const primaryBevel =
                smoothstep(groove5, groove6, distPrimary) *
                (1 - smoothstep(groove6, groove7, distPrimary));
              const subGroove =
                (1 - smoothstep(groove8, groove9, distSub)) *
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
        maxRowsPerSlice: 128,
        stepRows: 8,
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
  const invAlbedoSize = 1 / albedoSize;
  const invAlbedoMinusOne = 1 / (albedoSize - 1);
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
  const fineStride = fineMask + 1;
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
        maxRowsPerSlice: 64,
        stepRows: 8,
        run(startY, endY) {
          const invCoarse = 1 / coarseSize;
          const invCoarseDenom = 1 / coarseDenom;
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy * invCoarseDenom;
            const rowOff = gy * coarseSize;
            for (let gx = 0; gx < coarseSize; gx += 1) {
              const u = gx * invCoarse;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 4, 509, false);
              midGrid[rowOff + gx] = samplePeriodicFbm(u, v, 10, 3, 617, false);
            }
          }
        },
      },
      {
        rows: fineSize,
        maxRowsPerSlice: 64,
        stepRows: 8,
        run(startY, endY) {
          const invFine = 1 / fineSize;
          const invFineDenom = 1 / fineDenom;
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy * invFineDenom;
            const rowOff = gy * fineSize;
            for (let gx = 0; gx < fineSize; gx += 1) {
              const u = gx * invFine;
              fineGrid[rowOff + gx] = samplePeriodicFbm(u, v, 28, 3, 733, false);
            }
          }
        },
      },
      {
        rows: albedoSize,
        maxRowsPerSlice: 128,
        stepRows: albedoSize >= 512 ? 4 : 8,
        run(startY, endY) {
          const vGroove1 = 0.85 * grooveScale;
          const vGroove2 = 2.45 * grooveScale;
          const vHi1 = 2.1 * grooveScale;
          const vHi2 = 3.6 * grooveScale;
          const vHi3 = 5.8 * grooveScale;
          const hGroove1 = 0.8 * grooveScale;
          const hGroove2 = 2.2 * grooveScale;
          const hLip1 = 1.7 * grooveScale;
          const hLip2 = 3.1 * grooveScale;
          const hLip3 = 5.0 * grooveScale;

          for (let y = startY; y < endY; y += 1) {
            const v = y * invAlbedoMinusOne;
            const cRow = Math.min(coarseMax, y >> coarseShift) * coarseSize;
            const gyFine = y * fineScale;
            const fineIy = Math.floor(gyFine);
            const fineY0 = fineIy < 0 ? 0 : fineIy > fineMask ? fineMask : fineIy;
            const fineY1 = fineY0 >= fineMask ? fineMask : fineY0 + 1;
            const fineTy = gyFine - fineIy;
            const fineR0 = fineY0 * fineStride;
            const fineR1 = fineY1 * fineStride;

            // Hoisted gritNoise Y parameters (periodY = 72, seed = 787, periodicY = false)
            const gritFy = (v <= 0 ? 0 : v >= 0.9999 ? 0.9999 : v) * 72;
            const gritY0 = Math.floor(gritFy);
            const gritTy = gritFy - gritY0;
            const gritSy = gritTy * gritTy * (3 - 2 * gritTy);
            const gritIy0 = gritY0 < 0 ? 0 : gritY0 >= 72 ? 71 : gritY0;
            const gritIy1 = gritIy0 + 1 >= 72 ? 71 : gritIy0 + 1;

            const liftBand = v < 0.34 ? -0.016 : v < 0.72 ? 0.014 : -0.005;
            const dvLowBase = Math.abs(v - 0.34) * albedoSize;
            const dvHighBase = Math.abs(v - 0.72) * albedoSize;
            const lipBase = Math.min(
              Math.max(0, (v - 0.34) * albedoSize),
              Math.max(0, (v - 0.72) * albedoSize)
            );
            const horizLipFactor = smoothstep(hLip1, hLip2, lipBase);
            const topCapShadow = smoothstep(0.94, 1.0, v);
            const floorDampShadow = 1 - smoothstep(0.0, 0.11, v);
            const boardPhaseV = v * Math.PI * 22;

            // Hoisted pinhole Y coordinates (periodicY = false)
            const bugGy = v * 48;
            const bugFlY = Math.floor(bugGy);
            const bugIy = bugFlY < 0 ? 0 : bugFlY >= 48 ? 47 : bugFlY;
            const bugFy = bugGy - bugFlY;
            let bugLastIx = -1;
            let bugActive = false;
            let bugCx = 0;
            let bugDySq = 0;
            let bugRad = 0;
            let bugRadSq = 0;
            let bugGain = 0;

            const microGy = v * 84;
            const microFlY = Math.floor(microGy);
            const microIy = microFlY < 0 ? 0 : microFlY >= 84 ? 83 : microFlY;
            const microFy = microGy - microFlY;
            let microLastIx = -1;
            let microActive = false;
            let microCx = 0;
            let microDySq = 0;
            let microRad = 0;
            let microRadSq = 0;
            let microGain = 0;

            const silicaGy = v * 72;
            const silicaFlY = Math.floor(silicaGy);
            const silicaIy = silicaFlY < 0 ? 0 : silicaFlY >= 72 ? 71 : silicaFlY;
            const silicaFy = silicaGy - silicaFlY;
            let silicaLastIx = -1;
            let silicaActive = false;
            let silicaCx = 0;
            let silicaDySq = 0;
            let silicaRad = 0;
            let silicaRadSq = 0;
            let silicaGain = 0;

            const basaltGy = v * 64;
            const basaltFlY = Math.floor(basaltGy);
            const basaltIy = basaltFlY < 0 ? 0 : basaltFlY >= 64 ? 63 : basaltFlY;
            const basaltFy = basaltGy - basaltFlY;
            let basaltLastIx = -1;
            let basaltActive = false;
            let basaltCx = 0;
            let basaltDySq = 0;
            let basaltRad = 0;
            let basaltRadSq = 0;
            let basaltGain = 0;

            const rowBase = y * albedoSize;

            for (let x = 0; x < albedoSize; x += 1) {
              const u = x * invAlbedoSize;
              const idx = rowBase + x;
              const cIdx = cRow + Math.min(coarseMax, x >> coarseShift);

              const macro = macroGrid[cIdx];
              const midGrain = midGrid[cIdx];

              const gxFine = x * fineScale;
              const fineX0 = Math.floor(gxFine) & fineMask;
              const fineX1 = (fineX0 + 1) & fineMask;
              const fineTx = gxFine - Math.floor(gxFine);
              const fA = fineGrid[fineR0 + fineX0];
              const fB = fineGrid[fineR0 + fineX1];
              const fC = fineGrid[fineR1 + fineX0];
              const fD = fineGrid[fineR1 + fineX1];
              const fNx0 = fA + (fB - fA) * fineTx;
              const fNx1 = fC + (fD - fC) * fineTx;
              const fineGrain = fNx0 + (fNx1 - fNx0) * fineTy;

              const gritFx = u * 72;
              const gritX0 = Math.floor(gritFx);
              const gritTx = gritFx - gritX0;
              const gritSx = gritTx * gritTx * (3 - 2 * gritTx);
              const gritIx0 = gritX0 < 72 ? gritX0 : gritX0 % 72;
              const gritIx1 = gritIx0 + 1 < 72 ? gritIx0 + 1 : 0;
              const gN00 = hash2i(gritIx0, gritIy0, 787);
              const gN10 = hash2i(gritIx1, gritIy0, 787);
              const gN01 = hash2i(gritIx0, gritIy1, 787);
              const gN11 = hash2i(gritIx1, gritIy1, 787);
              const gNx0 = gN00 + (gN10 - gN00) * gritSx;
              const gNx1 = gN01 + (gN11 - gN01) * gritSx;
              const gritNoise = gNx0 + (gNx1 - gNx0) * gritSy;

              const boardGrain =
                (Math.sin(boardPhaseV + macro * 1.45) * 0.5 + 0.5 - 0.5) *
                0.018;

              const bugGx = u * 56;
              const bugFlX = Math.floor(bugGx);
              const bugIx = bugFlX >= 0 && bugFlX < 56 ? bugFlX : ((bugFlX % 56) + 56) % 56;
              if (bugIx !== bugLastIx) {
                bugLastIx = bugIx;
                const present = hash2i(bugIx, bugIy, 823);
                if (present >= 0.87) {
                  bugActive = true;
                  bugCx = 0.22 + hash2i(bugIx, bugIy, 840) * 0.56;
                  const dy = bugFy - (0.22 + hash2i(bugIx, bugIy, 866) * 0.56);
                  bugDySq = dy * dy;
                  bugRad = 0.1 + hash2i(bugIx, bugIy, 902) * 0.16;
                  bugRadSq = bugRad * bugRad;
                  bugGain = 0.65 + (present - 0.87) * 2.5;
                } else {
                  bugActive = false;
                }
              }
              let bugHole = 0;
              if (bugActive && bugDySq <= bugRadSq) {
                const dx = bugGx - bugFlX - bugCx;
                const distSq = dx * dx + bugDySq;
                if (distSq <= bugRadSq) {
                  bugHole = (1 - smoothstep(bugRad * 0.25, bugRad, Math.sqrt(distSq))) * bugGain;
                }
              }

              const microGx = u * 96;
              const microFlX = Math.floor(microGx);
              const microIx = microFlX >= 0 && microFlX < 96 ? microFlX : ((microFlX % 96) + 96) % 96;
              if (microIx !== microLastIx) {
                microLastIx = microIx;
                const present = hash2i(microIx, microIy, 863);
                if (present >= 0.89) {
                  microActive = true;
                  microCx = 0.22 + hash2i(microIx, microIy, 880) * 0.56;
                  const dy = microFy - (0.22 + hash2i(microIx, microIy, 906) * 0.56);
                  microDySq = dy * dy;
                  microRad = (0.1 + hash2i(microIx, microIy, 942) * 0.16) * 0.95;
                  microRadSq = microRad * microRad;
                  microGain = 0.65 + (present - 0.89) * 2.5;
                } else {
                  microActive = false;
                }
              }
              let microVoid = 0;
              if (microActive && microDySq <= microRadSq) {
                const dx = microGx - microFlX - microCx;
                const distSq = dx * dx + microDySq;
                if (distSq <= microRadSq) {
                  microVoid = (1 - smoothstep(microRad * 0.25, microRad, Math.sqrt(distSq))) * microGain;
                }
              }

              const silicaGx = u * 84;
              const silicaFlX = Math.floor(silicaGx);
              const silicaIx = silicaFlX >= 0 && silicaFlX < 84 ? silicaFlX : ((silicaFlX % 84) + 84) % 84;
              if (silicaIx !== silicaLastIx) {
                silicaLastIx = silicaIx;
                const present = hash2i(silicaIx, silicaIy, 911);
                if (present >= 0.88) {
                  silicaActive = true;
                  silicaCx = 0.22 + hash2i(silicaIx, silicaIy, 928) * 0.56;
                  const dy = silicaFy - (0.22 + hash2i(silicaIx, silicaIy, 954) * 0.56);
                  silicaDySq = dy * dy;
                  silicaRad = (0.1 + hash2i(silicaIx, silicaIy, 990) * 0.16) * 0.85;
                  silicaRadSq = silicaRad * silicaRad;
                  silicaGain = 0.65 + (present - 0.88) * 2.5;
                } else {
                  silicaActive = false;
                }
              }
              let lightSilicaFleck = 0;
              if (silicaActive && silicaDySq <= silicaRadSq) {
                const dx = silicaGx - silicaFlX - silicaCx;
                const distSq = dx * dx + silicaDySq;
                if (distSq <= silicaRadSq) {
                  lightSilicaFleck = (1 - smoothstep(silicaRad * 0.25, silicaRad, Math.sqrt(distSq))) * silicaGain;
                }
              }

              const basaltGx = u * 76;
              const basaltFlX = Math.floor(basaltGx);
              const basaltIx = basaltFlX >= 0 && basaltFlX < 76 ? basaltFlX : ((basaltFlX % 76) + 76) % 76;
              if (basaltIx !== basaltLastIx) {
                basaltLastIx = basaltIx;
                const present = hash2i(basaltIx, basaltIy, 947);
                if (present >= 0.88) {
                  basaltActive = true;
                  basaltCx = 0.22 + hash2i(basaltIx, basaltIy, 964) * 0.56;
                  const dy = basaltFy - (0.22 + hash2i(basaltIx, basaltIy, 990) * 0.56);
                  basaltDySq = dy * dy;
                  basaltRad = (0.1 + hash2i(basaltIx, basaltIy, 1026) * 0.16) * 0.9;
                  basaltRadSq = basaltRad * basaltRad;
                  basaltGain = 0.65 + (present - 0.88) * 2.5;
                } else {
                  basaltActive = false;
                }
              }
              let darkBasaltFleck = 0;
              if (basaltActive && basaltDySq <= basaltRadSq) {
                const dx = basaltGx - basaltFlX - basaltCx;
                const distSq = dx * dx + basaltDySq;
                if (distSq <= basaltRadSq) {
                  darkBasaltFleck = (1 - smoothstep(basaltRad * 0.25, basaltRad, Math.sqrt(distSq))) * basaltGain;
                }
              }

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
              const uModHalf = u % 0.5;
              const duPanel = Math.max(
                0,
                Math.min(uModHalf, 0.5 - uModHalf) * albedoSize + edgeBreak
              );
              const vertGroove =
                (1 - smoothstep(vGroove1, vGroove2, duPanel)) *
                (0.72 + midGrain * 0.28);
              const vertHighlight =
                smoothstep(vHi1, vHi2, duPanel) *
                (1 - smoothstep(vHi2, vHi3, duPanel));

              const edgeBreak08 = edgeBreak * 0.8;
              const dvNearest = Math.max(
                0,
                Math.min(dvLowBase + edgeBreak08, dvHighBase + edgeBreak08)
              );
              const horizGroove =
                (1 - smoothstep(hGroove1, hGroove2, dvNearest)) *
                (0.7 + midGrain * 0.3);
              const horizLip =
                horizLipFactor * (1 - smoothstep(hLip2, hLip3, dvNearest));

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
        maxRowsPerSlice: 128,
        stepRows: 8,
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
  const invSize = 1 / size;
  const texOpts = {
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };
  const albedoBytes = new Uint8Array(size * size * 4);
  const bumpBytes = new Uint8Array(size * size * 4);
  const gridSize = Math.min(size, 64);
  const gridMask = gridSize - 1;
  const gridStride = gridMask + 1;
  const gridScale = gridSize / size;
  const macroGrid = new Float32Array(gridSize * gridSize);
  const grainGrid = new Float32Array(gridSize * gridSize);

  return {
    stages: [
      {
        rows: gridSize,
        maxRowsPerSlice: 64,
        stepRows: 8,
        run(startY, endY) {
          const invGrid = 1 / gridSize;
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy * invGrid;
            const rowOff = gy * gridSize;
            for (let gx = 0; gx < gridSize; gx += 1) {
              const u = gx * invGrid;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 3, 1201);
              grainGrid[rowOff + gx] = samplePeriodicFbm(u, v, 24, 2, 1409);
            }
          }
        },
      },
      {
        rows: size,
        maxRowsPerSlice: 128,
        stepRows: 8,
        run(startY, endY) {
          for (let y = startY; y < endY; y += 1) {
            const v = y * invSize;
            const gy = y * gridScale;
            const iy = Math.floor(gy);
            const y0 = iy & gridMask;
            const y1 = (y0 + 1) & gridMask;
            const ty = gy - iy;
            const r0 = y0 * gridStride;
            const r1 = y1 * gridStride;
            const vMinEdge = Math.min(v, 1 - v);
            const rowBase = y * size;

            for (let x = 0; x < size; x += 1) {
              const u = x * invSize;
              const gx = x * gridScale;
              const ix = Math.floor(gx);
              const x0 = ix & gridMask;
              const x1 = (x0 + 1) & gridMask;
              const tx = gx - ix;

              const mA = macroGrid[r0 + x0];
              const mB = macroGrid[r0 + x1];
              const mC = macroGrid[r1 + x0];
              const mD = macroGrid[r1 + x1];
              const mNx0 = mA + (mB - mA) * tx;
              const mNx1 = mC + (mD - mC) * tx;
              const macro = mNx0 + (mNx1 - mNx0) * ty;

              const gA = grainGrid[r0 + x0];
              const gB = grainGrid[r0 + x1];
              const gC = grainGrid[r1 + x0];
              const gD = grainGrid[r1 + x1];
              const gNx0 = gA + (gB - gA) * tx;
              const gNx1 = gC + (gD - gC) * tx;
              const grain = gNx0 + (gNx1 - gNx0) * ty;

              const edgeDist = Math.min(u, 1 - u, vMinEdge);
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
              const p = (rowBase + x) * 4;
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
  const invAlbedoSize = 1 / albedoSize;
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
        maxRowsPerSlice: 64,
        stepRows: 8,
        run(startY, endY) {
          const invCoarse = 1 / coarseSize;
          for (let gy = startY; gy < endY; gy += 1) {
            const v = gy * invCoarse;
            const rowOff = gy * coarseSize;
            for (let gx = 0; gx < coarseSize; gx += 1) {
              const u = gx * invCoarse;
              macroGrid[rowOff + gx] = samplePeriodicFbm(u, v, 4, 3, 1511);
              grainGrid[rowOff + gx] = samplePeriodicFbm(u, v, 18, 2, 1609);
            }
          }
        },
      },
      {
        rows: albedoSize,
        maxRowsPerSlice: 128,
        stepRows: albedoSize >= 512 ? 4 : 8,
        run(startY, endY) {
          const groove1 = 0.85 * grooveScale;
          const groove2 = 2.35 * grooveScale;
          const lip1 = 1.9 * grooveScale;
          const lip2 = 3.3 * grooveScale;
          const lip3 = 5.4 * grooveScale;
          const sock1 = 1.8 * grooveScale;
          const sock2 = 5.8 * grooveScale;

          for (let y = startY; y < endY; y += 1) {
            const v = y * invAlbedoSize;
            const cRow = Math.min(coarseMax, y >> coarseShift) * coarseSize;
            const bv = (v + 0.09) % 0.25;
            const dvSocket = Math.abs(bv - 0.125) * albedoSize;
            const checkSocketY = dvSocket < socketCheckLimit;
            const vModQuarter = v % 0.25;
            const dvPanelBase = Math.min(vModQuarter, 0.25 - vModQuarter) * albedoSize;
            const formPhaseV = v * Math.PI * 12;

            // Hoisted pinhole row parameters & per-cell caches
            const airGy = v * 56;
            const airFlY = Math.floor(airGy);
            const airIy = airFlY >= 0 && airFlY < 56 ? airFlY : ((airFlY % 56) + 56) % 56;
            const airFy = airGy - airFlY;
            let airLastIx = -1;
            let airActive = false;
            let airCx = 0;
            let airDySq = 0;
            let airRad = 0;
            let airRadSq = 0;
            let airGain = 0;

            const silicaGy = v * 84;
            const silicaFlY = Math.floor(silicaGy);
            const silicaIy = silicaFlY >= 0 && silicaFlY < 84 ? silicaFlY : ((silicaFlY % 84) + 84) % 84;
            const silicaFy = silicaGy - silicaFlY;
            let silicaLastIx = -1;
            let silicaActive = false;
            let silicaCx = 0;
            let silicaDySq = 0;
            let silicaRad = 0;
            let silicaRadSq = 0;
            let silicaGain = 0;

            const rowBase = y * albedoSize;

            for (let x = 0; x < albedoSize; x += 1) {
              const u = x * invAlbedoSize;
              const idx = rowBase + x;
              const cIdx = cRow + Math.min(coarseMax, x >> coarseShift);

              const macro = macroGrid[cIdx];
              const fineGrain = grainGrid[cIdx];
              const gritNoise = hash2i(x, y, 1693);

              const formGrain =
                (Math.sin(u * Math.PI * 26 + macro * 1.6) * 0.5 + 0.5 - 0.5) *
                  0.016 +
                (Math.sin(formPhaseV + fineGrain * 1.1) * 0.5 + 0.5 - 0.5) *
                  0.009;

              const airGx = u * 56;
              const airFlX = Math.floor(airGx);
              const airIx = airFlX >= 0 && airFlX < 56 ? airFlX : ((airFlX % 56) + 56) % 56;
              if (airIx !== airLastIx) {
                airLastIx = airIx;
                const present = hash2i(airIx, airIy, 1741);
                if (present >= 0.88) {
                  airActive = true;
                  airCx = 0.22 + hash2i(airIx, airIy, 1758) * 0.56;
                  const dy = airFy - (0.22 + hash2i(airIx, airIy, 1784) * 0.56);
                  airDySq = dy * dy;
                  airRad = (0.1 + hash2i(airIx, airIy, 1820) * 0.16) * 0.95;
                  airRadSq = airRad * airRad;
                  airGain = 0.65 + (present - 0.88) * 2.5;
                } else {
                  airActive = false;
                }
              }
              let airVoid = 0;
              if (airActive && airDySq <= airRadSq) {
                const dx = airGx - airFlX - airCx;
                const distSq = dx * dx + airDySq;
                if (distSq <= airRadSq) {
                  airVoid = (1 - smoothstep(airRad * 0.25, airRad, Math.sqrt(distSq))) * airGain;
                }
              }

              const silicaGx = u * 84;
              const silicaFlX = Math.floor(silicaGx);
              const silicaIx = silicaFlX >= 0 && silicaFlX < 84 ? silicaFlX : ((silicaFlX % 84) + 84) % 84;
              if (silicaIx !== silicaLastIx) {
                silicaLastIx = silicaIx;
                const present = hash2i(silicaIx, silicaIy, 1787);
                if (present >= 0.87) {
                  silicaActive = true;
                  silicaCx = 0.22 + hash2i(silicaIx, silicaIy, 1804) * 0.56;
                  const dy = silicaFy - (0.22 + hash2i(silicaIx, silicaIy, 1830) * 0.56);
                  silicaDySq = dy * dy;
                  silicaRad = (0.1 + hash2i(silicaIx, silicaIy, 1866) * 0.16) * 0.88;
                  silicaRadSq = silicaRad * silicaRad;
                  silicaGain = 0.65 + (present - 0.87) * 2.5;
                } else {
                  silicaActive = false;
                }
              }
              let silicaFleck = 0;
              if (silicaActive && silicaDySq <= silicaRadSq) {
                const dx = silicaGx - silicaFlX - silicaCx;
                const distSq = dx * dx + silicaDySq;
                if (distSq <= silicaRadSq) {
                  silicaFleck = (1 - smoothstep(silicaRad * 0.25, silicaRad, Math.sqrt(distSq))) * silicaGain;
                }
              }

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
              const uModHalf = u % 0.5;
              const duPanel = Math.max(
                0,
                Math.min(uModHalf, 0.5 - uModHalf) * albedoSize + jitter
              );
              const dvPanel = Math.max(0, dvPanelBase + jitter);
              const distSeam = Math.min(duPanel, dvPanel);

              const seamGroove =
                (1 - smoothstep(groove1, groove2, distSeam)) *
                (0.72 + macro * 0.28);
              const flashLip =
                smoothstep(lip1, lip2, distSeam) *
                (1 - smoothstep(lip2, lip3, distSeam)) *
                (0.45 + fineGrain * 0.55);

              lum *= 1 - seamGroove * 0.26;
              lum += flashLip * 0.042;

              let socketIndent = 0;
              if (checkSocketY) {
                const duSocket =
                  Math.min(Math.abs(u - 0.18), Math.abs(u - 0.82)) * albedoSize;
                if (duSocket < socketCheckLimit) {
                  const dPx = Math.sqrt(duSocket * duSocket + dvSocket * dvSocket);
                  if (dPx < socketMaxDist) {
                    socketIndent = 1 - smoothstep(sock1, sock2, dPx);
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
        maxRowsPerSlice: 128,
        stepRows: 8,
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

// ============================================================================
// Prop #22 — Procedural 3x3 Graffiti & 4x4 Wall / Floor Detail Atlas Builders
// ============================================================================

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function generateCrackChain(
  rng,
  startX,
  startY,
  angle,
  steps,
  stepLen,
  branchChance
) {
  const segs = [];
  let x = startX;
  let y = startY;
  let dir = angle;

  for (let i = 0; i < steps; i += 1) {
    dir += (rng() - 0.5) * 0.72;
    const len = stepLen * (0.62 + rng() * 0.76);
    const nx = x + Math.cos(dir) * len;
    const ny = y + Math.sin(dir) * len;
    segs.push([x, y, nx, ny]);
    if (i > 0 && i < steps - 1 && rng() < branchChance) {
      const bAngle = dir + (rng() < 0.5 ? 1 : -1) * (0.42 + rng() * 0.62);
      const bSteps = Math.max(2, Math.floor(steps * 0.5));
      segs.push(
        ...generateCrackChain(rng, nx, ny, bAngle, bSteps, stepLen * 0.72, 0)
      );
    }
    x = nx;
    y = ny;
  }
  return segs;
}

const STENCIL_GLYPHS = Object.freeze({
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  S: ['01110', '10001', '10000', '01110', '00001', '10001', '01110'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '01010', '00100', '00100', '00100', '01010', '10001'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  0: ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '10001', '01110'],
});

function buildGridAtlasUvs(gridSize = 3, texSize = 512, padPx = 6) {
  const uvs = [];
  const cellPx = Math.floor(texSize / gridSize);
  for (let rowTop = 0; rowTop < gridSize; rowTop += 1) {
    const rowBot = gridSize - 1 - rowTop;
    for (let col = 0; col < gridSize; col += 1) {
      const px0 = col * cellPx + padPx;
      const px1 = (col + 1) * cellPx - padPx;
      const py0 = rowBot * cellPx + padPx;
      const py1 = (rowBot + 1) * cellPx - padPx;
      uvs.push([px0 / texSize, py0 / texSize, px1 / texSize, py1 / texSize]);
    }
  }
  return Object.freeze(uvs.map((rect) => Object.freeze(rect)));
}

export const GRAFFITI_ATLAS_UVS = buildGridAtlasUvs(3, 512, 6);
export const WALL_DETAIL_ATLAS_UVS = buildGridAtlasUvs(4, 512, 5);
export const FLOOR_DETAIL_ATLAS_UVS = buildGridAtlasUvs(4, 512, 5);

function paintAlphaStroke(
  buf,
  size,
  ox,
  oy,
  cellSizePx,
  ax,
  ay,
  bx,
  by,
  radius,
  colorRgb,
  alpha,
  wearSeed = 1811
) {
  const s = size / 512;
  const sax = ax * s;
  const say = ay * s;
  const sbx = bx * s;
  const sby = by * s;
  const sRadius = s === 1 ? radius : Math.max(0.65, radius * s);
  const margin = Math.max(1, Math.round(4 * s));
  const minX = Math.max(
    ox + margin,
    Math.floor(ox + Math.min(sax, sbx) - sRadius - 2)
  );
  const maxX = Math.min(
    ox + cellSizePx - margin,
    Math.ceil(ox + Math.max(sax, sbx) + sRadius + 2)
  );
  const minY = Math.max(
    oy + margin,
    Math.floor(oy + Math.min(say, sby) - sRadius - 2)
  );
  const maxY = Math.min(
    oy + cellSizePx - margin,
    Math.ceil(oy + Math.max(say, sby) + sRadius + 2)
  );

  for (let py = minY; py <= maxY; py += 1) {
    const ly = py - oy;
    const v = py / size;
    for (let px = minX; px <= maxX; px += 1) {
      const lx = px - ox;
      const d = distToSegment(lx, ly, sax, say, sbx, sby);
      if (d > sRadius + 1.8) continue;
      const u = px / size;
      const wear = samplePeriodicFbm(u * 6, v * 6, 16, 2, wearSeed);
      const stroke =
        1 - smoothstep(Math.max(0.15, sRadius * 0.42), sRadius + 1.25, d);
      const erodedAlpha =
        stroke * alpha * smoothstep(0.2, 0.72, wear + 0.15);
      if (erodedAlpha <= 0.01) continue;
      const p = (py * size + px) * 4;
      const prevA = buf[p + 3] / 255;
      const outA = clamp(prevA + erodedAlpha * (1 - prevA), 0, 1);
      if (outA > 0) {
        const blend = erodedAlpha / outA;
        buf[p] = clamp(Math.round(lerp(buf[p], colorRgb[0], blend)), 0, 255);
        buf[p + 1] = clamp(
          Math.round(lerp(buf[p + 1], colorRgb[1], blend)),
          0,
          255
        );
        buf[p + 2] = clamp(
          Math.round(lerp(buf[p + 2], colorRgb[2], blend)),
          0,
          255
        );
        buf[p + 3] = Math.round(outA * 255);
      }
    }
  }
}

function paintStencilText(
  buf,
  size,
  ox,
  oy,
  cellSizePx,
  startX,
  startY,
  text,
  cellPx,
  colorRgb,
  alpha
) {
  const s = size / 512;
  const pad = Math.max(1, Math.round(4 * s));
  const sCellPx = cellPx * s;
  const sStartY = startY * s;
  let cursorX = startX * s;
  for (let chIdx = 0; chIdx < text.length; chIdx += 1) {
    const glyph = STENCIL_GLYPHS[text[chIdx]];
    if (!glyph) {
      cursorX += sCellPx * 4;
      continue;
    }
    for (let row = 0; row < 7; row += 1) {
      const rowStr = glyph[6 - row];
      for (let col = 0; col < 5; col += 1) {
        if (rowStr[col] !== '1') continue;
        const x0 = Math.max(
          ox + pad,
          Math.floor(ox + cursorX + col * sCellPx)
        );
        const y0 = Math.max(
          oy + pad,
          Math.floor(oy + sStartY + row * sCellPx)
        );
        const x1 = Math.min(ox + cellSizePx - pad, Math.ceil(x0 + sCellPx));
        const y1 = Math.min(oy + cellSizePx - pad, Math.ceil(y0 + sCellPx));
        for (let py = y0; py < y1; py += 1) {
          for (let px = x0; px < x1; px += 1) {
            const wear = samplePeriodicFbm(
              (px / size) * 8,
              (py / size) * 8,
              16,
              2,
              1999
            );
            const a = alpha * smoothstep(0.26, 0.72, wear + 0.12);
            const p = (py * size + px) * 4;
            buf[p] = colorRgb[0];
            buf[p + 1] = colorRgb[1];
            buf[p + 2] = colorRgb[2];
            buf[p + 3] = Math.max(buf[p + 3], Math.round(a * 255));
          }
        }
      }
    }
    cursorX += sCellPx * 6.0;
  }
}

function paintBlotchMask(
  buf,
  size,
  ox,
  oy,
  cellSizePx,
  cx,
  cy,
  rx,
  ry,
  colorRgb,
  alpha,
  seed
) {
  const s = size / 512;
  const pad = Math.max(1, Math.round(4 * s));
  const scx = cx * s;
  const scy = cy * s;
  const srx = Math.max(1, rx * s);
  const sry = Math.max(1, ry * s);
  const minX = Math.max(ox + pad, Math.floor(ox + scx - srx * 1.45));
  const maxX = Math.min(
    ox + cellSizePx - pad,
    Math.ceil(ox + scx + srx * 1.45)
  );
  const minY = Math.max(oy + pad, Math.floor(oy + scy - sry * 1.45));
  const maxY = Math.min(
    oy + cellSizePx - pad,
    Math.ceil(oy + scy + sry * 1.45)
  );

  for (let py = minY; py <= maxY; py += 1) {
    const ly = py - oy;
    for (let px = minX; px <= maxX; px += 1) {
      const lx = px - ox;
      const u = (lx - scx) / srx;
      const v = (ly - scy) / sry;
      const metric = Math.hypot(u, v);
      if (metric > 1.38) continue;
      const n = samplePeriodicFbm(px / size, py / size, 12, 3, seed);
      const d = metric + (n - 0.5) * 0.62;
      if (d > 1.05) continue;
      const body =
        (1 - smoothstep(0.28, 1.02, d)) *
        alpha *
        smoothstep(0.25, 0.72, n + 0.1);
      if (body <= 0.01) continue;
      const p = (py * size + px) * 4;
      const prevA = buf[p + 3] / 255;
      const outA = clamp(prevA + body * (1 - prevA), 0, 1);
      if (outA > 0) {
        const blend = body / outA;
        buf[p] = clamp(Math.round(lerp(buf[p], colorRgb[0], blend)), 0, 255);
        buf[p + 1] = clamp(
          Math.round(lerp(buf[p + 1], colorRgb[1], blend)),
          0,
          255
        );
        buf[p + 2] = clamp(
          Math.round(lerp(buf[p + 2], colorRgb[2], blend)),
          0,
          255
        );
        buf[p + 3] = Math.round(outA * 255);
      }
    }
  }
}

/**
 * Generates a preset-scaled (128/256/512) 3x3 RGBA atlas of 9 distinct restrained
 * abandoned-facility graffiti and markings (zero mip bleeding across cell borders).
 */
function createGraffitiAtlasBuilder(presetSpec) {
  const size = presetSpec.atlasSize;
  const cellPx = Math.floor(size / 3);
  const buf = new Uint8Array(size * size * 4);
  const texOpts = {
    srgb: true,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };

  const cellOrigin = (idx) => {
    const col = idx % 3;
    const rowTop = Math.floor(idx / 3);
    const rowBot = 2 - rowTop;
    return { ox: col * cellPx, oy: rowBot * cellPx };
  };

  const drawCell = (idx) => {
    const { ox, oy } = cellOrigin(idx);
    if (idx === 0) {
      const ochre = [132, 108, 78];
      const darkRust = [92, 54, 48];
      paintStencilText(buf, size, ox, oy, cellPx, 24, 72, 'S-04', 4.8, ochre, 0.68);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 18, 56, 150, 56, 1.5, ochre, 0.45);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 18, 122, 150, 122, 1.5, ochre, 0.42);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 110, 44, 144, 134, 1.9, darkRust, 0.44);
    } else if (idx === 1) {
      const slateInk = [142, 154, 170];
      const soot = [38, 44, 54];
      paintStencilText(buf, size, ox, oy, cellPx, 24, 70, 'B-12', 4.8, slateInk, 0.64);
      paintBlotchMask(buf, size, ox, oy, cellPx, 86, 56, 46, 16, soot, 0.34, 2101);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 22, 54, 146, 56, 1.7, slateInk, 0.46);
    } else if (idx === 2) {
      const ochre = [128, 102, 72];
      const soot = [36, 42, 52];
      paintStencilText(buf, size, ox, oy, cellPx, 16, 74, 'SEC-2', 3.9, ochre, 0.64);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 24, 124, 144, 54, 2.1, soot, 0.56);
    } else if (idx === 3) {
      const chalk = [152, 164, 182];
      const shadowSlate = [36, 44, 58];
      const xs = [26, 36, 46, 56, 78, 88, 98, 108, 130, 140];
      for (let i = 0; i < xs.length; i += 1) {
        const j = ((i * 5) % 5) - 2;
        paintAlphaStroke(buf, size, ox, oy, cellPx, xs[i], 88 + j, xs[i] + 2, 124 - j, 1.4, chalk, 0.62);
      }
      paintAlphaStroke(buf, size, ox, oy, cellPx, 20, 96, 62, 118, 1.8, chalk, 0.66);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 72, 95, 114, 118, 1.8, chalk, 0.64);
      for (let i = 0; i < 4; i += 1) {
        const x = 44 + i * 11;
        paintAlphaStroke(buf, size, ox, oy, cellPx, x, 46, x + 3, 74, 1.3, chalk, 0.54);
      }
      paintAlphaStroke(buf, size, ox, oy, cellPx, 108, 42, 148, 78, 1.3, shadowSlate, 0.45);
    } else if (idx === 4) {
      const driedRust = [118, 58, 54];
      const soot = [38, 44, 54];
      paintAlphaStroke(buf, size, ox, oy, cellPx, 28, 86, 132, 88, 3.0, driedRust, 0.68);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 102, 58, 134, 88, 2.8, driedRust, 0.68);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 102, 118, 134, 88, 2.8, driedRust, 0.68);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 52, 52, 98, 124, 2.4, soot, 0.62);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 100, 50, 54, 124, 2.4, soot, 0.62);
    } else if (idx === 5) {
      const ash = [126, 136, 150];
      const soot = [34, 42, 54];
      paintBlotchMask(buf, size, ox, oy, cellPx, 85, 85, 48, 42, soot, 0.46, 2111);
      const steps = 14;
      for (let i = 0; i < steps; i += 1) {
        const a0 = (i / steps) * Math.PI * 2;
        const a1 = ((i + 1) / steps) * Math.PI * 2;
        paintAlphaStroke(
          buf,
          size,
          ox,
          oy,
          cellPx,
          85 + Math.cos(a0) * 38,
          85 + Math.sin(a0) * 38,
          85 + Math.cos(a1) * 38,
          85 + Math.sin(a1) * 38,
          1.8,
          ash,
          0.54
        );
      }
      paintAlphaStroke(buf, size, ox, oy, cellPx, 60, 60, 110, 110, 2.0, ash, 0.56);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 110, 60, 60, 110, 2.0, ash, 0.56);
    } else if (idx === 6) {
      const ochre = [124, 96, 66];
      const rust = [104, 54, 44];
      paintStencilText(buf, size, ox, oy, cellPx, 40, 102, 'W-7', 4.4, ochre, 0.62);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 52, 82, 85, 58, 2.2, rust, 0.58);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 118, 82, 85, 58, 2.2, rust, 0.58);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 58, 62, 85, 40, 2.0, rust, 0.52);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 112, 62, 85, 40, 2.0, rust, 0.52);
    } else if (idx === 7) {
      const ochre = [122, 98, 66];
      const soot = [38, 44, 54];
      for (let i = 0; i < 4; i += 1) {
        const bx = 26 + i * 28;
        paintAlphaStroke(
          buf,
          size,
          ox,
          oy,
          cellPx,
          bx,
          50,
          bx + 26,
          116,
          4.2,
          i % 2 === 0 ? ochre : soot,
          0.54,
          2300 + i
        );
      }
    } else if (idx === 8) {
      const soot = [34, 40, 50];
      const chalk = [142, 152, 168];
      paintBlotchMask(buf, size, ox, oy, cellPx, 78, 84, 46, 36, soot, 0.44, 2411);
      paintStencilText(buf, size, ox, oy, cellPx, 48, 86, 'NO', 4.6, chalk, 0.55);
      paintAlphaStroke(buf, size, ox, oy, cellPx, 36, 46, 134, 62, 1.8, chalk, 0.48);
    }
  };

  return {
    stages: [
      {
        rows: 9,
        maxRowsPerSlice: 3,
        stepRows: 1,
        run(startIdx, endIdx) {
          for (let i = startIdx; i < endIdx; i += 1) {
            drawCell(i);
          }
        },
      },
      {
        rows: size,
        maxRowsPerSlice: 128,
        stepRows: 16,
        run(startY, endY) {
          for (let py = startY; py < endY; py += 1) {
            const v = py / size;
            for (let px = 0; px < size; px += 1) {
              const p = (py * size + px) * 4;
              const a = buf[p + 3];
              if (a === 0) continue;
              const u = px / size;
              const chipNoise = samplePeriodicFbm(u * 14, v * 14, 16, 2, 2687);
              const poreFlake = hash2i(px, py, 2719);
              if (chipNoise < 0.34 || poreFlake > 0.92) {
                const keep =
                  clamp((chipNoise - 0.16) * 2.2, 0.08, 0.85) *
                  (poreFlake > 0.92 ? 0.25 : 1);
                buf[p + 3] = Math.round(a * keep);
              }
            }
          }
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(buf, size, size, texOpts),
        disposed: false,
      };
    },
  };
}

/**
 * Generates a preset-scaled 4x4 (16-variant) RGBA wall detail atlas paired with
 * matching bump and roughness atlases.
 */
function createWallDetailAtlasBuilder(presetSpec) {
  const size = presetSpec.atlasSize;
  const dataSize = presetSpec.atlasDataSize;
  const cellPx = Math.floor(size / 4);
  const s = size / 512;
  const pad = Math.max(1, Math.round(5 * s));

  const colorBuf = new Uint8Array(size * size * 4);
  const heightBuf = new Float32Array(size * size);
  const roughBuf = new Float32Array(size * size);
  heightBuf.fill(0.5);
  roughBuf.fill(0.94);

  const cellOrigin = (idx) => {
    const col = idx % 4;
    const rowTop = Math.floor(idx / 4);
    const rowBot = 3 - rowTop;
    return { ox: col * cellPx, oy: rowBot * cellPx };
  };

  const blendPixel = (px, py, rgb, alpha, heightDelta, roughTarget) => {
    if (alpha <= 0.01) return;
    const idx = py * size + px;
    const p = idx * 4;
    const prevA = colorBuf[p + 3] / 255;
    const outA = clamp(prevA + alpha * (1 - prevA), 0, 1);
    if (outA > 0) {
      const w = alpha / outA;
      colorBuf[p] = clamp(Math.round(lerp(colorBuf[p], rgb[0], w)), 0, 255);
      colorBuf[p + 1] = clamp(
        Math.round(lerp(colorBuf[p + 1], rgb[1], w)),
        0,
        255
      );
      colorBuf[p + 2] = clamp(
        Math.round(lerp(colorBuf[p + 2], rgb[2], w)),
        0,
        255
      );
      colorBuf[p + 3] = Math.round(outA * 255);
    }
    heightBuf[idx] = clamp(heightBuf[idx] + heightDelta * alpha, 0, 1);
    roughBuf[idx] = clamp(
      lerp(roughBuf[idx], roughTarget, clamp(alpha * 1.15, 0, 1)),
      0.74,
      0.99
    );
  };

  const stoneRgb = [0, 0, 0];

  const paintStroke = (
    ox,
    oy,
    ax,
    ay,
    bx,
    by,
    radius,
    rgb,
    alpha,
    heightDelta,
    roughTarget,
    seedBase
  ) => {
    const sax = ax * s;
    const say = ay * s;
    const sbx = bx * s;
    const sby = by * s;
    const sRadius = s === 1 ? radius : Math.max(0.65, radius * s);
    const minX = Math.max(
      ox + pad,
      Math.floor(ox + Math.min(sax, sbx) - sRadius - 2)
    );
    const maxX = Math.min(
      ox + cellPx - pad,
      Math.ceil(ox + Math.max(sax, sbx) + sRadius + 2)
    );
    const minY = Math.max(
      oy + pad,
      Math.floor(oy + Math.min(say, sby) - sRadius - 2)
    );
    const maxY = Math.min(
      oy + cellPx - pad,
      Math.ceil(oy + Math.max(say, sby) + sRadius + 2)
    );

    for (let py = minY; py <= maxY; py += 1) {
      const ly = py - oy;
      for (let px = minX; px <= maxX; px += 1) {
        const lx = px - ox;
        const d = distToSegment(lx, ly, sax, say, sbx, sby);
        if (d > sRadius + 1.5) continue;
        const wear = samplePeriodicFbm(
          (px / size) * 7,
          (py / size) * 7,
          16,
          2,
          seedBase
        );
        const stroke =
          1 - smoothstep(Math.max(0.12, sRadius * 0.38), sRadius + 1.1, d);
        const eroded = stroke * alpha * smoothstep(0.18, 0.72, wear + 0.16);
        blendPixel(px, py, rgb, eroded, heightDelta, roughTarget);
      }
    }
  };

  const paintPatch = (
    ox,
    oy,
    cx,
    cy,
    rx,
    ry,
    rgb,
    alpha,
    heightDelta,
    roughTarget,
    seed,
    options = {}
  ) => {
    const scx = cx * s;
    const scy = cy * s;
    const srx = Math.max(0.8, rx * s);
    const sry = Math.max(0.8, ry * s);
    const minX = Math.max(ox + pad, Math.floor(ox + scx - srx * 1.4));
    const maxX = Math.min(
      ox + cellPx - pad,
      Math.ceil(ox + scx + srx * 1.4)
    );
    const minY = Math.max(oy + pad, Math.floor(oy + scy - sry * 1.4));
    const maxY = Math.min(
      oy + cellPx - pad,
      Math.ceil(oy + scy + sry * 1.4)
    );
    const rimRgb = options.rimRgb || null;
    const peelHoles = Boolean(options.peelHoles);

    for (let py = minY; py <= maxY; py += 1) {
      const ly = py - oy;
      for (let px = minX; px <= maxX; px += 1) {
        const lx = px - ox;
        const u = (lx - scx) / srx;
        const v = (ly - scy) / sry;
        const metric = options.rect
          ? Math.max(Math.abs(u), Math.abs(v))
          : Math.hypot(u, v);
        if (metric > 1.35) continue;
        const n = samplePeriodicFbm(px / size, py / size, 12, 3, seed);
        const fine = samplePeriodicNoise(px / size, py / size, 48, 48, seed + 53);
        const d = metric + (n - 0.5) * (options.rect ? 0.34 : 0.56);
        if (d > 1.04) continue;

        let body = (1 - smoothstep(0.42, 1.0, d)) * alpha;
        if (peelHoles) {
          const holeMask = smoothstep(
            0.32,
            0.52,
            samplePeriodicFbm(
              (px / size) * 4,
              (py / size) * 4,
              16,
              2,
              seed + 19
            )
          );
          body *= holeMask;
        }
        const fineMod = 0.86 + fine * 0.28;
        stoneRgb[0] = clamp(Math.round(rgb[0] * fineMod), 0, 255);
        stoneRgb[1] = clamp(Math.round(rgb[1] * fineMod), 0, 255);
        stoneRgb[2] = clamp(Math.round(rgb[2] * fineMod), 0, 255);
        blendPixel(px, py, stoneRgb, body, heightDelta, roughTarget);

        if (rimRgb && d > 0.72 && d < 0.98) {
          const rimA =
            Math.sin(((d - 0.72) / 0.26) * Math.PI) * alpha * 0.18;
          blendPixel(px, py, rimRgb, rimA, Math.abs(heightDelta) * 0.65, 0.96);
        }
      }
    }
  };

  const paintStenciledCode = (
    ox,
    oy,
    startX,
    startY,
    text,
    scalePx,
    rgb,
    alpha,
    seed
  ) => {
    const sScalePx = scalePx * s;
    const sStartY = startY * s;
    let cursorX = startX * s;
    for (let i = 0; i < text.length; i += 1) {
      const glyph = STENCIL_GLYPHS[text[i]];
      if (!glyph) {
        cursorX += sScalePx * 4;
        continue;
      }
      for (let row = 0; row < 7; row += 1) {
        const rowStr = glyph[6 - row];
        for (let col = 0; col < 5; col += 1) {
          if (rowStr[col] !== '1') continue;
          const x0 = Math.max(
            ox + pad,
            Math.floor(ox + cursorX + col * sScalePx)
          );
          const y0 = Math.max(
            oy + pad,
            Math.floor(oy + sStartY + row * sScalePx)
          );
          const x1 = Math.min(ox + cellPx - pad, Math.ceil(x0 + sScalePx));
          const y1 = Math.min(ox + cellPx - pad, Math.ceil(y0 + sScalePx));
          for (let py = y0; py < y1; py += 1) {
            for (let px = x0; px < x1; px += 1) {
              const wear = samplePeriodicFbm(
                (px / size) * 9,
                (py / size) * 9,
                16,
                2,
                seed
              );
              const a = alpha * smoothstep(0.28, 0.74, wear + 0.08);
              blendPixel(px, py, rgb, a, 0.06, 0.87);
            }
          }
        }
      }
      cursorX += sScalePx * 6;
    }
  };

  const rng = createRng('lumen-vault-wall-details-v4');
  const darkCrack = [20, 26, 36];
  const paleLime = [92, 104, 120];
  const spallInterior = [34, 42, 56];
  const mortarLight = [84, 96, 112];
  const ochrePaint = [98, 78, 50];
  const dadoSlatePaint = [56, 76, 88];
  const oxideRust = [88, 48, 36];
  const carbonSoot = [22, 26, 34];

  const drawCrack = (idx, segs, halfW, alpha, seedBase) => {
    const { ox, oy } = cellOrigin(idx);
    for (let i = 0; i < segs.length; i += 1) {
      const [ax, ay, bx, by] = segs[i];
      paintStroke(
        ox,
        oy,
        ax + 1.1,
        ay + 1.0,
        bx + 1.1,
        by + 1.0,
        halfW * 0.9,
        paleLime,
        alpha * 0.14,
        0.08,
        0.96,
        seedBase + i
      );
      paintStroke(
        ox,
        oy,
        ax,
        ay,
        bx,
        by,
        halfW,
        darkCrack,
        alpha,
        -0.34,
        0.98,
        seedBase + i * 3
      );
    }
  };

  const drawCell = (idx) => {
    const { ox, oy } = cellOrigin(idx);
    if (idx === 0) {
      drawCrack(
        0,
        [
          ...generateCrackChain(rng, 24, 34, 0.45, 7, 12, 0.48),
          ...generateCrackChain(rng, 58, 66, -0.4, 5, 10, 0.35),
        ],
        1.15,
        0.82,
        4100
      );
    } else if (idx === 1) {
      drawCrack(
        1,
        [
          ...generateCrackChain(rng, 60, 14, 1.54, 8, 13, 0.42),
          ...generateCrackChain(rng, 64, 58, 1.08, 4, 10, 0.2),
        ],
        1.4,
        0.85,
        4200
      );
    } else if (idx === 2) {
      paintPatch(ox, oy, 64, 66, 30, 22, spallInterior, 0.8, -0.26, 0.98, 4301, {
        rimRgb: paleLime,
      });
      for (let i = 0; i < 11; i += 1) {
        const gx = 46 + rng() * 36;
        const gy = 52 + rng() * 26;
        const tone = i % 2 === 0 ? [78, 88, 102] : [26, 32, 42];
        paintPatch(
          ox,
          oy,
          gx,
          gy,
          3.2 + rng() * 3.0,
          2.5 + rng() * 2.5,
          tone,
          0.68,
          0.14,
          0.96,
          4310 + i
        );
      }
    } else if (idx === 3) {
      paintPatch(ox, oy, 64, 64, 38, 28, mortarLight, 0.6, 0.14, 0.87, 4401, {
        rect: true,
        rimRgb: darkCrack,
      });
      paintStroke(ox, oy, 30, 52, 92, 58, 2.4, [96, 106, 120], 0.24, 0.05, 0.86, 4420);
      paintStroke(ox, oy, 34, 72, 96, 76, 2.2, [74, 84, 98], 0.28, -0.04, 0.88, 4425);
    } else if (idx === 4) {
      paintPatch(ox, oy, 64, 64, 36, 24, ochrePaint, 0.68, 0.11, 0.87, 4501, {
        rect: true,
        peelHoles: true,
        rimRgb: paleLime,
      });
    } else if (idx === 5) {
      paintPatch(ox, oy, 64, 64, 40, 20, dadoSlatePaint, 0.72, 0.1, 0.88, 4601, {
        rect: true,
        peelHoles: true,
        rimRgb: paleLime,
      });
      paintStroke(ox, oy, 26, 62, 102, 68, 1.4, paleLime, 0.22, -0.08, 0.96, 4620);
    } else if (idx === 6) {
      const scrapes = [
        [18, 44, 104, 64, 1.35, 0.68],
        [26, 56, 110, 82, 1.05, 0.6],
        [18, 70, 96, 92, 1.3, 0.64],
        [42, 34, 102, 52, 0.85, 0.5],
      ];
      for (let i = 0; i < scrapes.length; i += 1) {
        const [ax, ay, bx, by, r, a] = scrapes[i];
        paintStroke(ox, oy, ax, ay, bx, by, r, darkCrack, a, -0.16, 0.96, 4700 + i);
        paintStroke(
          ox,
          oy,
          ax,
          ay + 1.4,
          bx,
          by + 1.4,
          r * 0.75,
          paleLime,
          a * 0.18,
          0.05,
          0.97,
          4720 + i
        );
      }
    } else if (idx === 7) {
      paintPatch(ox, oy, 64, 64, 24, 18, spallInterior, 0.34, 0.04, 0.95, 4801);
      const bolts = [
        [48, 74, false],
        [80, 74, true],
        [64, 50, false],
      ];
      for (let i = 0; i < bolts.length; i += 1) {
        const [bx, by, rusty] = bolts[i];
        paintPatch(ox, oy, bx, by, 7, 7, paleLime, 0.24, 0.08, 0.95, 4810 + i);
        if (rusty) {
          paintPatch(ox, oy, bx, by - 9, 6, 11, oxideRust, 0.5, 0.02, 0.93, 4820 + i);
        }
        paintPatch(ox, oy, bx, by, 3.6, 3.6, darkCrack, 0.9, -0.34, 0.98, 4830 + i);
      }
    } else if (idx === 8) {
      paintPatch(ox, oy, 64, 98, 9, 6, darkCrack, 0.86, -0.22, 0.97, 4901);
      paintPatch(ox, oy, 64, 90, 12, 8, oxideRust, 0.62, 0.03, 0.92, 4907);
      paintStroke(ox, oy, 62, 94, 60, 32, 2.2, oxideRust, 0.56, 0.01, 0.92, 4915);
      paintStroke(ox, oy, 68, 92, 71, 44, 1.4, oxideRust, 0.46, 0.01, 0.93, 4921);
    } else if (idx === 9) {
      paintPatch(ox, oy, 64, 64, 36, 18, paleLime, 0.36, 0.06, 0.98, 5001);
      drawCrack(
        9,
        generateCrackChain(rng, 22, 64, 0.02, 7, 13, 0.25),
        1.1,
        0.68,
        5020
      );
    } else if (idx === 10) {
      for (let i = 0; i < 4; i += 1) {
        const bx = 22 + i * 21;
        paintStroke(
          ox,
          oy,
          bx,
          40,
          bx + 20,
          88,
          3.4,
          i % 2 === 0 ? ochrePaint : carbonSoot,
          0.58,
          0.08,
          0.88,
          5100 + i
        );
      }
    } else if (idx === 11) {
      paintPatch(ox, oy, 64, 64, 34, 18, [40, 48, 62], 0.28, -0.02, 0.94, 5201);
      paintStenciledCode(ox, oy, 28, 50, 'A-4', 3.8, paleLime, 0.54, 5211);
    } else if (idx === 12) {
      paintPatch(ox, oy, 64, 64, 28, 22, spallInterior, 0.5, -0.14, 0.98, 5301);
      for (let i = 0; i < 9; i += 1) {
        const vx = 42 + rng() * 44;
        const vy = 46 + rng() * 36;
        paintPatch(
          ox,
          oy,
          vx,
          vy,
          3 + rng() * 4.5,
          2.5 + rng() * 3.5,
          darkCrack,
          0.8,
          -0.28,
          0.98,
          5310 + i
        );
      }
    } else if (idx === 13) {
      const segs = [
        ...generateCrackChain(rng, 30, 42, 0.32, 6, 12, 0.6),
        ...generateCrackChain(rng, 52, 86, -0.75, 5, 11, 0.55),
        ...generateCrackChain(rng, 78, 52, 2.1, 4, 11, 0.45),
      ];
      drawCrack(13, segs, 0.95, 0.72, 5400);
    } else if (idx === 14) {
      paintPatch(ox, oy, 64, 72, 24, 30, carbonSoot, 0.6, 0.02, 0.98, 5501);
      paintPatch(ox, oy, 64, 50, 7, 7, darkCrack, 0.86, -0.26, 0.98, 5511);
    } else if (idx === 15) {
      paintStroke(ox, oy, 56, 114, 58, 30, 2.6, paleLime, 0.3, 0.04, 0.96, 5601);
      paintStroke(ox, oy, 68, 114, 66, 46, 2.0, [74, 68, 62], 0.42, 0.01, 0.91, 5611);
      paintStroke(ox, oy, 48, 112, 49, 64, 1.5, paleLime, 0.24, 0.03, 0.96, 5621);
    }
  };

  const bumpBytes = new Uint8Array(dataSize * dataSize * 4);
  const roughBytes = new Uint8Array(dataSize * dataSize * 4);
  const texOpts = {
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };

  return {
    stages: [
      {
        rows: 16,
        maxRowsPerSlice: 4,
        stepRows: 1,
        run(startIdx, endIdx) {
          for (let i = startIdx; i < endIdx; i += 1) {
            drawCell(i);
          }
        },
      },
      {
        rows: dataSize,
        maxRowsPerSlice: 128,
        stepRows: 16,
        run(startY, endY) {
          const ratio = Math.max(1, Math.floor(size / dataSize));
          for (let y = startY; y < endY; y += 1) {
            const sy = y * ratio;
            for (let x = 0; x < dataSize; x += 1) {
              const sx = x * ratio;
              const i00 = sy * size + sx;
              const i10 = i00 + (ratio > 1 ? 1 : 0);
              const i01 = i00 + (ratio > 1 ? size : 0);
              const i11 = i01 + (ratio > 1 ? 1 : 0);
              const hAvg = clamp(
                Math.round(
                  ((heightBuf[i00] +
                    heightBuf[i10] +
                    heightBuf[i01] +
                    heightBuf[i11]) *
                    0.25) *
                    255
                ),
                0,
                255
              );
              const rAvg = clamp(
                Math.round(
                  ((roughBuf[i00] +
                    roughBuf[i10] +
                    roughBuf[i01] +
                    roughBuf[i11]) *
                    0.25) *
                    255
                ),
                0,
                255
              );
              const p = (y * dataSize + x) * 4;
              bumpBytes[p] = hAvg;
              bumpBytes[p + 1] = hAvg;
              bumpBytes[p + 2] = hAvg;
              bumpBytes[p + 3] = 255;
              roughBytes[p] = rAvg;
              roughBytes[p + 1] = rAvg;
              roughBytes[p + 2] = rAvg;
              roughBytes[p + 3] = 255;
            }
          }
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(colorBuf, size, size, {
          ...texOpts,
          srgb: true,
        }),
        bumpMap: createDataTexture(bumpBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        roughnessMap: createDataTexture(roughBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        disposed: false,
      };
    },
  };
}

/**
 * Generates a preset-scaled 4x4 (16-variant) RGBA floor detail atlas paired
 * with matching bump and roughness atlases.
 */
function createFloorDetailAtlasBuilder(presetSpec) {
  const size = presetSpec.atlasSize;
  const dataSize = presetSpec.atlasDataSize;
  const cellPx = Math.floor(size / 4);
  const s = size / 512;
  const pad = Math.max(1, Math.round(5 * s));

  const colorBuf = new Uint8Array(size * size * 4);
  const heightBuf = new Float32Array(size * size);
  const roughBuf = new Float32Array(size * size);
  heightBuf.fill(0.5);
  roughBuf.fill(0.94);

  const cellOrigin = (idx) => {
    const col = idx % 4;
    const rowTop = Math.floor(idx / 4);
    const rowBot = 3 - rowTop;
    return { ox: col * cellPx, oy: rowBot * cellPx };
  };

  const blendPixel = (px, py, rgb, alpha, heightDelta, roughTarget) => {
    if (alpha <= 0.01) return;
    const idx = py * size + px;
    const p = idx * 4;
    const prevA = colorBuf[p + 3] / 255;
    const outA = clamp(prevA + alpha * (1 - prevA), 0, 1);
    if (outA > 0) {
      const w = alpha / outA;
      colorBuf[p] = clamp(Math.round(lerp(colorBuf[p], rgb[0], w)), 0, 255);
      colorBuf[p + 1] = clamp(
        Math.round(lerp(colorBuf[p + 1], rgb[1], w)),
        0,
        255
      );
      colorBuf[p + 2] = clamp(
        Math.round(lerp(colorBuf[p + 2], rgb[2], w)),
        0,
        255
      );
      colorBuf[p + 3] = Math.round(outA * 255);
    }
    heightBuf[idx] = clamp(heightBuf[idx] + heightDelta * alpha, 0, 1);
    roughBuf[idx] = clamp(
      lerp(roughBuf[idx], roughTarget, clamp(alpha * 1.15, 0, 1)),
      0.76,
      0.99
    );
  };

  const stoneRgb = [0, 0, 0];

  const paintStroke = (
    ox,
    oy,
    ax,
    ay,
    bx,
    by,
    radius,
    rgb,
    alpha,
    heightDelta,
    roughTarget,
    seedBase
  ) => {
    const sax = ax * s;
    const say = ay * s;
    const sbx = bx * s;
    const sby = by * s;
    const sRadius = s === 1 ? radius : Math.max(0.65, radius * s);
    const minX = Math.max(
      ox + pad,
      Math.floor(ox + Math.min(sax, sbx) - sRadius - 2)
    );
    const maxX = Math.min(
      ox + cellPx - pad,
      Math.ceil(ox + Math.max(sax, sbx) + sRadius + 2)
    );
    const minY = Math.max(
      oy + pad,
      Math.floor(oy + Math.min(say, sby) - sRadius - 2)
    );
    const maxY = Math.min(
      oy + cellPx - pad,
      Math.ceil(oy + Math.max(say, sby) + sRadius + 2)
    );

    for (let py = minY; py <= maxY; py += 1) {
      const ly = py - oy;
      for (let px = minX; px <= maxX; px += 1) {
        const lx = px - ox;
        const d = distToSegment(lx, ly, sax, say, sbx, sby);
        if (d > sRadius + 1.5) continue;
        const wear = samplePeriodicFbm(
          (px / size) * 7,
          (py / size) * 7,
          16,
          2,
          seedBase
        );
        const stroke =
          1 - smoothstep(Math.max(0.12, sRadius * 0.38), sRadius + 1.1, d);
        const eroded = stroke * alpha * smoothstep(0.18, 0.72, wear + 0.16);
        blendPixel(px, py, rgb, eroded, heightDelta, roughTarget);
      }
    }
  };

  const paintPatch = (
    ox,
    oy,
    cx,
    cy,
    rx,
    ry,
    rgb,
    alpha,
    heightDelta,
    roughTarget,
    seed,
    options = {}
  ) => {
    const scx = cx * s;
    const scy = cy * s;
    const srx = Math.max(0.8, rx * s);
    const sry = Math.max(0.8, ry * s);
    const minX = Math.max(ox + pad, Math.floor(ox + scx - srx * 1.4));
    const maxX = Math.min(
      ox + cellPx - pad,
      Math.ceil(ox + scx + srx * 1.4)
    );
    const minY = Math.max(oy + pad, Math.floor(oy + scy - sry * 1.4));
    const maxY = Math.min(
      oy + cellPx - pad,
      Math.ceil(oy + scy + sry * 1.4)
    );
    const rimRgb = options.rimRgb || null;
    const peelHoles = Boolean(options.peelHoles);
    const ringOnly = Boolean(options.ringOnly);

    for (let py = minY; py <= maxY; py += 1) {
      const ly = py - oy;
      for (let px = minX; px <= maxX; px += 1) {
        const lx = px - ox;
        const u = (lx - scx) / srx;
        const v = (ly - scy) / sry;
        const metric = options.rect
          ? Math.max(Math.abs(u), Math.abs(v))
          : Math.hypot(u, v);
        if (metric > 1.35) continue;
        const n = samplePeriodicFbm(px / size, py / size, 12, 3, seed);
        const fine = samplePeriodicNoise(px / size, py / size, 48, 48, seed + 53);
        const d = metric + (n - 0.5) * (options.rect ? 0.34 : 0.54);
        if (d > 1.04) continue;

        let body = ringOnly
          ? smoothstep(0.56, 0.78, d) *
            (1 - smoothstep(0.84, 1.02, d)) *
            alpha
          : (1 - smoothstep(0.42, 1.0, d)) * alpha;
        if (peelHoles) {
          const holeMask = smoothstep(
            0.34,
            0.54,
            samplePeriodicFbm(
              (px / size) * 4,
              (py / size) * 4,
              16,
              2,
              seed + 19
            )
          );
          body *= holeMask;
        }
        const fineMod = 0.86 + fine * 0.28;
        stoneRgb[0] = clamp(Math.round(rgb[0] * fineMod), 0, 255);
        stoneRgb[1] = clamp(Math.round(rgb[1] * fineMod), 0, 255);
        stoneRgb[2] = clamp(Math.round(rgb[2] * fineMod), 0, 255);
        blendPixel(px, py, stoneRgb, body, heightDelta, roughTarget);

        if (rimRgb && d > 0.72 && d < 0.98) {
          const rimA =
            Math.sin(((d - 0.72) / 0.26) * Math.PI) * alpha * 0.18;
          blendPixel(px, py, rimRgb, rimA, Math.abs(heightDelta) * 0.65, 0.96);
        }
      }
    }
  };

  const paintStenciledCode = (
    ox,
    oy,
    startX,
    startY,
    text,
    scalePx,
    rgb,
    alpha,
    seed
  ) => {
    const sScalePx = scalePx * s;
    const sStartY = startY * s;
    let cursorX = startX * s;
    for (let i = 0; i < text.length; i += 1) {
      const glyph = STENCIL_GLYPHS[text[i]];
      if (!glyph) {
        cursorX += sScalePx * 4;
        continue;
      }
      for (let row = 0; row < 7; row += 1) {
        const rowStr = glyph[6 - row];
        for (let col = 0; col < 5; col += 1) {
          if (rowStr[col] !== '1') continue;
          const x0 = Math.max(
            ox + pad,
            Math.floor(ox + cursorX + col * sScalePx)
          );
          const y0 = Math.max(
            oy + pad,
            Math.floor(oy + sStartY + row * sScalePx)
          );
          const x1 = Math.min(ox + cellPx - pad, Math.ceil(x0 + sScalePx));
          const y1 = Math.min(ox + cellPx - pad, Math.ceil(y0 + sScalePx));
          for (let py = y0; py < y1; py += 1) {
            for (let px = x0; px < x1; px += 1) {
              const wear = samplePeriodicFbm(
                (px / size) * 9,
                (py / size) * 9,
                16,
                2,
                seed
              );
              const a = alpha * smoothstep(0.28, 0.74, wear + 0.08);
              blendPixel(px, py, rgb, a, 0.05, 0.89);
            }
          }
        }
      }
      cursorX += sScalePx * 6;
    }
  };

  const rng = createRng('lumen-vault-floor-details-v5');
  const darkCrack = [18, 24, 34];
  const paleMineral = [82, 94, 112];
  const spallInterior = [32, 40, 54];
  const mortarPatch = [76, 88, 104];
  const skimPatch = [68, 78, 94];
  const scuffDark = [24, 30, 40];
  const oilAmberDark = [48, 42, 34];
  const oilCore = [30, 30, 35];
  const oxideRust = [84, 46, 36];
  const safetyOchre = [98, 76, 46];
  const epoxySlate = [52, 74, 86];
  const edgeDirt = [30, 34, 42];

  const drawCrack = (idx, segs, halfW, alpha, seedBase) => {
    const { ox, oy } = cellOrigin(idx);
    for (let i = 0; i < segs.length; i += 1) {
      const [ax, ay, bx, by] = segs[i];
      paintStroke(
        ox,
        oy,
        ax + 1.1,
        ay + 1.0,
        bx + 1.1,
        by + 1.0,
        halfW * 0.9,
        paleMineral,
        alpha * 0.14,
        0.08,
        0.96,
        seedBase + i
      );
      paintStroke(
        ox,
        oy,
        ax,
        ay,
        bx,
        by,
        halfW,
        darkCrack,
        alpha,
        -0.35,
        0.98,
        seedBase + i * 3
      );
    }
  };

  const drawCell = (idx) => {
    const { ox, oy } = cellOrigin(idx);
    if (idx === 0) {
      drawCrack(
        0,
        [
          ...generateCrackChain(rng, 20, 42, 0.38, 7, 13, 0.48),
          ...generateCrackChain(rng, 58, 74, -0.45, 5, 11, 0.36),
        ],
        1.1,
        0.8,
        6100
      );
    } else if (idx === 1) {
      const mainSegs = [
        ...generateCrackChain(rng, 16, 58, 0.14, 8, 13, 0.44),
        ...generateCrackChain(rng, 60, 62, -0.62, 4, 10, 0.25),
      ];
      drawCrack(1, mainSegs, 1.65, 0.86, 6200);
      paintPatch(ox, oy, 54, 62, 9, 6, spallInterior, 0.72, -0.24, 0.98, 6231, {
        rimRgb: paleMineral,
      });
      paintPatch(ox, oy, 86, 66, 7, 5, spallInterior, 0.68, -0.22, 0.98, 6239);
    } else if (idx === 2) {
      paintPatch(ox, oy, 64, 64, 31, 24, spallInterior, 0.8, -0.28, 0.98, 6301, {
        rimRgb: paleMineral,
      });
      for (let i = 0; i < 12; i += 1) {
        const gx = 44 + rng() * 40;
        const gy = 48 + rng() * 32;
        const tone = i % 2 === 0 ? [74, 84, 98] : [26, 32, 42];
        paintPatch(
          ox,
          oy,
          gx,
          gy,
          3.0 + rng() * 3.0,
          2.5 + rng() * 2.5,
          tone,
          0.72,
          0.15,
          0.96,
          6310 + i
        );
      }
    } else if (idx === 3) {
      paintPatch(ox, oy, 64, 64, 38, 28, mortarPatch, 0.58, 0.14, 0.88, 6401, {
        rect: true,
        rimRgb: darkCrack,
      });
      paintStroke(ox, oy, 30, 52, 94, 57, 2.2, [88, 98, 114], 0.24, 0.05, 0.87, 6420);
      paintStroke(ox, oy, 32, 74, 96, 78, 2.0, [68, 78, 92], 0.28, -0.04, 0.89, 6425);
    } else if (idx === 4) {
      paintPatch(ox, oy, 64, 64, 36, 26, skimPatch, 0.54, 0.09, 0.89, 6501, {
        peelHoles: true,
        rimRgb: paleMineral,
      });
      paintPatch(ox, oy, 56, 60, 18, 14, mortarPatch, 0.3, 0.04, 0.88, 6515);
    } else if (idx === 5) {
      paintPatch(ox, oy, 64, 64, 38, 20, scuffDark, 0.34, -0.03, 0.84, 6601);
      const scuffs = [
        [18, 52, 56, 56, 98, 66],
        [24, 72, 64, 76, 108, 84],
        [34, 42, 72, 46, 102, 54],
        [20, 82, 54, 86, 86, 92],
      ];
      for (let i = 0; i < scuffs.length; i += 1) {
        const [x0, y0, x1, y1, x2, y2] = scuffs[i];
        paintStroke(ox, oy, x0, y0, x1, y1, 2.1, scuffDark, 0.56, -0.04, 0.83, 6610 + i);
        paintStroke(ox, oy, x1, y1, x2, y2, 1.7, scuffDark, 0.48, -0.03, 0.84, 6620 + i);
      }
    } else if (idx === 6) {
      const scrapes = [
        [14, 46, 108, 54, 1.45, 0.72],
        [18, 60, 114, 68, 1.15, 0.64],
        [16, 76, 104, 82, 1.4, 0.68],
        [32, 36, 98, 42, 0.9, 0.52],
      ];
      for (let i = 0; i < scrapes.length; i += 1) {
        const [ax, ay, bx, by, r, a] = scrapes[i];
        paintStroke(ox, oy, ax, ay, bx, by, r, darkCrack, a, -0.22, 0.96, 6700 + i);
        paintStroke(
          ox,
          oy,
          ax,
          ay + 1.5,
          bx,
          by + 1.5,
          r * 0.75,
          paleMineral,
          a * 0.18,
          0.06,
          0.97,
          6720 + i
        );
      }
    } else if (idx === 7) {
      paintPatch(ox, oy, 64, 64, 38, 28, edgeDirt, 0.5, 0.04, 0.97, 6801);
      paintPatch(ox, oy, 52, 58, 22, 15, [42, 48, 58], 0.4, 0.03, 0.96, 6813);
      for (let i = 0; i < 10; i += 1) {
        const gx = 34 + rng() * 58;
        const gy = 40 + rng() * 48;
        paintPatch(
          ox,
          oy,
          gx,
          gy,
          2.2 + rng() * 2.5,
          2.0 + rng() * 2.0,
          paleMineral,
          0.28,
          0.06,
          0.96,
          6825 + i
        );
      }
    } else if (idx === 8) {
      paintPatch(ox, oy, 64, 64, 34, 25, oilAmberDark, 0.52, 0.01, 0.84, 6901);
      paintPatch(ox, oy, 60, 62, 20, 15, oilCore, 0.56, 0.01, 0.81, 6909);
      paintPatch(ox, oy, 74, 70, 14, 10, oilAmberDark, 0.4, 0.01, 0.85, 6917);
    } else if (idx === 9) {
      paintPatch(ox, oy, 64, 64, 30, 28, oxideRust, 0.58, 0.03, 0.93, 7001, {
        ringOnly: true,
        rimRgb: [64, 38, 30],
      });
      paintPatch(ox, oy, 64, 64, 9, 8, darkCrack, 0.82, -0.26, 0.98, 7011);
      paintPatch(ox, oy, 76, 54, 10, 7, oxideRust, 0.42, 0.02, 0.94, 7019);
    } else if (idx === 10) {
      paintPatch(ox, oy, 64, 64, 34, 26, [38, 46, 58], 0.32, -0.01, 0.89, 7101);
      paintPatch(ox, oy, 64, 64, 35, 27, paleMineral, 0.34, 0.04, 0.96, 7111, {
        ringOnly: true,
      });
    } else if (idx === 11) {
      paintPatch(ox, oy, 64, 64, 44, 11, safetyOchre, 0.68, 0.08, 0.88, 7201, {
        rect: true,
        peelHoles: true,
        rimRgb: paleMineral,
      });
      paintStroke(ox, oy, 26, 54, 96, 72, 1.5, scuffDark, 0.48, -0.04, 0.86, 7219);
    } else if (idx === 12) {
      paintPatch(ox, oy, 64, 64, 38, 22, [38, 46, 60], 0.26, -0.01, 0.93, 7301);
      paintStenciledCode(ox, oy, 18, 52, 'B-04', 3.6, paleMineral, 0.52, 7311);
      paintStroke(ox, oy, 20, 44, 106, 44, 1.6, safetyOchre, 0.44, 0.05, 0.88, 7321);
    } else if (idx === 13) {
      paintPatch(ox, oy, 64, 64, 38, 26, epoxySlate, 0.68, 0.1, 0.86, 7401, {
        rect: true,
        peelHoles: true,
        rimRgb: paleMineral,
      });
    } else if (idx === 14) {
      const cx = 64;
      const cy = 64;
      const segs = [];
      for (let a = 0; a < 5; a += 1) {
        const ang = (a / 5) * Math.PI * 2 + (rng() - 0.5) * 0.45;
        segs.push(...generateCrackChain(rng, cx, cy, ang, 4, 11, 0.28));
      }
      drawCrack(14, segs, 1.15, 0.8, 7500);
      paintPatch(ox, oy, cx, cy, 9, 8, darkCrack, 0.84, -0.32, 0.98, 7550, {
        rimRgb: paleMineral,
      });
    } else if (idx === 15) {
      paintPatch(ox, oy, 64, 64, 34, 22, paleMineral, 0.3, 0.04, 0.97, 7601);
      const segs = [
        ...generateCrackChain(rng, 28, 44, 0.3, 6, 11, 0.6),
        ...generateCrackChain(rng, 48, 84, -0.72, 5, 10, 0.55),
        ...generateCrackChain(rng, 78, 50, 2.05, 4, 10, 0.45),
      ];
      drawCrack(15, segs, 0.95, 0.72, 7620);
    }
  };

  const bumpBytes = new Uint8Array(dataSize * dataSize * 4);
  const roughBytes = new Uint8Array(dataSize * dataSize * 4);
  const texOpts = {
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    anisotropy: presetSpec.anisotropyCap,
    generateMipmaps: presetSpec.generateMipmaps,
    qualityPreset: presetSpec.id,
  };

  return {
    stages: [
      {
        rows: 16,
        maxRowsPerSlice: 4,
        stepRows: 1,
        run(startIdx, endIdx) {
          for (let i = startIdx; i < endIdx; i += 1) {
            drawCell(i);
          }
        },
      },
      {
        rows: dataSize,
        maxRowsPerSlice: 128,
        stepRows: 16,
        run(startY, endY) {
          const ratio = Math.max(1, Math.floor(size / dataSize));
          for (let y = startY; y < endY; y += 1) {
            const sy = y * ratio;
            for (let x = 0; x < dataSize; x += 1) {
              const sx = x * ratio;
              const i00 = sy * size + sx;
              const i10 = i00 + (ratio > 1 ? 1 : 0);
              const i01 = i00 + (ratio > 1 ? size : 0);
              const i11 = i01 + (ratio > 1 ? 1 : 0);
              const hMean =
                (heightBuf[i00] +
                  heightBuf[i10] +
                  heightBuf[i01] +
                  heightBuf[i11]) *
                0.25;
              const hMin = Math.min(
                heightBuf[i00],
                heightBuf[i10],
                heightBuf[i01],
                heightBuf[i11]
              );
              const hAvg = clamp(
                Math.round(lerp(hMean, hMin, 0.25) * 255),
                0,
                255
              );
              const rAvg = clamp(
                Math.round(
                  ((roughBuf[i00] +
                    roughBuf[i10] +
                    roughBuf[i01] +
                    roughBuf[i11]) *
                    0.25) *
                    255
                ),
                0,
                255
              );
              const p = (y * dataSize + x) * 4;
              bumpBytes[p] = hAvg;
              bumpBytes[p + 1] = hAvg;
              bumpBytes[p + 2] = hAvg;
              bumpBytes[p + 3] = 255;
              roughBytes[p] = rAvg;
              roughBytes[p + 1] = rAvg;
              roughBytes[p + 2] = rAvg;
              roughBytes[p + 3] = 255;
            }
          }
        },
      },
    ],
    finalize() {
      return {
        map: createDataTexture(colorBuf, size, size, {
          ...texOpts,
          srgb: true,
        }),
        bumpMap: createDataTexture(bumpBytes, dataSize, dataSize, {
          ...texOpts,
          srgb: false,
        }),
        roughnessMap: createDataTexture(roughBytes, dataSize, dataSize, {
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
  if (part === 'graffiti') return createGraffitiAtlasBuilder(presetSpec);
  if (part === 'wallDetail') return createWallDetailAtlasBuilder(presetSpec);
  if (part === 'floorDetail') return createFloorDetailAtlasBuilder(presetSpec);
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
      maxRowsPerSlice: stage.maxRowsPerSlice || 128,
      stepRows: stage.stepRows || 8,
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

function getMazeSurfaceDecalMaterials(
  presetSpec,
  { graffitiAtlas, wallDetail, floorDetail }
) {
  const preset = presetSpec.id;
  const cached = decalMaterialPool.get(preset);
  if (
    cached &&
    !cached.disposed &&
    cached.graffitiMaterial?.map === graffitiAtlas &&
    cached.wallDetailMaterial?.map === wallDetail.map &&
    cached.floorDetailMaterial?.map === floorDetail.map
  ) {
    return cached;
  }
  if (cached) {
    disposeDecalMaterialEntry(cached);
    decalMaterialPool.delete(preset);
  }

  const useDetailMaps = shouldUseSurfaceDetailMaps(preset);
  const useRough = shouldUseRoughnessMaps(preset);
  const useBump = shouldUseBumpMaps(preset);
  const useLambert = !useDetailMaps;

  const graffitiMaterial = markSharedResource(
    createTieredMaterial(
      {
        map: graffitiAtlas,
        vertexColors: true,
        transparent: true,
        alphaTest: 0.02,
        depthWrite: false,
        roughness: 0.95,
        metalness: 0.01,
        envMapIntensity: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      },
      { useLambert }
    )
  );
  graffitiMaterial.userData = {
    ...(graffitiMaterial.userData || {}),
    atlasGridSize: 3,
    qualityPreset: preset,
  };

  const wallDetailMaterial = markSharedResource(
    createTieredMaterial(
      {
        map: wallDetail.map,
        bumpMap: useBump ? wallDetail.bumpMap : null,
        bumpScale: 0.052,
        roughnessMap: useRough ? wallDetail.roughnessMap : null,
        roughness: 1.0,
        metalness: 0.015,
        envMapIntensity: 0.32,
        vertexColors: true,
        transparent: true,
        alphaTest: 0.02,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      { useLambert }
    )
  );
  wallDetailMaterial.userData = {
    ...(wallDetailMaterial.userData || {}),
    atlasGridSize: 4,
    qualityPreset: preset,
  };

  const floorDetailMaterial = markSharedResource(
    createTieredMaterial(
      {
        map: floorDetail.map,
        bumpMap: useBump ? floorDetail.bumpMap : null,
        bumpScale: 0.05,
        roughnessMap: useRough ? floorDetail.roughnessMap : null,
        roughness: 1.0,
        metalness: 0.015,
        envMapIntensity: 0.3,
        vertexColors: true,
        transparent: true,
        alphaTest: 0.02,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      { useLambert }
    )
  );
  floorDetailMaterial.userData = {
    ...(floorDetailMaterial.userData || {}),
    atlasGridSize: 4,
    qualityPreset: preset,
  };

  const bundle = {
    qualityPreset: preset,
    graffitiMaterial,
    wallDetailMaterial,
    floorDetailMaterial,
    disposed: false,
  };
  decalMaterialPool.set(preset, bundle);
  return bundle;
}

function disposeDecalMaterialEntry(entry) {
  if (!entry || entry.disposed) return;
  entry.disposed = true;
  if (entry.graffitiMaterial) {
    disposeMaterialWithTierPeer(entry.graffitiMaterial, { allowShared: true });
  }
  if (entry.wallDetailMaterial) {
    disposeMaterialWithTierPeer(entry.wallDetailMaterial, { allowShared: true });
  }
  if (entry.floorDetailMaterial) {
    disposeMaterialWithTierPeer(entry.floorDetailMaterial, { allowShared: true });
  }
}

/**
 * Returns the cached procedural concrete & decal DataTexture set for the active
 * quality preset without regenerating textures across renders or resizes.
 */
export function getMazeSurfaceTextureSet(options = {}) {
  const presetSpec = getTexturePresetSpec(options?.qualityPreset);
  const preset = presetSpec.id;

  const floor = warmMazeSurfaceTexturePart('floor', { qualityPreset: preset });
  const wall = warmMazeSurfaceTexturePart('wall', { qualityPreset: preset });
  const cap = warmMazeSurfaceTexturePart('cap', { qualityPreset: preset });
  const ceiling = warmMazeSurfaceTexturePart('ceiling', { qualityPreset: preset });
  const graffiti = warmMazeSurfaceTexturePart('graffiti', {
    qualityPreset: preset,
  });
  const wallDetail = warmMazeSurfaceTexturePart('wallDetail', {
    qualityPreset: preset,
  });
  const floorDetail = warmMazeSurfaceTexturePart('floorDetail', {
    qualityPreset: preset,
  });

  const decalMaterials = getMazeSurfaceDecalMaterials(presetSpec, {
    graffitiAtlas: graffiti.map,
    wallDetail,
    floorDetail,
  });

  return {
    qualityPreset: preset,
    spec: presetSpec,
    floor,
    wall,
    cap,
    ceiling,
    graffitiAtlas: graffiti.map,
    graffitiMaterial: decalMaterials.graffitiMaterial,
    wallDetailAtlas: wallDetail.map,
    wallDetailBumpAtlas: wallDetail.bumpMap,
    wallDetailRoughnessAtlas: wallDetail.roughnessMap,
    wallDetailMaterial: decalMaterials.wallDetailMaterial,
    floorDetailAtlas: floorDetail.map,
    floorDetailBumpAtlas: floorDetail.bumpMap,
    floorDetailRoughnessAtlas: floorDetail.roughnessMap,
    floorDetailMaterial: decalMaterials.floorDetailMaterial,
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

  applyMaterialTierToObject3D(ud.floorMesh, useLambert);
  applyMaterialTierToObject3D(ud.wallNode, useLambert);
  applyMaterialTierToObject3D(ud.capNode, useLambert);
  applyMaterialTierToObject3D(ud.ceilingGroup?.userData?.deckMesh, useLambert);
  applyMaterialTierToObject3D(ud.ceilingGroup?.userData?.beamsMesh, useLambert);
  applyMaterialTierToObject3D(ud.ceilingGroup?.userData?.pillarsMesh, useLambert);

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

  const floorImp =
    ud.floorImperfectionsMesh ||
    mazeGroup.getObjectByName?.('maze-floor-imperfections');
  for (const mesh of getLayerMeshes(floorImp)) {
    if (mesh.material !== surfaceSet.floorDetailMaterial) {
      mesh.material = surfaceSet.floorDetailMaterial;
    }
  }

  const wallImp =
    ud.wallImperfectionsMesh ||
    mazeGroup.getObjectByName?.('maze-walls-imperfections');
  for (const mesh of getLayerMeshes(wallImp)) {
    if (mesh.material !== surfaceSet.wallDetailMaterial) {
      mesh.material = surfaceSet.wallDetailMaterial;
    }
  }

  const ceilingImp =
    ud.ceilingImperfectionsMesh ||
    ud.ceilingGroup?.userData?.ceilingImperfectionsMesh ||
    mazeGroup.getObjectByName?.('maze-ceiling-imperfections');
  for (const mesh of getLayerMeshes(ceilingImp)) {
    if (mesh.material !== surfaceSet.wallDetailMaterial) {
      mesh.material = surfaceSet.wallDetailMaterial;
    }
  }

  const graffitiMesh =
    ud.graffitiMesh || mazeGroup.getObjectByName?.('maze-walls-graffiti');
  for (const mesh of getLayerMeshes(graffitiMesh)) {
    if (mesh.material !== surfaceSet.graffitiMaterial) {
      mesh.material = surfaceSet.graffitiMaterial;
    }
  }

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
  for (const matBundle of decalMaterialPool.values()) {
    disposeDecalMaterialEntry(matBundle);
  }
  decalMaterialPool.clear();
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
    const matBundle = decalMaterialPool.get(evictPreset);
    if (matBundle) {
      disposeDecalMaterialEntry(matBundle);
      decalMaterialPool.delete(evictPreset);
    }
    surfacePresetLastUsed.delete(evictPreset);
    remainingPresetCount -= 1;
  }

  return pruned;
}

export function getMazeSurfacePoolStats() {
  return {
    entries: surfacePool.size,
    decalMaterials: decalMaterialPool.size * 3,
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
