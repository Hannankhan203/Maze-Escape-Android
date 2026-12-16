import * as THREE from 'three';
import { createRng } from '../../utils/rng';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import {
  FACE_ALL,
  FACE_BOT,
  FACE_NEG_X,
  FACE_NEG_Z,
  FACE_POS_X,
  FACE_POS_Z,
  FACE_TOP,
  buildMergedBoxesWithCulling,
  mergeIndexedGeometries,
} from './geometryOptimization';
import { getMazeSurfaceTextureSet } from './mazeSurfaceTextures';
import { getGalvanizedMetalTextureSet } from './buildCeilingVents';
import {
  isElevatorPortalEnabled,
  isElevatorShaftsEnabled,
  resolveElevatorShaftCutouts,
  ELEVATOR_SHAFT_CONFIG as SCENERY_SHAFT_CONFIG,
} from './buildElevatorScenery';
import {
  MAX_CACHED_QUALITY_PRESETS,
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  disposeTextureSafely,
  getActiveSharedPoolOwnerCount,
  isSharedResource,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  registerTextureAnisotropySyncer,
} from './sharedResources';

/**
 * Prop #21 — Vertical Elevator Shaft Interiors for THE ABYSS Android.
 *
 * Adds authentic industrial-horror shaft interior architecture inside the
 * Start (22.8m) and Extraction (25.4m) hoistways built by `buildElevatorScenery.js`
 * without altering cabin travel, doorway kinematics, threshold ramps,
 * `elevatorColliders`, or the shared floor-height solver:
 * - Baked vertex-color depth visibility (`computeShaftDepthVisibility`) paired
 *   with native `scene.fog` (zero `onBeforeCompile` GLSL patches)
 * - Pure `Uint8Array` helical wire-rope `DataTexture` triplet & 4-band stencil
 *   plaque atlas (`B-04`..`B-01`) (zero `CanvasTexture`)
 * - Slab-edge cutout throat framing (`3.60..4.44m`) + portal-to-soffit ribs
 * - Profiled T-guide rails, splice fishplates, bolts, wall anchor backing
 *   plates, standoff brackets, and forged rail clips
 * - Concrete collar ledges, ring I-beams, corner stanchions, and diagonal bracing
 * - Grooved machined upper sheaves, deflection sheaves, traction drive unit
 *   (exit), counterweight guide rails, broken/frayed upper start cables,
 *   traveling cable loops, and overspeed governor + weighted tensioner
 * - Magnetic limit-switch vane rail + switches, East wall service ladder,
 *   inspection access hatches, EMT conduit risers + junction boxes
 * - 4 blind hoistway landing alcoves (`B-04`..`B-01`) with sills, jambs,
 *   lintels, bi-parting sealed doors, interlocks, and UV-mapped plaques
 * - Deterministic independent-RNG concrete weathering: pour joints, cold seams,
 *   formwork panel lines, form-tie cone holes, spall pockets + exposed rebar,
 *   primary & fine branching cracks, and primary & fine RGBA stain streaks
 * - Practical die-cast bulkhead service lamps + exit status LED collar strips
 *   (`0` extra `THREE.PointLight`s; respects quality presets & `reducedMotion`)
 */

export const ELEVATOR_SHAFT_CONFIG = Object.freeze({
  cutoutHalfSpan: SCENERY_SHAFT_CONFIG?.cutoutHalfSpan ?? 1.54,
  soffitY: SCENERY_SHAFT_CONFIG?.soffitY ?? 3.6,
  ceilingTopY: 4.44,
  startShaftTopY: SCENERY_SHAFT_CONFIG?.startShaftTopY ?? 22.8,
  exitShaftTopY: SCENERY_SHAFT_CONFIG?.exitShaftTopY ?? 25.4,
  fadeStartY: SCENERY_SHAFT_CONFIG?.fadeStartY ?? 5.0,
  fadeEndY: SCENERY_SHAFT_CONFIG?.fadeEndY ?? 18.4,
  minVisibility: SCENERY_SHAFT_CONFIG?.minVisibility ?? 0.04,
  // Strict 0.10m annular safety gap (`|x|,|z| >= 1.454m`) clears ±1.44m cabins
  cabinSafeHalfSpan: 1.454,
  // Min Y above max start/exit crosshead height for overhead mechanical decks
  startOverheadClearY: 13.0,
  exitOverheadClearY: 15.8,
});

export const ELEVATOR_SHAFT_PALETTE = Object.freeze({
  concreteLedge: 0x202d40,
  spallConcrete: 0x2a394e,
  cavityConcrete: 0x131b26,
  rebarSteel: 0x523124,
  frameSteel: 0x3b485b,
  rustSteel: 0x4b3830,
  galvanizedConduit: 0x526174,
  railMachinedSteel: 0x627388,
  machinedBronze: 0x735b3a,
  cableSteel: 0x444f5c,
  hazardAmber: 0xa6742b,
  blindDoorSteel: 0x2c3747,
  crackFissure: 0x0b1018,
  stainBase: 0xffffff,
  serviceBulbAmber: 0xd99b52,
  serviceBulbCool: 0x8bbad9,
  serviceBulbDead: 0x1e2530,
  exitLockedGlow: 0xf43f5e,
  exitUnlockedGlow: 0x34d399,
  exitDoorsClosingGlow: 0xf59e0b,
});

export function computeShaftDepthVisibility(y) {
  const { fadeStartY, fadeEndY, minVisibility } = ELEVATOR_SHAFT_CONFIG;
  if (!Number.isFinite(y) || y <= fadeStartY) return 1.0;
  if (y >= fadeEndY) return minVisibility;
  const t = (y - fadeStartY) / (fadeEndY - fadeStartY);
  const smooth = t * t * (3 - 2 * t);
  return 1.0 - smooth * (1.0 - minVisibility);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createHash(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function getAnisotropyCap(qualityPreset) {
  const preset = normalizeQualityPreset(qualityPreset);
  return RENDER_QUALITY_PRESETS[preset]?.textures?.anisotropyCap ?? 1;
}

// ===========================================================================
// POOLED PROCEDURAL DATA TEXTURES (ZERO CanvasTexture)
// ===========================================================================

const wireRopeTexPool = new Map();
const plaqueAtlasPool = new Map();
const poolPresetLastUsed = new Map();
let poolLruSeq = 0;

function touchPoolLru(presetId) {
  poolLruSeq += 1;
  poolPresetLastUsed.set(presetId, poolLruSeq);
}

function createDataTex(data, width, height, { srgb, anisotropy, qualityPreset, wrapS = THREE.RepeatWrapping, wrapT = THREE.RepeatWrapping }) {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  tex.flipY = false;
  tex.userData = { qualityPreset, isDisposed: false };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function isWireRopeSetUsable(bundle) {
  return Boolean(
    bundle &&
      !bundle.disposed &&
      bundle.map &&
      !isTextureDisposed(bundle.map) &&
      (!bundle.roughnessMap || !isTextureDisposed(bundle.roughnessMap)) &&
      (!bundle.bumpMap || !isTextureDisposed(bundle.bumpMap))
  );
}

export function getWireRopeTextureSet(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const existing = wireRopeTexPool.get(presetId);
  if (isWireRopeSetUsable(existing)) {
    touchPoolLru(presetId);
    return existing;
  }
  if (existing) {
    disposeTextureSafely(existing.map);
    disposeTextureSafely(existing.roughnessMap);
    disposeTextureSafely(existing.bumpMap);
    wireRopeTexPool.delete(presetId);
  }

  const size = 64;
  const useDetail = presetId !== 'performance';
  const anisotropy = getAnisotropyCap(presetId);
  const albedo = new Uint8Array(size * size * 4);
  const rough = useDetail ? new Uint8Array(size * size * 4) : null;
  const bump = useDetail ? new Uint8Array(size * size * 4) : null;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // 6x19 helical wire rope strands + fine wire twist
      const phase = (u * 6.0 + v * 4.0) * Math.PI * 2;
      const strand = Math.sin(phase);
      const wire = Math.sin((u * 24.0 - v * 12.0) * Math.PI * 2);
      const groove = clamp(0.5 + strand * 0.34 + wire * 0.12, 0.08, 0.96);
      const grease = createHash(x >> 1, y >> 1, 913) * 0.14;
      const base = clamp(0.32 + groove * 0.42 - grease, 0.12, 0.88);
      const p = (y * size + x) * 4;
      albedo[p] = Math.round(base * 222);
      albedo[p + 1] = Math.round(base * 228);
      albedo[p + 2] = Math.round(base * 238);
      albedo[p + 3] = 255;

      if (useDetail) {
        const rv = Math.round(clamp(0.42 + (1 - groove) * 0.38 + grease * 0.5, 0.18, 0.95) * 255);
        rough[p] = rv;
        rough[p + 1] = rv;
        rough[p + 2] = rv;
        rough[p + 3] = 255;
        const bv = Math.round(groove * 255);
        bump[p] = bv;
        bump[p + 1] = bv;
        bump[p + 2] = bv;
        bump[p + 3] = 255;
      }
    }
  }

  const bundle = {
    qualityPreset: presetId,
    disposed: false,
    map: createDataTex(albedo, size, size, { srgb: true, anisotropy, qualityPreset: presetId }),
    roughnessMap: useDetail
      ? createDataTex(rough, size, size, { srgb: false, anisotropy, qualityPreset: presetId })
      : null,
    bumpMap: useDetail
      ? createDataTex(bump, size, size, { srgb: false, anisotropy, qualityPreset: presetId })
      : null,
  };
  wireRopeTexPool.set(presetId, bundle);
  touchPoolLru(presetId);
  return bundle;
}

// 5x7 crisp stencil pixel font for floor plaques B-04 .. B-01
const STENCIL_GLYPHS = Object.freeze({
  B: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10001',
    '10001',
    '11110',
  ],
  '-': [
    '00000',
    '00000',
    '00000',
    '11111',
    '00000',
    '00000',
    '00000',
  ],
  0: [
    '01110',
    '10001',
    '10011',
    '10101',
    '11001',
    '10001',
    '01110',
  ],
  1: [
    '00100',
    '01100',
    '00100',
    '00100',
    '00100',
    '00100',
    '01110',
  ],
  2: [
    '01110',
    '10001',
    '00001',
    '00110',
    '01000',
    '10000',
    '11111',
  ],
  3: [
    '11110',
    '00001',
    '00001',
    '01110',
    '00001',
    '00001',
    '11110',
  ],
  4: [
    '00010',
    '00110',
    '01010',
    '10010',
    '11111',
    '00010',
    '00010',
  ],
});

function sampleStencilText(text, nx, ny) {
  // nx, ny inside plaque band [0..1]
  if (nx < 0.14 || nx > 0.86 || ny < 0.22 || ny > 0.78) return 0;
  const chars = text.length;
  const totalCols = chars * 6 - 1;
  const fx = ((nx - 0.14) / 0.72) * totalCols;
  const fy = ((ny - 0.22) / 0.56) * 7;
  const charIdx = Math.floor(fx / 6);
  const localCol = Math.floor(fx - charIdx * 6);
  const row = Math.floor(fy);
  if (charIdx < 0 || charIdx >= chars || localCol < 0 || localCol >= 5 || row < 0 || row >= 7) {
    return 0;
  }
  const glyph = STENCIL_GLYPHS[text[charIdx]];
  if (!glyph) return 0;
  return glyph[row][localCol] === '1' ? 1 : 0;
}

export function getShaftPlaqueAtlasTexture(
  kind = 'start',
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const safeKind = kind === 'exit' ? 'exit' : 'start';
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `${safeKind}:${presetId}`;
  const cached = plaqueAtlasPool.get(key);
  if (cached && !cached.disposed && cached.map && !isTextureDisposed(cached.map)) {
    touchPoolLru(presetId);
    return cached.map;
  }
  if (cached) {
    disposeTextureSafely(cached.map);
    plaqueAtlasPool.delete(key);
  }

  const size = presetId === 'performance' ? 128 : 256;
  const data = new Uint8Array(size * size * 4);
  const labels = ['B-04', 'B-03', 'B-02', 'B-01'];
  const bandH = size / 4;
  const anisotropy = getAnisotropyCap(presetId);
  const isStart = safeKind === 'start';

  for (let y = 0; y < size; y += 1) {
    const bandIdx = Math.min(3, Math.floor(y / bandH));
    const bandY = (y - bandIdx * bandH) / bandH;
    const label = labels[bandIdx];

    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const border = nx < 0.04 || nx > 0.96 || bandY < 0.09 || bandY > 0.91;
      const stripe = Math.floor((nx + bandY * 0.5) * 14) % 2 === 0;
      const grime = (createHash(x >> 1, y >> 1, isStart ? 301 : 709) - 0.5) * (isStart ? 0.2 : 0.1);
      const stencil = sampleStencilText(label, nx, bandY);

      let r;
      let g;
      let b;
      if (border) {
        r = stripe ? (isStart ? 118 : 164) : 34;
        g = stripe ? (isStart ? 82 : 116) : 38;
        b = stripe ? (isStart ? 36 : 44) : 46;
      } else if (stencil > 0.5) {
        r = isStart ? 196 : 228;
        g = isStart ? 174 : 224;
        b = isStart ? 140 : 210;
      } else {
        r = isStart ? 56 : 46;
        g = isStart ? 48 : 56;
        b = isStart ? 44 : 68;
      }

      const shade = clamp(1 + grime, 0.68, 1.15);
      const p = (y * size + x) * 4;
      data[p] = clamp(Math.round(r * shade), 0, 255);
      data[p + 1] = clamp(Math.round(g * shade), 0, 255);
      data[p + 2] = clamp(Math.round(b * shade), 0, 255);
      data[p + 3] = 255;
    }
  }

  const tex = createDataTex(data, size, size, {
    srgb: true,
    anisotropy,
    qualityPreset: presetId,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });
  plaqueAtlasPool.set(key, { qualityPreset: presetId, disposed: false, map: tex });
  touchPoolLru(presetId);
  return tex;
}

export function isElevatorShaftPresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const rope = wireRopeTexPool.get(presetId);
  const startPlaque = plaqueAtlasPool.get(`start:${presetId}`);
  const exitPlaque = plaqueAtlasPool.get(`exit:${presetId}`);
  return Boolean(
    isWireRopeSetUsable(rope) &&
      startPlaque &&
      !startPlaque.disposed &&
      startPlaque.map &&
      !isTextureDisposed(startPlaque.map) &&
      exitPlaque &&
      !exitPlaque.disposed &&
      exitPlaque.map &&
      !isTextureDisposed(exitPlaque.map)
  );
}

export function warmElevatorShaftPools(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  return {
    rope: getWireRopeTextureSet(presetId),
    startPlaque: getShaftPlaqueAtlasTexture('start', presetId),
    exitPlaque: getShaftPlaqueAtlasTexture('exit', presetId),
  };
}

export function disposeElevatorShaftPools() {
  for (const bundle of wireRopeTexPool.values()) {
    if (!bundle || bundle.disposed) continue;
    bundle.disposed = true;
    disposeTextureSafely(bundle.map);
    disposeTextureSafely(bundle.roughnessMap);
    disposeTextureSafely(bundle.bumpMap);
  }
  wireRopeTexPool.clear();

  for (const entry of plaqueAtlasPool.values()) {
    if (!entry || entry.disposed) continue;
    entry.disposed = true;
    disposeTextureSafely(entry.map);
  }
  plaqueAtlasPool.clear();
  poolPresetLastUsed.clear();
}

export function pruneUnusedElevatorShaftPools(
  keepPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const keepPresetId = normalizeQualityPreset(keepPreset);
  touchPoolLru(keepPresetId);
  const safeCap = Math.max(1, Math.floor(maxPresets || MAX_CACHED_QUALITY_PRESETS));

  const presets = new Set();
  for (const key of wireRopeTexPool.keys()) presets.add(key);
  for (const entry of plaqueAtlasPool.values()) {
    if (entry?.qualityPreset) presets.add(entry.qualityPreset);
  }
  if (presets.size <= safeCap) return 0;

  const candidates = [];
  for (const pid of presets) {
    if (pid === keepPresetId) continue;
    candidates.push({ presetId: pid, lastUsed: poolPresetLastUsed.get(pid) || 0 });
  }
  candidates.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let remaining = presets.size;
  for (let i = 0; i < candidates.length && remaining > safeCap; i += 1) {
    const pid = candidates[i].presetId;
    const rope = wireRopeTexPool.get(pid);
    if (rope) {
      rope.disposed = true;
      disposeTextureSafely(rope.map);
      disposeTextureSafely(rope.roughnessMap);
      disposeTextureSafely(rope.bumpMap);
      wireRopeTexPool.delete(pid);
    }
    for (const [k, entry] of plaqueAtlasPool.entries()) {
      if (entry?.qualityPreset === pid) {
        entry.disposed = true;
        disposeTextureSafely(entry.map);
        plaqueAtlasPool.delete(k);
      }
    }
    poolPresetLastUsed.delete(pid);
    remaining -= 1;
    pruned += 1;
  }
  return pruned;
}

export function getElevatorShaftPoolStats() {
  return {
    wireRopeEntries: wireRopeTexPool.size,
    plaqueAtlasEntries: plaqueAtlasPool.size,
  };
}

registerSharedPoolClearer(disposeElevatorShaftPools);
registerTextureAnisotropySyncer((anisotropyCap) => {
  const cap = Math.max(1, Number(anisotropyCap) || 1);
  for (const bundle of wireRopeTexPool.values()) {
    if (!bundle || bundle.disposed) continue;
    const presetMax = getAnisotropyCap(bundle.qualityPreset);
    const next = Math.min(cap, presetMax);
    if (bundle.map && bundle.map.anisotropy !== next) {
      bundle.map.anisotropy = next;
      bundle.map.needsUpdate = true;
    }
    if (bundle.roughnessMap && bundle.roughnessMap.anisotropy !== next) {
      bundle.roughnessMap.anisotropy = next;
      bundle.roughnessMap.needsUpdate = true;
    }
    if (bundle.bumpMap && bundle.bumpMap.anisotropy !== next) {
      bundle.bumpMap.anisotropy = next;
      bundle.bumpMap.needsUpdate = true;
    }
  }
  for (const entry of plaqueAtlasPool.values()) {
    if (!entry || entry.disposed || !entry.map) continue;
    const presetMax = getAnisotropyCap(entry.qualityPreset);
    const next = Math.min(cap, presetMax);
    if (entry.map.anisotropy !== next) {
      entry.map.anisotropy = next;
      entry.map.needsUpdate = true;
    }
  }
});

// ===========================================================================
// GEOMETRY ACCUMULATORS & DEPTH SHADING HELPERS
// ===========================================================================

function applyDepthVertexColors(geo, { shade = 1.0, tintRgb = null, yOffset = 0 } = {}) {
  if (!geo || !geo.attributes?.position) return geo;
  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const tr = tintRgb ? tintRgb[0] : 1.0;
  const tg = tintRgb ? tintRgb[1] : 1.0;
  const tb = tintRgb ? tintRgb[2] : 1.0;

  for (let i = 0; i < count; i += 1) {
    const vis = computeShaftDepthVisibility(pos.getY(i) + yOffset) * shade;
    colors[i * 3] = vis * tr;
    colors[i * 3 + 1] = vis * tg;
    colors[i * 3 + 2] = vis * tb;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function makePositionedGeo(baseGeo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shade = 1.0, tintRgb = null } = {}) {
  const g = baseGeo.clone ? baseGeo.clone() : baseGeo;
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  return applyDepthVertexColors(g, { shade, tintRgb });
}

function pushDepthBox(boxes, spec) {
  const vis = computeShaftDepthVisibility(spec.cy);
  const baseShade = spec.shade ?? 1.0;
  boxes.push({
    ...spec,
    shade: baseShade * vis,
  });
}

/**
 * Emits a curved `TubeGeometry` with radius tapering or constant radius and
 * baked shaft depth visibility colors.
 */
function buildDepthTubeGeometry(points, radius = 0.012, tubularSegments = 8, radialSegments = 5, shade = 1.0, tintRgb = null) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return applyDepthVertexColors(geo, { shade, tintRgb });
}

/**
 * Emits a chamfered concrete/steel flange triangle prism or ribbon strip for
 * cracks, spalls, or corner gussets into raw RGB/RGBA buffers.
 */
function createTriAccumulator(withAlpha = false) {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    indices: [],
    vCount: 0,
    withAlpha,
  };
}

function pushAccTri(acc, p0, p1, p2, normal, c0, c1, c2, uv0 = [0, 0], uv1 = [1, 0], uv2 = [0, 1]) {
  const base = acc.vCount;
  acc.positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  acc.normals.push(
    normal[0], normal[1], normal[2],
    normal[0], normal[1], normal[2],
    normal[0], normal[1], normal[2]
  );
  acc.uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
  if (acc.withAlpha) {
    acc.colors.push(
      c0[0], c0[1], c0[2], c0[3],
      c1[0], c1[1], c1[2], c1[3],
      c2[0], c2[1], c2[2], c2[3]
    );
  } else {
    acc.colors.push(
      c0[0], c0[1], c0[2],
      c1[0], c1[1], c1[2],
      c2[0], c2[1], c2[2]
    );
  }
  acc.indices.push(base, base + 1, base + 2);
  acc.vCount += 3;
}

function finalizeTriAccumulator(acc) {
  if (!acc || acc.vCount === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(acc.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uvs, 2));
  geo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(acc.colors, acc.withAlpha ? 4 : 3)
  );
  geo.setIndex(acc.indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function makeWallPoint(wallId, u, y, depthOutward = 0.002) {
  const halfInner = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan; // 1.54
  const d = halfInner - depthOutward;
  if (wallId === 'north') return { pos: [u, y, -d], normal: [0, 0, 1], right: [1, 0, 0] };
  if (wallId === 'south') return { pos: [-u, y, d], normal: [0, 0, -1], right: [-1, 0, 0] };
  if (wallId === 'west') return { pos: [-d, y, -u], normal: [1, 0, 0], right: [0, 0, -1] };
  return { pos: [d, y, u], normal: [-1, 0, 0], right: [0, 0, 1] };
}

function pushWallQuad(acc, wallId, u0, y0, u1, y1, depth = 0.002, rgb = [1, 1, 1], alphas = [1, 1, 1, 1]) {
  const pBL = makeWallPoint(wallId, u0, y0, depth);
  const pBR = makeWallPoint(wallId, u1, y0, depth);
  const pTR = makeWallPoint(wallId, u1, y1, depth);
  const pTL = makeWallPoint(wallId, u0, y1, depth);
  const vBL = computeShaftDepthVisibility(y0);
  const vTL = computeShaftDepthVisibility(y1);
  const cBL = [rgb[0] * vBL, rgb[1] * vBL, rgb[2] * vBL, alphas[0]];
  const cBR = [rgb[0] * vBL, rgb[1] * vBL, rgb[2] * vBL, alphas[1]];
  const cTR = [rgb[0] * vTL, rgb[1] * vTL, rgb[2] * vTL, alphas[2]];
  const cTL = [rgb[0] * vTL, rgb[1] * vTL, rgb[2] * vTL, alphas[3]];
  pushAccTri(acc, pBL.pos, pBR.pos, pTR.pos, pBL.normal, cBL, cBR, cTR, [0, 0], [1, 0], [1, 1]);
  pushAccTri(acc, pBL.pos, pTR.pos, pTL.pos, pBL.normal, cBL, cTR, cTL, [0, 0], [1, 1], [0, 1]);
}

// ===========================================================================
// SHAFT COMPONENT BUILDERS (START & EXIT, STRICTLY >= 1.454m CAB CLEARANCE)
// ===========================================================================

function buildThroatAndPortalContinuity(kind, rng, bags) {
  const isStart = kind === 'start';
  const soffitY = ELEVATOR_SHAFT_CONFIG.soffitY; // 3.60
  const ceilingTopY = ELEVATOR_SHAFT_CONFIG.ceilingTopY; // 4.44
  const halfInner = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan; // 1.54
  const throatSpan = ceilingTopY - soffitY; // 0.84
  const throatCy = (soffitY + ceilingTopY) * 0.5; // 4.02

  // 1. Cutout throat slab-edge concrete liners (3.60..4.44m, recessed cleanly at ±1.515m)
  const linerWalls = [
    { cx: 0, cy: throatCy, cz: -halfInner + 0.024, sx: halfInner * 1.98, sy: throatSpan, sz: 0.048, cullFaces: FACE_NEG_Z },
    { cx: 0, cy: throatCy, cz: halfInner - 0.024, sx: halfInner * 1.98, sy: throatSpan, sz: 0.048, cullFaces: FACE_POS_Z },
    { cx: -halfInner + 0.024, cy: throatCy, cz: 0, sx: 0.048, sy: throatSpan, sz: halfInner * 1.92, cullFaces: FACE_NEG_X },
    { cx: halfInner - 0.024, cy: throatCy, cz: 0, sx: 0.048, sy: throatSpan, sz: halfInner * 1.92, cullFaces: FACE_POS_X },
  ];
  for (let i = 0; i < linerWalls.length; i += 1) {
    pushDepthBox(bags.concreteBoxes, {
      ...linerWalls[i],
      shade: isStart ? 0.78 : 0.88,
    });
  }

  // 2. Throat sill & upper soffit transition trim (y = 3.62 & y = 4.42, clearing ±1.44 cabin!)
  const trimOffsets = [soffitY + 0.03, ceilingTopY - 0.03];
  for (let t = 0; t < trimOffsets.length; t += 1) {
    const ty = trimOffsets[t];
    const shade = isStart ? 0.8 : 0.92;
    const boxes = isStart ? bags.rustBoxes : bags.steelBoxes;
    pushDepthBox(boxes, { cx: 0, cy: ty, cz: -1.495, sx: 2.98, sy: 0.05, sz: 0.07, shade });
    pushDepthBox(boxes, { cx: 0, cy: ty, cz: 1.495, sx: 2.98, sy: 0.05, sz: 0.07, shade });
    pushDepthBox(boxes, { cx: -1.495, cy: ty, cz: 0, sx: 0.07, sy: 0.05, sz: 2.92, shade });
    pushDepthBox(boxes, { cx: 1.495, cy: ty, cz: 0, sx: 0.07, sy: 0.05, sz: 2.92, shade });
  }

  // 3. Portal-to-soffit continuity vertical ribs (y = 2.84..3.60, at ±1.495 clearing ±1.44 cab & existing H-columns at ±1.66)
  const ribPositions = [
    [-1.495, -0.78],
    [1.495, -0.78],
    [-1.495, 0.78],
    [1.495, 0.78],
    [-0.78, -1.495],
    [0.78, -1.495],
    [-0.78, 1.495],
    [0.78, 1.495],
  ];
  for (let i = 0; i < ribPositions.length; i += 1) {
    const [rx, rz] = ribPositions[i];
    pushDepthBox(bags.steelBoxes, {
      cx: rx,
      cy: 3.22,
      cz: rz,
      sx: 0.06,
      sy: 0.76,
      sz: 0.06,
      shade: isStart ? 0.76 : 0.9,
      cullFaces: FACE_TOP | FACE_BOT,
    });
  }

  // 4. Cutout curb styling: fractured concrete spall pockets + exposed rebar on Start; clean gussets on Exit
  if (isStart) {
    const walls = ['north', 'south', 'west', 'east'];
    for (let w = 0; w < walls.length; w += 1) {
      const wallId = walls[w];
      const spallCount = 3;
      for (let s = 0; s < spallCount; s += 1) {
        const u = lerp(-1.12, 1.12, (s + 0.5) / spallCount + (rng() - 0.5) * 0.14);
        const y = lerp(soffitY + 0.14, ceilingTopY - 0.12, rng());
        const pw = 0.24 + rng() * 0.22;
        const ph = 0.16 + rng() * 0.14;
        const wp = makeWallPoint(wallId, u, y, 0.048);
        const rotY = wallId === 'north' ? 0 : wallId === 'south' ? Math.PI : wallId === 'west' ? Math.PI * 0.5 : -Math.PI * 0.5;
        pushDepthBox(bags.spallBoxes, {
          cx: wp.pos[0],
          cy: wp.pos[1],
          cz: wp.pos[2],
          sx: pw,
          sy: ph,
          sz: 0.036,
          ry: rotY,
          rz: (rng() - 0.5) * 0.22,
          shade: 0.74 + rng() * 0.18,
        });

        // Exposed bent rebar rod protruding max 0.045m from curb spall (remains >= 1.455m from center!)
        const pStart = makeWallPoint(wallId, u - pw * 0.28, y - ph * 0.15, 0.046);
        const pMid = makeWallPoint(wallId, u, y + (rng() - 0.5) * 0.04, 0.072);
        const pEnd = makeWallPoint(wallId, u + pw * 0.28, y + ph * 0.12, 0.046);
        bags.rebarGeos.push(
          buildDepthTubeGeometry(
            [
              new THREE.Vector3(...pStart.pos),
              new THREE.Vector3(...pMid.pos),
              new THREE.Vector3(...pEnd.pos),
            ],
            0.0085,
            6,
            4,
            0.9
          )
        );
      }
    }
  } else {
    // Exit reinforced steel angle corner gussets around throat (y = 3.66..4.38)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushDepthBox(bags.steelBoxes, {
          cx: sx * 1.498,
          cy: throatCy,
          cz: sz * 1.498,
          sx: 0.064,
          sy: 0.76,
          sz: 0.064,
          shade: 0.94,
          cullFaces: FACE_TOP | FACE_BOT,
        });
      }
    }
  }
}

function buildShaftStructuralSteelAndRails(kind, topY, qualityPreset, bags) {
  const isStart = kind === 'start';
  const baseY = ELEVATOR_SHAFT_CONFIG.soffitY; // 3.60
  const halfInner = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan; // 1.54
  const railZClamp = 0.095;
  const baySpacing = 2.6;
  const wallBoxType = isStart ? bags.rustBoxes : bags.steelBoxes;

  // 1. Concrete horizontal collar ledges every 2nd bay (clearance >= 1.462m)
  for (let y = baseY + 2.4; y < topY - 1.4; y += 5.2) {
    const ledges = [
      { cx: 0, cy: y, cz: -1.502, sx: 2.98, sy: 0.12, sz: 0.076, cullFaces: FACE_NEG_Z },
      { cx: 0, cy: y, cz: 1.502, sx: 2.98, sy: 0.12, sz: 0.076, cullFaces: FACE_POS_Z },
      { cx: -1.502, cy: y, cz: 0, sx: 0.076, sy: 0.12, sz: 2.92, cullFaces: FACE_NEG_X },
      { cx: 1.502, cy: y, cz: 0, sx: 0.076, sy: 0.12, sz: 2.92, cullFaces: FACE_POS_X },
    ];
    for (let i = 0; i < ledges.length; i += 1) {
      pushDepthBox(bags.concreteBoxes, { ...ledges[i], shade: isStart ? 0.8 : 0.9 });
    }
  }

  // 2. Corner steel vertical stanchions tucked inside walls (`|x|,|z| = 1.495`, span 0.08 -> min inner = 1.455m)
  const totalH = topY - baseY;
  const midY = baseY + totalH * 0.5;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushDepthBox(bags.steelBoxes, {
        cx: sx * 1.495,
        cy: midY,
        cz: sz * 1.495,
        sx: 0.075,
        sy: totalH,
        sz: 0.075,
        shade: isStart ? 0.78 : 0.92,
        cullFaces: FACE_TOP | FACE_BOT,
      });
    }
  }

  // 3. Multi-tier steel ring I-beams & diagonal wall cross-bracing rods
  for (let y = baseY + 1.5; y < topY - 1.2; y += baySpacing) {
    // Wall tie-back anchor plates + standoff brackets flanking scenery guide rails at ±1.46
    for (const sx of [-1, 1]) {
      // Anchor backing plate bolted against concrete wall
      pushDepthBox(wallBoxType, {
        cx: sx * 1.528,
        cy: y,
        cz: 0,
        sx: 0.022,
        sy: 0.24,
        sz: 0.36,
        shade: 0.88,
        cullFaces: sx < 0 ? FACE_NEG_X : FACE_POS_X,
      });
      // Standoff flange clips on +/-Z sides of existing guide rail core (clear of z ∈ [-0.07..+0.07] & ±1.44 cab)
      for (const fz of [-railZClamp, railZClamp]) {
        pushDepthBox(bags.railBoxes, {
          cx: sx * 1.488,
          cy: y,
          cz: fz,
          sx: 0.068,
          sy: 0.09,
          sz: 0.036,
          shade: 0.94,
        });
      }

      // Splice fishplates + bolts on staggered joints
      if (Math.round((y - baseY) / baySpacing) % 2 === 1) {
        pushDepthBox(bags.railBoxes, {
          cx: sx * 1.468,
          cy: y + baySpacing * 0.5,
          cz: 0.088,
          sx: 0.044,
          sy: 0.34,
          sz: 0.022,
          shade: 0.96,
        });
        pushDepthBox(bags.railBoxes, {
          cx: sx * 1.468,
          cy: y + baySpacing * 0.5,
          cz: -0.088,
          sx: 0.044,
          sy: 0.34,
          sz: 0.022,
          shade: 0.96,
        });
        // Fine bolt heads (balanced/high)
        for (const byOff of [-0.11, -0.04, 0.04, 0.11]) {
          pushDepthBox(bags.fineMetalBoxes, {
            cx: sx * 1.468,
            cy: y + baySpacing * 0.5 + byOff,
            cz: 0.104,
            sx: 0.018,
            sy: 0.018,
            sz: 0.012,
            shade: 1.0,
          });
        }
      }
    }

    // Ring I-beam wall girts on all 4 walls (min inner face |coord| = 1.462m)
    const girtBoxes = [
      { cx: 0, cy: y, cz: -1.498, sx: 2.94, sy: 0.08, sz: 0.072, cullFaces: FACE_NEG_Z },
      { cx: 0, cy: y, cz: 1.498, sx: 2.94, sy: 0.08, sz: 0.072, cullFaces: FACE_POS_Z },
      { cx: -1.498, cy: y, cz: 0, sx: 0.072, sy: 0.08, sz: 2.92, cullFaces: FACE_NEG_X },
      { cx: 1.498, cy: y, cz: 0, sx: 0.072, sy: 0.08, sz: 2.92, cullFaces: FACE_POS_X },
    ];
    for (let g = 0; g < girtBoxes.length; g += 1) {
      pushDepthBox(bags.steelBoxes, { ...girtBoxes[g], shade: isStart ? 0.78 : 0.92 });
    }

    // Diagonal cross-bracing tension bars tucked against East/West walls (`x = ±1.51m`) on alternating bays
    const nextY = y + baySpacing;
    if (nextY < topY - 1.2 && qualityPreset !== 'performance') {
      const diagLen = Math.hypot(2.2, baySpacing);
      const angle = Math.atan2(2.2, baySpacing);
      const midDiagY = (y + nextY) * 0.5;
      for (const sx of [-1, 1]) {
        pushDepthBox(bags.fineMetalBoxes, {
          cx: sx * 1.512,
          cy: midDiagY,
          cz: 0,
          sx: 0.022,
          sy: diagLen,
          sz: 0.036,
          rx: sx > 0 ? angle : -angle,
          shade: 0.84,
        });
      }
    }
  }

  // 4. Rear Counterweight Guide Rails on Exit shaft (`x = ±0.62, z = 1.49` clearing ±1.44 cabin AND [-0.53..+0.53] cw!)
  if (!isStart) {
    for (const cx of [-0.62, 0.62]) {
      // Machined T-rail flange along rear wall
      pushDepthBox(bags.railBoxes, {
        cx,
        cy: midY,
        cz: 1.494,
        sx: 0.056,
        sy: totalH - 0.4,
        sz: 0.068,
        shade: 0.95,
        cullFaces: FACE_POS_Z | FACE_TOP | FACE_BOT,
      });
      for (let y = baseY + 1.5; y < topY - 1.2; y += baySpacing) {
        pushDepthBox(bags.steelBoxes, {
          cx,
          cy: y,
          cz: 1.518,
          sx: 0.16,
          sy: 0.1,
          sz: 0.04,
          shade: 0.9,
          cullFaces: FACE_POS_Z,
        });
      }
    }
  }

  // 5. Machined Rail Nose Wear Strip backing outside existing guide rails (`|x| = 1.512` wall side)
  for (const sx of [-1, 1]) {
    pushDepthBox(bags.railBoxes, {
      cx: sx * (halfInner - 0.022),
      cy: midY,
      cz: 0,
      sx: 0.044,
      sy: totalH,
      sz: 0.18,
      shade: 0.88,
      cullFaces: FACE_TOP | FACE_BOT | (sx < 0 ? FACE_NEG_X : FACE_POS_X),
    });
  }
}

function buildSheavesTractionAndCables(kind, topY, rng, qualityPreset, bags) {
  const isStart = kind === 'start';
  const baseY = ELEVATOR_SHAFT_CONFIG.soffitY; // 3.60
  const scenerySheaveY = topY - 0.85;

  // 1. Precision pillow-block bearing saddles & split flanges flanking existing scenery sheaves at scenerySheaveY
  for (const sx of [-0.18, 0.18]) {
    for (const side of [-0.075, 0.075]) {
      pushDepthBox(bags.sheaveSteelBoxes, {
        cx: sx + side,
        cy: scenerySheaveY + 0.08,
        cz: 0,
        sx: 0.038,
        sy: 0.24,
        sz: 0.34,
        shade: 0.92,
      });
    }
    // Machined bronze bearing cap & grooved outer rim ring flanking existing 0.24m sheave cylinder
    const rimGeo = new THREE.TorusGeometry(0.245, 0.022, 6, 16);
    rimGeo.rotateY(Math.PI * 0.5);
    bags.sheaveSteelGeos.push(makePositionedGeo(rimGeo, { x: sx, y: scenerySheaveY, z: 0, shade: 0.96 }));
    rimGeo.dispose();

    const bossGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 8);
    bossGeo.rotateZ(Math.PI * 0.5);
    bags.bronzeGeos.push(makePositionedGeo(bossGeo, { x: sx, y: scenerySheaveY, z: 0, shade: 1.0 }));
    bossGeo.dispose();
  }

  // 2. Deflection & Overhead Machine Deck (strictly ABOVE cabin max roof travel!)
  const machineBeamY = isStart ? 16.4 : 17.8;
  const deflectorY = isStart ? 13.8 : 16.2;

  // Heavy twin I-beam bedplate across X
  for (const bz of [-0.26, 0.26]) {
    pushDepthBox(bags.steelBoxes, {
      cx: 0,
      cy: machineBeamY,
      cz: bz,
      sx: 2.94,
      sy: 0.22,
      sz: 0.14,
      shade: isStart ? 0.78 : 0.94,
    });
  }

  // Deflector beam + grooved secondary sheave wheel at deflectorY (offset in Z so hoist cables pass freely)
  pushDepthBox(bags.steelBoxes, {
    cx: 0,
    cy: deflectorY + 0.18,
    cz: -0.78,
    sx: 2.92,
    sy: 0.16,
    sz: 0.18,
    shade: 0.88,
  });
  const defWheel = new THREE.CylinderGeometry(0.26, 0.26, 0.1, 14);
  defWheel.rotateZ(Math.PI * 0.5);
  bags.sheaveSteelGeos.push(makePositionedGeo(defWheel, { x: 0, y: deflectorY, z: -0.78, shade: 0.94 }));
  defWheel.dispose();

  const defRopeWrap = new THREE.CylinderGeometry(0.272, 0.272, 0.072, 14);
  defRopeWrap.rotateZ(Math.PI * 0.5);
  bags.ropeGeos.push(makePositionedGeo(defRopeWrap, { x: 0, y: deflectorY, z: -0.78, shade: 0.95 }));
  defRopeWrap.dispose();

  if (!isStart) {
    // Exit shaft overhead geared traction machine assembly seated on machineBeamY
    const motorHousing = new THREE.CylinderGeometry(0.32, 0.32, 0.78, 12);
    motorHousing.rotateZ(Math.PI * 0.5);
    bags.sheaveSteelGeos.push(
      makePositionedGeo(motorHousing, { x: -0.44, y: machineBeamY + 0.42, z: 0.0, shade: 0.96 })
    );
    motorHousing.dispose();

    // Brake drum & gearcase
    const brakeDrum = new THREE.CylinderGeometry(0.22, 0.22, 0.24, 10);
    brakeDrum.rotateZ(Math.PI * 0.5);
    bags.bronzeGeos.push(
      makePositionedGeo(brakeDrum, { x: 0.14, y: machineBeamY + 0.36, z: 0.0, shade: 0.98 })
    );
    brakeDrum.dispose();

    // Main drive bedplate & traction pedestal
    pushDepthBox(bags.sheaveSteelBoxes, {
      cx: -0.1,
      cy: machineBeamY + 0.14,
      cz: 0,
      sx: 1.48,
      sy: 0.09,
      sz: 0.68,
      shade: 0.95,
    });
  } else {
    // Start shaft: fractured abandoned traction housing & severed cable bundles ABOVE max cab travel (y >= 13.0)
    pushDepthBox(bags.rustBoxes, {
      cx: 0.25,
      cy: machineBeamY + 0.24,
      cz: -0.18,
      sx: 0.92,
      sy: 0.34,
      sz: 0.48,
      rz: -0.06,
      shade: 0.82,
    });

    // Severed curved wire-rope whips dangling from upper sheaves down to y >= 13.0m (safe above 11.14m spawn roof)
    const whipOffsets = [
      [-0.52, -0.42, 13.4],
      [0.48, -0.35, 14.2],
      [-0.38, 0.52, 15.1],
      [0.56, 0.46, 13.6],
    ];
    for (let i = 0; i < whipOffsets.length; i += 1) {
      const [wx, wz, minWhipY] = whipOffsets[i];
      const topAnchorY = scenerySheaveY - 0.15;
      const midY = lerp(minWhipY, topAnchorY, 0.48);
      const pts = [
        new THREE.Vector3(wx, topAnchorY, wz),
        new THREE.Vector3(wx + (rng() - 0.5) * 0.18, midY, wz + (rng() - 0.5) * 0.18),
        new THREE.Vector3(wx + (rng() - 0.5) * 0.28, minWhipY, wz + (rng() - 0.5) * 0.28),
      ];
      bags.ropeGeos.push(buildDepthTubeGeometry(pts, 0.015, 7, 5, 0.92));
    }
  }

  // 3. Wall-hugging Traveling Cable Loop & Emergency Auxiliary Cables (`|coord| >= 1.48m` safe of ±1.44m cab!)
  const travBottomY = baseY + 0.8;
  const travTopY = topY - 1.8;
  const travPts = [];
  const travSegs = qualityPreset === 'performance' ? 6 : 10;
  for (let i = 0; i <= travSegs; i += 1) {
    const u = i / travSegs;
    const py = lerp(travBottomY, travTopY, u);
    const waveZ = Math.sin(u * Math.PI * 3.5) * 0.12;
    const waveX = isStart ? 1.495 - Math.sin(u * Math.PI * 2) * 0.025 : 1.505;
    travPts.push(new THREE.Vector3(waveX, py, -0.46 + waveZ));
  }
  bags.ropeGeos.push(buildDepthTubeGeometry(travPts, 0.019, travSegs * 2, 5, 0.88));

  // Secondary counterweight / hoist auxiliary vertical wire ropes tucked close to rear wall (z = 1.47, x = ±0.36)
  for (const ax of [-0.36, 0.36]) {
    const ropeLen = topY - 1.2 - (baseY + 0.5);
    const cyl = new THREE.CylinderGeometry(0.012, 0.012, ropeLen, 5);
    bags.ropeGeos.push(
      makePositionedGeo(cyl, {
        x: ax,
        y: baseY + 0.5 + ropeLen * 0.5,
        z: 1.478,
        shade: isStart ? 0.78 : 0.92,
      })
    );
    cyl.dispose();
  }

  // 4. Overspeed Governor Assembly + Tensioner Sheave (tucked at x = -0.98, z = 1.492 — clear of ±0.53 CW and ±1.44 cab!)
  const govX = -0.98;
  const govZ = 1.492;
  const govTopY = isStart ? 18.6 : 20.4;
  const govBotY = baseY + 0.95;

  // Governor mounting bracket + wheel
  pushDepthBox(bags.steelBoxes, {
    cx: govX,
    cy: govTopY + 0.18,
    cz: 1.508,
    sx: 0.34,
    sy: 0.12,
    sz: 0.062,
    shade: 0.92,
  });
  const govTopWheel = new THREE.CylinderGeometry(0.17, 0.17, 0.044, 12);
  govTopWheel.rotateX(Math.PI * 0.5);
  bags.sheaveSteelGeos.push(makePositionedGeo(govTopWheel, { x: govX, y: govTopY, z: govZ, shade: 0.98 }));
  govTopWheel.dispose();

  // Flyball governor weight cap
  const govCap = new THREE.CylinderGeometry(0.065, 0.08, 0.12, 8);
  bags.bronzeGeos.push(makePositionedGeo(govCap, { x: govX + 0.14, y: govTopY + 0.04, z: govZ, shade: 1.0 }));
  govCap.dispose();

  // Lower tensioner pulley + iron weight block (min z >= 1.468 -> strictly clear of ±1.44 cab)
  const govBotWheel = new THREE.CylinderGeometry(0.14, 0.14, 0.042, 10);
  govBotWheel.rotateX(Math.PI * 0.5);
  bags.sheaveSteelGeos.push(makePositionedGeo(govBotWheel, { x: govX, y: govBotY, z: govZ, shade: 0.94 }));
  govBotWheel.dispose();
  pushDepthBox(bags.rustBoxes, {
    cx: govX,
    cy: govBotY - 0.24,
    cz: govZ,
    sx: 0.18,
    sy: 0.22,
    sz: 0.046,
    shade: 0.9,
  });

  // Up/down governor rope runs
  const govSpan = govTopY - govBotY;
  const govLoopMidY = govBotY + govSpan * 0.5;
  for (const gxOff of [-0.14, 0.14]) {
    const govRope = new THREE.CylinderGeometry(0.008, 0.008, govSpan, 5);
    bags.ropeGeos.push(
      makePositionedGeo(govRope, { x: govX + gxOff, y: govLoopMidY, z: govZ, shade: 0.92 })
    );
    govRope.dispose();
  }
}

function buildShaftInfrastructureAndLandings(kind, topY, qualityPreset, bags) {
  const isStart = kind === 'start';
  const baseY = ELEVATOR_SHAFT_CONFIG.soffitY; // 3.60
  const halfInner = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan; // 1.54

  // 1. Magnetic Limit-Switch Cam Rail & Leveling Switches along West wall (`x = -1.505, z = -0.34`, min X = -1.485 -> clear of -1.44 cab)
  const vaneH = topY - baseY - 1.2;
  const vaneCy = baseY + 0.6 + vaneH * 0.5;
  pushDepthBox(bags.conduitBoxes, {
    cx: -1.516,
    cy: vaneCy,
    cz: -0.36,
    sx: 0.036,
    sy: vaneH,
    sz: 0.055,
    shade: 0.9,
    cullFaces: FACE_NEG_X | FACE_TOP | FACE_BOT,
  });

  // 2. Service Inspection Ladder on East wall (`x = 1.494, z = 0.52`, min inner = 1.466 -> clear of ±1.44 cab!)
  const ladderTop = topY - 1.5;
  const ladderH = ladderTop - (baseY + 0.3);
  const ladderCy = baseY + 0.3 + ladderH * 0.5;
  for (const szOff of [-0.18, 0.18]) {
    pushDepthBox(bags.steelBoxes, {
      cx: 1.498,
      cy: ladderCy,
      cz: 0.52 + szOff,
      sx: 0.042,
      sy: ladderH,
      sz: 0.028,
      shade: isStart ? 0.8 : 0.92,
      cullFaces: FACE_TOP | FACE_BOT,
    });
  }
  const rungCount = Math.floor(ladderH / 0.34);
  for (let r = 0; r < rungCount; r += 1) {
    const ry = baseY + 0.45 + r * 0.34;
    if (qualityPreset === 'performance' && r % 2 === 1) continue;
    const rungGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.36, 5);
    rungGeo.rotateX(Math.PI * 0.5);
    bags.fineMetalGeos.push(makePositionedGeo(rungGeo, { x: 1.496, y: ry, z: 0.52, shade: 0.92 }));
    rungGeo.dispose();
  }

  // 3. Galvanized Vertical EMT Conduit Risers, Stand-off Clamps & Junction Boxes (`|coord| >= 1.472m`)
  const risers = [
    { x: -1.508, z: 0.48 },
    { x: 1.508, z: -0.92 },
  ];
  for (let i = 0; i < risers.length; i += 1) {
    const r = risers[i];
    const rLen = topY - baseY - 0.8;
    const tube = new THREE.CylinderGeometry(0.022, 0.022, rLen, 6);
    bags.conduitGeos.push(
      makePositionedGeo(tube, { x: r.x, y: baseY + 0.4 + rLen * 0.5, z: r.z, shade: 0.95 })
    );
    tube.dispose();

    for (let jy = baseY + 2.1; jy < topY - 1.6; jy += 3.6) {
      pushDepthBox(bags.conduitBoxes, {
        cx: r.x > 0 ? 1.504 : -1.504,
        cy: jy,
        cz: r.z,
        sx: 0.064,
        sy: 0.22,
        sz: 0.16,
        shade: 0.95,
      });
    }
  }

  // 4. Four Blind Hoistway Landing Alcoves (`B-04`, `B-03`, `B-02`, `B-01`) on North (`-Z`) wall (all z <= -1.464m, safe of -1.44 cab)
  const landingLevels = [
    { y: 6.2, bandIdx: 0 },
    { y: 10.6, bandIdx: 1 },
    { y: 15.0, bandIdx: 2 },
    { y: 19.4, bandIdx: 3 },
  ];

  for (let l = 0; l < landingLevels.length; l += 1) {
    const lvl = landingLevels[l];
    if (lvl.y + 2.4 > topY - 1.0) continue;

    // Limit switch cam box per floor on West wall
    pushDepthBox(bags.conduitBoxes, {
      cx: -1.504,
      cy: lvl.y + 1.15,
      cz: -0.36,
      sx: 0.062,
      sy: 0.16,
      sz: 0.12,
      shade: 0.98,
    });
    pushDepthBox(bags.hazardBoxes, {
      cx: -1.482,
      cy: lvl.y + 1.15,
      cz: -0.36,
      sx: 0.018,
      sy: 0.09,
      sz: 0.05,
      shade: 1.0,
    });

    // Sill plate
    pushDepthBox(bags.hazardBoxes, {
      cx: 0,
      cy: lvl.y,
      cz: -1.502,
      sx: 2.08,
      sy: 0.055,
      sz: 0.072,
      shade: isStart ? 0.74 : 0.92,
      cullFaces: FACE_NEG_Z,
    });
    // Doorway jambs + header lintel
    pushDepthBox(bags.steelBoxes, {
      cx: -0.96,
      cy: lvl.y + 1.08,
      cz: -1.506,
      sx: 0.12,
      sy: 2.1,
      sz: 0.064,
      shade: 0.88,
      cullFaces: FACE_NEG_Z,
    });
    pushDepthBox(bags.steelBoxes, {
      cx: 0.96,
      cy: lvl.y + 1.08,
      cz: -1.506,
      sx: 0.12,
      sy: 2.1,
      sz: 0.064,
      shade: 0.88,
      cullFaces: FACE_NEG_Z,
    });
    pushDepthBox(bags.steelBoxes, {
      cx: 0,
      cy: lvl.y + 2.18,
      cz: -1.504,
      sx: 2.06,
      sy: 0.14,
      sz: 0.068,
      shade: 0.9,
      cullFaces: FACE_NEG_Z,
    });

    // Bi-parting sealed hoistway door leaves + horizontal stiffener bar & interlock box
    for (const dx of [-0.43, 0.43]) {
      pushDepthBox(bags.blindDoorBoxes, {
        cx: dx,
        cy: lvl.y + 1.06,
        cz: -1.522,
        sx: 0.82,
        sy: 2.04,
        sz: 0.032,
        shade: isStart ? 0.78 : 0.92,
        cullFaces: FACE_NEG_Z,
      });
    }
    // Diagonal weld/lock bar + interlock pickup roller clutch
    pushDepthBox(bags.rustBoxes, {
      cx: 0,
      cy: lvl.y + 1.12,
      cz: -1.494,
      sx: 1.56,
      sy: 0.055,
      sz: 0.024,
      rz: isStart ? -0.04 : 0,
      shade: 0.9,
    });
    pushDepthBox(bags.steelBoxes, {
      cx: 0.68,
      cy: lvl.y + 1.94,
      cz: -1.488,
      sx: 0.18,
      sy: 0.22,
      sz: 0.042,
      shade: 0.92,
    });

    // UV-mapped level ID plaque (B-04..B-01) mounted cleanly on North lintel header (z = -1.466m)
    const vTop = lvl.bandIdx * 0.25 + 0.015;
    const vBot = (lvl.bandIdx + 1) * 0.25 - 0.015;
    const vis = computeShaftDepthVisibility(lvl.y + 2.18);
    const pw = 0.46;
    const ph = 0.16;
    const py = lvl.y + 2.18;
    const pz = -(halfInner - 0.072);
    const pAcc = bags.plaqueAcc;
    pushAccTri(
      pAcc,
      [-pw * 0.5, py - ph * 0.5, pz],
      [pw * 0.5, py - ph * 0.5, pz],
      [pw * 0.5, py + ph * 0.5, pz],
      [0, 0, 1],
      [vis, vis, vis],
      [vis, vis, vis],
      [vis, vis, vis],
      [0.02, vBot],
      [0.98, vBot],
      [0.98, vTop]
    );
    pushAccTri(
      pAcc,
      [-pw * 0.5, py - ph * 0.5, pz],
      [pw * 0.5, py + ph * 0.5, pz],
      [-pw * 0.5, py + ph * 0.5, pz],
      [0, 0, 1],
      [vis, vis, vis],
      [vis, vis, vis],
      [vis, vis, vis],
      [0.02, vBot],
      [0.98, vTop],
      [0.02, vTop]
    );

    // Bolted service inspection hatch plate on South (`+Z`) wall on alternating levels
    if (l % 2 === 1) {
      pushDepthBox(bags.steelBoxes, {
        cx: 0.72,
        cy: lvl.y + 0.85,
        cz: 1.516,
        sx: 0.48,
        sy: 0.58,
        sz: 0.036,
        shade: 0.88,
        cullFaces: FACE_POS_Z,
      });
    }
  }
}

function appendShaftConcreteWeathering(kind, topY, rng, qualityPreset, bags) {
  const isStart = kind === 'start';
  const baseY = ELEVATOR_SHAFT_CONFIG.soffitY;
  const walls = ['north', 'south', 'west', 'east'];

  // 1. Concrete lift pour seams & formwork horizontal lines
  const liftStep = isStart ? 2.4 : 2.8;
  for (let y = baseY + 1.2; y < topY - 1.0; y += liftStep) {
    for (let w = 0; w < walls.length; w += 1) {
      const wallId = walls[w];
      pushWallQuad(bags.stainPrimaryAcc, wallId, -1.42, y - 0.022, 1.42, y + 0.022, 0.004, [0.18, 0.22, 0.28], [0.06, 0.06, 0.45, 0.45]);
    }
  }

  // 2. Form-tie cone holes + rusty weep stain trails
  const tieRows = Math.floor((topY - baseY - 2.0) / 2.2);
  for (let r = 0; r < tieRows; r += 1) {
    const ty = baseY + 1.8 + r * 2.2 + (rng() - 0.5) * 0.16;
    for (let w = 0; w < walls.length; w += 1) {
      const wallId = walls[w];
      for (const tu of [-0.92, 0.92]) {
        const conePt = makeWallPoint(wallId, tu, ty, 0.008);
        const rotY = wallId === 'north' ? 0 : wallId === 'south' ? Math.PI : wallId === 'west' ? Math.PI * 0.5 : -Math.PI * 0.5;
        pushDepthBox(bags.crackBoxes, {
          cx: conePt.pos[0],
          cy: conePt.pos[1],
          cz: conePt.pos[2],
          sx: 0.048,
          sy: 0.048,
          sz: 0.014,
          ry: rotY,
          shade: 0.72,
        });
        // Feathered vertical weep streak below form-tie cone
        if (rng() < (isStart ? 0.78 : 0.48)) {
          const streakLen = 0.48 + rng() * 0.95;
          const acc = rng() < 0.6 ? bags.stainPrimaryAcc : bags.stainFineAcc;
          pushWallQuad(
            acc,
            wallId,
            tu - 0.045,
            Math.max(baseY + 0.1, ty - streakLen),
            tu + 0.045,
            ty,
            0.005,
            isStart ? [0.22, 0.16, 0.12] : [0.14, 0.19, 0.24],
            [0.0, 0.0, 0.52, 0.52]
          );
        }
      }
    }
  }

  // 3. Localized shaft-wall spall cavities + exposed rebar pockets (heavier on Start)
  const spallSites = isStart ? 10 : 5;
  for (let i = 0; i < spallSites; i += 1) {
    const wallId = walls[Math.floor(rng() * walls.length)];
    const u = lerp(-1.12, 1.12, rng());
    // Avoid blocking the center guide rails at West/East u≈0 or North blind door center
    const safeU = (wallId === 'west' || wallId === 'east') && Math.abs(u) < 0.25 ? (u < 0 ? -0.68 : 0.68) : u;
    const sy = lerp(baseY + 1.4, topY - 2.4, rng());
    const sw = 0.24 + rng() * 0.34;
    const sh = 0.18 + rng() * 0.26;
    const rotY = wallId === 'north' ? 0 : wallId === 'south' ? Math.PI : wallId === 'west' ? Math.PI * 0.5 : -Math.PI * 0.5;
    const pt = makeWallPoint(wallId, safeU, sy, 0.012);
    pushDepthBox(bags.spallBoxes, {
      cx: pt.pos[0],
      cy: pt.pos[1],
      cz: pt.pos[2],
      sx: sw,
      sy: sh,
      sz: 0.022,
      ry: rotY,
      rz: (rng() - 0.5) * 0.25,
      shade: isStart ? 0.72 : 0.82,
    });
    if (isStart && i % 2 === 0) {
      const pA = makeWallPoint(wallId, safeU - sw * 0.28, sy, 0.024);
      const pB = makeWallPoint(wallId, safeU + sw * 0.28, sy + (rng() - 0.5) * 0.04, 0.024);
      bags.rebarGeos.push(
        buildDepthTubeGeometry([new THREE.Vector3(...pA.pos), new THREE.Vector3(...pB.pos)], 0.008, 4, 4, 0.88)
      );
    }
  }

  // 4. Branching Crack Networks (primary always visible; fine tagged for balanced/high)
  const crackClusters = isStart ? 14 : 8;
  for (let c = 0; c < crackClusters; c += 1) {
    const wallId = walls[Math.floor(rng() * walls.length)];
    let u = lerp(-1.15, 1.15, rng());
    let y = lerp(baseY + 0.8, topY - 2.0, rng());
    const primarySegs = 4 + Math.floor(rng() * 3);
    for (let s = 0; s < primarySegs; s += 1) {
      const du = (rng() - 0.5) * 0.38;
      const dy = (rng() - 0.35) * 0.44;
      const uNext = clamp(u + du, -1.36, 1.36);
      const yNext = clamp(y + dy, baseY + 0.15, topY - 0.6);
      const p0 = makeWallPoint(wallId, u, y, 0.007);
      const p1 = makeWallPoint(wallId, uNext, yNext, 0.007);
      const len = Math.hypot(p1.pos[0] - p0.pos[0], p1.pos[1] - p0.pos[1], p1.pos[2] - p0.pos[2]);
      if (len > 0.04) {
        const mx = (p0.pos[0] + p1.pos[0]) * 0.5;
        const my = (p0.pos[1] + p1.pos[1]) * 0.5;
        const mz = (p0.pos[2] + p1.pos[2]) * 0.5;
        const rotY = wallId === 'north' ? 0 : wallId === 'south' ? Math.PI : wallId === 'west' ? Math.PI * 0.5 : -Math.PI * 0.5;
        const dx = (wallId === 'north' || wallId === 'south') ? p1.pos[0] - p0.pos[0] : p1.pos[2] - p0.pos[2];
        const angle = Math.atan2(yNext - y, (wallId === 'south' || wallId === 'west') ? -dx : dx);
        pushDepthBox(bags.crackBoxes, {
          cx: mx,
          cy: my,
          cz: mz,
          sx: len,
          sy: 0.016,
          sz: 0.009,
          ry: rotY,
          rz: angle,
          shade: 0.86,
        });

        // Secondary fine offshoot
        if (qualityPreset !== 'performance' && rng() < 0.65) {
          pushDepthBox(bags.fineCrackBoxes, {
            cx: mx + (rng() - 0.5) * 0.04,
            cy: my + (rng() - 0.5) * 0.06,
            cz: mz,
            sx: len * 0.62,
            sy: 0.009,
            sz: 0.007,
            ry: rotY,
            rz: angle + (rng() < 0.5 ? 0.58 : -0.58),
            shade: 0.82,
          });
        }
      }
      u = uNext;
      y = yNext;
    }
  }
}

function buildBulkheadServiceFixtures(kind, topY, rng, highContrast, bags) {
  const isStart = kind === 'start';
  const baseY = ELEVATOR_SHAFT_CONFIG.soffitY;
  const fixtureHeights = isStart
    ? [5.4, 9.8, 14.2, 18.6]
    : [6.0, 10.4, 14.8, 19.2, 22.8];

  const fixtures = [];
  for (let i = 0; i < fixtureHeights.length; i += 1) {
    const fy = fixtureHeights[i];
    if (fy >= topY - 1.2) continue;
    const isEast = i % 2 === 0;
    const fx = isEast ? 1.504 : -1.504;
    const fz = isEast ? -0.58 : 0.58;
    const vis = computeShaftDepthVisibility(fy);

    // Die-cast shroud & protective wire guard cage (stayed >= 1.466m clear of ±1.44m cab!)
    pushDepthBox(bags.steelBoxes, {
      cx: fx,
      cy: fy,
      cz: fz,
      sx: 0.056,
      sy: 0.26,
      sz: 0.16,
      shade: 0.88,
    });
    pushDepthBox(bags.steelBoxes, {
      cx: fx + (isEast ? -0.022 : 0.022),
      cy: fy + 0.11,
      cz: fz,
      sx: 0.048,
      sy: 0.028,
      sz: 0.17,
      shade: 0.94,
    });

    // Individual emissive lens mesh (ZERO PointLights — driven by syncElevatorShaftsLighting)
    let mode = 'steady';
    if (isStart) {
      const roll = rng();
      mode = roll < 0.34 ? 'out' : roll < 0.72 ? 'flicker' : 'brownout';
    } else if (i === 1 || i === 3) {
      mode = 'brownout';
    }
    const baseHex = mode === 'out'
      ? ELEVATOR_SHAFT_PALETTE.serviceBulbDead
      : isStart
        ? ELEVATOR_SHAFT_PALETTE.serviceBulbAmber
        : ELEVATOR_SHAFT_PALETTE.serviceBulbCool;

    const lensMat = new THREE.MeshBasicMaterial({
      color: baseHex,
      fog: true,
    });
    const lensGeo = new THREE.BoxGeometry(0.024, 0.18, 0.1);
    const lensMesh = new THREE.Mesh(lensGeo, lensMat);
    lensMesh.name = `${kind}-shaft-bulkhead-lens-${i}`;
    lensMesh.position.set(fx + (isEast ? -0.032 : 0.032), fy - 0.01, fz);
    if (i >= 3) {
      lensMesh.userData.minQuality = 'balanced';
    }
    fixtures.push({
      mesh: lensMesh,
      mat: lensMat,
      mode,
      baseColor: new THREE.Color(baseHex),
      phase: rng() * Math.PI * 2,
      speed: 3.4 + rng() * 6.5,
      seed: Math.floor(rng() * 10000),
      depthVis: vis,
      isDead: mode === 'out',
    });
  }

  // Exit shaft status LED collar strips & hoistway indicators (controlled by syncExtractionShaftState)
  const exitStatusMeshes = [];
  if (!isStart) {
    const stripMat = new THREE.MeshBasicMaterial({
      color: highContrast ? 0xffffff : ELEVATOR_SHAFT_PALETTE.exitLockedGlow,
      fog: true,
    });
    const stripHeights = [baseY + 0.42, 8.2, 13.4, 18.2];
    for (let s = 0; s < stripHeights.length; s += 1) {
      const sy = stripHeights[s];
      if (sy >= topY - 1.2) continue;
      const sGeo = new THREE.BoxGeometry(0.026, 0.42, 0.08);
      const mesh = new THREE.Mesh(sGeo, stripMat);
      mesh.name = `exit-shaft-status-strip-${s}`;
      mesh.position.set(1.504, sy, -0.22);
      exitStatusMeshes.push(mesh);
    }
    return { fixtures, exitStatusMeshes, exitStatusMat: stripMat };
  }

  return { fixtures, exitStatusMeshes, exitStatusMat: null };
}

function createShaftMaterials({ qualityPreset, useLambert }) {
  const preset = normalizeQualityPreset(qualityPreset);
  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: preset });
  const galvSet = getGalvanizedMetalTextureSet(preset);
  const ropeSet = getWireRopeTextureSet(preset);
  const useBump = shouldUseBumpMaps(preset);
  const useRough = shouldUseRoughnessMaps(preset);
  const concreteWall = surfaceSet?.wall || null;

  const mats = [];
  const make = (params, lift = 0.03) => {
    const m = createTieredMaterial(params, { useLambert, lambertColorLift: lift });
    mats.push(m);
    return m;
  };

  const concreteMat = make({
    color: ELEVATOR_SHAFT_PALETTE.concreteLedge,
    map: concreteWall?.map || null,
    roughnessMap: useRough ? concreteWall?.roughnessMap || null : null,
    bumpMap: useBump ? concreteWall?.bumpMap || null : null,
    bumpScale: useBump ? 0.028 : 0,
    roughness: 0.94,
    metalness: 0.04,
    vertexColors: true,
  });

  const spallMat = make({
    color: ELEVATOR_SHAFT_PALETTE.spallConcrete,
    map: concreteWall?.map || null,
    roughness: 0.96,
    metalness: 0.03,
    vertexColors: true,
  });

  const rebarMat = make({
    color: ELEVATOR_SHAFT_PALETTE.rebarSteel,
    roughness: 0.78,
    metalness: 0.46,
    vertexColors: true,
  });

  const steelMat = make({
    color: ELEVATOR_SHAFT_PALETTE.frameSteel,
    map: galvSet?.map || null,
    roughnessMap: useRough ? galvSet?.roughnessMap || null : null,
    bumpMap: useBump ? galvSet?.bumpMap || null : null,
    bumpScale: useBump ? 0.015 : 0,
    roughness: 0.56,
    metalness: 0.72,
    vertexColors: true,
  });

  const rustMat = make({
    color: ELEVATOR_SHAFT_PALETTE.rustSteel,
    map: galvSet?.map || null,
    roughness: 0.82,
    metalness: 0.38,
    vertexColors: true,
  });

  const conduitMat = make({
    color: ELEVATOR_SHAFT_PALETTE.galvanizedConduit,
    map: galvSet?.map || null,
    roughnessMap: useRough ? galvSet?.roughnessMap || null : null,
    roughness: 0.42,
    metalness: 0.84,
    vertexColors: true,
  });

  const railMat = make({
    color: ELEVATOR_SHAFT_PALETTE.railMachinedSteel,
    roughness: 0.34,
    metalness: 0.88,
    vertexColors: true,
  });

  const sheaveSteelMat = make({
    color: ELEVATOR_SHAFT_PALETTE.frameSteel,
    roughness: 0.4,
    metalness: 0.82,
    vertexColors: true,
  });

  const bronzeMat = make({
    color: ELEVATOR_SHAFT_PALETTE.machinedBronze,
    roughness: 0.38,
    metalness: 0.82,
    vertexColors: true,
  });

  const ropeMat = make({
    color: ELEVATOR_SHAFT_PALETTE.cableSteel,
    map: ropeSet?.map || null,
    roughnessMap: useRough ? ropeSet?.roughnessMap || null : null,
    bumpMap: useBump ? ropeSet?.bumpMap || null : null,
    bumpScale: useBump ? 0.02 : 0,
    roughness: 0.52,
    metalness: 0.78,
    vertexColors: true,
  });

  const hazardMat = make({
    color: ELEVATOR_SHAFT_PALETTE.hazardAmber,
    roughness: 0.62,
    metalness: 0.32,
    vertexColors: true,
  });

  const blindDoorMat = make({
    color: ELEVATOR_SHAFT_PALETTE.blindDoorSteel,
    map: galvSet?.map || null,
    roughness: 0.66,
    metalness: 0.54,
    vertexColors: true,
  });

  const crackMat = make({
    color: ELEVATOR_SHAFT_PALETTE.crackFissure,
    roughness: 0.98,
    metalness: 0.02,
    vertexColors: true,
  });

  const stainMat = make({
    color: ELEVATOR_SHAFT_PALETTE.stainBase,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    roughness: 0.95,
    metalness: 0.0,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  return {
    mats,
    concreteMat,
    spallMat,
    rebarMat,
    steelMat,
    rustMat,
    conduitMat,
    railMat,
    sheaveSteelMat,
    bronzeMat,
    ropeMat,
    hazardMat,
    blindDoorMat,
    crackMat,
    stainMat,
  };
}

function buildSingleElevatorShaftInterior(cutout, options) {
  const kind = cutout.kind === 'exit' ? 'exit' : 'start';
  const isStart = kind === 'start';
  const topY = isStart
    ? ELEVATOR_SHAFT_CONFIG.startShaftTopY
    : ELEVATOR_SHAFT_CONFIG.exitShaftTopY;
  const rng = createRng(`${options.worldSeed}:elevator-shaft:${kind}`);
  const mats = options.mats;
  const qualityPreset = options.qualityPreset;

  const shaftInteriorGroup = new THREE.Group();
  shaftInteriorGroup.name = `elevator-shaft-interior-${kind}`;
  shaftInteriorGroup.position.set(cutout.centerX || 0, 0, cutout.centerZ || 0);
  shaftInteriorGroup.rotation.y = cutout.yaw || 0;

  const bags = {
    concreteBoxes: [],
    spallBoxes: [],
    steelBoxes: [],
    rustBoxes: [],
    railBoxes: [],
    sheaveSteelBoxes: [],
    conduitBoxes: [],
    hazardBoxes: [],
    blindDoorBoxes: [],
    fineMetalBoxes: [],
    crackBoxes: [],
    fineCrackBoxes: [],
    rebarGeos: [],
    sheaveSteelGeos: [],
    bronzeGeos: [],
    ropeGeos: [],
    conduitGeos: [],
    fineMetalGeos: [],
    plaqueAcc: createTriAccumulator(false),
    stainPrimaryAcc: createTriAccumulator(true),
    stainFineAcc: createTriAccumulator(true),
  };

  buildThroatAndPortalContinuity(kind, rng, bags);
  buildShaftStructuralSteelAndRails(kind, topY, qualityPreset, bags);
  buildSheavesTractionAndCables(kind, topY, rng, qualityPreset, bags);
  buildShaftInfrastructureAndLandings(kind, topY, qualityPreset, bags);
  appendShaftConcreteWeathering(kind, topY, rng, qualityPreset, bags);
  const lightingInfo = buildBulkheadServiceFixtures(
    kind,
    topY,
    rng,
    options.highContrast,
    bags
  );

  const ownedMaterials = [];
  const plaqueTex = getShaftPlaqueAtlasTexture(kind, qualityPreset);
  const plaqueMat = createTieredMaterial(
    {
      color: 0xffffff,
      map: plaqueTex,
      roughness: 0.72,
      metalness: 0.16,
      vertexColors: true,
    },
    { useLambert: options.useLambert }
  );
  ownedMaterials.push(plaqueMat);

  const addBoxMesh = (boxList, mat, name, minQuality = null, tileUnits = 1.6) => {
    if (!boxList || boxList.length === 0) return null;
    const geo = buildMergedBoxesWithCulling(boxList, {
      tileUnits,
      worldTileUVs: false,
      includeVertexColors: true,
    });
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${kind}-${name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (minQuality) mesh.userData.minQuality = minQuality;
    shaftInteriorGroup.add(mesh);
    return mesh;
  };

  const addGeoListMesh = (geoList, mat, name, minQuality = null) => {
    if (!geoList || geoList.length === 0) return null;
    const merged = mergeIndexedGeometries(geoList, {
      includeVertexColors: true,
      disposeInputs: true,
    });
    if (!merged) return null;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `${kind}-${name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (minQuality) mesh.userData.minQuality = minQuality;
    shaftInteriorGroup.add(mesh);
    return mesh;
  };

  addBoxMesh(bags.concreteBoxes, mats.concreteMat, 'shaft-concrete-throat');
  addBoxMesh(bags.spallBoxes, mats.spallMat, 'shaft-spall-pockets');
  addBoxMesh(bags.steelBoxes, mats.steelMat, 'shaft-structural-steel');
  addBoxMesh(bags.rustBoxes, mats.rustMat, 'shaft-weathered-steel');
  addBoxMesh(bags.railBoxes, mats.railMat, 'shaft-guide-rail-detail');
  addBoxMesh(bags.sheaveSteelBoxes, mats.sheaveSteelMat, 'shaft-machine-deck');
  addBoxMesh(bags.conduitBoxes, mats.conduitMat, 'shaft-conduit-boxes');
  addBoxMesh(bags.hazardBoxes, mats.hazardMat, 'shaft-landing-sills');
  addBoxMesh(bags.blindDoorBoxes, mats.blindDoorMat, 'shaft-blind-doors');
  addBoxMesh(bags.fineMetalBoxes, mats.steelMat, 'shaft-fine-hardware', 'balanced');
  addBoxMesh(bags.crackBoxes, mats.crackMat, 'shaft-cracks-primary');
  addBoxMesh(bags.fineCrackBoxes, mats.crackMat, 'shaft-cracks-fine', 'balanced');

  addGeoListMesh(bags.rebarGeos, mats.rebarMat, 'shaft-exposed-rebar');
  addGeoListMesh(bags.sheaveSteelGeos, mats.sheaveSteelMat, 'shaft-sheave-hardware');
  addGeoListMesh(bags.bronzeGeos, mats.bronzeMat, 'shaft-bronze-bearings');
  addGeoListMesh(bags.ropeGeos, mats.ropeMat, 'shaft-wire-ropes');
  addGeoListMesh(bags.conduitGeos, mats.conduitMat, 'shaft-conduit-risers');
  addGeoListMesh(bags.fineMetalGeos, mats.steelMat, 'shaft-ladder-rungs', 'balanced');

  const plaqueGeo = finalizeTriAccumulator(bags.plaqueAcc);
  if (plaqueGeo) {
    const pMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
    pMesh.name = `${kind}-shaft-level-plaques`;
    pMesh.userData.kind = kind;
    pMesh.userData.isPlaqueMesh = true;
    shaftInteriorGroup.add(pMesh);
  }

  const stainPrimaryGeo = finalizeTriAccumulator(bags.stainPrimaryAcc);
  if (stainPrimaryGeo) {
    const spMesh = new THREE.Mesh(stainPrimaryGeo, mats.stainMat);
    spMesh.name = `${kind}-shaft-stains-primary`;
    shaftInteriorGroup.add(spMesh);
  }

  const stainFineGeo = finalizeTriAccumulator(bags.stainFineAcc);
  if (stainFineGeo) {
    const sfMesh = new THREE.Mesh(stainFineGeo, mats.stainMat);
    sfMesh.name = `${kind}-shaft-stains-fine`;
    sfMesh.userData.minQuality = 'balanced';
    shaftInteriorGroup.add(sfMesh);
  }

  for (let i = 0; i < lightingInfo.fixtures.length; i += 1) {
    const f = lightingInfo.fixtures[i];
    ownedMaterials.push(f.mat);
    shaftInteriorGroup.add(f.mesh);
  }
  if (lightingInfo.exitStatusMat) {
    ownedMaterials.push(lightingInfo.exitStatusMat);
  }
  for (let i = 0; i < lightingInfo.exitStatusMeshes.length; i += 1) {
    shaftInteriorGroup.add(lightingInfo.exitStatusMeshes[i]);
  }

  return {
    kind,
    shaftInteriorGroup,
    ownedMaterials,
    fixtures: lightingInfo.fixtures,
    exitStatusMat: lightingInfo.exitStatusMat,
    plaqueMat,
  };
}

// ===========================================================================
// PUBLIC BUILD / SYNC / LIFECYCLE API
// ===========================================================================

export function buildElevatorShafts(maze, options = {}) {
  if (!maze || !isElevatorShaftsEnabled(maze)) return null;
  const cutouts = Array.isArray(options.shaftCutouts)
    ? options.shaftCutouts
    : resolveElevatorShaftCutouts(maze);
  if (!Array.isArray(cutouts) || cutouts.length === 0) return null;

  const qualityPreset = normalizeQualityPreset(
    options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
  );
  const useLambert = qualityPreset === 'performance';
  const worldSeed = String(maze.seed ?? options.seed ?? 'abyss-default');
  const highContrast = Boolean(options?.highContrast);
  const reducedMotion = Boolean(options?.reducedMotion);
  const isExitLocked = Boolean(options?.isExitLocked);

  const mats = createShaftMaterials({ qualityPreset, useLambert });
  const rootGroup = new THREE.Group();
  rootGroup.name = 'elevator-shafts-group';

  const ownedMaterials = [...mats.mats];
  const allFixtures = [];
  let exitStatusMat = null;
  const plaqueMatsByKind = {};
  const shaftEntries = [];

  for (let i = 0; i < cutouts.length; i += 1) {
    const built = buildSingleElevatorShaftInterior(cutouts[i], {
      worldSeed,
      qualityPreset,
      useLambert,
      highContrast,
      mats,
    });
    if (!built) continue;
    rootGroup.add(built.shaftInteriorGroup);
    shaftEntries.push(built);
    for (let m = 0; m < built.ownedMaterials.length; m += 1) {
      ownedMaterials.push(built.ownedMaterials[m]);
    }
    for (let f = 0; f < built.fixtures.length; f += 1) {
      allFixtures.push(built.fixtures[f]);
    }
    if (built.exitStatusMat) {
      exitStatusMat = built.exitStatusMat;
    }
    if (built.plaqueMat) {
      plaqueMatsByKind[built.kind] = built.plaqueMat;
    }
  }

  rootGroup.userData = {
    isElevatorShafts: true,
    isDisposed: false,
    qualityPreset,
    worldSeed,
    highContrast,
    reducedMotion,
    isExitLocked,
    extractionStage: 'idle',
    mats,
    ownedMaterials,
    plaqueMatsByKind,
    fixtures: allFixtures,
    exitStatusMat,
    shaftEntries,
    cutoutCount: cutouts.length,
  };

  syncElevatorShaftsQuality(rootGroup, qualityPreset);
  syncExtractionShaftState(rootGroup, {
    isExitLocked,
    stage: 'idle',
    highContrast,
    reducedMotion,
    elapsedSec: 0,
  });
  syncElevatorShaftsLighting(rootGroup, 0, {
    reducedMotion,
    highContrast,
    lightScale: 1,
    paused: false,
  });

  return rootGroup;
}

const QUALITY_RANK = Object.freeze({
  performance: 0,
  balanced: 1,
  high: 2,
});

export function syncElevatorShaftsQuality(
  shaftsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!shaftsGroup || shaftsGroup.userData?.isDisposed) return false;
  const ud = shaftsGroup.userData;
  const presetId = normalizeQualityPreset(qualityPreset);
  const useLambert = presetId === 'performance';
  const rank = QUALITY_RANK[presetId] ?? 1;
  const useBump = shouldUseBumpMaps(presetId);
  const useRough = shouldUseRoughnessMaps(presetId);

  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: presetId });
  const galvSet = getGalvanizedMetalTextureSet(presetId);
  const ropeSet = getWireRopeTextureSet(presetId);

  const mats = ud.mats;
  if (mats) {
    const syncMatTex = (mat, map, roughMap, bumpMap) => {
      if (!mat) return;
      const targets = [mat, mat.userData?.tierPeer].filter(Boolean);
      for (let i = 0; i < targets.length; i += 1) {
        const t = targets[i];
        let dirty = false;
        if (map !== undefined && t.map !== map) {
          t.map = map;
          dirty = true;
        }
        if (t.isMeshStandardMaterial) {
          const nextR = useRough ? roughMap || null : null;
          const nextB = useBump ? bumpMap || null : null;
          if (roughMap !== undefined && t.roughnessMap !== nextR) {
            t.roughnessMap = nextR;
            dirty = true;
          }
          if (bumpMap !== undefined && t.bumpMap !== nextB) {
            t.bumpMap = nextB;
            dirty = true;
          }
        }
        if (dirty) t.needsUpdate = true;
      }
    };

    syncMatTex(
      mats.concreteMat,
      surfaceSet?.wall?.map || null,
      surfaceSet?.wall?.roughnessMap || null,
      surfaceSet?.wall?.bumpMap || null
    );
    syncMatTex(mats.spallMat, surfaceSet?.wall?.map || null, null, null);
    syncMatTex(
      mats.steelMat,
      galvSet?.map || null,
      galvSet?.roughnessMap || null,
      galvSet?.bumpMap || null
    );
    syncMatTex(mats.rustMat, galvSet?.map || null, null, null);
    syncMatTex(mats.conduitMat, galvSet?.map || null, galvSet?.roughnessMap || null, null);
    syncMatTex(mats.blindDoorMat, galvSet?.map || null, null, null);
    syncMatTex(mats.ropeMat, ropeSet?.map || null, ropeSet?.roughnessMap || null, ropeSet?.bumpMap || null);
  }

  if (ud.plaqueMatsByKind) {
    for (const [kind, pMat] of Object.entries(ud.plaqueMatsByKind)) {
      const nextTex = getShaftPlaqueAtlasTexture(kind, presetId);
      const targets = [pMat, pMat?.userData?.tierPeer].filter(Boolean);
      for (let i = 0; i < targets.length; i += 1) {
        if (targets[i].map !== nextTex) {
          targets[i].map = nextTex;
          targets[i].needsUpdate = true;
        }
      }
    }
  }

  applyMaterialTierToObject3D(shaftsGroup, useLambert);

  shaftsGroup.traverse((node) => {
    if (!node || node === shaftsGroup) return;
    const minQ = node.userData?.minQuality;
    if (minQ) {
      const reqRank = QUALITY_RANK[minQ] ?? 0;
      node.visible = rank >= reqRank;
    }
  });

  ud.qualityPreset = presetId;
  return true;
}

export function syncExtractionShaftState(shaftsGroup, state = {}) {
  if (!shaftsGroup || shaftsGroup.userData?.isDisposed) return false;
  const ud = shaftsGroup.userData;
  const isExitLocked =
    typeof state.isExitLocked === 'boolean' ? state.isExitLocked : Boolean(ud.isExitLocked);
  const stage = typeof state.stage === 'string' ? state.stage : ud.extractionStage || 'idle';
  const highContrast =
    typeof state.highContrast === 'boolean' ? state.highContrast : Boolean(ud.highContrast);
  const reducedMotion =
    typeof state.reducedMotion === 'boolean' ? state.reducedMotion : Boolean(ud.reducedMotion);
  const elapsedSec = Number.isFinite(state.elapsedSec) ? state.elapsedSec : 0;

  ud.isExitLocked = isExitLocked;
  ud.extractionStage = stage;
  ud.highContrast = highContrast;
  ud.reducedMotion = reducedMotion;

  const stripMat = ud.exitStatusMat;
  if (!stripMat || !stripMat.color) return false;

  if (highContrast) {
    stripMat.color.setHex(0xffffff);
    return true;
  }

  if (isExitLocked) {
    const pulse = reducedMotion ? 0.85 : 0.72 + 0.28 * Math.sin(elapsedSec * 3.2);
    stripMat.color.setHex(ELEVATOR_SHAFT_PALETTE.exitLockedGlow).multiplyScalar(pulse);
  } else if (stage === 'doors_closing') {
    const pulse = reducedMotion ? 0.9 : 0.78 + 0.22 * Math.sin(elapsedSec * 12.0);
    stripMat.color.setHex(ELEVATOR_SHAFT_PALETTE.exitDoorsClosingGlow).multiplyScalar(pulse);
  } else if (stage === 'departure_pause' || stage === 'departing' || stage === 'completed') {
    const pulse = reducedMotion ? 0.95 : 0.75 + 0.25 * Math.sin(elapsedSec * 9.0);
    stripMat.color.setHex(ELEVATOR_SHAFT_PALETTE.exitUnlockedGlow).multiplyScalar(pulse);
  } else {
    stripMat.color.setHex(ELEVATOR_SHAFT_PALETTE.exitUnlockedGlow).multiplyScalar(0.92);
  }
  return true;
}

export function syncElevatorShaftsLighting(
  shaftsGroup,
  elapsedSec = 0,
  options = {}
) {
  if (!shaftsGroup || shaftsGroup.userData?.isDisposed) return false;
  if (options.paused) return false;

  const ud = shaftsGroup.userData;
  const reducedMotion = Boolean(options.reducedMotion ?? ud.reducedMotion);
  const highContrast = Boolean(options.highContrast ?? ud.highContrast);
  const lightScale = Number.isFinite(options.lightScale) ? clamp(options.lightScale, 0.05, 1.5) : 1.0;
  const fixtures = ud.fixtures;
  if (!Array.isArray(fixtures) || fixtures.length === 0) return false;

  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;

  for (let i = 0; i < fixtures.length; i += 1) {
    const f = fixtures[i];
    if (!f || !f.mat || !f.mat.color) continue;

    let intensity = 1.0;
    if (f.isDead) {
      intensity = highContrast ? 0.45 : 0.24;
    } else if (!reducedMotion) {
      if (f.mode === 'flicker') {
        const s1 = Math.sin(t * f.speed + f.phase);
        const s2 = Math.sin(t * (f.speed * 2.7) + f.seed);
        const gate = s1 * 0.55 + s2 * 0.45;
        intensity = gate < -0.45 ? 0.16 : 0.78 + 0.22 * clamp(gate, 0, 1);
      } else if (f.mode === 'brownout') {
        const wave = 0.65 + 0.35 * Math.sin(t * 1.9 + f.phase);
        intensity = clamp(wave, 0.35, 1.0);
      }
    }

    const combined = clamp(intensity * lightScale * (highContrast ? 1.15 : 0.7 + 0.3 * f.depthVis), 0.06, 1.25);
    f.mat.color.copy(f.baseColor).multiplyScalar(combined);
  }

  return true;
}

export function disposeElevatorShafts(shaftsGroup) {
  if (!shaftsGroup) return;
  const ud = shaftsGroup.userData;
  if (ud) {
    if (ud.isDisposed) return;
    ud.isDisposed = true;
  }

  const geos = new Set();
  shaftsGroup.traverse((node) => {
    if (node.geometry && !isSharedResource(node.geometry)) {
      geos.add(node.geometry);
    }
  });
  for (const geo of geos) {
    try {
      geo.dispose?.();
    } catch {
      // Guard teardown on lost GL context.
    }
  }

  if (Array.isArray(ud?.ownedMaterials)) {
    for (let i = 0; i < ud.ownedMaterials.length; i += 1) {
      disposeMaterialWithTierPeer(ud.ownedMaterials[i], { allowShared: false });
    }
    ud.ownedMaterials.length = 0;
  }

  if (ud) {
    ud.fixtures = null;
    ud.shaftEntries = null;
    ud.mats = null;
    ud.plaqueMatsByKind = null;
    ud.exitStatusMat = null;
  }

  if (shaftsGroup.parent) {
    shaftsGroup.parent.remove(shaftsGroup);
  }
  shaftsGroup.clear?.();
}

export {
  isElevatorPortalEnabled,
  isElevatorShaftsEnabled,
  resolveElevatorShaftCutouts,
};
