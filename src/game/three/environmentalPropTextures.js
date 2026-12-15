import * as THREE from 'three';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  disposeTextureSafely,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  registerTextureAnisotropySyncer,
  runChunkedRowsAsync,
} from './sharedResources';

/**
 * Pure JavaScript procedural PBR DataTexture and tiered material pool for
 * THE ABYSS Android Core Environmental Props (#1–12).
 *
 * Uses Uint8Array-backed THREE.DataTexture maps exclusively (no browser
 * CanvasTexture, no onBeforeCompile GLSL patches, no external image files).
 *
 * Quality-tier resolutions tailored to mobile GPU/RAM budgets:
 * - performance:  64px albedo only, MeshLambertMaterial, no bump/roughness maps
 * - balanced:    128px albedo + 128px roughness, MeshStandardMaterial, bump OFF
 * - high:        256px albedo + 256px roughness & bump, MeshStandardMaterial
 */

export const PROP_MATERIAL_PALETTE = Object.freeze({
  deskWood: 0x6b533e,
  chairWood: 0x5c4634,
  crateWood: 0x7a6246,
  darkSteel: 0x454d56,
  rustyMetal: 0x6f432c,
  cabinetPaint: 0x4d5b54,
  lockerPaint: 0x4a5968,
  shelfSteel: 0x5d6670,
  barrelPaint: 0x584c44,
  barrelHazard: 0x825934,
  barrelBlue: 0x3b5368,
  barrelDark: 0x2c3238,
  barrelOlive: 0x4c563f,
  toolboxRed: 0x7b332c,
  toolboxBlue: 0x38516b,
  toolboxSteel: 0x5f6870,
  toolboxOlive: 0x4b5740,
  panelPaint: 0x555f66,
  panelInterior: 0x252a30,
  metalChrome: 0x8e98a2,
  brassAccent: 0x997c46,
  hazardYellow: 0xb89336,
  paperStained: 0xc4b89d,
  cardboardBox: 0x7c684d,
  oilLeak: 0x16191d,
  rustLeak: 0x4b2a19,
  chemLeak: 0x2b3e30,
  cableBlack: 0x1e2226,
  debrisMasonry: 0xffffff, // Tinted via per-vertex concrete/plaster/brick colors
});

const PROP_TEXTURE_FAMILIES = Object.freeze([
  'rustMetal',
  'steelGrime',
  'agedPaint',
  'weatheredWood',
  'stainedPaper',
]);

const propTexturePool = new Map();
const propMaterialPool = new Map();
const propPresetLastUsed = new Map();
const inFlightPropWarmers = new Map();
let propLruSeq = 0;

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

function hash2i(ix, iy, seed = 6131) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function samplePeriodicNoise(u, v, periodX, periodY, seed) {
  const uWrap = u >= 0 && u < 1 ? u : ((u % 1) + 1) % 1;
  const vWrap = v >= 0 && v < 1 ? v : ((v % 1) + 1) % 1;
  const fx = uWrap * periodX;
  const fy = vWrap * periodY;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const ix0 = x0 % periodX;
  const ix1 = ix0 + 1 < periodX ? ix0 + 1 : 0;
  const iy0 = y0 % periodY;
  const iy1 = iy0 + 1 < periodY ? iy0 + 1 : 0;

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function samplePeriodicFbm(u, v, basePeriod, octaves, seed, periodYScale = 1) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freqX = basePeriod;
  let freqY = Math.max(2, Math.round(basePeriod * periodYScale));
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * samplePeriodicNoise(u, v, freqX, freqY, seed + o * 131);
    norm += amp;
    amp *= 0.5;
    freqX *= 2;
    freqY *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function touchPropPresetLru(presetId) {
  propLruSeq += 1;
  propPresetLastUsed.set(presetId, propLruSeq);
}

export function getPropTexturePresetSpec(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const id = normalizeQualityPreset(qualityPreset);
  const renderPreset = RENDER_QUALITY_PRESETS[id] || RENDER_QUALITY_PRESETS.performance;
  const size = id === 'high' ? 256 : id === 'balanced' ? 128 : 64;
  return {
    id,
    size,
    anisotropyCap: Math.max(1, renderPreset.textures?.anisotropyCap ?? 1),
    generateMipmaps: renderPreset.textures?.generateMipmaps !== false,
    useDetailMaps: id !== 'performance',
    useRoughnessMaps: shouldUseRoughnessMaps(id),
    useBumpMaps: shouldUseBumpMaps(id),
  };
}

function isPropTextureBundleUsable(bundle) {
  if (!bundle || bundle.disposed) return false;
  if (!bundle.map || isTextureDisposed(bundle.map)) return false;
  if (bundle.roughnessMap && isTextureDisposed(bundle.roughnessMap)) return false;
  if (bundle.bumpMap && isTextureDisposed(bundle.bumpMap)) return false;
  return true;
}

function disposePropTextureBundle(bundle) {
  if (!bundle || bundle.disposed) return;
  bundle.disposed = true;
  disposeTextureSafely(bundle.map);
  disposeTextureSafely(bundle.roughnessMap);
  disposeTextureSafely(bundle.bumpMap);
}

function createPropDataTexture(bytes, size, srgb, spec) {
  const tex = new THREE.DataTexture(
    bytes,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = spec.generateMipmaps;
  tex.minFilter = spec.generateMipmaps
    ? THREE.LinearMipmapLinearFilter
    : THREE.LinearFilter;
  tex.flipY = false;
  tex.anisotropy = spec.anisotropyCap;
  tex.userData = {
    qualityPreset: spec.id,
    isDisposed: false,
  };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function createFamilyBuilder(family, spec) {
  const size = spec.size;
  const inv = 1 / size;
  const needRough = spec.useRoughnessMaps;
  const needBump = spec.useBumpMaps;

  const albedoBytes = new Uint8Array(size * size * 4);
  const roughBytes = needRough ? new Uint8Array(size * size * 4) : null;
  const bumpBytes = needBump ? new Uint8Array(size * size * 4) : null;

  const writePixel = (idx4, r, g, b, roughVal, bumpVal) => {
    albedoBytes[idx4] = clamp(Math.round(r * 255), 0, 255);
    albedoBytes[idx4 + 1] = clamp(Math.round(g * 255), 0, 255);
    albedoBytes[idx4 + 2] = clamp(Math.round(b * 255), 0, 255);
    albedoBytes[idx4 + 3] = 255;
    if (roughBytes) {
      const rv = clamp(Math.round(roughVal * 255), 0, 255);
      roughBytes[idx4] = rv;
      roughBytes[idx4 + 1] = rv;
      roughBytes[idx4 + 2] = rv;
      roughBytes[idx4 + 3] = 255;
    }
    if (bumpBytes) {
      const bv = clamp(Math.round(bumpVal * 255), 0, 255);
      bumpBytes[idx4] = bv;
      bumpBytes[idx4 + 1] = bv;
      bumpBytes[idx4 + 2] = bv;
      bumpBytes[idx4 + 3] = 255;
    }
  };

  const runRows = (startY, endY) => {
    for (let y = startY; y < endY; y += 1) {
      const v = y * inv;
      const rowBase = y * size;
      for (let x = 0; x < size; x += 1) {
        const u = x * inv;
        const p = (rowBase + x) * 4;

        if (family === 'rustMetal') {
          const macro = samplePeriodicFbm(u, v, 4, 3, 6101);
          const pit = samplePeriodicFbm(u, v, 14, 2, 6217);
          const streak = samplePeriodicFbm(u, v * 0.45, 8, 2, 6323, 0.5);
          const rustMask = smoothstep(0.36, 0.72, macro * 0.68 + streak * 0.32);
          const pitMask = smoothstep(0.62, 0.88, pit);
          const r = lerp(0.56, 0.94, rustMask) - pitMask * 0.14;
          const g = lerp(0.54, 0.56, rustMask) - pitMask * 0.16;
          const b = lerp(0.55, 0.36, rustMask) - pitMask * 0.12;
          const rough = clamp(0.62 + rustMask * 0.28 + pitMask * 0.08, 0.48, 0.98);
          const bump = clamp(0.58 + (macro - 0.5) * 0.26 - pitMask * 0.32, 0.1, 0.95);
          writePixel(p, r, g, b, rough, bump);
        } else if (family === 'steelGrime') {
          const brush = samplePeriodicFbm(u, v, 12, 2, 6421, 0.25);
          const grime = samplePeriodicFbm(u, v, 5, 3, 6547);
          const scratch = samplePeriodicNoise(u, v, 32, 8, 6659);
          const grimeDrop = smoothstep(0.45, 0.82, grime) * 0.28;
          const scratchHi = smoothstep(0.84, 0.96, scratch) * 0.14;
          const lum = clamp(0.84 + (brush - 0.5) * 0.12 - grimeDrop + scratchHi, 0.42, 1.0);
          const rough = clamp(0.42 + grimeDrop * 1.4 - scratchHi * 0.8, 0.28, 0.92);
          const bump = clamp(0.52 + (brush - 0.5) * 0.18 - grimeDrop * 0.35 + scratchHi * 0.3, 0.15, 0.92);
          writePixel(p, lum, lum * 0.99, lum * 0.97, rough, bump);
        } else if (family === 'agedPaint') {
          const macro = samplePeriodicFbm(u, v, 4, 3, 6781);
          const chip = samplePeriodicFbm(u, v, 12, 2, 6899);
          const drip = samplePeriodicNoise(u, v, 16, 4, 6997);
          const chipMask = smoothstep(0.7, 0.86, chip * 0.72 + macro * 0.28);
          const dirt = smoothstep(0.5, 0.88, drip * 0.5 + macro * 0.5) * 0.18;
          const baseLum = clamp(0.92 + (macro - 0.5) * 0.12 - dirt, 0.5, 1.0);
          const r = lerp(baseLum, 0.74, chipMask);
          const g = lerp(baseLum, 0.52, chipMask);
          const b = lerp(baseLum, 0.4, chipMask);
          const rough = clamp(0.54 + dirt * 0.9 + chipMask * 0.34, 0.4, 0.96);
          const bump = clamp(0.62 - chipMask * 0.36 + (macro - 0.5) * 0.12, 0.15, 0.92);
          writePixel(p, r, g, b, rough, bump);
        } else if (family === 'weatheredWood') {
          const warp = samplePeriodicFbm(u, v, 4, 2, 7109);
          const rings = Math.sin((u * 14 + warp * 2.4) * Math.PI * 2) * 0.5 + 0.5;
          const fiber = samplePeriodicNoise(u, v, 40, 6, 7213);
          const stain = samplePeriodicFbm(u, v, 3, 2, 7331);
          const plankEdge = Math.min((u * 4) % 1, 1 - ((u * 4) % 1));
          const groove = 1 - smoothstep(0.0, 0.045, plankEdge);
          const stainDrop = smoothstep(0.55, 0.88, stain) * 0.22;
          const lum = clamp(
            0.84 + (rings - 0.5) * 0.18 + (fiber - 0.5) * 0.1 - stainDrop - groove * 0.34,
            0.32,
            1.0
          );
          const rough = clamp(0.76 + (1 - rings) * 0.12 + groove * 0.15, 0.62, 0.98);
          const bump = clamp(0.56 + (rings - 0.5) * 0.2 + (fiber - 0.5) * 0.12 - groove * 0.42, 0.08, 0.95);
          writePixel(p, lum * 1.04, lum * 0.97, lum * 0.88, rough, bump);
        } else {
          // stainedPaper
          const stain = samplePeriodicFbm(u, v, 4, 3, 7451);
          const crease = Math.abs(Math.sin((u * 1.7 + v * 1.3 + stain * 0.2) * Math.PI));
          const lineBand = Math.abs(((v * 18) % 1) - 0.5);
          const inkRule =
            u > 0.1 && u < 0.9 && lineBand < 0.055 ? 0.09 : 0;
          const damp = smoothstep(0.58, 0.86, stain) * 0.2;
          const lum = clamp(0.95 - damp - inkRule - (1 - crease) * 0.04, 0.55, 0.99);
          const rough = clamp(0.86 + damp * 0.35, 0.78, 0.98);
          const bump = clamp(0.52 + (crease - 0.5) * 0.18 + (stain - 0.5) * 0.1, 0.25, 0.85);
          writePixel(p, lum, lum * 0.96, lum * 0.88, rough, bump);
        }
      }
    }
  };

  return {
    rows: size,
    stepRows: size >= 256 ? 8 : 16,
    maxRowsPerSlice: 64,
    runRows,
    finalize() {
      return {
        map: createPropDataTexture(albedoBytes, size, true, spec),
        roughnessMap: roughBytes
          ? createPropDataTexture(roughBytes, size, false, spec)
          : null,
        bumpMap: bumpBytes
          ? createPropDataTexture(bumpBytes, size, false, spec)
          : null,
        disposed: false,
      };
    },
  };
}

export function isEnvironmentalPropPresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  for (let i = 0; i < PROP_TEXTURE_FAMILIES.length; i += 1) {
    const entry = propTexturePool.get(`${presetId}:${PROP_TEXTURE_FAMILIES[i]}`);
    if (!isPropTextureBundleUsable(entry)) {
      return false;
    }
  }
  return true;
}

function buildPropTextureFamilySync(family, spec) {
  const key = `${spec.id}:${family}`;
  const existing = propTexturePool.get(key);
  if (isPropTextureBundleUsable(existing)) {
    touchPropPresetLru(spec.id);
    return existing;
  }
  if (existing) {
    propTexturePool.delete(key);
  }
  const builder = createFamilyBuilder(family, spec);
  builder.runRows(0, builder.rows);
  const bundle = builder.finalize();
  propTexturePool.set(key, bundle);
  touchPropPresetLru(spec.id);
  return bundle;
}

/**
 * Cooperatively warms all 5 environmental prop procedural DataTexture families
 * in bounded row slices without blocking the Hermes UI thread.
 */
export async function warmEnvironmentalPropTextureSetAsync(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  options = {}
) {
  const spec = getPropTexturePresetSpec(qualityPreset);
  const shouldCancel =
    typeof options?.shouldCancel === 'function' ? options.shouldCancel : null;
  const budgetMs = options?.budgetMs ?? 8;

  if (isEnvironmentalPropPresetCached(spec.id)) {
    touchPropPresetLru(spec.id);
    return getEnvironmentalPropTextureSet({ qualityPreset: spec.id });
  }

  for (let i = 0; i < PROP_TEXTURE_FAMILIES.length; i += 1) {
    const family = PROP_TEXTURE_FAMILIES[i];
    const key = `${spec.id}:${family}`;
    const existing = propTexturePool.get(key);
    if (isPropTextureBundleUsable(existing)) {
      continue;
    }
    if (shouldCancel?.()) return null;

    while (inFlightPropWarmers.has(key)) {
      const res = await inFlightPropWarmers.get(key);
      if (isPropTextureBundleUsable(res)) break;
      if (shouldCancel?.()) return null;
    }
    if (isPropTextureBundleUsable(propTexturePool.get(key))) {
      continue;
    }

    const task = (async () => {
      const builder = createFamilyBuilder(family, spec);
      const ok = await runChunkedRowsAsync(builder.rows, builder.runRows, {
        shouldCancel,
        budgetMs,
        stepRows: builder.stepRows,
        maxRowsPerSlice: builder.maxRowsPerSlice,
      });
      if (!ok || shouldCancel?.()) return null;
      const latest = propTexturePool.get(key);
      if (isPropTextureBundleUsable(latest)) {
        return latest;
      }
      const bundle = builder.finalize();
      propTexturePool.set(key, bundle);
      touchPropPresetLru(spec.id);
      return bundle;
    })().finally(() => {
      if (inFlightPropWarmers.get(key) === task) {
        inFlightPropWarmers.delete(key);
      }
    });

    inFlightPropWarmers.set(key, task);
    const warmed = await task;
    if (!warmed || shouldCancel?.()) {
      return null;
    }
  }

  touchPropPresetLru(spec.id);
  return getEnvironmentalPropTextureSet({ qualityPreset: spec.id });
}

/**
 * Returns the cached 5-family procedural DataTexture bundle for `qualityPreset`.
 */
export function getEnvironmentalPropTextureSet(options = {}) {
  const spec = getPropTexturePresetSpec(options?.qualityPreset);
  const set = { qualityPreset: spec.id, spec };
  for (let i = 0; i < PROP_TEXTURE_FAMILIES.length; i += 1) {
    const family = PROP_TEXTURE_FAMILIES[i];
    set[family] = buildPropTextureFamilySync(family, spec);
  }
  return set;
}

/**
 * Returns all currently cached DataTextures for `qualityPreset` so
 * `NativeSceneSession` can pre-upload them cooperatively before committing
 * a preset transition.
 */
export function collectEnvironmentalPropPresetTextures(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const textures = [];
  for (let i = 0; i < PROP_TEXTURE_FAMILIES.length; i += 1) {
    const bundle = propTexturePool.get(`${presetId}:${PROP_TEXTURE_FAMILIES[i]}`);
    if (!isPropTextureBundleUsable(bundle)) continue;
    if (bundle.map) textures.push(bundle.map);
    if (bundle.roughnessMap) textures.push(bundle.roughnessMap);
    if (bundle.bumpMap) textures.push(bundle.bumpMap);
  }
  return textures;
}

function buildMaterialMapForPreset(presetId) {
  const spec = getPropTexturePresetSpec(presetId);
  const tex = getEnvironmentalPropTextureSet({ qualityPreset: presetId });
  const useLambert = !spec.useDetailMaps;
  const useRough = spec.useRoughnessMaps;
  const useBump = spec.useBumpMaps;

  const makeMat = (opts, familyKey = null, bumpScale = 0.015) => {
    const bundle = familyKey ? tex[familyKey] : null;
    const mat = createTieredMaterial(
      {
        ...opts,
        ...(bundle?.map ? { map: bundle.map } : {}),
        ...(useRough && bundle?.roughnessMap
          ? { roughnessMap: bundle.roughnessMap }
          : {}),
        ...(useBump && bundle?.bumpMap
          ? { bumpMap: bundle.bumpMap, bumpScale }
          : {}),
      },
      { useLambert }
    );
    return markSharedResource(getMaterialForQualityTier(mat, useLambert));
  };

  return {
    deskWood: makeMat(
      { color: PROP_MATERIAL_PALETTE.deskWood, roughness: 0.86, metalness: 0.04 },
      'weatheredWood',
      0.018
    ),
    chairWood: makeMat(
      { color: PROP_MATERIAL_PALETTE.chairWood, roughness: 0.88, metalness: 0.04 },
      'weatheredWood',
      0.016
    ),
    crateWood: makeMat(
      { color: PROP_MATERIAL_PALETTE.crateWood, roughness: 0.9, metalness: 0.03 },
      'weatheredWood',
      0.022
    ),
    darkSteel: makeMat(
      { color: PROP_MATERIAL_PALETTE.darkSteel, roughness: 0.56, metalness: 0.62 },
      'steelGrime',
      0.014
    ),
    rustyMetal: makeMat(
      { color: PROP_MATERIAL_PALETTE.rustyMetal, roughness: 0.84, metalness: 0.42 },
      'rustMetal',
      0.022
    ),
    cabinetPaint: makeMat(
      { color: PROP_MATERIAL_PALETTE.cabinetPaint, roughness: 0.64, metalness: 0.35 },
      'agedPaint',
      0.014
    ),
    lockerPaint: makeMat(
      { color: PROP_MATERIAL_PALETTE.lockerPaint, roughness: 0.66, metalness: 0.34 },
      'agedPaint',
      0.014
    ),
    shelfSteel: makeMat(
      { color: PROP_MATERIAL_PALETTE.shelfSteel, roughness: 0.6, metalness: 0.55 },
      'steelGrime',
      0.014
    ),
    barrelPaint: makeMat(
      { color: PROP_MATERIAL_PALETTE.barrelPaint, roughness: 0.66, metalness: 0.44 },
      'agedPaint',
      0.018
    ),
    barrelHazard: makeMat(
      { color: PROP_MATERIAL_PALETTE.barrelHazard, roughness: 0.72, metalness: 0.38 },
      'rustMetal',
      0.018
    ),
    barrelBlue: makeMat(
      { color: PROP_MATERIAL_PALETTE.barrelBlue, roughness: 0.62, metalness: 0.42 },
      'agedPaint',
      0.016
    ),
    barrelDark: makeMat(
      { color: PROP_MATERIAL_PALETTE.barrelDark, roughness: 0.58, metalness: 0.46 },
      'steelGrime',
      0.015
    ),
    barrelOlive: makeMat(
      { color: PROP_MATERIAL_PALETTE.barrelOlive, roughness: 0.68, metalness: 0.38 },
      'agedPaint',
      0.016
    ),
    toolboxRed: makeMat(
      { color: PROP_MATERIAL_PALETTE.toolboxRed, roughness: 0.54, metalness: 0.44 },
      'agedPaint',
      0.014
    ),
    toolboxBlue: makeMat(
      { color: PROP_MATERIAL_PALETTE.toolboxBlue, roughness: 0.56, metalness: 0.44 },
      'agedPaint',
      0.014
    ),
    toolboxSteel: makeMat(
      { color: PROP_MATERIAL_PALETTE.toolboxSteel, roughness: 0.52, metalness: 0.58 },
      'steelGrime',
      0.014
    ),
    toolboxOlive: makeMat(
      { color: PROP_MATERIAL_PALETTE.toolboxOlive, roughness: 0.6, metalness: 0.4 },
      'agedPaint',
      0.014
    ),
    panelPaint: makeMat(
      { color: PROP_MATERIAL_PALETTE.panelPaint, roughness: 0.62, metalness: 0.45 },
      'agedPaint',
      0.014
    ),
    panelInterior: makeMat(
      { color: PROP_MATERIAL_PALETTE.panelInterior, roughness: 0.78, metalness: 0.32 },
      'steelGrime',
      0.012
    ),
    metalChrome: makeMat(
      { color: PROP_MATERIAL_PALETTE.metalChrome, roughness: 0.36, metalness: 0.8 },
      'steelGrime',
      0.008
    ),
    brassAccent: makeMat(
      { color: PROP_MATERIAL_PALETTE.brassAccent, roughness: 0.44, metalness: 0.72 },
      'steelGrime',
      0.01
    ),
    hazardYellow: makeMat(
      { color: PROP_MATERIAL_PALETTE.hazardYellow, roughness: 0.64, metalness: 0.2 },
      'agedPaint',
      0.012
    ),
    paperStained: makeMat(
      {
        color: PROP_MATERIAL_PALETTE.paperStained,
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.DoubleSide,
      },
      'stainedPaper',
      0.008
    ),
    cardboardBox: makeMat(
      { color: PROP_MATERIAL_PALETTE.cardboardBox, roughness: 0.92, metalness: 0.02 },
      'weatheredWood',
      0.014
    ),
    oilLeak: makeMat(
      {
        color: PROP_MATERIAL_PALETTE.oilLeak,
        roughness: 0.24,
        metalness: 0.14,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      null
    ),
    rustLeak: makeMat(
      {
        color: PROP_MATERIAL_PALETTE.rustLeak,
        roughness: 0.76,
        metalness: 0.1,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      'rustMetal',
      0.01
    ),
    chemLeak: makeMat(
      {
        color: PROP_MATERIAL_PALETTE.chemLeak,
        roughness: 0.34,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      null
    ),
    cableBlack: makeMat(
      { color: PROP_MATERIAL_PALETTE.cableBlack, roughness: 0.76, metalness: 0.08 },
      null
    ),
    debrisMasonry: makeMat(
      {
        color: PROP_MATERIAL_PALETTE.debrisMasonry,
        roughness: 0.94,
        metalness: 0.03,
        vertexColors: true,
      },
      'steelGrime',
      0.02
    ),
  };
}

/**
 * Returns the cached pooled material dictionary for `qualityPreset`.
 */
export function getEnvironmentalPropMaterials(options = {}) {
  const presetId = normalizeQualityPreset(options?.qualityPreset);
  let mats = propMaterialPool.get(presetId);
  if (mats && isEnvironmentalPropPresetCached(presetId)) {
    touchPropPresetLru(presetId);
    return mats;
  }
  if (mats) {
    disposeMaterialSet(mats);
    propMaterialPool.delete(presetId);
  }
  mats = buildMaterialMapForPreset(presetId);
  propMaterialPool.set(presetId, mats);
  touchPropPresetLru(presetId);
  return mats;
}

function disposeMaterialSet(mats) {
  if (!mats || typeof mats !== 'object') return;
  const values = Object.values(mats);
  for (let i = 0; i < values.length; i += 1) {
    disposeMaterialWithTierPeer(values[i]);
  }
}

export function disposeEnvironmentalPropTexturePools() {
  for (const mats of propMaterialPool.values()) {
    disposeMaterialSet(mats);
  }
  propMaterialPool.clear();
  for (const bundle of propTexturePool.values()) {
    disposePropTextureBundle(bundle);
  }
  propTexturePool.clear();
  propPresetLastUsed.clear();
  inFlightPropWarmers.clear();
}

export function pruneUnusedEnvironmentalPropPools(
  keepPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const resolvedKeep = normalizeQualityPreset(keepPreset);
  touchPropPresetLru(resolvedKeep);

  const safeCap = Math.max(1, Math.floor(Number(maxPresets) || 1));
  const cachedPresets = new Set();
  for (const key of propTexturePool.keys()) {
    const colon = key.indexOf(':');
    if (colon > 0) cachedPresets.add(key.slice(0, colon));
  }
  for (const presetId of propMaterialPool.keys()) {
    cachedPresets.add(presetId);
  }
  if (cachedPresets.size <= safeCap) return 0;

  const evictable = [];
  for (const presetId of cachedPresets) {
    if (presetId === resolvedKeep) continue;
    evictable.push({
      presetId,
      lastUsed: propPresetLastUsed.get(presetId) || 0,
    });
  }
  evictable.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let remaining = cachedPresets.size;
  for (let i = 0; i < evictable.length && remaining > safeCap; i += 1) {
    const evictPreset = evictable[i].presetId;
    const mats = propMaterialPool.get(evictPreset);
    if (mats) {
      disposeMaterialSet(mats);
      propMaterialPool.delete(evictPreset);
      pruned += 1;
    }
    const prefix = `${evictPreset}:`;
    for (const [key, bundle] of propTexturePool.entries()) {
      if (!key.startsWith(prefix)) continue;
      disposePropTextureBundle(bundle);
      propTexturePool.delete(key);
      pruned += 1;
    }
    propPresetLastUsed.delete(evictPreset);
    remaining -= 1;
  }
  return pruned;
}

export function getEnvironmentalPropTexturePoolStats() {
  return {
    textureBundles: propTexturePool.size,
    materialPresets: propMaterialPool.size,
  };
}

registerSharedPoolClearer(disposeEnvironmentalPropTexturePools);
registerTextureAnisotropySyncer((updateTex) => {
  for (const bundle of propTexturePool.values()) {
    if (!isPropTextureBundleUsable(bundle)) continue;
    updateTex(bundle.map);
    updateTex(bundle.roughnessMap);
    updateTex(bundle.bumpMap);
  }
});
