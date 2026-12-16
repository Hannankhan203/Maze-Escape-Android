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
 * Pure JavaScript procedural PBR DataTexture and tiered material helpers for
 * THE ABYSS Android Hiding Spots (`metal_cupboard`, `elevated_platform`,
 * `pipe_crawlspace`, `machinery_hiding`, `wall_alcove`,
 * `heavy_industrial_curtains`, `floor_hatch`, `storage_shelves`, and shared
 * industrial surface families).
 *
 * Strictly mobile-safe for Expo / Hermes / expo-gl:
 * - Zero `CanvasTexture` / DOM 2D canvas dependencies
 * - Zero `onBeforeCompile` GLSL shader patching
 * - Zero external image assets; 100% Uint8Array-backed `THREE.DataTexture`
 *
 * Quality-tier resolutions:
 * - performance:  64px albedo only, MeshLambertMaterial, no bump/roughness maps
 * - balanced:    128px albedo + 128px roughness, MeshStandardMaterial, bump OFF
 * - high:        256px albedo + 256px roughness & bump, MeshStandardMaterial
 */

export const HIDING_SPOT_PALETTE = Object.freeze({
  darkSteel: 0x28323e,
  midSteel: 0x3b4859,
  rustedIron: 0x453027,
  lockerBlue: 0x263847,
  oliveMetal: 0x2e3b34,
  copperBrass: 0x8a6537,
  ochreStripe: 0x9b7934,
  concreteDark: 0x222c3b,
  acousticDark: 0x161b22,
  heavyVinyl: 0x1b232c,
  canvasTarp: 0x2d352e,
  timberCrate: 0x4b392b,
  rubberPad: 0x14171c,
  indicatorReady: 0x2dd4bf,
  indicatorWarn: 0xf59e0b,
  indicatorDanger: 0xef4444,
});

const HIDING_TEXTURE_FAMILIES = Object.freeze([
  'paintedSteel',
  'structuralIron',
  'matteLiner',
  'rustedIron',
  'copperBrass',
  'heavyVinyl',
  'canvasTarp',
  'concreteWall',
  'timberCrate',
]);

const hidingTexturePool = new Map();
const hidingMaterialPool = new Map();
const hidingPresetLastUsed = new Map();
const inFlightHidingWarmers = new Map();
let hidingLruSeq = 0;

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

function hash2i(ix, iy, seed = 8219) {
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
    sum += amp * samplePeriodicNoise(u, v, freqX, freqY, seed + o * 149);
    norm += amp;
    amp *= 0.5;
    freqX *= 2;
    freqY *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function touchHidingPresetLru(presetId) {
  hidingLruSeq += 1;
  hidingPresetLastUsed.set(presetId, hidingLruSeq);
}

export function getHidingSpotTexturePresetSpec(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const id = normalizeQualityPreset(qualityPreset);
  const renderPreset =
    RENDER_QUALITY_PRESETS[id] || RENDER_QUALITY_PRESETS.performance;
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

function isTextureBundleUsable(bundle) {
  if (!bundle || bundle.disposed) return false;
  if (!bundle.map || isTextureDisposed(bundle.map)) return false;
  if (bundle.roughnessMap && isTextureDisposed(bundle.roughnessMap)) return false;
  if (bundle.bumpMap && isTextureDisposed(bundle.bumpMap)) return false;
  return true;
}

function disposeTextureBundle(bundle) {
  if (!bundle || bundle.disposed) return;
  bundle.disposed = true;
  disposeTextureSafely(bundle.map);
  disposeTextureSafely(bundle.roughnessMap);
  disposeTextureSafely(bundle.bumpMap);
}

function createHidingDataTexture(bytes, size, srgb, spec) {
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

        if (family === 'paintedSteel') {
          // Subtle brushed enamel finish with micro-scratches, grime variation,
          // and fine edge-wear flecks tinted cleanly by material `color`.
          const brush = samplePeriodicFbm(u, v, 10, 2, 8101, 0.25);
          const grime = samplePeriodicFbm(u, v, 4, 3, 8221);
          const scuff = samplePeriodicNoise(u, v, 24, 6, 8353);
          const edgeBand =
            Math.min(u, 1 - u, v, 1 - v) < 0.045
              ? smoothstep(0.55, 0.85, grime) * 0.14
              : 0;
          const grimeDrop = smoothstep(0.46, 0.84, grime) * 0.22;
          const scuffMask = smoothstep(0.84, 0.96, scuff) * 0.16;
          const lum = clamp(
            0.92 + (brush - 0.5) * 0.1 - grimeDrop + scuffMask - edgeBand,
            0.55,
            1.0
          );
          const r = clamp(lum + edgeBand * 0.28, 0.45, 1.0);
          const g = clamp(lum + edgeBand * 0.06, 0.45, 1.0);
          const b = clamp(lum - edgeBand * 0.08, 0.42, 1.0);
          const rough = clamp(
            0.56 + grimeDrop * 0.9 - scuffMask * 0.75 + edgeBand * 0.45,
            0.34,
            0.94
          );
          const bump = clamp(
            0.54 + (brush - 0.5) * 0.14 - grimeDrop * 0.28 + scuffMask * 0.26,
            0.18,
            0.9
          );
          writePixel(p, r, g, b, rough, bump);
        } else if (family === 'structuralIron') {
          // Rolled industrial structural steel / I-beam mill-scale with micro-pits
          // and subtle weld-seam oxide tone.
          const macro = samplePeriodicFbm(u, v, 5, 3, 8467);
          const pit = samplePeriodicFbm(u, v, 14, 2, 8599);
          const streak = samplePeriodicFbm(u, v * 0.5, 8, 2, 8713, 0.4);
          const rustMask = smoothstep(0.56, 0.86, macro * 0.6 + streak * 0.4) * 0.24;
          const pitMask = smoothstep(0.68, 0.92, pit) * 0.16;
          const base = clamp(0.88 + (macro - 0.5) * 0.14 - pitMask, 0.48, 1.0);
          const r = clamp(lerp(base, 0.94, rustMask), 0.44, 1.0);
          const g = clamp(lerp(base, 0.68, rustMask), 0.42, 1.0);
          const b = clamp(lerp(base, 0.54, rustMask), 0.4, 1.0);
          const rough = clamp(0.62 + rustMask * 0.65 + pitMask * 0.45, 0.42, 0.96);
          const bump = clamp(
            0.55 + (macro - 0.5) * 0.2 - pitMask * 0.75,
            0.14,
            0.92
          );
          writePixel(p, r, g, b, rough, bump);
        } else if (family === 'rustedIron') {
          // Heavily oxidized conduit steel with flaking oxide patches and condensation streaks
          const corrosion = samplePeriodicFbm(u, v, 6, 3, 9103);
          const flake = samplePeriodicFbm(u, v, 16, 2, 9227);
          const streak = samplePeriodicFbm(u, v, 10, 2, 9341, 0.35);
          const rust = smoothstep(0.42, 0.82, corrosion * 0.65 + flake * 0.35);
          const drip = smoothstep(0.62, 0.88, streak) * 0.14;
          const base = clamp(0.84 + (flake - 0.5) * 0.14 - drip, 0.44, 0.98);
          const r = clamp(lerp(base * 0.92, 1.0, rust * 0.55), 0.44, 1.0);
          const g = clamp(lerp(base * 0.88, 0.74, rust * 0.5), 0.38, 0.96);
          const b = clamp(lerp(base * 0.85, 0.58, rust * 0.55), 0.34, 0.94);
          const rough = clamp(0.66 + rust * 0.24 + drip * 0.3, 0.48, 0.96);
          const bump = clamp(
            0.52 + (corrosion - 0.5) * 0.24 - smoothstep(0.68, 0.94, flake) * 0.28,
            0.16,
            0.92
          );
          writePixel(p, r, g, b, rough, bump);
        } else if (family === 'copperBrass') {
          // Machined valve/flywheel brass with fine lathe brushing and tarnished patina seams
          const lathe = samplePeriodicFbm(u, v, 18, 2, 9463, 0.2);
          const patina = samplePeriodicFbm(u, v, 5, 3, 9587);
          const tarnish = smoothstep(0.58, 0.88, patina) * 0.24;
          const sheen = clamp(0.94 + (lathe - 0.5) * 0.12 - tarnish, 0.56, 1.0);
          const r = clamp(sheen, 0.52, 1.0);
          const g = clamp(sheen * (1 - tarnish * 0.12), 0.48, 1.0);
          const b = clamp(sheen * (1 - tarnish * 0.26), 0.42, 0.96);
          const rough = clamp(0.4 + tarnish * 0.85 + (0.5 - lathe) * 0.1, 0.28, 0.86);
          const bump = clamp(0.52 + (lathe - 0.5) * 0.16 - tarnish * 0.2, 0.25, 0.82);
          writePixel(p, r, g, b, rough, bump);
        } else if (family === 'heavyVinyl') {
          // Industrial PVC strip curtain with subtle vertical extrusion ribs & lower grime
          const rib = Math.sin(u * Math.PI * 16) * 0.5 + 0.5;
          const smudge = samplePeriodicFbm(u, v, 5, 3, 9719);
          const verticalWear = smoothstep(0.6, 0.98, v) * 0.16;
          const lum = clamp(
            0.9 + (rib - 0.5) * 0.08 + (smudge - 0.5) * 0.12 - verticalWear,
            0.56,
            1.0
          );
          const rough = clamp(0.76 + (smudge - 0.5) * 0.16 + verticalWear * 0.5, 0.54, 0.96);
          const bump = clamp(0.5 + (rib - 0.5) * 0.2 + (smudge - 0.5) * 0.14, 0.22, 0.84);
          writePixel(p, lum * 0.98, lum, lum * 1.02, rough, bump);
        } else if (family === 'canvasTarp') {
          // Heavy waxed canvas tarp strip with crisp orthogonal thread weave & dust wear
          const warp = Math.abs(Math.sin(u * Math.PI * 24));
          const weft = Math.abs(Math.sin(v * Math.PI * 24));
          const weave = warp * 0.5 + weft * 0.5;
          const dust = samplePeriodicFbm(u, v, 6, 3, 9851);
          const lum = clamp(
            0.86 + (weave - 0.5) * 0.18 + (dust - 0.5) * 0.14,
            0.52,
            1.0
          );
          const rough = clamp(0.88 + (1 - weave) * 0.06 + (dust - 0.5) * 0.06, 0.72, 0.98);
          const bump = clamp(0.45 + weave * 0.34 + (dust - 0.5) * 0.1, 0.18, 0.92);
          writePixel(p, lum, lum * 0.99, lum * 0.96, rough, bump);
        } else if (family === 'concreteWall') {
          // Poured dark architectural concrete with formwork seams, aggregate pits, and damp streaks
          const macro = samplePeriodicFbm(u, v, 4, 3, 9901);
          const aggregate = samplePeriodicFbm(u, v, 14, 3, 10007);
          const dampStreak = samplePeriodicFbm(u, v * 0.5, 6, 2, 10111, 0.35);
          const formBand = Math.abs(((v * 3) % 1) - 0.5);
          const formSeam = formBand < 0.025 ? 0.14 : 0;
          const pit = smoothstep(0.68, 0.92, aggregate) * 0.18;
          const damp = smoothstep(0.6, 0.9, dampStreak) * 0.14;
          const lum = clamp(
            0.88 + (macro - 0.5) * 0.14 + (aggregate - 0.5) * 0.1 - pit - formSeam - damp,
            0.48,
            1.0
          );
          const rough = clamp(
            0.88 + pit * 0.35 - damp * 0.5 + (macro - 0.5) * 0.08,
            0.72,
            0.98
          );
          const bump = clamp(
            0.54 + (macro - 0.5) * 0.18 + (aggregate - 0.5) * 0.16 - pit * 0.65 - formSeam * 0.8,
            0.12,
            0.92
          );
          writePixel(p, lum * 0.98, lum, lum * 1.03, rough, bump);
        } else if (family === 'timberCrate') {
          // Stenciled industrial cargo crate planks with wood grain fibers, knots, and slat seams
          const plankPhase = (v * 4) % 1;
          const plankIndex = Math.floor(v * 4);
          const plankShift = hash2i(plankIndex, 17, 10243) * 0.37;
          const slatSeam =
            plankPhase < 0.045 || plankPhase > 0.955 ? 0.24 : 0;
          const grainWave = samplePeriodicFbm(
            u + plankShift,
            v * 0.35 + plankIndex * 0.19,
            6,
            3,
            10331,
            3.5
          );
          const ringDetail = Math.sin(
            (v * 14 + grainWave * 4.2 + plankShift * 6.0) * Math.PI * 2
          ) * 0.5 + 0.5;
          const grime = samplePeriodicFbm(u, v, 5, 3, 10459);
          const toneJitter = (hash2i(plankIndex, 43, 10513) - 0.5) * 0.1;
          const lum = clamp(
            0.86 +
              toneJitter +
              (ringDetail - 0.5) * 0.14 +
              (grainWave - 0.5) * 0.14 -
              grime * 0.12 -
              slatSeam,
            0.42,
            1.0
          );
          const rough = clamp(
            0.84 + grime * 0.08 + slatSeam * 0.3 + (1 - ringDetail) * 0.05,
            0.68,
            0.98
          );
          const bump = clamp(
            0.54 + (ringDetail - 0.5) * 0.22 + (grainWave - 0.5) * 0.14 - slatSeam * 1.1,
            0.1,
            0.9
          );
          writePixel(p, lum, lum * 0.96, lum * 0.9, rough, bump);
        } else {
          // matteLiner: non-slip ribbed rubber deck pad / acoustic interior liner
          const ribU = Math.abs(((u * 12) % 1) - 0.5);
          const ribV = Math.abs(((v * 12) % 1) - 0.5);
          const diamond = Math.min(ribU, ribV);
          const tread = smoothstep(0.08, 0.22, diamond);
          const grain = samplePeriodicNoise(u, v, 28, 28, 8831);
          const wear = samplePeriodicFbm(u, v, 4, 2, 8951);
          const lum = clamp(
            0.84 + (tread - 0.5) * 0.14 + (grain - 0.5) * 0.08 - wear * 0.1,
            0.52,
            1.0
          );
          const rough = clamp(0.88 - (1 - tread) * 0.08 + wear * 0.06, 0.72, 0.98);
          const bump = clamp(
            0.44 + tread * 0.34 + (grain - 0.5) * 0.12,
            0.16,
            0.92
          );
          writePixel(p, lum, lum, lum * 0.98, rough, bump);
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
        map: createHidingDataTexture(albedoBytes, size, true, spec),
        roughnessMap: roughBytes
          ? createHidingDataTexture(roughBytes, size, false, spec)
          : null,
        bumpMap: bumpBytes
          ? createHidingDataTexture(bumpBytes, size, false, spec)
          : null,
        disposed: false,
      };
    },
  };
}

export function isHidingSpotPresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  for (let i = 0; i < HIDING_TEXTURE_FAMILIES.length; i += 1) {
    const entry = hidingTexturePool.get(
      `${presetId}:${HIDING_TEXTURE_FAMILIES[i]}`
    );
    if (!isTextureBundleUsable(entry)) {
      return false;
    }
  }
  return true;
}

function buildTextureFamilySync(family, spec) {
  const key = `${spec.id}:${family}`;
  const existing = hidingTexturePool.get(key);
  if (isTextureBundleUsable(existing)) {
    touchHidingPresetLru(spec.id);
    return existing;
  }
  if (existing) {
    hidingTexturePool.delete(key);
  }
  const builder = createFamilyBuilder(family, spec);
  builder.runRows(0, builder.rows);
  const bundle = builder.finalize();
  hidingTexturePool.set(key, bundle);
  touchHidingPresetLru(spec.id);
  return bundle;
}

export function getHidingSpotTextureSet(options = {}) {
  const spec = getHidingSpotTexturePresetSpec(options?.qualityPreset);
  const set = { qualityPreset: spec.id, spec };
  for (let i = 0; i < HIDING_TEXTURE_FAMILIES.length; i += 1) {
    const family = HIDING_TEXTURE_FAMILIES[i];
    set[family] = buildTextureFamilySync(family, spec);
  }
  return set;
}

export async function warmHidingSpotTextureSetAsync(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  options = {}
) {
  const spec = getHidingSpotTexturePresetSpec(qualityPreset);
  const shouldCancel =
    typeof options?.shouldCancel === 'function' ? options.shouldCancel : null;
  const budgetMs = options?.budgetMs ?? 8;

  if (isHidingSpotPresetCached(spec.id)) {
    touchHidingPresetLru(spec.id);
    return getHidingSpotTextureSet({ qualityPreset: spec.id });
  }

  for (let i = 0; i < HIDING_TEXTURE_FAMILIES.length; i += 1) {
    const family = HIDING_TEXTURE_FAMILIES[i];
    const key = `${spec.id}:${family}`;
    const existing = hidingTexturePool.get(key);
    if (isTextureBundleUsable(existing)) {
      continue;
    }
    if (shouldCancel?.()) return null;

    while (inFlightHidingWarmers.has(key)) {
      const res = await inFlightHidingWarmers.get(key);
      if (isTextureBundleUsable(res)) break;
      if (shouldCancel?.()) return null;
    }
    if (isTextureBundleUsable(hidingTexturePool.get(key))) {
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
      const latest = hidingTexturePool.get(key);
      if (isTextureBundleUsable(latest)) {
        return latest;
      }
      const bundle = builder.finalize();
      hidingTexturePool.set(key, bundle);
      touchHidingPresetLru(spec.id);
      return bundle;
    })().finally(() => {
      if (inFlightHidingWarmers.get(key) === task) {
        inFlightHidingWarmers.delete(key);
      }
    });

    inFlightHidingWarmers.set(key, task);
    const warmed = await task;
    if (!warmed || shouldCancel?.()) {
      return null;
    }
  }

  touchHidingPresetLru(spec.id);
  return getHidingSpotTextureSet({ qualityPreset: spec.id });
}

export function collectHidingSpotPresetTextures(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const textures = [];
  for (let i = 0; i < HIDING_TEXTURE_FAMILIES.length; i += 1) {
    const bundle = hidingTexturePool.get(
      `${presetId}:${HIDING_TEXTURE_FAMILIES[i]}`
    );
    if (!isTextureBundleUsable(bundle)) continue;
    if (bundle.map) textures.push(bundle.map);
    if (bundle.roughnessMap) textures.push(bundle.roughnessMap);
    if (bundle.bumpMap) textures.push(bundle.bumpMap);
  }
  return textures;
}

/**
 * Returns a shared pooled tiered material for static hiding-spot structural parts.
 * Marked as a shared resource so per-instance disposal does not free shared pools.
 */
export function getPooledHidingMaterial(
  kind,
  color,
  roughness,
  metalness,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    family = null,
    bumpScale = 0.014,
    envMapIntensity = 0.45,
  } = {}
) {
  const spec = getHidingSpotTexturePresetSpec(qualityPreset);
  const poolKey = `${spec.id}:${kind}:${color}:${roughness.toFixed(3)}:${metalness.toFixed(3)}:${family || 'none'}`;
  const existing = hidingMaterialPool.get(poolKey);
  if (existing && isHidingSpotPresetCached(spec.id)) {
    touchHidingPresetLru(spec.id);
    return existing;
  }
  if (existing) {
    disposeMaterialWithTierPeer(existing, { allowShared: true });
    hidingMaterialPool.delete(poolKey);
  }

  const texSet = getHidingSpotTextureSet({ qualityPreset: spec.id });
  const bundle = family ? texSet[family] : null;
  const useLambert = !spec.useDetailMaps;

  const mat = createTieredMaterial(
    {
      color,
      roughness,
      metalness,
      envMapIntensity,
      ...(bundle?.map ? { map: bundle.map } : {}),
      ...(spec.useRoughnessMaps && bundle?.roughnessMap
        ? { roughnessMap: bundle.roughnessMap }
        : {}),
      ...(spec.useBumpMaps && bundle?.bumpMap
        ? { bumpMap: bundle.bumpMap, bumpScale }
        : {}),
    },
    { useLambert }
  );
  const resolved = markSharedResource(getMaterialForQualityTier(mat, useLambert));
  hidingMaterialPool.set(poolKey, resolved);
  touchHidingPresetLru(spec.id);
  return resolved;
}

/**
 * Creates a dedicated per-instance tiered material (never pooled) for parts
 * with independent runtime opacity/emissive state (e.g., cupboard door cutaway
 * leaves and status indicator LEDs), backed by shared procedural DataTextures.
 */
export function createHidingSpotInstanceMaterial(
  {
    color,
    roughness = 0.68,
    metalness = 0.56,
    envMapIntensity = 0.45,
    emissive = undefined,
    emissiveIntensity = undefined,
    family = null,
    bumpScale = 0.012,
  } = {},
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const spec = getHidingSpotTexturePresetSpec(qualityPreset);
  const useLambert = !spec.useDetailMaps;
  const bundle = family
    ? getHidingSpotTextureSet({ qualityPreset: spec.id })[family]
    : null;

  const mat = createTieredMaterial(
    {
      color,
      roughness,
      metalness,
      envMapIntensity,
      ...(emissive !== undefined ? { emissive } : {}),
      ...(emissiveIntensity !== undefined ? { emissiveIntensity } : {}),
      ...(bundle?.map ? { map: bundle.map } : {}),
      ...(spec.useRoughnessMaps && bundle?.roughnessMap
        ? { roughnessMap: bundle.roughnessMap }
        : {}),
      ...(spec.useBumpMaps && bundle?.bumpMap
        ? { bumpMap: bundle.bumpMap, bumpScale }
        : {}),
    },
    { useLambert }
  );
  return getMaterialForQualityTier(mat, useLambert);
}

/**
 * Rebinds a single material (and its tier peer, if cached) to the active
 * quality preset's DataTexture bundle in place without recreating mesh nodes.
 */
export function syncHidingSpotMaterialTextures(mat, family, qualityPreset, bumpScale = 0.014) {
  if (!mat || !family) return;
  const spec = getHidingSpotTexturePresetSpec(qualityPreset);
  const texSet = getHidingSpotTextureSet({ qualityPreset: spec.id });
  const bundle = texSet[family];
  if (!bundle) return;

  const applyToSingle = (target) => {
    if (!target) return;
    let changed = false;
    const nextMap = bundle.map || null;
    if (target.map !== nextMap) {
      target.map = nextMap;
      changed = true;
    }
    if (target.isMeshStandardMaterial) {
      const nextRough = spec.useRoughnessMaps ? bundle.roughnessMap || null : null;
      const nextBump = spec.useBumpMaps ? bundle.bumpMap || null : null;
      if (target.roughnessMap !== nextRough) {
        target.roughnessMap = nextRough;
        changed = true;
      }
      if (target.bumpMap !== nextBump) {
        target.bumpMap = nextBump;
        target.bumpScale = nextBump ? bumpScale : 0;
        changed = true;
      }
    }
    if (changed) {
      target.needsUpdate = true;
    }
  };

  applyToSingle(mat);
  if (mat.userData?.tierPeer) {
    applyToSingle(mat.userData.tierPeer);
  }
}

export function disposeHidingSpotTexturePools() {
  for (const mat of hidingMaterialPool.values()) {
    disposeMaterialWithTierPeer(mat, { allowShared: true });
  }
  hidingMaterialPool.clear();
  for (const bundle of hidingTexturePool.values()) {
    disposeTextureBundle(bundle);
  }
  hidingTexturePool.clear();
  hidingPresetLastUsed.clear();
  inFlightHidingWarmers.clear();
}

export function pruneUnusedHidingSpotTexturePools(
  keepPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const resolvedKeep = normalizeQualityPreset(keepPreset);
  touchHidingPresetLru(resolvedKeep);

  const safeCap = Math.max(1, Math.floor(Number(maxPresets) || 1));
  const cachedPresets = new Set();
  for (const key of hidingTexturePool.keys()) {
    const colon = key.indexOf(':');
    if (colon > 0) cachedPresets.add(key.slice(0, colon));
  }
  for (const key of hidingMaterialPool.keys()) {
    const colon = key.indexOf(':');
    if (colon > 0) cachedPresets.add(key.slice(0, colon));
  }
  if (cachedPresets.size <= safeCap) return 0;

  const evictable = [];
  for (const presetId of cachedPresets) {
    if (presetId === resolvedKeep) continue;
    evictable.push({
      presetId,
      lastUsed: hidingPresetLastUsed.get(presetId) || 0,
    });
  }
  evictable.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let remaining = cachedPresets.size;
  for (let i = 0; i < evictable.length && remaining > safeCap; i += 1) {
    const evictPreset = evictable[i].presetId;
    const prefix = `${evictPreset}:`;
    for (const [key, mat] of hidingMaterialPool.entries()) {
      if (!key.startsWith(prefix)) continue;
      disposeMaterialWithTierPeer(mat, { allowShared: true });
      hidingMaterialPool.delete(key);
      pruned += 1;
    }
    for (const [key, bundle] of hidingTexturePool.entries()) {
      if (!key.startsWith(prefix)) continue;
      disposeTextureBundle(bundle);
      hidingTexturePool.delete(key);
      pruned += 1;
    }
    hidingPresetLastUsed.delete(evictPreset);
    remaining -= 1;
  }
  return pruned;
}

export function getHidingSpotTexturePoolStats() {
  return {
    textureBundles: hidingTexturePool.size,
    materialEntries: hidingMaterialPool.size,
  };
}

registerSharedPoolClearer(disposeHidingSpotTexturePools);
registerTextureAnisotropySyncer((updateTex) => {
  for (const bundle of hidingTexturePool.values()) {
    if (!isTextureBundleUsable(bundle)) continue;
    updateTex(bundle.map);
    updateTex(bundle.roughnessMap);
    updateTex(bundle.bumpMap);
  }
});
