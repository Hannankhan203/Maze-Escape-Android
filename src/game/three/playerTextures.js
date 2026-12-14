import * as THREE from 'three';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  disposeTextureSafely,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  registerTextureAnisotropySyncer,
  runChunkedRowsAsync,
} from './sharedResources';

/**
 * Procedural player character texture generator and shared pool for THE ABYSS Android.
 *
 * Pure Uint8Array-backed THREE.DataTexture implementation (zero CanvasTexture,
 * zero external image assets, zero custom GLSL shaders) generating the original
 * five texture families:
 * - skin     (human dermis undertone, subtle warmth, fine micro-grain & pores)
 * - hair     (multi-scale directional strands & tonal specular banding)
 * - jacket   (2x2 diagonal explorer twill with subtle ripstop reinforcement)
 * - trousers (brushed field cargo cotton canvas)
 * - leather  (supple tumbled pebble grain for boots, gloves, belt & backpack)
 *
 * Resolutions scale cleanly with graphics quality presets:
 * - performance: 64x64  (anisotropyCap 1, ~240 KB total across all 5 families)
 * - balanced:    128x128 (anisotropyCap 2, ~960 KB total)
 * - high:        256x256 (anisotropyCap 4, ~3.75 MB total)
 */

export const PLAYER_PALETTE = Object.freeze({
  coat: 0x263347,
  trousers: 0x182232,
  gear: 0x362e29,
  hardware: 0x64748b,
  mask: 0x1c2636,
  accent: 0x818cf8,
  accentEmissive: 0x6366f1,
  skin: 0xc89577,
  skinShadow: 0xa67358,
  lips: 0x9b6256,
  hair: 0x2b1e16,
  eyesSclera: 0xe6e2da,
  eyesIris: 0x2f4354,
  boots: 0x26201b,
  gloves: 0x2d2520,
  backpack: 0x362e29,
});

/**
 * Calibrated MeshStandardMaterial PBR specifications for native Expo GL.
 * Albedo DataTextures act as subtle near-neutral detail multipliers (~0.78-1.04)
 * so pairing them with `spec.color` preserves the exact original web palette.
 */
export const PLAYER_MATERIAL_SPECS = Object.freeze({
  skin: Object.freeze({
    color: PLAYER_PALETTE.skin,
    textureKey: 'skin',
    roughness: 0.56,
    metalness: 0.0,
    bumpScale: 0.0026,
  }),
  lips: Object.freeze({
    color: PLAYER_PALETTE.lips,
    textureKey: 'skin',
    roughness: 0.46,
    metalness: 0.0,
    bumpScale: 0.0022,
  }),
  hair: Object.freeze({
    color: PLAYER_PALETTE.hair,
    textureKey: 'hair',
    roughness: 0.66,
    metalness: 0.03,
    bumpScale: 0.015,
  }),
  eyesSclera: Object.freeze({
    color: PLAYER_PALETTE.eyesSclera,
    textureKey: null,
    roughness: 0.14,
    metalness: 0.0,
    bumpScale: 0,
  }),
  eyesIris: Object.freeze({
    color: PLAYER_PALETTE.eyesIris,
    textureKey: null,
    roughness: 0.1,
    metalness: 0.05,
    bumpScale: 0,
  }),
  jacket: Object.freeze({
    color: PLAYER_PALETTE.coat,
    textureKey: 'jacket',
    roughness: 0.85,
    metalness: 0.02,
    bumpScale: 0.011,
  }),
  trousers: Object.freeze({
    color: PLAYER_PALETTE.trousers,
    textureKey: 'trousers',
    roughness: 0.88,
    metalness: 0.02,
    bumpScale: 0.01,
  }),
  boots: Object.freeze({
    color: PLAYER_PALETTE.boots,
    textureKey: 'leather',
    roughness: 0.56,
    metalness: 0.07,
    bumpScale: 0.014,
  }),
  gloves: Object.freeze({
    color: PLAYER_PALETTE.gloves,
    textureKey: 'leather',
    roughness: 0.62,
    metalness: 0.06,
    bumpScale: 0.012,
  }),
  backpack: Object.freeze({
    color: PLAYER_PALETTE.backpack,
    textureKey: 'leather',
    roughness: 0.75,
    metalness: 0.04,
    bumpScale: 0.013,
  }),
  hardware: Object.freeze({
    color: PLAYER_PALETTE.hardware,
    textureKey: null,
    roughness: 0.32,
    metalness: 0.82,
    bumpScale: 0,
  }),
});

export const PLAYER_TEXTURE_KEYS = Object.freeze([
  'skin',
  'hair',
  'jacket',
  'trousers',
  'leather',
]);

export const PLAYER_TEXTURE_QUALITY_PRESETS = Object.freeze({
  performance: Object.freeze({
    id: 'performance',
    albedoSize: 64,
    detailSize: 64,
    anisotropyCap: RENDER_QUALITY_PRESETS.performance.playerMaterials.anisotropyCap,
  }),
  balanced: Object.freeze({
    id: 'balanced',
    albedoSize: 128,
    detailSize: 128,
    anisotropyCap: RENDER_QUALITY_PRESETS.balanced.playerMaterials.anisotropyCap,
  }),
  high: Object.freeze({
    id: 'high',
    albedoSize: 256,
    detailSize: 256,
    anisotropyCap: RENDER_QUALITY_PRESETS.high.playerMaterials.anisotropyCap,
  }),
});

const playerTexturePool = new Map();
const presetOwners = new Map();
const playerPresetLastUsed = new Map();
const inFlightPlayerWarmers = new Map();
let playerLruSeq = 0;

function touchPlayerPresetLru(preset) {
  playerLruSeq += 1;
  playerPresetLastUsed.set(preset, playerLruSeq);
}

function isPlayerFamilyUsable(entry) {
  return Boolean(
    entry &&
      !entry.disposed &&
      entry.map &&
      !isTextureDisposed(entry.map) &&
      (!entry.bumpMap || !isTextureDisposed(entry.bumpMap)) &&
      (!entry.roughnessMap || !isTextureDisposed(entry.roughnessMap))
  );
}

function getOrCreatePresetOwnerSet(preset) {
  let owners = presetOwners.get(preset);
  if (!owners) {
    owners = new Set();
    presetOwners.set(preset, owners);
  }
  return owners;
}

function disposeTextureBundle(bundle) {
  if (!bundle || bundle.disposed) return;
  bundle.disposed = true;
  for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
    const entry = bundle[PLAYER_TEXTURE_KEYS[i]];
    if (!entry || entry.disposed) continue;
    entry.disposed = true;
    disposeTextureSafely(entry.map);
    disposeTextureSafely(entry.bumpMap);
    disposeTextureSafely(entry.roughnessMap);
  }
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

function hash2i(ix, iy, seed = 4219) {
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

  const ix0 = x0 < periodX ? x0 : x0 % periodX;
  const ix1 = ix0 + 1 < periodX ? ix0 + 1 : 0;
  const iy0 = y0 < periodY ? y0 : y0 % periodY;
  const iy1 = iy0 + 1 < periodY ? iy0 + 1 : 0;

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);
  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
}

function samplePeriodicFbm(u, v, basePeriod, octaves, seed, periodYScale = 1) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    const py = Math.max(1, Math.round(freq * periodYScale));
    sum += amp * samplePeriodicNoise(u, v, freq, py, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function writeRgbTexel(buf, offset, r, g, b) {
  buf[offset] = Math.round(clamp(r, 0.04, 1.0) * 255);
  buf[offset + 1] = Math.round(clamp(g, 0.04, 1.0) * 255);
  buf[offset + 2] = Math.round(clamp(b, 0.04, 1.0) * 255);
  buf[offset + 3] = 255;
}

function writeScalarTexel(buf, offset, val) {
  const byte = Math.round(clamp(val, 0.04, 0.99) * 255);
  buf[offset] = byte;
  buf[offset + 1] = byte;
  buf[offset + 2] = byte;
  buf[offset + 3] = 255;
}

function createPlayerDataTexture(bytes, width, height, srgb, presetSpec) {
  const tex = new THREE.DataTexture(
    bytes,
    width,
    height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.anisotropy = Math.max(1, presetSpec.anisotropyCap || 1);
  tex.userData = {
    ...(tex.userData || {}),
    isPlayerTexture: true,
    qualityPreset: presetSpec.id,
    isDisposed: false,
  };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function samplePeriodicGrid(grid, u, v, gridSize) {
  const mask = gridSize - 1;
  const fx = (u >= 0 && u < 1 ? u : ((u % 1) + 1) % 1) * gridSize;
  const fy = (v >= 0 && v < 1 ? v : ((v % 1) + 1) % 1) * gridSize;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const ix0 = x0 & mask;
  const ix1 = (ix0 + 1) & mask;
  const iy0 = y0 & mask;
  const iy1 = (iy0 + 1) & mask;
  const r0 = iy0 * gridSize;
  const r1 = iy1 * gridSize;
  const nx0 = grid[r0 + ix0] + (grid[r0 + ix1] - grid[r0 + ix0]) * tx;
  const nx1 = grid[r1 + ix0] + (grid[r1 + ix1] - grid[r1 + ix0]) * tx;
  return nx0 + (nx1 - nx0) * ty;
}

function createFbmGridPass(
  gridSize,
  basePeriod,
  octaves,
  seed,
  uOffset = 0,
  vOffset = 0,
  vScale = 1
) {
  const grid = new Float32Array(gridSize * gridSize);
  const inv = 1 / gridSize;
  return {
    grid,
    pass: {
      rows: gridSize,
      maxRowsPerSlice: 16,
      run(startY, endY) {
        for (let gy = startY; gy < endY; gy += 1) {
          const v = gy * inv * vScale + vOffset;
          const rowOff = gy * gridSize;
          for (let gx = 0; gx < gridSize; gx += 1) {
            grid[rowOff + gx] = samplePeriodicFbm(
              gx * inv + uOffset,
              v,
              basePeriod,
              octaves,
              seed
            );
          }
        }
      },
    },
  };
}

function createPlayerSurfaceSetup(surfaceKey, fbmGridSize) {
  if (surfaceKey === 'skin') {
    const undertone = createFbmGridPass(fbmGridSize, 4, 3, 1103);
    const capillary = createFbmGridPass(fbmGridSize, 6, 2, 1129, 0.19, 0.37);
    const warmth = createFbmGridPass(fbmGridSize, 3, 2, 1151, 0.23, 0.41);
    return {
      passes: [undertone.pass, capillary.pass, warmth.pass],
      grids: {
        undertoneGrid: undertone.grid,
        capillaryGrid: capillary.grid,
        warmthGrid: warmth.grid,
      },
    };
  }
  if (surfaceKey === 'hair') {
    const warp = createFbmGridPass(fbmGridSize, 3, 2, 2113, 0, 0, 0.35);
    const tonal = createFbmGridPass(fbmGridSize, 4, 2, 2207, 0.17, 0.31);
    return {
      passes: [warp.pass, tonal.pass],
      grids: {
        warpGrid: warp.grid,
        tonalGrid: tonal.grid,
      },
    };
  }
  if (surfaceKey === 'jacket') {
    const wear = createFbmGridPass(fbmGridSize, 3, 3, 3109);
    return {
      passes: [wear.pass],
      grids: { wearGrid: wear.grid },
    };
  }
  if (surfaceKey === 'trousers') {
    const brushed = createFbmGridPass(fbmGridSize, 4, 3, 4127);
    const patina = createFbmGridPass(fbmGridSize, 3, 2, 4177, 0.37, 0.19);
    return {
      passes: [brushed.pass, patina.pass],
      grids: {
        brushedGrid: brushed.grid,
        patinaGrid: patina.grid,
      },
    };
  }
  const crease = createFbmGridPass(fbmGridSize, 4, 3, 5189);
  return {
    passes: [crease.pass],
    grids: { creaseGrid: crease.grid },
  };
}

function createPlayerSurfacePassRunner(
  surfaceKey,
  fbmGridSize,
  grids,
  targetSize,
  writeAlbedo,
  writeBumpBuf,
  writeRoughBuf
) {
  const TWO_PI = Math.PI * 2;
  const invTarget = 1 / targetSize;

  if (surfaceKey === 'skin') {
    const { undertoneGrid, capillaryGrid, warmthGrid } = grids;
    const grainFreq = Math.max(14, Math.round(targetSize * 0.3));
    const poreFreq = Math.max(20, Math.round(targetSize * 0.44));

    return (startY, endY) => {
      for (let py = startY; py < endY; py += 1) {
        const v = py * invTarget;
        const rowOff = py * targetSize;
        for (let px = 0; px < targetSize; px += 1) {
          const u = px * invTarget;
          const off = (rowOff + px) * 4;
          const micro = hash2i(px, py, 7919) - 0.5;
          const undertone = samplePeriodicGrid(undertoneGrid, u, v, fbmGridSize);
          const capillary = samplePeriodicGrid(capillaryGrid, u, v, fbmGridSize);
          const warmth = samplePeriodicGrid(warmthGrid, u, v, fbmGridSize);
          const creaseDiag =
            Math.sin((u * 14 + v * 9 + undertone * 1.4) * TWO_PI) * 0.5 + 0.5;
          const microGrain = samplePeriodicNoise(u, v, grainFreq, grainFreq, 1181);
          const poreNoise = samplePeriodicNoise(
            u + 0.07,
            v + 0.13,
            poreFreq,
            poreFreq,
            1193
          );
          const poreIndent = smoothstep(0.76, 0.97, poreNoise);

          if (writeAlbedo) {
            const baseLum =
              0.972 +
              (undertone - 0.5) * 0.048 +
              (microGrain - 0.5) * 0.02 -
              poreIndent * 0.02 +
              micro * 0.005;
            const flush = (warmth - 0.5) * 0.055 + (capillary - 0.5) * 0.032;
            writeRgbTexel(
              writeAlbedo,
              off,
              baseLum * (1.012 + flush),
              baseLum * (0.986 - flush * 0.32),
              baseLum * (0.954 - flush * 0.78)
            );
          }
          if (writeBumpBuf) {
            const bumpVal = clamp(
              0.52 -
                poreIndent * 0.15 +
                (microGrain - 0.5) * 0.065 +
                (creaseDiag - 0.5) * 0.035 +
                micro * 0.014,
              0.28,
              0.72
            );
            writeScalarTexel(writeBumpBuf, off, bumpVal);
          }
          if (writeRoughBuf) {
            const roughVal = clamp(
              0.56 +
                (undertone - 0.5) * 0.065 +
                poreIndent * 0.045 -
                (warmth - 0.5) * 0.045 +
                micro * 0.012,
              0.46,
              0.68
            );
            writeScalarTexel(writeRoughBuf, off, roughVal);
          }
        }
      }
    };
  }

  if (surfaceKey === 'hair') {
    const { warpGrid, tonalGrid } = grids;
    const strandFreq = Math.max(22, Math.round(targetSize * 0.34));
    const fineStrandFreq = Math.max(30, Math.round(targetSize * 0.54));
    const bundleFreq = Math.max(9, Math.round(targetSize * 0.14));

    return (startY, endY) => {
      for (let py = startY; py < endY; py += 1) {
        const v = py * invTarget;
        const vFine = v * 0.1;
        const vBundle = v * 0.18;
        const rowOff = py * targetSize;
        for (let px = 0; px < targetSize; px += 1) {
          const u = px * invTarget;
          const off = (rowOff + px) * 4;
          const micro = hash2i(px, py, 7919) - 0.5;
          const strandWarp =
            samplePeriodicGrid(warpGrid, u, v, fbmGridSize) * 0.065;
          const primaryStrand =
            Math.sin((u * strandFreq + strandWarp * 8.0) * TWO_PI) * 0.5 + 0.5;
          const fineStrand = samplePeriodicNoise(
            u + strandWarp * 0.28,
            vFine,
            fineStrandFreq,
            5,
            2153
          );
          const bundleShade = samplePeriodicNoise(
            u + strandWarp * 0.18,
            vBundle,
            bundleFreq,
            4,
            2179
          );
          const tonalWave = samplePeriodicGrid(tonalGrid, u, v, fbmGridSize);
          const specArg = (v - 0.52 + (strandWarp - 0.03) * 1.4) / 0.24;
          const specularBand = Math.exp(-(specArg * specArg));

          if (writeAlbedo) {
            const lum =
              0.905 +
              (primaryStrand - 0.5) * 0.15 +
              (fineStrand - 0.5) * 0.15 +
              (bundleShade - 0.5) * 0.13 +
              (tonalWave - 0.5) * 0.075 +
              specularBand * 0.045 +
              micro * 0.016;
            writeRgbTexel(writeAlbedo, off, lum * 1.048, lum * 0.98, lum * 0.908);
          }
          if (writeBumpBuf) {
            const bumpVal = clamp(
              0.5 +
                (primaryStrand - 0.5) * 0.3 +
                (fineStrand - 0.5) * 0.25 +
                (bundleShade - 0.5) * 0.14 +
                micro * 0.02,
              0.14,
              0.88
            );
            writeScalarTexel(writeBumpBuf, off, bumpVal);
          }
          if (writeRoughBuf) {
            const roughVal = clamp(
              0.72 -
                (primaryStrand - 0.5) * 0.11 -
                specularBand * 0.08 +
                (bundleShade - 0.5) * 0.06 +
                micro * 0.015,
              0.54,
              0.84
            );
            writeScalarTexel(writeRoughBuf, off, roughVal);
          }
        }
      }
    };
  }

  if (surfaceKey === 'jacket') {
    const { wearGrid } = grids;
    const twillFreq = Math.max(16, Math.round(targetSize * 0.28));
    const ripstopPeriod = Math.max(4, Math.round(twillFreq / 4));
    const twillRad = twillFreq * TWO_PI;
    const ripRad = ripstopPeriod * Math.PI;

    return (startY, endY) => {
      for (let py = startY; py < endY; py += 1) {
        const v = py * invTarget;
        const ripV = smoothstep(0.92, 1.0, Math.abs(Math.cos(v * ripRad)));
        const rowOff = py * targetSize;
        for (let px = 0; px < targetSize; px += 1) {
          const u = px * invTarget;
          const off = (rowOff + px) * 4;
          const micro = hash2i(px, py, 7919) - 0.5;
          const twillDiag = Math.sin((u + v) * twillRad) * 0.5 + 0.5;
          const crossThread = Math.sin((u - v) * twillRad) * 0.5 + 0.5;
          const weave = twillDiag + (crossThread - twillDiag) * 0.24;
          const ripU = smoothstep(0.92, 1.0, Math.abs(Math.cos(u * ripRad)));
          const ripGrid = ripU > ripV ? ripU : ripV;
          const wearFbm = samplePeriodicGrid(wearGrid, u, v, fbmGridSize);

          if (writeAlbedo) {
            const lum =
              0.954 +
              (weave - 0.5) * 0.075 +
              ripGrid * 0.042 +
              (wearFbm - 0.5) * 0.052 +
              micro * 0.01;
            writeRgbTexel(writeAlbedo, off, lum * 0.976, lum * 0.993, lum * 1.018);
          }
          if (writeBumpBuf) {
            const bumpVal = clamp(
              0.5 +
                (weave - 0.5) * 0.25 +
                ripGrid * 0.14 +
                (wearFbm - 0.5) * 0.035 +
                micro * 0.016,
              0.2,
              0.82
            );
            writeScalarTexel(writeBumpBuf, off, bumpVal);
          }
          if (writeRoughBuf) {
            const roughVal = clamp(
              0.86 -
                (weave - 0.5) * 0.05 +
                (wearFbm - 0.5) * 0.035 +
                micro * 0.012,
              0.76,
              0.94
            );
            writeScalarTexel(writeRoughBuf, off, roughVal);
          }
        }
      }
    };
  }

  if (surfaceKey === 'trousers') {
    const { brushedGrid, patinaGrid } = grids;
    const weaveFreq = Math.max(16, Math.round(targetSize * 0.27));
    const weaveRad = weaveFreq * TWO_PI;

    return (startY, endY) => {
      for (let py = startY; py < endY; py += 1) {
        const v = py * invTarget;
        const weft = Math.sin(v * weaveRad) * 0.5 + 0.5;
        const weftPart = weft * 0.48;
        const rowOff = py * targetSize;
        for (let px = 0; px < targetSize; px += 1) {
          const u = px * invTarget;
          const off = (rowOff + px) * 4;
          const micro = hash2i(px, py, 7919) - 0.5;
          const warp = Math.sin(u * weaveRad) * 0.5 + 0.5;
          const canvas = warp * 0.52 + weftPart;
          const brushed = samplePeriodicGrid(brushedGrid, u, v, fbmGridSize);
          const sheenPatina = smoothstep(
            0.58,
            0.9,
            samplePeriodicGrid(patinaGrid, u, v, fbmGridSize)
          );

          if (writeAlbedo) {
            const lum =
              0.946 +
              (canvas - 0.5) * 0.072 +
              (brushed - 0.5) * 0.062 +
              sheenPatina * 0.032 +
              micro * 0.01;
            writeRgbTexel(writeAlbedo, off, lum * 1.005, lum, lum * 0.986);
          }
          if (writeBumpBuf) {
            const bumpVal = clamp(
              0.5 +
                (canvas - 0.5) * 0.22 +
                (brushed - 0.5) * 0.055 +
                micro * 0.016,
              0.22,
              0.8
            );
            writeScalarTexel(writeBumpBuf, off, bumpVal);
          }
          if (writeRoughBuf) {
            const roughVal = clamp(
              0.89 +
                sheenPatina * 0.03 +
                (brushed - 0.5) * 0.035 +
                micro * 0.012,
              0.81,
              0.96
            );
            writeScalarTexel(writeRoughBuf, off, roughVal);
          }
        }
      }
    };
  }

  // surfaceKey === 'leather'
  const { creaseGrid } = grids;
  const grainPeriod = Math.max(11, Math.round(targetSize * 0.2));
  const grainPeriodB = Math.round(grainPeriod * 1.6);

  return (startY, endY) => {
    for (let py = startY; py < endY; py += 1) {
      const v = py * invTarget;
      const vBurn = v * 0.4;
      const vOffset = v + 0.37;
      const rowOff = py * targetSize;
      for (let px = 0; px < targetSize; px += 1) {
        const u = px * invTarget;
        const off = (rowOff + px) * 4;
        const micro = hash2i(px, py, 7919) - 0.5;
        const pebbleA = samplePeriodicNoise(u, v, grainPeriod, grainPeriod, 5101);
        const pebbleB = samplePeriodicNoise(
          u + 0.21,
          vOffset,
          grainPeriodB,
          grainPeriodB,
          5147
        );
        const pebble = smoothstep(0.24, 0.78, pebbleA * 0.6 + pebbleB * 0.4);
        const crease = samplePeriodicGrid(creaseGrid, u, v, fbmGridSize);
        const burnish = smoothstep(
          0.8,
          0.97,
          samplePeriodicNoise(u * 1.15 + v * 0.25, vBurn, 14, 14, 5231)
        );

        if (writeAlbedo) {
          const lum =
            0.925 +
            (pebble - 0.5) * 0.105 +
            (crease - 0.5) * 0.07 +
            burnish * 0.065 +
            micro * 0.012;
          writeRgbTexel(
            writeAlbedo,
            off,
            lum * (1.032 + burnish * 0.032),
            lum * (0.992 + burnish * 0.015),
            lum * 0.935
          );
        }
        if (writeBumpBuf) {
          const bumpVal = clamp(
            0.5 +
              (pebble - 0.5) * 0.32 +
              (crease - 0.5) * 0.1 -
              burnish * 0.06 +
              micro * 0.018,
            0.16,
            0.86
          );
          writeScalarTexel(writeBumpBuf, off, bumpVal);
        }
        if (writeRoughBuf) {
          const roughVal = clamp(
            0.64 -
              (pebble - 0.5) * 0.1 -
              burnish * 0.11 +
              (crease - 0.5) * 0.065 +
              micro * 0.014,
            0.44,
            0.81
          );
          writeScalarTexel(writeRoughBuf, off, roughVal);
        }
      }
    }
  };
}

function createSurfaceBuffersBuilder(
  surfaceKey,
  presetSpec,
  { includeBump = true, includeRough = true } = {}
) {
  const size = presetSpec.albedoSize;
  const detailSize = presetSpec.detailSize;
  const sameDetailSize = detailSize === size;
  const albedo = new Uint8Array(size * size * 4);
  const bump = includeBump ? new Uint8Array(detailSize * detailSize * 4) : null;
  const rough = includeRough ? new Uint8Array(detailSize * detailSize * 4) : null;
  const fbmGridSize = Math.min(size, 64);
  const setup = createPlayerSurfaceSetup(surfaceKey, fbmGridSize);

  const passes = [...setup.passes];
  if (sameDetailSize) {
    passes.push({
      rows: size,
      maxRowsPerSlice: 16,
      run: createPlayerSurfacePassRunner(
        surfaceKey,
        fbmGridSize,
        setup.grids,
        size,
        albedo,
        bump,
        rough
      ),
    });
  } else {
    passes.push({
      rows: size,
      maxRowsPerSlice: 16,
      run: createPlayerSurfacePassRunner(
        surfaceKey,
        fbmGridSize,
        setup.grids,
        size,
        albedo,
        null,
        null
      ),
    });
    if (bump || rough) {
      passes.push({
        rows: detailSize,
        maxRowsPerSlice: 16,
        run: createPlayerSurfacePassRunner(
          surfaceKey,
          fbmGridSize,
          setup.grids,
          detailSize,
          null,
          bump,
          rough
        ),
      });
    }
  }

  return {
    passes,
    finalize() {
      return {
        map: createPlayerDataTexture(
          albedo,
          presetSpec.albedoSize,
          presetSpec.albedoSize,
          true,
          presetSpec
        ),
        bumpMap: bump
          ? createPlayerDataTexture(
              bump,
              presetSpec.detailSize,
              presetSpec.detailSize,
              false,
              presetSpec
            )
          : null,
        roughnessMap: rough
          ? createPlayerDataTexture(
              rough,
              presetSpec.detailSize,
              presetSpec.detailSize,
              false,
              presetSpec
            )
          : null,
        disposed: false,
      };
    },
  };
}

export function resolvePlayerTextureQualityPreset(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  return typeof qualityPreset === 'string' &&
    Object.prototype.hasOwnProperty.call(
      PLAYER_TEXTURE_QUALITY_PRESETS,
      qualityPreset
    )
    ? qualityPreset
    : DEFAULT_RENDER_QUALITY_PRESET;
}

function getOrCreatePresetBundleShell(preset) {
  let bundle = playerTexturePool.get(preset);
  if (bundle && bundle.disposed) {
    playerTexturePool.delete(preset);
    bundle = null;
  }
  if (!bundle) {
    const presetSpec = PLAYER_TEXTURE_QUALITY_PRESETS[preset];
    bundle = {
      qualityPreset: preset,
      presetSpec,
      disposed: false,
    };
    playerTexturePool.set(preset, bundle);
  }
  return bundle;
}

export function isPlayerTexturePresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  const bundle = playerTexturePool.get(preset);
  if (!bundle || bundle.disposed) return false;
  for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
    if (!isPlayerFamilyUsable(bundle[PLAYER_TEXTURE_KEYS[i]])) {
      return false;
    }
  }
  return true;
}

/**
 * Generates and caches a single procedural player texture family into the
 * shared preset pool synchronously.
 */
export function warmPlayerTextureFamily(surfaceKey, options = {}) {
  if (!PLAYER_TEXTURE_KEYS.includes(surfaceKey)) return null;
  const preset = resolvePlayerTextureQualityPreset(options?.qualityPreset);
  const bundle = getOrCreatePresetBundleShell(preset);
  if (isPlayerFamilyUsable(bundle[surfaceKey])) {
    touchPlayerPresetLru(preset);
    return bundle[surfaceKey];
  }

  const presetSpec = bundle.presetSpec;
  const playerMatFlags =
    RENDER_QUALITY_PRESETS[preset]?.playerMaterials ||
    RENDER_QUALITY_PRESETS[DEFAULT_RENDER_QUALITY_PRESET].playerMaterials;
  const includeBump = Boolean(playerMatFlags.enableBumpMap);
  const includeRough = Boolean(playerMatFlags.enableRoughnessMap);

  const builder = createSurfaceBuffersBuilder(surfaceKey, presetSpec, {
    includeBump,
    includeRough,
  });
  for (let i = 0; i < builder.passes.length; i += 1) {
    const pass = builder.passes[i];
    pass.run(0, pass.rows);
  }

  bundle[surfaceKey] = builder.finalize();
  touchPlayerPresetLru(preset);
  return bundle[surfaceKey];
}

/**
 * Cooperatively warms a single player texture family in genuinely bounded row
 * slices without blocking the Hermes UI thread. Deduplicates concurrent
 * requests for the same preset+family and skips GL texture allocation if
 * cancelled before completion.
 */
export async function warmPlayerTextureFamilyAsync(surfaceKey, options = {}) {
  if (!PLAYER_TEXTURE_KEYS.includes(surfaceKey)) return null;
  const preset = resolvePlayerTextureQualityPreset(options?.qualityPreset);
  const shouldCancel =
    typeof options?.shouldCancel === 'function' ? options.shouldCancel : null;
  const budgetMs = options?.budgetMs ?? 8;
  const inflightKey = `${preset}:${surfaceKey}`;

  const existingBundle = playerTexturePool.get(preset);
  if (existingBundle && !existingBundle.disposed && isPlayerFamilyUsable(existingBundle[surfaceKey])) {
    touchPlayerPresetLru(preset);
    return existingBundle[surfaceKey];
  }

  while (inFlightPlayerWarmers.has(inflightKey)) {
    const res = await inFlightPlayerWarmers.get(inflightKey);
    if (isPlayerFamilyUsable(res)) {
      touchPlayerPresetLru(preset);
      return res;
    }
    if (shouldCancel?.()) return null;
  }

  const cachedBundle = playerTexturePool.get(preset);
  if (cachedBundle && !cachedBundle.disposed && isPlayerFamilyUsable(cachedBundle[surfaceKey])) {
    touchPlayerPresetLru(preset);
    return cachedBundle[surfaceKey];
  }
  if (shouldCancel?.()) return null;

  const task = (async () => {
    const presetSpec = PLAYER_TEXTURE_QUALITY_PRESETS[preset];
    const playerMatFlags =
      RENDER_QUALITY_PRESETS[preset]?.playerMaterials ||
      RENDER_QUALITY_PRESETS[DEFAULT_RENDER_QUALITY_PRESET].playerMaterials;
    const includeBump = Boolean(playerMatFlags.enableBumpMap);
    const includeRough = Boolean(playerMatFlags.enableRoughnessMap);

    const builder = createSurfaceBuffersBuilder(surfaceKey, presetSpec, {
      includeBump,
      includeRough,
    });
    for (let i = 0; i < builder.passes.length; i += 1) {
      const pass = builder.passes[i];
      const ok = await runChunkedRowsAsync(pass.rows, pass.run, {
        shouldCancel,
        budgetMs,
        maxRowsPerSlice: pass.maxRowsPerSlice ?? 16,
        stepRows: 8,
      });
      if (!ok) {
        return null;
      }
    }
    if (shouldCancel?.()) {
      return null;
    }

    const bundle = getOrCreatePresetBundleShell(preset);
    if (isPlayerFamilyUsable(bundle[surfaceKey])) {
      touchPlayerPresetLru(preset);
      return bundle[surfaceKey];
    }

    bundle[surfaceKey] = builder.finalize();
    touchPlayerPresetLru(preset);
    return bundle[surfaceKey];
  })().finally(() => {
    if (inFlightPlayerWarmers.get(inflightKey) === task) {
      inFlightPlayerWarmers.delete(inflightKey);
    }
  });

  inFlightPlayerWarmers.set(inflightKey, task);
  return task;
}

export function getPlayerTextureSet(options = {}) {
  const preset = resolvePlayerTextureQualityPreset(options?.qualityPreset);
  const bundle = getOrCreatePresetBundleShell(preset);
  for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
    const key = PLAYER_TEXTURE_KEYS[i];
    if (!isPlayerFamilyUsable(bundle[key])) {
      warmPlayerTextureFamily(key, { qualityPreset: preset });
    }
  }
  touchPlayerPresetLru(preset);
  return bundle;
}

export function retainPlayerTexturePreset(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  ownerToken = null
) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  if (ownerToken !== null && ownerToken !== undefined) {
    getOrCreatePresetOwnerSet(preset).add(ownerToken);
  }
  touchPlayerPresetLru(preset);
  return preset;
}

export function releasePlayerTexturePreset(ownerToken, qualityPreset = null) {
  if (ownerToken === null || ownerToken === undefined) {
    return 0;
  }
  if (qualityPreset !== null && qualityPreset !== undefined) {
    const preset = resolvePlayerTextureQualityPreset(qualityPreset);
    const owners = presetOwners.get(preset);
    if (owners) {
      owners.delete(ownerToken);
      if (owners.size === 0) {
        presetOwners.delete(preset);
      }
      return owners.size;
    }
    return 0;
  }

  for (const [preset, owners] of presetOwners.entries()) {
    owners.delete(ownerToken);
    if (owners.size === 0) {
      presetOwners.delete(preset);
    }
  }
  return 0;
}

export function getPlayerTexturePresetRefCount(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  return presetOwners.get(preset)?.size || 0;
}

export function disposePlayerTexturePools(options = {}) {
  const force = Boolean(options?.force);

  if (force) {
    for (const bundle of playerTexturePool.values()) {
      disposeTextureBundle(bundle);
    }
    playerTexturePool.clear();
    presetOwners.clear();
    playerPresetLastUsed.clear();
    inFlightPlayerWarmers.clear();
    return;
  }

  for (const [preset, bundle] of playerTexturePool.entries()) {
    const refCount = presetOwners.get(preset)?.size || 0;
    if (refCount > 0) continue;
    disposeTextureBundle(bundle);
    playerTexturePool.delete(preset);
    presetOwners.delete(preset);
    playerPresetLastUsed.delete(preset);
  }
}

export function pruneUnusedPlayerTexturePools(
  keepPreset = null,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  const resolvedKeep =
    typeof keepPreset === 'string' &&
    Object.prototype.hasOwnProperty.call(
      PLAYER_TEXTURE_QUALITY_PRESETS,
      keepPreset
    )
      ? keepPreset
      : null;
  if (resolvedKeep) {
    touchPlayerPresetLru(resolvedKeep);
  }

  const safeCap = Math.max(1, Math.floor(Number(maxPresets) || 1));
  if (playerTexturePool.size <= safeCap) {
    return 0;
  }

  const evictable = [];
  for (const [preset, bundle] of playerTexturePool.entries()) {
    if (resolvedKeep && preset === resolvedKeep) continue;
    const refCount = presetOwners.get(preset)?.size || 0;
    if (refCount > 0) continue;
    evictable.push({
      preset,
      bundle,
      lastUsed: playerPresetLastUsed.get(preset) || 0,
    });
  }
  evictable.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let currentCount = playerTexturePool.size;
  for (let i = 0; i < evictable.length && currentCount > safeCap; i += 1) {
    const target = evictable[i];
    disposeTextureBundle(target.bundle);
    playerTexturePool.delete(target.preset);
    presetOwners.delete(target.preset);
    playerPresetLastUsed.delete(target.preset);
    currentCount -= 1;
    pruned += 1;
  }
  return pruned;
}

export function getPlayerTexturePoolStats() {
  let textures = 0;
  for (const bundle of playerTexturePool.values()) {
    if (!bundle || bundle.disposed) continue;
    for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
      const entry = bundle[PLAYER_TEXTURE_KEYS[i]];
      if (!isPlayerFamilyUsable(entry)) continue;
      if (entry.map) textures += 1;
      if (entry.bumpMap) textures += 1;
      if (entry.roughnessMap) textures += 1;
    }
  }
  return {
    presetsCached: playerTexturePool.size,
    textures,
  };
}

registerSharedPoolClearer(() => disposePlayerTexturePools({ force: true }));
registerTextureAnisotropySyncer((updateTex) => {
  for (const bundle of playerTexturePool.values()) {
    if (!bundle || bundle.disposed) continue;
    for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
      const entry = bundle[PLAYER_TEXTURE_KEYS[i]];
      if (!isPlayerFamilyUsable(entry)) continue;
      updateTex(entry.map);
      updateTex(entry.bumpMap);
      updateTex(entry.roughnessMap);
    }
  }
});
