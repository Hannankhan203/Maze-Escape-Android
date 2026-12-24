import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import { createRng, hashSeed } from '../../utils/rng';
import { MAZE_CEILING_CONFIG } from './buildMazeCeiling';
import { getGalvanizedMetalTextureSet } from './buildCeilingVents';
import {
  FACE_TOP,
  buildMergedBoxesWithCulling,
  countKeptBoxTriangles,
} from './geometryOptimization';
import {
  buildChunkedInstancedLayerNode,
  buildChunkedLayerNode,
  createMazeChunkLayout,
  shouldChunkLayer,
  splitAxisAlignedBoxToChunks,
} from './spatialChunking';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import { shouldUseSurfaceDetailMaps } from './mazeSurfaceTextures';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';

/**
 * Abandoned underground industrial ceiling light fixtures and strictly budgeted
 * overhead lighting controller for THE ABYSS Android (P03: Environmental Prop #17).
 *
 * Ported faithfully from the authoritative web reference into Android's native
 * Three.js / expo-gl architecture (zero CanvasTexture, zero onBeforeCompile,
 * zero SpotLights/shadow passes, zero per-frame allocations):
 * - 3 detailed industrial fixture types:
 *     1. `recessed_panel` (recessed pan, 4 perimeter bezel rims, twin louvers,
 *        recessed acrylic diffuser)
 *     2. `cage_bulkhead` (cast mounting plate, gasket collar, side EMT entry
 *        boss, 4 lower wire guard bars, 2 side risers, domed diffuser)
 *     3. `fluorescent_batten` (twin ceiling stems, soffit escutcheon canopies,
 *        ballast channel, top spine, angled reflector wings, tombstone end
 *        caps, twin parallel fluorescent diffuser tubes)
 * - Shared galvanized metal DataTexture set on housings with live preset sync
 *   (Lambert on performance, Standard+roughness on balanced, Standard+roughness
 *   +bump on high) and `storeBoxBounds: true` for #19 electrical routing.
 * - Deterministic isolated seeded placement clearing concrete girders/ribs,
 *   elevator shaft cutouts, HVAC trunks/grilles, and P02 overhead decoys.
 * - Stratified fixture states (~58% working, ~24% flickering, ~18% burned_out)
 *   with guaranteed working fixture near `maze.start`.
 * - Design-specific emissive tints + warm-amber failing ballast dip shifts.
 * - Deterministic rolling facility power outage state machine
 *   (`NORMAL -> TRIP -> OUTAGE -> RESTORE -> NORMAL`) respecting `paused`,
 *   `reducedMotion`, and `suppressOutages`.
 * - Strictly preset-budgeted non-shadow PointLight pool derived from
 *   `RENDER_QUALITY_PRESETS[preset].environment.maxDynamicLights` (0 / 1 / 2).
 */

export const CEILING_LIGHT_CLEARANCE_MIN_Y = 3.3;

export const CEILING_LIGHT_TYPES = Object.freeze([
  'recessed_panel',
  'cage_bulkhead',
  'fluorescent_batten',
]);

export const CEILING_LIGHT_STATES = Object.freeze([
  'working',
  'flickering',
  'burned_out',
]);

export const CEILING_POWER_OUTAGE_PHASES = Object.freeze({
  NORMAL: 'normal',
  TRIP: 'trip',
  OUTAGE: 'outage',
  RESTORE: 'restore',
});

export const CEILING_POWER_OUTAGE_CONFIG = Object.freeze({
  initialGraceMinSec: 22.0,
  initialGraceMaxSec: 32.0,
  cooldownMinSec: 42.0,
  cooldownMaxSec: 65.0,
  tripDurationSec: 0.18,
  outageMinSec: 5.0,
  outageMaxSec: 6.0,
  restoreDurationSec: 0.45,
});

export const CEILING_LIGHT_CONFIG = Object.freeze({
  minFixtureY: CEILING_LIGHT_CLEARANCE_MIN_Y,
  maxPoolPointLights: 4,
  pointLightDistance: 14.5,
  pointLightDecay: 1.75,
});

export const CEILING_LIGHT_PALETTE = Object.freeze({
  housingSteel: 0x3b495c,
  battenEmissive: 0xc4e3fb,
  panelEmissive: 0xd7e4f2,
  bulkheadEmissive: 0xe6c18e,
  flickerTint: 0xd9a86c,
  workingWarmCool: 0xcbe4ff,
  workingIndustrial: 0xd8ebff,
  flickeringTint: 0xb7d4f2,
  burnedOutGlass: 0x1d2633,
  haloColor: 0xa6ccf5,
  pointLightColor: 0xc8e1ff,
});

const lightSharedPool = new Map();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function clampByte(v) {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return v | 0;
}

function resolveDesignColorHex(designType) {
  if (designType === 'cage_bulkhead') return CEILING_LIGHT_PALETTE.bulkheadEmissive;
  if (designType === 'recessed_panel') return CEILING_LIGHT_PALETTE.panelEmissive;
  return CEILING_LIGHT_PALETTE.battenEmissive;
}

export function resolveOverheadPointLightBudget(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const presetBudget =
    RENDER_QUALITY_PRESETS[presetId]?.environment?.maxDynamicLights;
  if (Number.isFinite(presetBudget)) {
    return Math.max(
      0,
      Math.min(CEILING_LIGHT_CONFIG.maxPoolPointLights, Math.floor(presetBudget))
    );
  }
  if (presetId === 'high') return 2;
  if (presetId === 'balanced') return 1;
  return 0;
}

function getSharedCeilingLightAssets({ includeHalo = true } = {}) {
  const key = 'ceiling-light-shared-assets-v2';
  let cached = lightSharedPool.get(key);
  if (!cached || cached.disposed) {
    const diffuserGeometry = markSharedResource(new THREE.BoxGeometry(1, 1, 1));
    cached = {
      haloTexture: null,
      diffuserGeometry,
      haloGeometry: null,
      disposed: false,
    };
    lightSharedPool.set(key, cached);
  }

  if (includeHalo && (!cached.haloTexture || !cached.haloGeometry)) {
    if (!cached.haloTexture) {
      // Procedural 64x64 radial soft glow DataTexture (no CanvasTexture)
      const size = 64;
      const data = new Uint8Array(size * size * 4);
      const half = (size - 1) * 0.5;
      for (let y = 0; y < size; y += 1) {
        const dy = (y - half) / half;
        for (let x = 0; x < size; x += 1) {
          const dx = (x - half) / half;
          const dist = Math.min(1, Math.hypot(dx, dy));
          const core = Math.pow(1 - dist, 2.25);
          const mid = Math.pow(1 - dist, 1.35) * 0.42;
          const alpha = clamp(core + mid, 0, 1);
          const idx = (y * size + x) * 4;
          data[idx] = 255;
          data[idx + 1] = 255;
          data[idx + 2] = 255;
          data[idx + 3] = clampByte(alpha * 255);
        }
      }

      const haloTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
      haloTexture.wrapS = THREE.ClampToEdgeWrapping;
      haloTexture.wrapT = THREE.ClampToEdgeWrapping;
      haloTexture.generateMipmaps = false;
      haloTexture.minFilter = THREE.LinearFilter;
      haloTexture.magFilter = THREE.LinearFilter;
      haloTexture.colorSpace = THREE.SRGBColorSpace;
      haloTexture.needsUpdate = true;
      cached.haloTexture = markSharedResource(haloTexture);
    }
    if (!cached.haloGeometry) {
      const haloGeometry = markSharedResource(new THREE.PlaneGeometry(1, 1));
      haloGeometry.rotateX(Math.PI * 0.5);
      cached.haloGeometry = haloGeometry;
    }
  }

  return cached;
}

export function disposeCeilingLightPools() {
  for (const bundle of lightSharedPool.values()) {
    if (!bundle || bundle.disposed) continue;
    bundle.disposed = true;
    if (bundle.haloTexture) {
      bundle.haloTexture.userData = {
        ...(bundle.haloTexture.userData || {}),
        isDisposed: true,
      };
      bundle.haloTexture.dispose();
    }
    bundle.diffuserGeometry?.dispose?.();
    bundle.haloGeometry?.dispose?.();
  }
  lightSharedPool.clear();
}

export function getCeilingLightPoolStats() {
  let textures = 0;
  let geometries = 0;
  for (const bundle of lightSharedPool.values()) {
    if (!bundle || bundle.disposed) continue;
    if (bundle.haloTexture) textures += 1;
    if (bundle.diffuserGeometry) geometries += 1;
    if (bundle.haloGeometry) geometries += 1;
  }
  return { presets: lightSharedPool.size, textures, geometries };
}

registerSharedPoolClearer(disposeCeilingLightPools);

export function invalidateOverheadShadowCache() {
  // Android intentionally uses zero shadow-casting overhead ceiling lights for
  // mobile GPU headroom; exported for API parity with web reference.
  return false;
}

// =============================================================================
// Spatial Exclusions & Fixture Geometry Helpers
// =============================================================================

function rectsOverlapXZ(aMinX, aMaxX, aMinZ, aMaxZ, bMinX, bMaxX, bMinZ, bMaxZ) {
  return aMinX < bMaxX && aMaxX > bMinX && aMinZ < bMaxZ && aMaxZ > bMinZ;
}

function overlapsCutouts(x, z, halfW, halfD, cutouts, margin = 0.25) {
  if (!Array.isArray(cutouts) || cutouts.length === 0) return false;
  for (let i = 0; i < cutouts.length; i += 1) {
    const c = cutouts[i];
    if (!c) continue;
    if (
      rectsOverlapXZ(
        x - halfW,
        x + halfW,
        z - halfD,
        z + halfD,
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

function overlapsDuctTrunks(x, z, halfW, halfD, ductTrunks) {
  if (!Array.isArray(ductTrunks) || ductTrunks.length === 0) return false;
  const margin = 0.14;
  for (let i = 0; i < ductTrunks.length; i += 1) {
    const t = ductTrunks[i];
    if (!t) continue;
    if (
      Number.isFinite(t.minX) &&
      Number.isFinite(t.maxX) &&
      Number.isFinite(t.minZ) &&
      Number.isFinite(t.maxZ)
    ) {
      if (
        rectsOverlapXZ(
          x - halfW,
          x + halfW,
          z - halfD,
          z + halfD,
          t.minX - margin,
          t.maxX + margin,
          t.minZ - margin,
          t.maxZ + margin
        )
      ) {
        return true;
      }
    } else if (t.axis === 'x' && Number.isFinite(t.z)) {
      const tw = (t.width || 0.44) * 0.5 + margin;
      if (Math.abs(z - t.z) < tw + halfD) return true;
    } else if (t.axis === 'z' && Number.isFinite(t.x)) {
      const tw = (t.width || 0.36) * 0.5 + margin;
      if (Math.abs(x - t.x) < tw + halfW) return true;
    }
  }
  return false;
}

function overlapsVents(x, z, halfW, halfD, ventMetadata) {
  if (!Array.isArray(ventMetadata) || ventMetadata.length === 0) return false;
  const margin = 0.24;
  for (let i = 0; i < ventMetadata.length; i += 1) {
    const v = ventMetadata[i];
    if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.z)) continue;
    const vw = (v.width || 0.76) * 0.5 + margin;
    const vd = (v.depth || 0.6) * 0.5 + margin;
    if (
      rectsOverlapXZ(
        x - halfW,
        x + halfW,
        z - halfD,
        z + halfD,
        v.x - vw,
        v.x + vw,
        v.z - vd,
        v.z + vd
      )
    ) {
      return true;
    }
  }
  return false;
}

function collectOverheadDecoyRects(maze, overheadDecoysOverride = null) {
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

  addLayer(source.waterTankDecoys, 0.92);
  addLayer(source.suspendedMachineryDecoys, 0.92);
  addLayer(source.ventilationDuctDecoys, 0.8);
  addLayer(source.ceilingCollapseDecoys, 0.92);
  addLayer(source.fallingPipesDecoys, 0.8);
  return rects;
}

function buildHousingsLayer(boxes, material, chunkLayout, receiveShadow) {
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
        tileUnits: 1.4,
        worldTileUVs: true,
        storeBoxBounds: true,
        includeVertexColors: true,
      });
      if (geo) {
        chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
      }
    }
  } else {
    const geo = buildMergedBoxesWithCulling(boxes, {
      tileUnits: 1.4,
      worldTileUVs: true,
      storeBoxBounds: true,
      includeVertexColors: true,
    });
    if (geo) {
      chunkEntries.push({ chunkIndex: 0, geometry: geo });
    }
  }

  return buildChunkedLayerNode({
    layerName: 'maze-ceiling-light-housings',
    chunkEntries,
    material,
    castShadow: false,
    receiveShadow,
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
}

/**
 * Appends detailed industrial housing boxes and diffuser instance descriptors
 * for one of the 3 reference fixture types, strictly maintaining `minY >= 3.30m`.
 */
function appendFixtureGeometry({
  housingBoxes,
  diffuserItems,
  haloItems,
  fixture,
  soffitY,
}) {
  const { x, z, designType, yaw90, condition } = fixture;
  const shade = condition === 'burned_out' ? 0.74 : condition === 'flickering' ? 0.86 : 0.96;
  const diffuserIndices = [];

  if (designType === 'recessed_panel') {
    const w = yaw90 ? 0.56 : 0.88;
    const d = yaw90 ? 0.88 : 0.56;
    const panH = 0.055;
    const rimT = 0.042;
    const rimH = 0.036;
    const panBottomY = soffitY - panH; // 3.545m
    const rimBottomY = panBottomY - 0.014; // 3.531m

    // Upper recessed metal pan
    housingBoxes.push({
      cx: x,
      cy: soffitY - panH * 0.5,
      cz: z,
      sx: w - 0.04,
      sy: panH,
      sz: d - 0.04,
      shade: shade * 0.86,
      cullFaces: FACE_TOP,
    });

    // 4 perimeter bezel rim strips
    const rimCy = rimBottomY + rimH * 0.5;
    housingBoxes.push(
      {
        cx: x,
        cy: rimCy,
        cz: z - d * 0.5 + rimT * 0.5,
        sx: w,
        sy: rimH,
        sz: rimT,
        shade,
        cullFaces: FACE_TOP,
      },
      {
        cx: x,
        cy: rimCy,
        cz: z + d * 0.5 - rimT * 0.5,
        sx: w,
        sy: rimH,
        sz: rimT,
        shade,
        cullFaces: FACE_TOP,
      },
      {
        cx: x - w * 0.5 + rimT * 0.5,
        cy: rimCy,
        cz: z,
        sx: rimT,
        sy: rimH,
        sz: d - rimT * 2,
        shade: shade * 0.95,
        cullFaces: FACE_TOP,
      },
      {
        cx: x + w * 0.5 - rimT * 0.5,
        cy: rimCy,
        cz: z,
        sx: rimT,
        sy: rimH,
        sz: d - rimT * 2,
        shade: shade * 0.95,
        cullFaces: FACE_TOP,
      }
    );

    // Twin cross-bar louvers spanning the diffuser aperture
    const alongX = w >= d;
    for (const frac of [-0.19, 0.19]) {
      housingBoxes.push({
        cx: alongX ? x + frac * w : x,
        cy: rimBottomY + 0.008,
        cz: alongX ? z : z + frac * d,
        sx: alongX ? 0.02 : w - rimT * 2,
        sy: 0.016,
        sz: alongX ? d - rimT * 2 : 0.02,
        shade: shade * 0.88,
        cullFaces: FACE_TOP,
      });
    }

    const diffY = rimBottomY + 0.014; // 3.545m
    diffuserIndices.push(diffuserItems.length);
    diffuserItems.push({
      x,
      y: diffY,
      z,
      sx: w - rimT * 2.1,
      sy: 0.022,
      sz: d - rimT * 2.1,
      fixtureIndex: fixture.index,
    });

    const haloIndex = haloItems.length;
    haloItems.push({
      x,
      y: rimBottomY - 0.016,
      z,
      sx: w * 1.85,
      sz: d * 1.85,
      fixtureIndex: fixture.index,
    });

    return {
      minY: rimBottomY,
      lightY: rimBottomY - 0.18,
      diffuserIndices,
      haloIndex,
      width: w,
      depth: d,
    };
  }

  if (designType === 'cage_bulkhead') {
    const w = yaw90 ? 0.34 : 0.46;
    const d = yaw90 ? 0.46 : 0.34;
    const baseH = 0.044;
    const gasketH = 0.026;
    const glassH = 0.085;
    const baseBottomY = soffitY - baseH; // 3.556m
    const gasketBottomY = baseBottomY - gasketH; // 3.53m
    const glassBottomY = gasketBottomY - glassH; // 3.445m
    const cageBottomY = Math.max(CEILING_LIGHT_CLEARANCE_MIN_Y + 0.03, glassBottomY - 0.022); // 3.423m

    // Cast steel base mounting plate
    housingBoxes.push({
      cx: x,
      cy: soffitY - baseH * 0.5,
      cz: z,
      sx: w,
      sy: baseH,
      sz: d,
      shade: shade * 0.94,
      cullFaces: FACE_TOP,
    });

    // Rubberized weather gasket collar
    housingBoxes.push({
      cx: x,
      cy: baseBottomY - gasketH * 0.5,
      cz: z,
      sx: w * 0.88,
      sy: gasketH,
      sz: d * 0.88,
      shade: shade * 0.72,
      cullFaces: FACE_TOP,
    });

    // Side EMT conduit entry boss
    const bossAlongX = w >= d;
    housingBoxes.push({
      cx: bossAlongX ? x + w * 0.5 + 0.024 : x,
      cy: soffitY - baseH * 0.55,
      cz: bossAlongX ? z : z + d * 0.5 + 0.024,
      sx: bossAlongX ? 0.055 : 0.068,
      sy: 0.046,
      sz: bossAlongX ? 0.068 : 0.055,
      shade: shade * 0.82,
      cullFaces: FACE_TOP,
    });

    // 4 lower protective wire guard bars + 2 side cage risers
    const barThick = 0.015;
    housingBoxes.push(
      {
        cx: x,
        cy: cageBottomY + barThick * 0.5,
        cz: z - d * 0.24,
        sx: w * 0.82,
        sy: barThick,
        sz: barThick,
        shade: shade * 0.8,
      },
      {
        cx: x,
        cy: cageBottomY + barThick * 0.5,
        cz: z + d * 0.24,
        sx: w * 0.82,
        sy: barThick,
        sz: barThick,
        shade: shade * 0.8,
      },
      {
        cx: x - w * 0.24,
        cy: cageBottomY + barThick * 0.5,
        cz: z,
        sx: barThick,
        sy: barThick,
        sz: d * 0.82,
        shade: shade * 0.8,
      },
      {
        cx: x + w * 0.24,
        cy: cageBottomY + barThick * 0.5,
        cz: z,
        sx: barThick,
        sy: barThick,
        sz: d * 0.82,
        shade: shade * 0.8,
      }
    );

    const riserH = gasketBottomY - cageBottomY;
    const riserCy = cageBottomY + riserH * 0.5;
    for (const s of [-1, 1]) {
      housingBoxes.push({
        cx: bossAlongX ? x + s * (w * 0.4) : x,
        cy: riserCy,
        cz: bossAlongX ? z : z + s * (d * 0.4),
        sx: barThick,
        sy: riserH,
        sz: barThick,
        shade: shade * 0.78,
        cullFaces: FACE_TOP,
      });
    }

    diffuserIndices.push(diffuserItems.length);
    diffuserItems.push({
      x,
      y: glassBottomY + glassH * 0.5,
      z,
      sx: w * 0.7,
      sy: glassH,
      sz: d * 0.7,
      fixtureIndex: fixture.index,
    });

    const haloIndex = haloItems.length;
    haloItems.push({
      x,
      y: cageBottomY - 0.018,
      z,
      sx: Math.max(w, d) * 2.15,
      sz: Math.max(w, d) * 2.15,
      fixtureIndex: fixture.index,
    });

    return {
      minY: cageBottomY,
      lightY: cageBottomY - 0.18,
      diffuserIndices,
      haloIndex,
      width: w,
      depth: d,
    };
  }

  // Default: `fluorescent_batten` (twin ceiling stems, escutcheon canopies,
  // central ballast channel, top spine, angled reflector wings, tombstone end
  // caps, and twin parallel fluorescent diffuser tubes)
  const alongX = !yaw90;
  const len = 1.24;
  const bodyW = 0.28;
  const stemH = 0.14;
  const stemBottomY = soffitY - stemH; // 3.46m
  const ballastH = 0.068;
  const ballastBottomY = stemBottomY - ballastH; // 3.392m
  const tubeR = 0.036;
  const tubeCenterY = Math.max(
    CEILING_LIGHT_CLEARANCE_MIN_Y + tubeR * 0.5 + 0.015,
    ballastBottomY - 0.034
  ); // 3.358m -> lowest point >= 3.34m (>= 3.30m clearance!)
  const minY = tubeCenterY - tubeR * 0.5;

  // Twin ceiling suspension stems + soffit escutcheon canopies
  for (const s of [-0.36, 0.36]) {
    const sxPos = alongX ? x + s * len : x;
    const szPos = alongX ? z : z + s * len;
    housingBoxes.push(
      {
        cx: sxPos,
        cy: soffitY - 0.014,
        cz: szPos,
        sx: 0.088,
        sy: 0.028,
        sz: 0.088,
        shade: shade * 0.84,
        cullFaces: FACE_TOP,
      },
      {
        cx: sxPos,
        cy: stemBottomY + stemH * 0.5,
        cz: szPos,
        sx: 0.026,
        sy: stemH,
        sz: 0.026,
        shade: shade * 0.78,
        cullFaces: FACE_TOP,
      }
    );
  }

  // Top spine rail + central ballast channel
  housingBoxes.push(
    {
      cx: x,
      cy: stemBottomY - 0.012,
      cz: z,
      sx: alongX ? len * 0.96 : 0.12,
      sy: 0.024,
      sz: alongX ? 0.12 : len * 0.96,
      shade: shade * 0.9,
    },
    {
      cx: x,
      cy: ballastBottomY + ballastH * 0.5,
      cz: z,
      sx: alongX ? len : bodyW * 0.56,
      sy: ballastH,
      sz: alongX ? bodyW * 0.56 : len,
      shade: shade * 0.96,
    }
  );

  // Twin angled/stepped sheet-metal reflector wings
  for (const s of [-1, 1]) {
    const wingOff = bodyW * 0.42;
    housingBoxes.push({
      cx: alongX ? x : x + s * wingOff,
      cy: ballastBottomY + 0.012,
      cz: alongX ? z + s * wingOff : z,
      sx: alongX ? len + 0.02 : 0.095,
      sy: 0.028,
      sz: alongX ? 0.095 : len + 0.02,
      shade: shade * 0.88,
    });
  }

  // End tombstone lamp-holder caps at both ends of the batten
  for (const s of [-1, 1]) {
    const capOff = len * 0.5 - 0.022;
    housingBoxes.push({
      cx: alongX ? x + s * capOff : x,
      cy: ballastBottomY - 0.022,
      cz: alongX ? z : z + s * capOff,
      sx: alongX ? 0.044 : bodyW * 0.82,
      sy: 0.068,
      sz: alongX ? bodyW * 0.82 : 0.044,
      shade: shade * 0.82,
    });
  }

  // Twin parallel fluorescent diffuser tubes (2 diffuser instances per batten!)
  const tubeLen = len - 0.095;
  for (const s of [-1, 1]) {
    const tubeOff = 0.056;
    diffuserIndices.push(diffuserItems.length);
    diffuserItems.push({
      x: alongX ? x : x + s * tubeOff,
      y: tubeCenterY,
      z: alongX ? z + s * tubeOff : z,
      sx: alongX ? tubeLen : tubeR,
      sy: tubeR,
      sz: alongX ? tubeR : tubeLen,
      fixtureIndex: fixture.index,
    });
  }

  const haloIndex = haloItems.length;
  haloItems.push({
    x,
    y: minY - 0.02,
    z,
    sx: alongX ? len * 1.48 : bodyW * 3.1,
    sz: alongX ? bodyW * 3.1 : len * 1.48,
    fixtureIndex: fixture.index,
  });

  return {
    minY,
    lightY: minY - 0.16,
    diffuserIndices,
    haloIndex,
    width: alongX ? len : bodyW,
    depth: alongX ? bodyW : len,
  };
}

// =============================================================================
// Build Ceiling Lights
// =============================================================================

export function buildCeilingLights(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    chunkLayout: providedChunkLayout = null,
    ventMetadata = [],
    ductTrunks = [],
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

  const presetId = normalizeQualityPreset(qualityPreset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const chunkLayout = providedChunkLayout || createMazeChunkLayout(maze);
  const presetHalos = Boolean(
    RENDER_QUALITY_PRESETS[presetId]?.environment?.enableFixtureHalos
  );
  const shared = getSharedCeilingLightAssets({ includeHalo: presetHalos });
  const galvSet = getGalvanizedMetalTextureSet(presetId);

  // Isolated deterministic RNG stream derived from maze seed
  const resolvedSeed =
    maze?.seed !== undefined && maze?.seed !== null
      ? maze.seed
      : worldSeed !== undefined && worldSeed !== null
        ? worldSeed
        : `${rows}x${cols}`;
  const rng = createRng(`abyss:ceiling_lights:v2:${hashSeed(resolvedSeed)}`);
  const outageRng = createRng(`abyss:ceiling_outage:v2:${hashSeed(resolvedSeed)}`);

  const cfg = MAZE_CEILING_CONFIG;
  const soffitY = cfg.soffitY; // 3.60m
  const beamHalf = cfg.beamWidth * 0.5; // 0.39m
  const ribHalf = cfg.ribWidth * 0.5; // 0.21m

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
  const oddRowZs = [];
  for (let r = 1; r <= rows - 2; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (wp) oddRowZs.push(wp.z);
  }

  const decoyRects = collectOverheadDecoyRects(maze, overheadDecoys);
  const allExclusions = [];
  if (Array.isArray(excludedCutouts)) {
    for (let i = 0; i < excludedCutouts.length; i += 1) {
      if (excludedCutouts[i]) allExclusions.push(excludedCutouts[i]);
    }
  }
  for (let i = 0; i < decoyRects.length; i += 1) {
    allExclusions.push(decoyRects[i]);
  }

  const isClearOfStructure = (x, z, halfW, halfD) => {
    for (let i = 0; i < evenRowZs.length; i += 1) {
      if (Math.abs(z - evenRowZs[i]) < beamHalf + halfD + 0.06) return false;
    }
    for (let i = 0; i < evenColXs.length; i += 1) {
      if (Math.abs(x - evenColXs[i]) < beamHalf + halfW + 0.06) return false;
    }
    for (let i = 0; i < oddRowZs.length; i += 1) {
      if (Math.abs(z - oddRowZs[i]) < ribHalf + halfD + 0.05) return false;
    }
    return true;
  };

  const isWalkable = (r, c) =>
    r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] === CELL_TYPES.PATH;

  // 1. Collect open sub-coffer candidate positions along corridor cells
  const candidates = [];
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;

      const isStartCell =
        maze.start && r === maze.start.row && c === maze.start.col;
      const isExitCell =
        maze.exit && r === maze.exit.row && c === maze.exit.col;
      if (isStartCell || isExitCell) continue;

      // Deterministic spatial cadence (~52% of open corridor cells)
      const nearStart =
        maze.start &&
        Math.abs(r - maze.start.row) + Math.abs(c - maze.start.col) <= 2;
      if (!nearStart && rng() > 0.54) continue;

      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;

      const openEW = isWalkable(r, c - 1) || isWalkable(r, c + 1);
      const openNS = isWalkable(r - 1, c) || isWalkable(r + 1, c);

      // Select industrial design type weighted toward fluorescent battens
      const typeRoll = rng();
      const designType =
        typeRoll < 0.46
          ? 'fluorescent_batten'
          : typeRoll < 0.76
            ? 'recessed_panel'
            : 'cage_bulkhead';

      // Align batten/panel along corridor axis
      const yaw90 = openNS && !openEW ? true : openEW && !openNS ? false : rng() < 0.5;
      const halfW =
        designType === 'fluorescent_batten'
          ? yaw90
            ? 0.16
            : 0.64
          : designType === 'recessed_panel'
            ? yaw90
              ? 0.3
              : 0.46
            : yaw90
              ? 0.19
              : 0.25;
      const halfD =
        designType === 'fluorescent_batten'
          ? yaw90
            ? 0.64
            : 0.16
          : designType === 'recessed_panel'
            ? yaw90
              ? 0.46
              : 0.3
            : yaw90
              ? 0.25
              : 0.19;

      // Try sub-coffer offsets away from odd-row ribs (`±1.04m`), falling back to cell center
      const isOddRow = r % 2 === 1;
      const firstSign = rng() < 0.5 ? -1 : 1;
      const zOffsets = isOddRow
        ? [firstSign * 1.04, -firstSign * 1.04, firstSign * 0.78, -firstSign * 0.78]
        : [0, firstSign * 0.55, -firstSign * 0.55];

      let chosen = null;
      for (let oi = 0; oi < zOffsets.length; oi += 1) {
        const cx = wp.x;
        const cz = wp.z + zOffsets[oi];
        if (!isClearOfStructure(cx, cz, halfW, halfD)) continue;
        if (overlapsCutouts(cx, cz, halfW, halfD, allExclusions, 0.28)) continue;
        if (overlapsDuctTrunks(cx, cz, halfW, halfD, ductTrunks)) continue;
        if (overlapsVents(cx, cz, halfW, halfD, ventMetadata)) continue;
        chosen = { x: cx, z: cz };
        break;
      }
      if (!chosen) continue;

      // Minimum spacing between fixtures
      let tooClose = false;
      for (let i = 0; i < candidates.length; i += 1) {
        if (Math.hypot(chosen.x - candidates[i].x, chosen.z - candidates[i].z) < 2.6) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const startDist = maze.start
        ? Math.hypot(r - maze.start.row, c - maze.start.col)
        : 999;

      candidates.push({
        row: r,
        col: c,
        x: chosen.x,
        z: chosen.z,
        designType,
        yaw90,
        startDist,
        phase: rng() * Math.PI * 2,
        flickerRate: 1.7 + rng() * 3.8,
        flickerStyle: rng() < 0.5 ? 'stutter' : 'sag',
      });
    }
  }

  // 2. Stratified state assignment (~58% working, ~24% flickering, ~18% burned_out)
  // with guaranteed working fixture closest to maze.start
  let nearestStartIdx = -1;
  let nearestStartDist = Infinity;
  for (let i = 0; i < candidates.length; i += 1) {
    if (candidates[i].startDist < nearestStartDist) {
      nearestStartDist = candidates[i].startDist;
      nearestStartIdx = i;
    }
  }

  const housingBoxes = [];
  const diffuserItems = [];
  const haloItems = [];
  const fixtures = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    let condition;
    if (i === nearestStartIdx) {
      condition = 'working';
    } else {
      const roll = rng();
      if (roll < 0.58) condition = 'working';
      else if (roll < 0.82) condition = 'flickering';
      else condition = 'burned_out';
    }

    const baseColorHex = resolveDesignColorHex(c.designType);
    const fixture = {
      id: `light_${c.row}_${c.col}_${i}`,
      index: i,
      row: c.row,
      col: c.col,
      x: c.x,
      z: c.z,
      designType: c.designType,
      type: c.designType,
      yaw90: c.yaw90,
      condition,
      state: condition,
      phase: c.phase,
      flickerRate: c.flickerRate,
      flickerStyle: c.flickerStyle,
      baseColorHex,
      baseColor: new THREE.Color(baseColorHex),
      baseIntensity:
        condition === 'working'
          ? c.designType === 'fluorescent_batten'
            ? 1.05
            : c.designType === 'recessed_panel'
              ? 0.96
              : 0.88
          : condition === 'flickering'
            ? 0.78
            : 0,
      currentFactor: condition === 'burned_out' ? 0 : 1,
      minY: CEILING_LIGHT_CLEARANCE_MIN_Y,
      lightY: CEILING_LIGHT_CLEARANCE_MIN_Y - 0.16,
      width: 0.5,
      depth: 0.5,
      diffuserIndices: [],
      haloIndex: -1,
    };

    const geom = appendFixtureGeometry({
      housingBoxes,
      diffuserItems,
      haloItems,
      fixture,
      soffitY,
    });

    fixture.minY = geom.minY;
    fixture.lightY = geom.lightY;
    fixture.diffuserIndices = geom.diffuserIndices;
    fixture.haloIndex = geom.haloIndex;
    fixture.width = geom.width;
    fixture.depth = geom.depth;
    fixtures.push(fixture);
  }

  // 3. Build Tiered Galvanized Housing Material + Instanced Diffusers & Halos
  const housingMat = createTieredMaterial(
    {
      color: CEILING_LIGHT_PALETTE.housingSteel,
      map: galvSet.map,
      roughnessMap: useRoughness ? galvSet.roughnessMap : null,
      bumpMap: useBump ? galvSet.bumpMap : null,
      bumpScale: useBump ? 0.015 : 0,
      roughness: 0.64,
      metalness: 0.54,
      vertexColors: true,
    },
    { useLambert }
  );

  const diffuserMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
  });

  const haloMat = presetHalos
    ? new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: shared.haloTexture,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    : null;

  const housingsNode = buildHousingsLayer(
    housingBoxes,
    housingMat,
    chunkLayout,
    !useLambert
  );

  // Build chunked instanced diffuser tubes / panels
  const tempPos = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();
  const tempScale = new THREE.Vector3();
  const burnedColor = new THREE.Color(CEILING_LIGHT_PALETTE.burnedOutGlass);

  const diffuserBuilt = buildChunkedInstancedLayerNode({
    layerName: 'maze-ceiling-light-diffusers',
    geometry: shared.diffuserGeometry,
    material: diffuserMat,
    items: diffuserItems,
    getCoords: (item) => ({ x: item.x, z: item.z }),
    layout: chunkLayout,
    castShadow: false,
    receiveShadow: false,
    trackColors: true,
    applyInstance: (item, _localIdx, _mesh, outMatrix, outColor) => {
      tempPos.set(item.x, item.y, item.z);
      tempScale.set(item.sx, item.sy, item.sz);
      outMatrix.compose(tempPos, tempQuat, tempScale);
      const fx = fixtures[item.fixtureIndex];
      if (!fx || fx.condition === 'burned_out') {
        outColor.copy(burnedColor);
      } else {
        outColor.copy(fx.baseColor);
      }
    },
  });

  const haloBuilt = presetHalos
    ? buildChunkedInstancedLayerNode({
        layerName: 'maze-ceiling-light-halos',
        geometry: shared.haloGeometry,
        material: haloMat,
        items: haloItems,
        getCoords: (item) => ({ x: item.x, z: item.z }),
        layout: chunkLayout,
        castShadow: false,
        receiveShadow: false,
        trackColors: true,
        applyInstance: (item, _localIdx, _mesh, outMatrix, outColor) => {
          const fx = fixtures[item.fixtureIndex];
          const active = fx && fx.condition !== 'burned_out';
          tempPos.set(item.x, item.y, item.z);
          tempScale.set(active ? item.sx : 0.0001, 1, active ? item.sz : 0.0001);
          outMatrix.compose(tempPos, tempQuat, tempScale);
          outColor.copy(fx ? fx.baseColor : burnedColor);
        },
      })
    : null;

  // Map each fixture -> chunk mesh & instanceIndex for zero-alloc updates
  const diffuserRefs = Array.isArray(diffuserBuilt?.itemTargets)
    ? diffuserBuilt.itemTargets
    : [];
  const haloRefs = Array.isArray(haloBuilt?.itemTargets)
    ? haloBuilt.itemTargets
    : [];

  for (let i = 0; i < fixtures.length; i += 1) {
    const fx = fixtures[i];
    fx.diffuserBindings = fx.diffuserIndices
      .map((idx) => diffuserRefs[idx])
      .filter(Boolean);
    fx.haloBinding = fx.haloIndex >= 0 ? haloRefs[fx.haloIndex] || null : null;
    fx.haloBaseScaleX = fx.haloIndex >= 0 ? haloItems[fx.haloIndex].sx : 1;
    fx.haloBaseScaleZ = fx.haloIndex >= 0 ? haloItems[fx.haloIndex].sz : 1;
    fx.haloY = fx.haloIndex >= 0 ? haloItems[fx.haloIndex].y : fx.minY - 0.02;
  }

  // 4. Strictly Budgeted Non-Shadow PointLight Pool (0 / 1 / 2 via renderConfig)
  const group = new THREE.Group();
  group.name = 'maze-ceiling-lights-group';
  if (housingsNode) group.add(housingsNode);
  if (diffuserBuilt?.node) group.add(diffuserBuilt.node);
  if (haloBuilt?.node) {
    haloBuilt.node.visible = presetHalos;
    group.add(haloBuilt.node);
  }

  const pointLightPool = [];
  const initialBudget = resolveOverheadPointLightBudget(presetId);
  for (let i = 0; i < initialBudget; i += 1) {
    const pl = new THREE.PointLight(
      CEILING_LIGHT_PALETTE.pointLightColor,
      0,
      CEILING_LIGHT_CONFIG.pointLightDistance,
      CEILING_LIGHT_CONFIG.pointLightDecay
    );
    pl.name = `maze-ceiling-pooled-light-${i}`;
    pl.castShadow = false;
    pl.visible = true;
    group.add(pl);
    pointLightPool.push(pl);
  }

  // Deterministic rolling power outage state machine (pre-allocated, zero GC)
  const cfgOut = CEILING_POWER_OUTAGE_CONFIG;
  const outageState = {
    phase: CEILING_POWER_OUTAGE_PHASES.NORMAL,
    phaseElapsed: 0,
    phaseDuration:
      cfgOut.initialGraceMinSec +
      outageRng() * (cfgOut.initialGraceMaxSec - cfgOut.initialGraceMinSec),
    powerLevel: 1.0,
    lastElapsedSec: null,
    rng: outageRng,
    cycleCount: 0,
  };

  // Pre-allocated zero-allocation scratch objects for stepCeilingLights
  const scratch = {
    color: new THREE.Color(),
    amberColor: new THREE.Color(CEILING_LIGHT_PALETTE.flickerTint),
    burnedColor: new THREE.Color(CEILING_LIGHT_PALETTE.burnedOutGlass),
    matrix: new THREE.Matrix4(),
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
    topIndices: new Int32Array(CEILING_LIGHT_CONFIG.maxPoolPointLights),
    topDistSq: new Float64Array(CEILING_LIGHT_CONFIG.maxPoolPointLights),
    dirtyDiffuserMeshes: new Set(),
    dirtyHaloMeshes: new Set(),
  };

  group.userData = {
    isCeilingLights: true,
    qualityPreset: presetId,
    clearanceMinY: CEILING_LIGHT_CLEARANCE_MIN_Y,
    fixtures,
    housingsNode,
    housingMesh: housingsNode,
    diffuserNode: diffuserBuilt?.node || null,
    diffuserMesh: diffuserBuilt?.node || null,
    haloNode: haloBuilt?.node || null,
    haloItems: presetHalos ? null : haloItems,
    chunkLayout,
    housingMat,
    diffuserMat,
    haloMat,
    pointLightPool,
    activeLightBudget: initialBudget,
    outageState,
    scratch,
    lastPaintState: null,
    counts: {
      total: fixtures.length,
      working: fixtures.filter((f) => f.condition === 'working').length,
      flickering: fixtures.filter((f) => f.condition === 'flickering').length,
      burned_out: fixtures.filter((f) => f.condition === 'burned_out').length,
    },
  };

  return group;
}

// =============================================================================
// Rolling Facility Power Outage & Per-Frame Stepper (Zero Allocations)
// =============================================================================

function advanceOutageState(outage, dt, reducedMotion, suppressOutages) {
  const cfg = CEILING_POWER_OUTAGE_CONFIG;
  const PHASES = CEILING_POWER_OUTAGE_PHASES;

  if (suppressOutages) {
    if (outage.phase !== PHASES.NORMAL) {
      outage.phase = PHASES.NORMAL;
      outage.phaseElapsed = 0;
      outage.phaseDuration =
        cfg.cooldownMinSec +
        outage.rng() * (cfg.cooldownMaxSec - cfg.cooldownMinSec);
    }
    outage.powerLevel = 1.0;
    return 1.0;
  }

  if (dt <= 0) {
    return outage.powerLevel;
  }

  outage.phaseElapsed += dt;

  if (outage.phase === PHASES.NORMAL) {
    outage.powerLevel = 1.0;
    if (outage.phaseElapsed >= outage.phaseDuration) {
      outage.phase = PHASES.TRIP;
      outage.phaseElapsed = 0;
      outage.phaseDuration = cfg.tripDurationSec;
    }
  } else if (outage.phase === PHASES.TRIP) {
    const u = clamp(outage.phaseElapsed / Math.max(0.01, outage.phaseDuration), 0, 1);
    if (reducedMotion) {
      // Smooth continuous dimming ramp (zero harsh strobe)
      outage.powerLevel = 1.0 - u;
    } else {
      // Industrial breaker trip double-dip
      outage.powerLevel = u < 0.45 ? 1.0 - u * 1.4 : u < 0.65 ? 0.52 : Math.max(0, 1.0 - (u - 0.65) * 3.0);
    }
    if (outage.phaseElapsed >= outage.phaseDuration) {
      outage.phase = PHASES.OUTAGE;
      outage.phaseElapsed = 0;
      outage.phaseDuration =
        cfg.outageMinSec + outage.rng() * (cfg.outageMaxSec - cfg.outageMinSec);
      outage.powerLevel = 0.0;
    }
  } else if (outage.phase === PHASES.OUTAGE) {
    outage.powerLevel = 0.0;
    if (outage.phaseElapsed >= outage.phaseDuration) {
      outage.phase = PHASES.RESTORE;
      outage.phaseElapsed = 0;
      outage.phaseDuration = cfg.restoreDurationSec;
    }
  } else if (outage.phase === PHASES.RESTORE) {
    const u = clamp(outage.phaseElapsed / Math.max(0.01, outage.phaseDuration), 0, 1);
    if (reducedMotion) {
      // Smooth ease-out warm-up
      outage.powerLevel = 1.0 - (1.0 - u) * (1.0 - u);
    } else {
      // Fluorescent ballast re-strike flicker-in
      outage.powerLevel =
        u < 0.35
          ? u * 1.2
          : u < 0.5
            ? 0.22
            : Math.min(1.0, 0.35 + (u - 0.5) * 1.4);
    }
    if (outage.phaseElapsed >= outage.phaseDuration) {
      outage.phase = PHASES.NORMAL;
      outage.phaseElapsed = 0;
      outage.phaseDuration =
        cfg.cooldownMinSec +
        outage.rng() * (cfg.cooldownMaxSec - cfg.cooldownMinSec);
      outage.powerLevel = 1.0;
      outage.cycleCount += 1;
    }
  }

  return outage.powerLevel;
}

function evaluateFlickerFactor(fixture, elapsedSec, reducedMotion, animate) {
  if (fixture.condition === 'burned_out') return 0;
  if (fixture.condition === 'working') {
    if (!animate || reducedMotion) return 1.0;
    // Very subtle fluorescent mains hum breathing (±2.5%)
    return 0.975 + 0.025 * Math.sin(elapsedSec * 2.1 + fixture.phase);
  }

  // Flickering fixture
  if (reducedMotion || !animate) {
    // Calm dimmed steady state under reducedMotion or performance preset
    return 0.62;
  }

  const t = elapsedSec * fixture.flickerRate + fixture.phase;
  const wave =
    Math.sin(t) * 0.5 +
    Math.sin(t * 2.37 + 1.1) * 0.32 +
    Math.sin(t * 5.71 + 0.4) * 0.18;

  if (fixture.flickerStyle === 'stutter') {
    if (wave < -0.58) return 0.14;
    if (wave < -0.22) return 0.48;
    return 0.88 + wave * 0.12;
  }
  // 'sag' ballast brownout
  return clamp(0.62 + wave * 0.38, 0.18, 0.98);
}

/**
 * Updates fixture diffuser emissive tints, soft radial halos, rolling facility
 * power outage state, and the strictly preset-budgeted pooled PointLights.
 * Zero per-frame heap allocations.
 */
export function stepCeilingLights(
  lightsGroup,
  elapsedSec = 0,
  options = {}
) {
  const ud = lightsGroup?.userData;
  if (!ud?.isCeilingLights) return false;
  if (options.paused) return false;

  const presetId = normalizeQualityPreset(options.qualityPreset || ud.qualityPreset);
  const presetEnv = RENDER_QUALITY_PRESETS[presetId]?.environment;
  const reducedMotion = Boolean(options.reducedMotion);
  const highContrast = Boolean(options.highContrast);
  const suppressOutages = Boolean(options.suppressOutages);
  const horrorLightScale = Number.isFinite(options.lightScale)
    ? clamp(options.lightScale, 0.03, 1.25)
    : 1;
  const allowAnim = Boolean(presetEnv?.enableFixtureAnimation) && !reducedMotion;
  const allowHalos = Boolean(presetEnv?.enableFixtureHalos);
  const lightBudget = resolveOverheadPointLightBudget(presetId);

  const safeElapsed = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const outage = ud.outageState;
  let dt = 0;
  if (outage.lastElapsedSec === null) {
    outage.lastElapsedSec = safeElapsed;
  } else {
    dt = clamp(safeElapsed - outage.lastElapsedSec, 0, 0.25);
    outage.lastElapsedSec = safeElapsed;
  }

  const powerLevel = advanceOutageState(outage, dt, reducedMotion, suppressOutages);
  const effectivePowerLevel = clamp(powerLevel * horrorLightScale, 0, 1.25);

  // Steady-state fast path for LOW / static configurations (skip full fixture loop)
  if (!allowAnim && !allowHalos && lightBudget <= 0) {
    const prev = ud.lastPaintState;
    if (
      prev &&
      Math.abs(prev.effectivePowerLevel - effectivePowerLevel) <= 0.004 &&
      prev.highContrast === highContrast &&
      prev.allowAnim === false &&
      prev.allowHalos === false &&
      prev.lightBudget === 0
    ) {
      if (ud.haloNode && ud.haloNode.visible) {
        ud.haloNode.visible = false;
      }
      return true;
    }
  }

  const fixtures = ud.fixtures;
  const scratch = ud.scratch;
  const dirtyDiffusers = scratch.dirtyDiffuserMeshes;
  const dirtyHalos = scratch.dirtyHaloMeshes;
  dirtyDiffusers.clear();
  dirtyHalos.clear();

  const contrastGain = highContrast ? 1.16 : 1.0;

  // 1. Update diffuser instance colors & halo scales cleanly
  for (let i = 0; i < fixtures.length; i += 1) {
    const fx = fixtures[i];
    if (fx.condition === 'burned_out') {
      fx.currentFactor = 0;
      continue;
    }

    const flicker = evaluateFlickerFactor(fx, safeElapsed, reducedMotion, allowAnim);
    const factor = clamp(flicker * effectivePowerLevel, 0, 1.25);
    const changed = Math.abs(factor - fx.currentFactor) > 0.008;
    fx.currentFactor = factor;

    if (
      !changed &&
      dt > 0 &&
      effectivePowerLevel > 0.99 &&
      effectivePowerLevel <= 1.01 &&
      fx.condition === 'working'
    ) {
      continue;
    }

    // Shift color slightly toward warm-amber failing ballast during deep dips
    scratch.color.copy(fx.baseColor);
    if (factor < 0.72 && fx.condition === 'flickering') {
      const amberMix = clamp((0.72 - factor) * 1.15, 0, 0.65);
      scratch.color.lerp(scratch.amberColor, amberMix);
    }
    const visBrightness = clamp(factor * contrastGain, 0, 1.1);
    scratch.color.lerp(scratch.burnedColor, 1 - clamp(visBrightness, 0, 1));

    const dBindings = fx.diffuserBindings;
    for (let b = 0; b < dBindings.length; b += 1) {
      const ref = dBindings[b];
      if (!ref?.mesh) continue;
      ref.mesh.setColorAt(ref.instanceIndex, scratch.color);
      dirtyDiffusers.add(ref.mesh);
    }

    if (allowHalos && fx.haloBinding?.mesh) {
      const hRef = fx.haloBinding;
      const haloScale = factor > 0.04 ? 0.55 + factor * 0.45 : 0.0001;
      scratch.pos.set(fx.x, fx.haloY, fx.z);
      scratch.scale.set(
        fx.haloBaseScaleX * haloScale,
        1,
        fx.haloBaseScaleZ * haloScale
      );
      scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
      hRef.mesh.setMatrixAt(hRef.instanceIndex, scratch.matrix);
      hRef.mesh.setColorAt(hRef.instanceIndex, scratch.color);
      dirtyHalos.add(hRef.mesh);
    }
  }

  for (const mesh of dirtyDiffusers) {
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  for (const mesh of dirtyHalos) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  if (ud.haloNode) {
    ud.haloNode.visible = allowHalos && effectivePowerLevel > 0.02;
  }

  if (!ud.lastPaintState) {
    ud.lastPaintState = {
      effectivePowerLevel,
      highContrast,
      allowAnim,
      allowHalos,
      lightBudget,
    };
  } else {
    ud.lastPaintState.effectivePowerLevel = effectivePowerLevel;
    ud.lastPaintState.highContrast = highContrast;
    ud.lastPaintState.allowAnim = allowAnim;
    ud.lastPaintState.allowHalos = allowHalos;
    ud.lastPaintState.lightBudget = lightBudget;
  }

  // 2. Position & modulate strictly budgeted non-shadow PointLight pool
  const pool = ud.pointLightPool;
  ud.activeLightBudget = lightBudget;
  if (!Array.isArray(pool) || pool.length === 0) return true;

  if (lightBudget <= 0 || effectivePowerLevel <= 0.01 || fixtures.length === 0) {
    for (let i = 0; i < pool.length; i += 1) {
      pool[i].intensity = 0;
      pool[i].visible = i < lightBudget;
    }
    return true;
  }

  const focus = options.focusWorldPos;
  const fx0 = focus && Number.isFinite(focus.x) ? focus.x : 0;
  const fz0 = focus && Number.isFinite(focus.z) ? focus.z : 0;

  const topIdx = scratch.topIndices;
  const topDistSq = scratch.topDistSq;
  for (let k = 0; k < lightBudget; k += 1) {
    topIdx[k] = -1;
    topDistSq[k] = Infinity;
  }

  // Select nearest `lightBudget` active fixtures (insertion sort, O(N * budget))
  for (let i = 0; i < fixtures.length; i += 1) {
    const f = fixtures[i];
    if (f.condition === 'burned_out' || f.currentFactor <= 0.04) continue;
    const dx = f.x - fx0;
    const dz = f.z - fz0;
    const d2 = dx * dx + dz * dz;
    if (d2 >= topDistSq[lightBudget - 1]) continue;

    let pos = lightBudget - 1;
    while (pos > 0 && d2 < topDistSq[pos - 1]) {
      topDistSq[pos] = topDistSq[pos - 1];
      topIdx[pos] = topIdx[pos - 1];
      pos -= 1;
    }
    topDistSq[pos] = d2;
    topIdx[pos] = i;
  }

  const maxDistSq = 22 * 22;
  for (let k = 0; k < pool.length; k += 1) {
    const pl = pool[k];
    const withinBudget = k < lightBudget;
    const idx = withinBudget ? topIdx[k] : -1;
    if (idx < 0 || topDistSq[k] > maxDistSq) {
      pl.intensity = 0;
      pl.visible = withinBudget;
      continue;
    }
    const f = fixtures[idx];
    pl.position.set(f.x, f.lightY, f.z);
    pl.color.copy(f.baseColor);
    if (f.condition === 'flickering' && f.currentFactor < 0.7) {
      pl.color.lerp(scratch.amberColor, clamp((0.7 - f.currentFactor) * 1.1, 0, 0.55));
    }
    const targetIntensity = f.baseIntensity * f.currentFactor * 3.1 * contrastGain;
    pl.intensity = targetIntensity > 0.04 ? targetIntensity : 0;
    pl.visible = withinBudget;
  }

  return true;
}

/**
 * Live quality-preset synchronization without rebuilding fixture geometry.
 * Updates galvanized housing textures/material tier, halo visibility, and
 * active PointLight pool budget immediately.
 */
export function syncCeilingLightsQuality(
  lightsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  options = {}
) {
  const ud = lightsGroup?.userData;
  if (!ud?.isCeilingLights) return false;

  const presetId = normalizeQualityPreset(qualityPreset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const galvSet = getGalvanizedMetalTextureSet(presetId);
  const activeHousingMat = ud.housingMat
    ? getMaterialForQualityTier(ud.housingMat, useLambert)
    : null;

  if (activeHousingMat) {
    if ('map' in activeHousingMat) activeHousingMat.map = galvSet.map;
    if ('roughnessMap' in activeHousingMat) {
      activeHousingMat.roughnessMap = useRoughness ? galvSet.roughnessMap : null;
    }
    if ('bumpMap' in activeHousingMat) {
      activeHousingMat.bumpMap = useBump ? galvSet.bumpMap : null;
      activeHousingMat.bumpScale = useBump ? 0.015 : 0;
    }
    activeHousingMat.needsUpdate = true;
  }

  if (ud.housingsNode) {
    applyMaterialTierToObject3D(ud.housingsNode, useLambert);
    const wantReceiveShadow = !useLambert;
    ud.housingsNode.traverse((child) => {
      if (child.isMesh) {
        if (activeHousingMat) child.material = activeHousingMat;
        child.receiveShadow = wantReceiveShadow;
      }
    });
  }

  const presetEnv = RENDER_QUALITY_PRESETS[presetId]?.environment;
  const wantHalos = Boolean(presetEnv?.enableFixtureHalos);
  if (wantHalos && !ud.haloNode && Array.isArray(ud.haloItems) && ud.haloItems.length > 0 && Array.isArray(ud.fixtures)) {
    const shared = getSharedCeilingLightAssets({ includeHalo: true });
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: shared.haloTexture,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const burnedColor = new THREE.Color(CEILING_LIGHT_PALETTE.burnedOutGlass);
    const tempPos = new THREE.Vector3();
    const tempQuat = new THREE.Quaternion();
    const tempScale = new THREE.Vector3(1, 1, 1);
    const haloBuilt = buildChunkedInstancedLayerNode({
      layerName: 'maze-ceiling-light-halos',
      geometry: shared.haloGeometry,
      material: haloMat,
      items: ud.haloItems,
      getCoords: (item) => ({ x: item.x, z: item.z }),
      layout: ud.chunkLayout,
      castShadow: false,
      receiveShadow: false,
      trackColors: true,
      applyInstance: (item, _localIdx, _mesh, outMatrix, outColor) => {
        const fx = ud.fixtures[item.fixtureIndex];
        const active = fx && fx.condition !== 'burned_out';
        tempPos.set(item.x, item.y, item.z);
        tempScale.set(active ? item.sx : 0.0001, 1, active ? item.sz : 0.0001);
        outMatrix.compose(tempPos, tempQuat, tempScale);
        outColor.copy(fx ? fx.baseColor : burnedColor);
      },
    });
    const haloRefs = Array.isArray(haloBuilt?.itemTargets) ? haloBuilt.itemTargets : [];
    for (let i = 0; i < ud.fixtures.length; i += 1) {
      const fx = ud.fixtures[i];
      fx.haloBinding = fx.haloIndex >= 0 ? haloRefs[fx.haloIndex] || null : null;
    }
    ud.haloMat = haloMat;
    ud.haloNode = haloBuilt?.node || null;
    if (ud.haloNode) {
      lightsGroup.add(ud.haloNode);
    }
  }
  if (ud.haloNode) {
    ud.haloNode.visible = wantHalos;
  }

  const budget = resolveOverheadPointLightBudget(presetId);
  ud.activeLightBudget = budget;
  if (Array.isArray(ud.pointLightPool)) {
    while (ud.pointLightPool.length < budget) {
      const idx = ud.pointLightPool.length;
      const pl = new THREE.PointLight(
        CEILING_LIGHT_PALETTE.pointLightColor,
        0,
        CEILING_LIGHT_CONFIG.pointLightDistance,
        CEILING_LIGHT_CONFIG.pointLightDecay
      );
      pl.name = `maze-ceiling-pooled-light-${idx}`;
      pl.castShadow = false;
      pl.visible = true;
      lightsGroup.add(pl);
      ud.pointLightPool.push(pl);
    }
    for (let i = 0; i < ud.pointLightPool.length; i += 1) {
      const withinBudget = i < budget;
      ud.pointLightPool[i].visible = withinBudget;
      if (!withinBudget) {
        ud.pointLightPool[i].intensity = 0;
      }
    }
  }

  ud.lastPaintState = null;
  ud.qualityPreset = presetId;
  if (options.reducedMotion) {
    stepCeilingLights(lightsGroup, ud.outageState?.lastElapsedSec || 0, {
      reducedMotion: true,
      qualityPreset: presetId,
      paused: false,
    });
  }

  return true;
}

export function disposeCeilingLights(lightsGroup) {
  if (!lightsGroup) return;

  const disposedGeos = new Set();
  const disposedMats = new Set();
  const ud = lightsGroup.userData || {};

  lightsGroup.traverse((child) => {
    if (child.isLight && typeof child.dispose === 'function') {
      try {
        child.dispose();
      } catch {
        // Ignore light disposal errors.
      }
    }
    if (
      child.geometry &&
      !isSharedResource(child.geometry) &&
      !disposedGeos.has(child.geometry)
    ) {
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

  for (const key of ['housingMat', 'diffuserMat', 'haloMat']) {
    const m = ud[key];
    if (m && !isSharedResource(m) && !disposedMats.has(m)) {
      disposedMats.add(m);
      disposeMaterialWithTierPeer(m);
    }
  }

  if (lightsGroup.parent) {
    lightsGroup.parent.remove(lightsGroup);
  }
  lightsGroup.clear();

  ud.housingsNode = null;
  ud.housingMesh = null;
  ud.diffuserNode = null;
  ud.diffuserMesh = null;
  ud.haloNode = null;
  ud.housingMat = null;
  ud.diffuserMat = null;
  ud.haloMat = null;
  ud.pointLightPool = null;
  ud.fixtures = null;
}
