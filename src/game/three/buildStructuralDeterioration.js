import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { PROP_PLACEMENT_SPECS } from '../generation/environmentalPropPlacement';
import { resolveFloorHatchCutouts } from '../generation/hidingSpotPlacement';
import { createRng } from '../../utils/rng';
import { CELL_SIZE, WALL_HEIGHT, gridToWorld } from '../world/worldCoords';
import { MAZE_CEILING_CONFIG } from './buildMazeCeiling';
import { resolveElevatorShaftCutouts } from './buildElevatorScenery';
import { getEnvironmentalPropTextureSet } from './environmentalPropTextures';
import {
  getMazeSurfaceTextureSet,
  shouldUseSurfaceDetailMaps,
} from './mazeSurfaceTextures';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';
import { buildChunkedLayerNode, createMazeChunkLayout } from './spatialChunking';
import {
  CEILING_MIN_CLEAR_HEIGHT,
  FLOOR_RELIEF_MAX_Y,
  FLOOR_RELIEF_MIN_Y,
  MAX_CEILING_BEAM_PROTRUSION,
  MAX_CEILING_SOFFIT_PROTRUSION,
  MAX_FLOOR_CHIP_REACH,
  MAX_WALL_PROTRUSION,
  clamp,
  createGeometryAccumulatorArray,
  createPlaneFrame,
  emitBeamEdgeSpall,
  emitCeilingBranchCrackNetwork,
  emitFloorCornerImpactFracture,
  emitFloorFlakePockmark,
  emitFloorSettlementCrack,
  emitFloorSlabExpansionJointSpall,
  emitRibShearFracture,
  emitSoffitSlabDelamination,
  emitWallAngularSlabPeel,
  emitWallBranchCrackNetwork,
  emitWallCornerShearFracture,
  emitWallFormworkSeamDelamination,
  emitWallTerracedMultiDepthSpall,
  finalizeAccumulatorGeometry,
  lerp,
} from './structuralDeteriorationGeometry';

/**
 * Prop #20 — Structural Concrete Deterioration for THE ABYSS Android.
 *
 * Sculpted 3D physical concrete damage geometry merged into 11 spatially chunked
 * layers across walls, coffered ceilings (soffits, girders, ribs), and floors:
 * - Walls (4 layers): spall, cavity core, crack fissures, exposed oxidized rebar
 * - Ceilings (4 layers): spall, cavity core, crack fissures, exposed overhead rebar
 * - Floors (3 layers): spall, cavity core, crack fissures (relief in [0.002m, 0.014m])
 *
 * Strictly non-colliding, zero dynamic lights, zero per-frame updates, zero
 * CanvasTexture or onBeforeCompile patches, deterministic across 3 isolated RNG streams.
 */

const WALL_CAP_HEIGHT = 0.14;
const PILASTER_SEGMENT_INSET = 0.46;
const PILASTER_PLINTH_OUTER_REACH = 0.08;
const PILASTER_CLEAR_PAD = 0.06;
const MIN_CLEAR_SPAN_WIDTH = 0.56;
const FLOOR_WALL_SKIRT_MARGIN = 0.175;
const FLOOR_PILASTER_SKIRT_MARGIN = 0.245;

export const WALL_DAMAGE_FAMILIES = Object.freeze({
  ANGULAR_SLAB_PEEL: 'angular_slab_peel',
  FORMWORK_SEAM_DELAMINATION: 'formwork_seam_delamination',
  CORNER_SHEAR_FRACTURE: 'corner_shear_fracture',
  TERRACED_MULTI_DEPTH_SPALL: 'terraced_multi_depth_spall',
  MULTI_BRANCH_CRACK_NETWORK: 'multi_branch_crack_network',
});

export const CEILING_DAMAGE_FAMILIES = Object.freeze({
  SOFFIT_SLAB_DELAMINATION: 'soffit_slab_delamination',
  BEAM_EDGE_SPALL: 'beam_edge_spall',
  RIB_SHEAR_FRACTURE: 'rib_shear_fracture',
  CEILING_BRANCH_CRACK_NETWORK: 'ceiling_branch_crack_network',
});

export const CEILING_SURFACE_TYPES = Object.freeze({
  SOFFIT: 'soffit',
  BEAM: 'beam',
  RIB: 'rib',
});

export const FLOOR_DAMAGE_FAMILIES = Object.freeze({
  SLAB_EXPANSION_JOINT_SPALL: 'slab_expansion_joint_spall',
  FLOOR_FLAKE_POCKMARK: 'floor_flake_pockmark',
  CORNER_IMPACT_FRACTURE: 'corridor_corner_impact_fracture',
  FLOOR_SETTLEMENT_CRACK: 'floor_settlement_crack',
});

export const DETERIORATION_PROFILES = Object.freeze({
  HAIRLINE_BRANCH_CRACK: 'hairline_branch_crack',
  CHIPPED_EDGE_SPALL: 'chipped_edge_spall',
  SHALLOW_RECESSED_SPALL: 'shallow_recessed_spall',
  DEEP_CAVITY_FRACTURE: 'deep_cavity_fracture',
  EXPOSED_REBAR_BREAK: 'exposed_rebar_break',
  FORMWORK_SEAM_DELAMINATION: 'formwork_seam_delamination',
});

export const STRUCTURAL_DETERIORATION_PALETTE = Object.freeze({
  spallConcrete: 0x2f405b,
  cavityInterior: 0x182130,
  fracturedCrack: 0x0f1520,
  exposedRebar: 0x452b20,
  ceilingSpallConcrete: 0x28384f,
  ceilingCavityInterior: 0x151e2c,
  floorSpallConcrete: 0x1f2d43,
  floorCavityInterior: 0x101724,
});

const QUALITY_DENSITY_SCALE = Object.freeze({
  performance: 0.34,
  balanced: 0.82,
  high: 1.0,
});

const SCALE_TIERS = Object.freeze({
  SMALL: 'small',
  MEDIUM: 'medium',
  LARGE: 'large',
  EXTRA_LARGE: 'extra_large',
});

const deteriorationMaterialPool = new Map();
const deteriorationPresetLastUsed = new Map();
let deteriorationLruSeq = 0;

function touchPresetLru(presetId) {
  deteriorationLruSeq += 1;
  deteriorationPresetLastUsed.set(presetId, deteriorationLruSeq);
}

function disposeMaterialBundle(bundle) {
  if (!bundle || typeof bundle !== 'object') return;
  const seen = new Set();
  const keys = Object.keys(bundle);
  for (let i = 0; i < keys.length; i += 1) {
    const val = bundle[keys[i]];
    if (val && val.isMaterial && !seen.has(val)) {
      seen.add(val);
      disposeMaterialWithTierPeer(val, { allowShared: true });
    }
  }
}

export function getStructuralDeteriorationMaterials(options = {}) {
  const presetId = normalizeQualityPreset(
    options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
  );
  const existing = deteriorationMaterialPool.get(presetId);
  if (existing) {
    touchPresetLru(presetId);
    return existing;
  }

  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRough = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: presetId });
  const propTexSet = getEnvironmentalPropTextureSet({ qualityPreset: presetId });
  const wallTex = surfaceSet?.wall || {};
  const ceilTex = surfaceSet?.ceiling || {};
  const floorTex = surfaceSet?.floor || {};
  const rustTex = propTexSet?.rustMetal || {};

  const makeTiered = (opts, texBundle, bumpScale, polyFactor, polyUnits) => {
    const mat = createTieredMaterial(
      {
        ...opts,
        vertexColors: true,
        ...(texBundle?.map ? { map: texBundle.map } : {}),
        ...(useRough && texBundle?.roughnessMap ? { roughnessMap: texBundle.roughnessMap } : {}),
        ...(useBump && texBundle?.bumpMap ? { bumpMap: texBundle.bumpMap, bumpScale } : {}),
        polygonOffset: true,
        polygonOffsetFactor: polyFactor,
        polygonOffsetUnits: polyUnits,
      },
      { useLambert }
    );
    const active = getMaterialForQualityTier(mat, useLambert);
    markSharedResource(mat);
    markSharedResource(active);
    return active;
  };

  const bundle = Object.freeze({
    qualityPreset: presetId,
    spallConcrete: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.spallConcrete, roughness: 0.95, metalness: 0.04 },
      wallTex,
      0.045,
      -1,
      -1
    ),
    cavityInterior: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.cavityInterior, roughness: 0.98, metalness: 0.03 },
      wallTex,
      0.055,
      -1,
      -2
    ),
    fracturedCrack: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.fracturedCrack, roughness: 0.99, metalness: 0.02 },
      wallTex,
      0.02,
      -2,
      -3
    ),
    exposedRebar: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.exposedRebar, roughness: 0.86, metalness: 0.42 },
      rustTex,
      0.032,
      -1,
      -1
    ),
    ceilingSpallConcrete: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.ceilingSpallConcrete, roughness: 0.95, metalness: 0.04 },
      ceilTex,
      0.04,
      -1,
      -1
    ),
    ceilingCavityInterior: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.ceilingCavityInterior, roughness: 0.98, metalness: 0.03 },
      ceilTex,
      0.048,
      -1,
      -2
    ),
    floorSpallConcrete: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.floorSpallConcrete, roughness: 0.94, metalness: 0.05 },
      floorTex,
      0.035,
      -1,
      -1
    ),
    floorCavityInterior: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.floorCavityInterior, roughness: 0.98, metalness: 0.03 },
      floorTex,
      0.042,
      -1,
      -2
    ),
    floorFracturedCrack: makeTiered(
      { color: STRUCTURAL_DETERIORATION_PALETTE.fracturedCrack, roughness: 0.99, metalness: 0.02 },
      floorTex,
      0.018,
      -2,
      -4
    ),
  });

  deteriorationMaterialPool.set(presetId, bundle);
  touchPresetLru(presetId);
  return bundle;
}

export function pruneUnusedStructuralDeteriorationPools(
  activePreset = DEFAULT_RENDER_QUALITY_PRESET,
  options = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const keepPreset = normalizeQualityPreset(activePreset);
  const maxPresets = Math.max(1, options?.maxPresets ?? MAX_CACHED_QUALITY_PRESETS);
  if (deteriorationMaterialPool.size <= maxPresets) return 0;

  const candidates = [];
  deteriorationMaterialPool.forEach((_bundle, key) => {
    if (key !== keepPreset) {
      candidates.push({
        key,
        lastUsed: deteriorationPresetLastUsed.get(key) || 0,
      });
    }
  });
  candidates.sort((a, b) => a.lastUsed - b.lastUsed);

  let disposed = 0;
  while (deteriorationMaterialPool.size > maxPresets && candidates.length > 0) {
    const victim = candidates.shift();
    const bundle = deteriorationMaterialPool.get(victim.key);
    deteriorationMaterialPool.delete(victim.key);
    deteriorationPresetLastUsed.delete(victim.key);
    disposeMaterialBundle(bundle);
    disposed += 1;
  }
  return disposed;
}

export function disposeStructuralDeteriorationPools() {
  if (getActiveSharedPoolOwnerCount() > 0) {
    // Allow explicit full clear when called by disposeAllSharedPools (owners === 0)
  }
  deteriorationMaterialPool.forEach((bundle) => {
    disposeMaterialBundle(bundle);
  });
  deteriorationMaterialPool.clear();
  deteriorationPresetLastUsed.clear();
}

export function getStructuralDeteriorationPoolStats() {
  let materials = 0;
  deteriorationMaterialPool.forEach((bundle) => {
    const unique = new Set();
    Object.values(bundle).forEach((v) => {
      if (v && v.isMaterial) unique.add(v);
    });
    materials += unique.size;
  });
  return {
    presets: deteriorationMaterialPool.size,
    materials,
  };
}

registerSharedPoolClearer(disposeStructuralDeteriorationPools);

// ---------------------------------------------------------------------------
// Deterministic Hash, Regional Stress Field & Tone Variation
// ---------------------------------------------------------------------------

function normalizeSeedNumber(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return Math.abs(Math.floor(seed)) || 1;
  const s = String(seed ?? 'abyss');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function hash2i(ix, iy, seed = 9187) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function sampleRegionalDamageField(row, col, rows, cols, seedNum) {
  const gx = (col / Math.max(1, cols)) * 4.5;
  const gy = (row / Math.max(1, rows)) * 4.5;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2i(ix, iy, seedNum);
  const b = hash2i(ix + 1, iy, seedNum);
  const c = hash2i(ix, iy + 1, seedNum);
  const d = hash2i(ix + 1, iy + 1, seedNum);
  const coarse = lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  const fine = hash2i(col, row, seedNum + 313);
  return clamp(coarse * 0.72 + fine * 0.28, 0, 1);
}

function sampleConcreteCellTone(row, col, salt = 0) {
  const n = hash2i(col * 3 + salt, row * 5 - salt, 7411);
  const v = 0.84 + n * 0.22;
  return [v * 0.96, v * 0.99, v * 1.04];
}

// ---------------------------------------------------------------------------
// Spatial Hash & Exclusion Box Extraction (Android Scene Architecture)
// ---------------------------------------------------------------------------

function buildBoxSpatialHash(boxes) {
  const map = new Map();
  for (let i = 0; i < boxes.length; i += 1) {
    const b = boxes[i];
    const cx0 = Math.floor((b.minX - 0.5) / CELL_SIZE);
    const cx1 = Math.floor((b.maxX + 0.5) / CELL_SIZE);
    const cz0 = Math.floor((b.minZ - 0.5) / CELL_SIZE);
    const cz1 = Math.floor((b.maxZ + 0.5) / CELL_SIZE);
    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cz = cz0; cz <= cz1; cz += 1) {
        const key = `${cx},${cz}`;
        let arr = map.get(key);
        if (!arr) {
          arr = [];
          map.set(key, arr);
        }
        arr.push(b);
      }
    }
  }
  return map;
}

function addBoxToHash(hash, b) {
  const cx0 = Math.floor((b.minX - 0.5) / CELL_SIZE);
  const cx1 = Math.floor((b.maxX + 0.5) / CELL_SIZE);
  const cz0 = Math.floor((b.minZ - 0.5) / CELL_SIZE);
  const cz1 = Math.floor((b.maxZ + 0.5) / CELL_SIZE);
  for (let cx = cx0; cx <= cx1; cx += 1) {
    for (let cz = cz0; cz <= cz1; cz += 1) {
      const key = `${cx},${cz}`;
      let arr = hash.get(key);
      if (!arr) {
        arr = [];
        hash.set(key, arr);
      }
      arr.push(b);
    }
  }
}

function doesWorldBoxOverlapHash(box, hash, pad = 0, ignoreId = null) {
  if (!hash || hash.size === 0) return false;
  const cx0 = Math.floor((box.minX - pad - 0.5) / CELL_SIZE);
  const cx1 = Math.floor((box.maxX + pad + 0.5) / CELL_SIZE);
  const cz0 = Math.floor((box.minZ - pad - 0.5) / CELL_SIZE);
  const cz1 = Math.floor((box.maxZ + pad + 0.5) / CELL_SIZE);
  for (let cx = cx0; cx <= cx1; cx += 1) {
    for (let cz = cz0; cz <= cz1; cz += 1) {
      const arr = hash.get(`${cx},${cz}`);
      if (!arr) continue;
      for (let i = 0; i < arr.length; i += 1) {
        const o = arr[i];
        if (ignoreId && o.id === ignoreId) continue;
        if (
          box.maxX + pad > o.minX &&
          box.minX - pad < o.maxX &&
          box.maxY + pad > o.minY &&
          box.minY - pad < o.maxY &&
          box.maxZ + pad > o.minZ &&
          box.minZ - pad < o.maxZ
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function doesBoxOverlapAny(box, list, pad = 0) {
  for (let i = 0; i < list.length; i += 1) {
    const o = list[i];
    if (
      box.maxX + pad > o.minX &&
      box.minX - pad < o.maxX &&
      box.maxZ + pad > o.minZ &&
      box.minZ - pad < o.maxZ
    ) {
      return true;
    }
  }
  return false;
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

function resolvePropWorldTransform(maze, prop) {
  if (!prop || typeof prop !== 'object') return null;
  let x = prop.x;
  let z = prop.z;
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    const wp = gridToWorld(prop.row, prop.col, maze);
    if (!wp) return null;
    x = wp.x + (Number(prop.offsetX) || 0);
    z = wp.z + (Number(prop.offsetZ) || 0);
  }
  const yaw = Number.isFinite(prop.yaw) ? prop.yaw : Number(prop.rotationYaw) || 0;
  const scale = Number.isFinite(prop.scale) && prop.scale > 0 ? prop.scale : 1;
  return { x, z, yaw, scale };
}

function addOrientedBoxAABB(outList, cx, cz, yaw, halfW, halfD, minY, maxY, kind) {
  if (!Number.isFinite(cx) || !Number.isFinite(cz)) return;
  const cos = Math.abs(Math.cos(yaw || 0));
  const sin = Math.abs(Math.sin(yaw || 0));
  const ex = halfW * cos + halfD * sin;
  const ez = halfW * sin + halfD * cos;
  outList.push({
    minX: cx - ex,
    maxX: cx + ex,
    minY,
    maxY,
    minZ: cz - ez,
    maxZ: cz + ez,
    kind,
  });
}

function collectObjectBoxBounds(rootObj, outList, kind, minYFilter = -Infinity) {
  if (!rootObj || typeof rootObj.traverse !== 'function') return;
  rootObj.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    const boxes = node.geometry.userData?.boxBounds;
    if (Array.isArray(boxes) && boxes.length > 0) {
      for (let i = 0; i < boxes.length; i += 1) {
        const b = boxes[i];
        if (b.maxY < minYFilter) continue;
        outList.push({
          minX: b.minX,
          maxX: b.maxX,
          minY: b.minY,
          maxY: b.maxY,
          minZ: b.minZ,
          maxZ: b.maxZ,
          kind,
        });
      }
      return;
    }
    if (!node.geometry.boundingBox) {
      node.geometry.computeBoundingBox?.();
    }
    const bb = node.geometry.boundingBox;
    if (bb && !bb.isEmpty()) {
      node.updateWorldMatrix?.(true, false);
      const wb = bb.clone().applyMatrix4(node.matrixWorld);
      const spanX = wb.max.x - wb.min.x;
      const spanZ = wb.max.z - wb.min.z;
      // Never treat a merged multi-cell spatial chunk mesh AABB as a single solid obstacle
      if (wb.max.y >= minYFilter && spanX <= CELL_SIZE * 0.85 && spanZ <= CELL_SIZE * 0.85) {
        outList.push({
          minX: wb.min.x,
          maxX: wb.max.x,
          minY: wb.min.y,
          maxY: wb.max.y,
          minZ: wb.min.z,
          maxZ: wb.max.z,
          kind,
        });
      }
    }
  });
}

function buildProtectedCellSet(maze) {
  const set = new Set();
  const addCellAndNeighbors = (cell) => {
    if (!cell || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) return;
    set.add(`${cell.row},${cell.col}`);
  };
  addCellAndNeighbors(maze?.start);
  addCellAndNeighbors(maze?.exit);
  return set;
}

function collectHazardDecoyList(maze, filterKeys = null) {
  const hd = maze?.hazardDecoys;
  if (!hd || typeof hd !== 'object') return [];
  const source = hd.byLayer || hd;
  const allKeys = filterKeys || [
    'floorGrateDecoys',
    'wallCollapseDecoys',
    'waterTankDecoys',
    'suspendedMachineryDecoys',
    'ventilationDuctDecoys',
    'ceilingCollapseDecoys',
    'electricalWiringDecoys',
    'steamPipeDecoys',
    'fallingPipesDecoys',
  ];
  const out = [];
  for (let i = 0; i < allKeys.length; i += 1) {
    const arr = source[allKeys[i]];
    if (Array.isArray(arr)) {
      for (let j = 0; j < arr.length; j += 1) {
        out.push({ ...arr[j], _layer: allKeys[i] });
      }
    }
  }
  return out;
}

function buildWallPropExclusionRects(maze, shaftCutouts) {
  const boxes = [];
  const props = Array.isArray(maze?.environmentalProps) ? maze.environmentalProps : [];
  for (let i = 0; i < props.length; i += 1) {
    const p = props[i];
    const tf = resolvePropWorldTransform(maze, p);
    if (!tf) continue;
    const spec = PROP_PLACEMENT_SPECS?.[p.type];
    const hw = (spec?.halfW ?? 0.55) * tf.scale + 0.14;
    const hd = (spec?.halfD ?? 0.55) * tf.scale + 0.14;
    const isWallMount = p.type === 'electrical_panel';
    const minY = isWallMount ? 0.95 : 0;
    const maxY = isWallMount ? 2.28 : (PROP_EXCLUSION_HEIGHTS[p.type] ?? 1.6) * tf.scale + 0.15;
    addOrientedBoxAABB(boxes, tf.x, tf.z, tf.yaw, hw, hd, minY, maxY, 'prop');
  }

  // Wall/floor/overhead decoys that touch or hug walls
  const decoys = collectHazardDecoyList(maze, [
    'wallCollapseDecoys',
    'electricalWiringDecoys',
    'steamPipeDecoys',
    'waterTankDecoys',
    'floorGrateDecoys',
  ]);
  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const wp = Number.isFinite(d.x) && Number.isFinite(d.z)
      ? { x: d.x, z: d.z }
      : gridToWorld(d.row, d.col, maze);
    if (!wp) continue;
    const rad = d._layer === 'wallCollapseDecoys' ? 1.15 : 0.78;
    boxes.push({
      minX: wp.x - rad,
      maxX: wp.x + rad,
      minY: 0,
      maxY: WALL_HEIGHT + 0.2,
      minZ: wp.z - rad,
      maxZ: wp.z + rad,
      kind: 'decoy',
    });
  }

  // Elevator shaft cutouts
  for (let i = 0; i < shaftCutouts.length; i += 1) {
    const c = shaftCutouts[i];
    boxes.push({
      minX: c.minX - 0.35,
      maxX: c.maxX + 0.35,
      minY: -0.2,
      maxY: WALL_HEIGHT + 1.0,
      minZ: c.minZ - 0.35,
      maxZ: c.maxZ + 0.35,
      kind: 'elevator_shaft',
    });
  }

  return buildBoxSpatialHash(boxes);
}

// ===========================================================================
// STAGE 1: WALL STRUCTURAL DETERIORATION
// ===========================================================================

function collectWallFaceCandidates(maze, protectedCells, shaftCutouts) {
  const grid = maze?.grid;
  const rows = grid?.length || 0;
  const cols = grid?.[0]?.length || 0;
  const halfCell = CELL_SIZE * 0.5;
  const faces = [];

  const dirs = [
    { id: 'N', dRow: -1, dCol: 0, nx: 0, nz: 1, tx: 1, tz: 0 },
    { id: 'S', dRow: 1, dCol: 0, nx: 0, nz: -1, tx: -1, tz: 0 },
    { id: 'W', dRow: 0, dCol: -1, nx: 1, nz: 0, tx: 0, tz: -1 },
    { id: 'E', dRow: 0, dCol: 1, nx: -1, nz: 0, tx: 0, tz: 1 },
  ];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;
      if (protectedCells.has(`${r},${c}`)) continue;
      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;

      // Skip cells inside elevator shaft cutouts
      if (
        doesBoxOverlapAny(
          { minX: wp.x - 0.2, maxX: wp.x + 0.2, minZ: wp.z - 0.2, maxZ: wp.z + 0.2 },
          shaftCutouts,
          0.25
        )
      ) {
        continue;
      }

      for (let d = 0; d < dirs.length; d += 1) {
        const dir = dirs[d];
        const nr = r + dir.dRow;
        const nc = c + dir.dCol;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if (grid[nr][nc] !== CELL_TYPES.WALL) continue;

        const originX = wp.x - dir.nx * halfCell;
        const originZ = wp.z - dir.nz * halfCell;

        // Inset edges cleanly to stay clear of wall pilasters & perpendicular corners
        const endInset = PILASTER_SEGMENT_INSET + PILASTER_PLINTH_OUTER_REACH + PILASTER_CLEAR_PAD;
        const minT = -halfCell + endInset;
        const maxT = halfCell - endInset;
        if (maxT - minT < MIN_CLEAR_SPAN_WIDTH) continue;

        faces.push({
          key: `${r},${c},${dir.id}`,
          row: r,
          col: c,
          dirId: dir.id,
          originX,
          originZ,
          nx: dir.nx,
          nz: dir.nz,
          tx: dir.tx,
          tz: dir.tz,
          minT,
          maxT,
          spanT: maxT - minT,
        });
      }
    }
  }
  return faces;
}

function buildWallStructuralDeterioration(maze, { worldSeed, qualityPreset, densityScale, shaftCutouts, chunkLayout }) {
  const grid = maze?.grid;
  const rows = grid?.length || 0;
  const cols = grid?.[0]?.length || 0;
  if (rows === 0 || cols === 0) return null;

  const wallRng = createRng(`${worldSeed}-structural-deterioration-v2`);
  const wallSeedNum = normalizeSeedNumber(`${worldSeed}-walls`);
  const protectedCells = buildProtectedCellSet(maze);
  const faces = collectWallFaceCandidates(maze, protectedCells, shaftCutouts);
  if (faces.length === 0) return null;

  const exclusionHash = buildWallPropExclusionRects(maze, shaftCutouts);
  const bodyHeight = Math.max(0.5, WALL_HEIGHT - WALL_CAP_HEIGHT);
  const minWallY = 0.08;
  const maxWallY = bodyHeight - 0.12;

  const spallAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const cavityAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const crackAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const rebarAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);

  const scored = faces.map((face) => {
    const stress = sampleRegionalDamageField(face.row, face.col, rows, cols, wallSeedNum);
    const regionalWeight = stress < 0.25 ? stress * 0.32 : stress * 0.75;
    return { face, stress, score: regionalWeight + wallRng() * 0.34 };
  });
  scored.sort((a, b) => b.score - a.score);

  const seedDensity = 0.86 + wallRng() * 0.28;
  const targetSites = clamp(
    Math.round(scored.length * 0.2 * seedDensity * densityScale),
    Math.min(8, scored.length),
    Math.round(96 * densityScale)
  );

  const selected = [];
  const cellCount = new Map();
  for (let i = 0; i < scored.length && selected.length < targetSites; i += 1) {
    const item = scored[i];
    const ck = `${item.face.row},${item.face.col}`;
    const maxInCell = item.stress > 0.58 ? 2 : 1;
    if ((cellCount.get(ck) || 0) >= maxInCell) continue;
    cellCount.set(ck, (cellCount.get(ck) || 0) + 1);
    selected.push(item);
  }

  // Deterministic Fisher-Yates shuffle so damage families don't cluster by score
  for (let i = selected.length - 1; i > 0; i -= 1) {
    const j = Math.floor(wallRng() * (i + 1));
    const tmp = selected[i];
    selected[i] = selected[j];
    selected[j] = tmp;
  }

  const familyCounts = {
    [WALL_DAMAGE_FAMILIES.ANGULAR_SLAB_PEEL]: 0,
    [WALL_DAMAGE_FAMILIES.FORMWORK_SEAM_DELAMINATION]: 0,
    [WALL_DAMAGE_FAMILIES.CORNER_SHEAR_FRACTURE]: 0,
    [WALL_DAMAGE_FAMILIES.TERRACED_MULTI_DEPTH_SPALL]: 0,
    [WALL_DAMAGE_FAMILIES.MULTI_BRANCH_CRACK_NETWORK]: 0,
  };
  const profileCounts = {
    [DETERIORATION_PROFILES.HAIRLINE_BRANCH_CRACK]: 0,
    [DETERIORATION_PROFILES.CHIPPED_EDGE_SPALL]: 0,
    [DETERIORATION_PROFILES.SHALLOW_RECESSED_SPALL]: 0,
    [DETERIORATION_PROFILES.DEEP_CAVITY_FRACTURE]: 0,
    [DETERIORATION_PROFILES.EXPOSED_REBAR_BREAK]: 0,
    [DETERIORATION_PROFILES.FORMWORK_SEAM_DELAMINATION]: 0,
  };

  const missingFamilies = new Set(Object.values(WALL_DAMAGE_FAMILIES));
  let emittedSites = 0;
  let aggregateNoduleCount = 0;
  let rebarRodCount = 0;
  let wallFootChipCount = 0;
  const maxRebarSites = Math.max(2, Math.floor(targetSites * 0.22));
  let rebarSites = 0;

  for (let i = 0; i < selected.length; i += 1) {
    const { face, stress } = selected[i];
    const baseTone = sampleConcreteCellTone(face.row, face.col, 7);

    // Choose family ensuring all 5 families appear on every standard maze
    let family;
    if (missingFamilies.size > 0 && i < 12) {
      family = Array.from(missingFamilies)[0];
    } else {
      const r = wallRng();
      if (r < 0.27) family = WALL_DAMAGE_FAMILIES.ANGULAR_SLAB_PEEL;
      else if (r < 0.45) family = WALL_DAMAGE_FAMILIES.FORMWORK_SEAM_DELAMINATION;
      else if (r < 0.62) family = WALL_DAMAGE_FAMILIES.CORNER_SHEAR_FRACTURE;
      else if (r < 0.8) family = WALL_DAMAGE_FAMILIES.TERRACED_MULTI_DEPTH_SPALL;
      else family = WALL_DAMAGE_FAMILIES.MULTI_BRANCH_CRACK_NETWORK;
    }

    const scaleRoll = wallRng();
    const scaleMul =
      stress > 0.55 && scaleRoll < 0.25
        ? 1.24 + wallRng() * 0.24
        : scaleRoll < 0.58
          ? 0.88 + wallRng() * 0.26
          : 0.62 + wallRng() * 0.2;

    // Resolve wall-local bounding window and verify exclusion against props/decoys
    let placement = null;
    for (let attempt = 0; attempt < 3 && !placement; attempt += 1) {
      const shrink = attempt === 0 ? 1 : attempt === 1 ? 0.78 : 0.6;
      const halfW = clamp(0.36 * scaleMul * shrink, 0.18, face.spanT * 0.44);
      const halfH = clamp(0.32 * scaleMul * shrink, 0.16, (maxWallY - minWallY) * 0.32);
      const centerT = lerp(face.minT + halfW, face.maxT - halfW, wallRng());
      const seamHeights = [0.52, 1.12, 2.12];
      const centerY =
        family === WALL_DAMAGE_FAMILIES.FORMWORK_SEAM_DELAMINATION
          ? seamHeights[Math.floor(wallRng() * seamHeights.length)]
          : family === WALL_DAMAGE_FAMILIES.CORNER_SHEAR_FRACTURE
            ? wallRng() < 0.55
              ? minWallY + halfH + 0.04
              : maxWallY - halfH - 0.04
            : lerp(minWallY + halfH, maxWallY - halfH, wallRng());

      const wMinT = clamp(centerT - halfW, face.minT, face.maxT);
      const wMaxT = clamp(centerT + halfW, face.minT, face.maxT);
      const wMinY = clamp(centerY - halfH, minWallY, maxWallY);
      const wMaxY = clamp(centerY + halfH, minWallY, maxWallY);
      if (wMaxT - wMinT < 0.24 || wMaxY - wMinY < 0.22) continue;

      // World-space AABB for exclusion lookup
      const pA = [face.originX + face.tx * wMinT, wMinY, face.originZ + face.tz * wMinT];
      const pB = [face.originX + face.tx * wMaxT + face.nx * 0.12, wMaxY, face.originZ + face.tz * wMaxT + face.nz * 0.12];
      const worldBox = {
        minX: Math.min(pA[0], pB[0]),
        maxX: Math.max(pA[0], pB[0]),
        minY: wMinY,
        maxY: wMaxY,
        minZ: Math.min(pA[2], pB[2]),
        maxZ: Math.max(pA[2], pB[2]),
      };
      if (!doesWorldBoxOverlapHash(worldBox, exclusionHash, 0.06)) {
        placement = { centerT, centerY, halfW, halfH, wMinT, wMaxT, wMinY, wMaxY, scaleMul: scaleMul * shrink };
      }
    }
    if (!placement) continue;

    const chunkIdx = chunkLayout.getChunkIndex(
      face.originX + face.tx * placement.centerT,
      face.originZ + face.tz * placement.centerT
    );
    const nearFloor = placement.wMinY < 0.56;
    const needDeepCavity =
      profileCounts[DETERIORATION_PROFILES.DEEP_CAVITY_FRACTURE] === 0;
    const needRebar =
      profileCounts[DETERIORATION_PROFILES.EXPOSED_REBAR_BREAK] === 0;
    const wantRebar =
      rebarSites < maxRebarSites &&
      ((needRebar && family !== WALL_DAMAGE_FAMILIES.TERRACED_MULTI_DEPTH_SPALL) ||
        (needRebar && !needDeepCavity) ||
        (qualityPreset !== 'performance' && stress > 0.42 && wallRng() < 0.45) ||
        (qualityPreset === 'performance' && rebarSites < 2 && wallRng() < 0.28));

    let res = { nodules: 0, rods: 0, chips: 0 };
    if (family === WALL_DAMAGE_FAMILIES.ANGULAR_SLAB_PEEL) {
      res = emitWallAngularSlabPeel(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        rebarAccs[chunkIdx],
        face,
        wallRng,
        baseTone,
        {
          centerT: placement.centerT,
          centerY: placement.centerY,
          halfW: placement.halfW,
          halfH: placement.halfH,
          tiltAngle: (wallRng() - 0.5) * 0.9,
          minT: placement.wMinT,
          maxT: placement.wMaxT,
          minY: placement.wMinY,
          maxY: placement.wMaxY,
          includeRebar: wantRebar,
          nearFloor,
        }
      );
      profileCounts[res.rods > 0 ? DETERIORATION_PROFILES.EXPOSED_REBAR_BREAK : DETERIORATION_PROFILES.SHALLOW_RECESSED_SPALL] += 1;
    } else if (family === WALL_DAMAGE_FAMILIES.FORMWORK_SEAM_DELAMINATION) {
      res = emitWallFormworkSeamDelamination(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        rebarAccs[chunkIdx],
        face,
        wallRng,
        baseTone,
        {
          centerT: placement.centerT,
          seamY: placement.centerY,
          totalLen: Math.min(face.spanT * 0.85, placement.halfW * 2.2),
          halfBand: clamp(0.1 + wallRng() * 0.08, 0.08, 0.2),
          minT: face.minT,
          maxT: face.maxT,
          minY: minWallY,
          maxY: maxWallY,
          includeRebar: wantRebar && wallRng() < 0.45,
          nearFloor,
        }
      );
      profileCounts[DETERIORATION_PROFILES.FORMWORK_SEAM_DELAMINATION] += 1;
    } else if (family === WALL_DAMAGE_FAMILIES.CORNER_SHEAR_FRACTURE) {
      const leftCorner = wallRng() < 0.5;
      const botCorner = placement.centerY < (minWallY + maxWallY) * 0.5;
      res = emitWallCornerShearFracture(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        rebarAccs[chunkIdx],
        face,
        wallRng,
        baseTone,
        {
          anchorT: leftCorner ? placement.wMinT : placement.wMaxT,
          anchorY: botCorner ? placement.wMinY : placement.wMaxY,
          dirSignT: leftCorner ? 1 : -1,
          dirSignY: botCorner ? 1 : -1,
          width: placement.wMaxT - placement.wMinT,
          height: placement.wMaxY - placement.wMinY,
          minT: placement.wMinT,
          maxT: placement.wMaxT,
          minY: placement.wMinY,
          maxY: placement.wMaxY,
          includeRebar: wantRebar && wallRng() < 0.45,
          nearFloor: botCorner && nearFloor,
        }
      );
      profileCounts[DETERIORATION_PROFILES.CHIPPED_EDGE_SPALL] += 1;
    } else if (family === WALL_DAMAGE_FAMILIES.TERRACED_MULTI_DEPTH_SPALL) {
      res = emitWallTerracedMultiDepthSpall(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        rebarAccs[chunkIdx],
        face,
        wallRng,
        baseTone,
        {
          centerT: placement.centerT,
          centerY: placement.centerY,
          halfW: placement.halfW,
          halfH: placement.halfH,
          tiltAngle: (wallRng() - 0.5) * 0.7,
          minT: placement.wMinT,
          maxT: placement.wMaxT,
          minY: placement.wMinY,
          maxY: placement.wMaxY,
          includeRebar: wantRebar || profileCounts[DETERIORATION_PROFILES.EXPOSED_REBAR_BREAK] === 0,
          nearFloor,
        }
      );
      profileCounts[res.rods > 0 ? DETERIORATION_PROFILES.EXPOSED_REBAR_BREAK : DETERIORATION_PROFILES.DEEP_CAVITY_FRACTURE] += 1;
    } else {
      res = emitWallBranchCrackNetwork(
        crackAccs[chunkIdx],
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        face,
        wallRng,
        baseTone,
        {
          minT: placement.wMinT,
          maxT: placement.wMaxT,
          minY: placement.wMinY,
          maxY: placement.wMaxY,
          scaleMul: placement.scaleMul,
        }
      );
      profileCounts[DETERIORATION_PROFILES.HAIRLINE_BRANCH_CRACK] += 1;
    }

    if (res.rods > 0) {
      rebarSites += 1;
      rebarRodCount += res.rods;
    }
    aggregateNoduleCount += res.nodules;
    wallFootChipCount += res.chips;
    emittedSites += 1;
    missingFamilies.delete(family);
    familyCounts[family] += 1;
  }

  return {
    totalSites: emittedSites,
    familyCounts,
    profileCounts,
    rebarRodCount,
    aggregateNoduleCount,
    wallFootChipCount,
    spallAccs,
    cavityAccs,
    crackAccs,
    rebarAccs,
  };
}

// ===========================================================================
// STAGE 2: CEILING STRUCTURAL DETERIORATION (SOFFIT, BEAM, RIB)
// ===========================================================================

function buildCeilingArchitectureAndExclusions(maze, options, shaftCutouts) {
  const grid = maze?.grid;
  const rows = grid?.length || 0;
  const cols = grid?.[0]?.length || 0;
  const topLeft = gridToWorld(0, 0, maze);
  const bottomRight = gridToWorld(rows - 1, cols - 1, maze);
  const cfg = MAZE_CEILING_CONFIG;
  const soffitY = options.ceilingGroup?.userData?.soffitY ?? cfg.soffitY;
  const beamBottomY = options.ceilingGroup?.userData?.beamBottomY ?? cfg.beamBottomY;
  const beamHalf = cfg.beamWidth * 0.5;
  const ribBottomY = cfg.ribBottomY;
  const ribHalf = cfg.ribWidth * 0.5;

  const floorWidth = cols * CELL_SIZE;
  const floorDepth = rows * CELL_SIZE;
  const centerX = (topLeft.x + bottomRight.x) * 0.5;
  const centerZ = (topLeft.z + bottomRight.z) * 0.5;
  const innerMinX = centerX - (floorWidth - 0.7) * 0.5;
  const innerMaxX = centerX + (floorWidth - 0.7) * 0.5;
  const innerMinZ = centerZ - (floorDepth - 0.7) * 0.5;
  const innerMaxZ = centerZ + (floorDepth - 0.7) * 0.5;

  const protectedCells = buildProtectedCellSet(maze);
  const structuralBoxes = [];
  const beamSegments = [];
  const ribSegments = [];
  const soffitBays = [];

  const evenRowZs = [];
  for (let r = 2; r <= rows - 3; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (wp) evenRowZs.push({ r, z: wp.z });
  }
  const evenColXs = [];
  for (let c = 2; c <= cols - 3; c += 2) {
    const wp = gridToWorld(0, c, maze);
    if (wp) evenColXs.push({ c, x: wp.x });
  }

  const xBounds = [innerMinX];
  for (let i = 0; i < evenColXs.length; i += 1) {
    xBounds.push(evenColXs[i].x - beamHalf, evenColXs[i].x + beamHalf);
  }
  xBounds.push(innerMaxX);

  const zBounds = [innerMinZ];
  for (let i = 0; i < evenRowZs.length; i += 1) {
    zBounds.push(evenRowZs[i].z - beamHalf, evenRowZs[i].z + beamHalf);
  }
  zBounds.push(innerMaxZ);

  // Primary X-girders
  for (let i = 0; i < evenRowZs.length; i += 1) {
    const { r, z } = evenRowZs[i];
    const id = `x-girder-${r}`;
    structuralBoxes.push({ id, minX: innerMinX, maxX: innerMaxX, minY: beamBottomY, maxY: soffitY, minZ: z - beamHalf, maxZ: z + beamHalf });
    for (let s = 0; s < xBounds.length; s += 2) {
      const xA = xBounds[s];
      const xB = xBounds[s + 1];
      const colCell = 1 + s;
      if (xB - xA < 0.8 || colCell < 1 || colCell >= cols - 1) continue;
      if (grid[r]?.[colCell] !== CELL_TYPES.PATH || protectedCells.has(`${r},${colCell}`)) continue;
      beamSegments.push({
        id,
        row: r,
        col: colCell,
        alongAxis: 'x',
        cx: (xA + xB) * 0.5,
        cz: z,
        sx: xB - xA,
        sy: soffitY - beamBottomY,
        sz: cfg.beamWidth,
        minX: xA,
        maxX: xB,
        minY: beamBottomY,
        maxY: soffitY,
        minZ: z - beamHalf,
        maxZ: z + beamHalf,
      });
    }
  }

  // Primary Z-girders
  for (let i = 0; i < evenColXs.length; i += 1) {
    const { c, x } = evenColXs[i];
    for (let s = 0; s < zBounds.length; s += 2) {
      const zA = zBounds[s];
      const zB = zBounds[s + 1];
      const rowCell = 1 + s;
      if (zB - zA < 0.8 || rowCell < 1 || rowCell >= rows - 1) continue;
      const id = `z-girder-${c}-${rowCell}`;
      const box = { id, minX: x - beamHalf, maxX: x + beamHalf, minY: beamBottomY, maxY: soffitY, minZ: zA, maxZ: zB };
      structuralBoxes.push(box);
      if (grid[rowCell]?.[c] === CELL_TYPES.PATH && !protectedCells.has(`${rowCell},${c}`)) {
        beamSegments.push({
          id,
          row: rowCell,
          col: c,
          alongAxis: 'z',
          cx: x,
          cz: (zA + zB) * 0.5,
          sx: cfg.beamWidth,
          sy: soffitY - beamBottomY,
          sz: zB - zA,
          ...box,
        });
      }
    }
  }

  // Transverse X-ribs on odd rows
  for (let r = 1; r <= rows - 2; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (!wp) continue;
    for (let s = 0; s < xBounds.length; s += 2) {
      const xA = xBounds[s];
      const xB = xBounds[s + 1];
      const colCell = 1 + s;
      if (xB - xA < 0.8 || colCell < 1 || colCell >= cols - 1) continue;
      const id = `x-rib-${r}-${colCell}`;
      const box = { id, minX: xA, maxX: xB, minY: ribBottomY, maxY: soffitY, minZ: wp.z - ribHalf, maxZ: wp.z + ribHalf };
      structuralBoxes.push(box);
      if (grid[r]?.[colCell] === CELL_TYPES.PATH && !protectedCells.has(`${r},${colCell}`)) {
        ribSegments.push({
          id,
          row: r,
          col: colCell,
          alongAxis: 'x',
          cx: (xA + xB) * 0.5,
          cz: wp.z,
          sx: xB - xA,
          sy: soffitY - ribBottomY,
          sz: cfg.ribWidth,
          ...box,
        });
      }
    }
  }

  // Coffered soffit bays over walkable cells (split cleanly away from ribs & beams)
  const halfCell = CELL_SIZE * 0.5;
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH || protectedCells.has(`${r},${c}`)) continue;
      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;
      const bayBox = {
        minX: wp.x - halfCell + 0.45,
        maxX: wp.x + halfCell - 0.45,
        minZ: wp.z - halfCell + 0.45,
        maxZ: wp.z + halfCell - 0.45,
      };
      if (doesBoxOverlapAny(bayBox, shaftCutouts, 0.35)) continue;

      if (r % 2 === 1) {
        // Odd rows have a central X-rib: expose north and south coffer bays
        const northMinZ = wp.z - halfCell + 0.42;
        const northMaxZ = wp.z - ribHalf - 0.1;
        if (northMaxZ - northMinZ > 0.55) {
          soffitBays.push({
            key: `soffit-${r}-${c}-n`,
            row: r,
            col: c,
            minX: bayBox.minX,
            maxX: bayBox.maxX,
            minZ: northMinZ,
            maxZ: northMaxZ,
            widthX: bayBox.maxX - bayBox.minX,
            depthZ: northMaxZ - northMinZ,
          });
        }
        const southMinZ = wp.z + ribHalf + 0.1;
        const southMaxZ = wp.z + halfCell - 0.42;
        if (southMaxZ - southMinZ > 0.55) {
          soffitBays.push({
            key: `soffit-${r}-${c}-s`,
            row: r,
            col: c,
            minX: bayBox.minX,
            maxX: bayBox.maxX,
            minZ: southMinZ,
            maxZ: southMaxZ,
            widthX: bayBox.maxX - bayBox.minX,
            depthZ: southMaxZ - southMinZ,
          });
        }
      } else {
        // Even rows have a central X-girder: expose flanking strips
        const northMinZ = wp.z - halfCell + 0.35;
        const northMaxZ = wp.z - beamHalf - 0.1;
        if (northMaxZ - northMinZ > 0.5) {
          soffitBays.push({
            key: `soffit-${r}-${c}-en`,
            row: r,
            col: c,
            minX: bayBox.minX,
            maxX: bayBox.maxX,
            minZ: northMinZ,
            maxZ: northMaxZ,
            widthX: bayBox.maxX - bayBox.minX,
            depthZ: northMaxZ - northMinZ,
          });
        }
      }
    }
  }

  // Collect overhead infrastructure exclusions (P03 vents/lights/electrical + P02 overhead decoys + shaft cutouts)
  const infraBoxes = [];
  collectObjectBoxBounds(options.ceilingVentsGroup, infraBoxes, 'vent', 2.8);
  collectObjectBoxBounds(options.ceilingLightsGroup, infraBoxes, 'light', 2.8);
  collectObjectBoxBounds(options.ceilingElectricalGroup, infraBoxes, 'electrical', 2.8);
  collectObjectBoxBounds(options.hazardDecoysGroup, infraBoxes, 'decoy', 2.6);

  const ventMeta =
    options.ceilingVentsGroup?.userData?.ventMetadata ||
    options.ceilingVentsGroup?.userData?.vents ||
    [];
  for (let i = 0; i < ventMeta.length; i += 1) {
    const v = ventMeta[i];
    if (!Number.isFinite(v?.x) || !Number.isFinite(v?.z)) continue;
    const hw = (v.width ?? 0.9) * 0.5 + 0.08;
    const hd = (v.depth ?? 0.9) * 0.5 + 0.08;
    infraBoxes.push({
      minX: v.x - hw,
      maxX: v.x + hw,
      minY: (v.y ?? 3.06) - 0.08,
      maxY: soffitY + 0.05,
      minZ: v.z - hd,
      maxZ: v.z + hd,
      kind: 'vent_meta',
    });
  }

  const ductTrunks = options.ceilingVentsGroup?.userData?.ductTrunks || [];
  for (let i = 0; i < ductTrunks.length; i += 1) {
    const t = ductTrunks[i];
    if (Number.isFinite(t?.minX) && Number.isFinite(t?.maxX) && Number.isFinite(t?.minZ) && Number.isFinite(t?.maxZ)) {
      infraBoxes.push({
        minX: t.minX - 0.06,
        maxX: t.maxX + 0.06,
        minY: (t.minY ?? 3.1) - 0.06,
        maxY: soffitY + 0.05,
        minZ: t.minZ - 0.06,
        maxZ: t.maxZ + 0.06,
        kind: 'duct_trunk',
      });
    }
  }

  const lightFixtures = options.ceilingLightsGroup?.userData?.fixtures || [];
  for (let i = 0; i < lightFixtures.length; i += 1) {
    const f = lightFixtures[i];
    if (!Number.isFinite(f?.x) || !Number.isFinite(f?.z)) continue;
    const yaw = Number.isFinite(f.yaw) ? f.yaw : Number(f.yaw90) || 0;
    const isFluorescent =
      f.type === 'fluorescent' ||
      f.type === 'fluorescent_batten' ||
      f.designType === 'fluorescent_batten';
    const hw = Number.isFinite(f.width) ? f.width * 0.5 + 0.08 : isFluorescent ? 0.68 : 0.42;
    const hd = Number.isFinite(f.depth) ? f.depth * 0.5 + 0.08 : isFluorescent ? 0.35 : 0.42;
    addOrientedBoxAABB(infraBoxes, f.x, f.z, yaw, hw, hd, 3.0, soffitY + 0.05, 'light_fixture');
  }

  const overheadDecoys = collectHazardDecoyList(maze, [
    'waterTankDecoys',
    'suspendedMachineryDecoys',
    'ventilationDuctDecoys',
    'ceilingCollapseDecoys',
    'electricalWiringDecoys',
    'steamPipeDecoys',
    'fallingPipesDecoys',
  ]);
  for (let i = 0; i < overheadDecoys.length; i += 1) {
    const d = overheadDecoys[i];
    const wp = Number.isFinite(d.x) && Number.isFinite(d.z)
      ? { x: d.x, z: d.z }
      : gridToWorld(d.row, d.col, maze);
    if (!wp) continue;
    infraBoxes.push({
      minX: wp.x - 1.05,
      maxX: wp.x + 1.05,
      minY: 2.6,
      maxY: soffitY + 0.2,
      minZ: wp.z - 1.05,
      maxZ: wp.z + 1.05,
      kind: 'overhead_decoy',
    });
  }

  for (let i = 0; i < shaftCutouts.length; i += 1) {
    const c = shaftCutouts[i];
    infraBoxes.push({
      minX: c.minX - 0.35,
      maxX: c.maxX + 0.35,
      minY: 2.5,
      maxY: soffitY + 0.5,
      minZ: c.minZ - 0.35,
      maxZ: c.maxZ + 0.35,
      kind: 'elevator_shaft',
    });
  }

  return {
    soffitY,
    beamBottomY,
    ribBottomY,
    soffitBays,
    beamSegments,
    ribSegments,
    structuralHash: buildBoxSpatialHash(structuralBoxes),
    infraHash: buildBoxSpatialHash(infraBoxes),
  };
}

function buildCeilingStructuralDeterioration(maze, { options, worldSeed, qualityPreset, densityScale, shaftCutouts, chunkLayout }) {
  const grid = maze?.grid;
  const rows = grid?.length || 0;
  const cols = grid?.[0]?.length || 0;
  if (rows === 0 || cols === 0) return null;

  const ceilingRng = createRng(`${worldSeed}-ceiling-structural-deterioration-v1`);
  const ceilingSeedNum = normalizeSeedNumber(`${worldSeed}-ceiling`);
  const ctx = buildCeilingArchitectureAndExclusions(maze, options, shaftCutouts);

  const placedHash = new Map();
  const spallAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const cavityAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const crackAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const rebarAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);

  const candidates = [];
  for (let i = 0; i < ctx.soffitBays.length; i += 1) {
    const bay = ctx.soffitBays[i];
    const stress = sampleRegionalDamageField(bay.row, bay.col, rows, cols, ceilingSeedNum);
    candidates.push({
      surface: CEILING_SURFACE_TYPES.SOFFIT,
      key: bay.key,
      bay,
      row: bay.row,
      col: bay.col,
      stress,
      score: (stress < 0.28 ? stress * 0.34 : stress * 0.72) + ceilingRng() * 0.34,
    });
  }
  for (let i = 0; i < ctx.beamSegments.length; i += 1) {
    const beam = ctx.beamSegments[i];
    const stress = sampleRegionalDamageField(beam.row, beam.col, rows, cols, ceilingSeedNum);
    candidates.push({
      surface: CEILING_SURFACE_TYPES.BEAM,
      key: `${beam.id}-${beam.row}-${beam.col}`,
      beam,
      row: beam.row,
      col: beam.col,
      stress,
      score: (stress < 0.28 ? stress * 0.38 : stress * 0.76) + 0.07 + ceilingRng() * 0.32,
    });
  }
  for (let i = 0; i < ctx.ribSegments.length; i += 1) {
    const rib = ctx.ribSegments[i];
    const stress = sampleRegionalDamageField(rib.row, rib.col, rows, cols, ceilingSeedNum);
    candidates.push({
      surface: CEILING_SURFACE_TYPES.RIB,
      key: rib.id,
      rib,
      row: rib.row,
      col: rib.col,
      stress,
      score: (stress < 0.28 ? stress * 0.34 : stress * 0.72) + 0.02 + ceilingRng() * 0.32,
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);

  const targetCount = clamp(
    Math.round(candidates.length * 0.14 * (0.86 + ceilingRng() * 0.3) * densityScale),
    Math.min(6, candidates.length),
    Math.round(78 * densityScale)
  );

  const selected = [];
  const usedKeys = new Set();
  const cellCount = new Map();
  const surfaceSelected = {
    [CEILING_SURFACE_TYPES.SOFFIT]: 0,
    [CEILING_SURFACE_TYPES.BEAM]: 0,
    [CEILING_SURFACE_TYPES.RIB]: 0,
  };
  const minQuota = {
    [CEILING_SURFACE_TYPES.BEAM]: Math.min(ctx.beamSegments.length, Math.max(2, Math.floor(targetCount * 0.22))),
    [CEILING_SURFACE_TYPES.RIB]: Math.min(ctx.ribSegments.length, Math.max(2, Math.floor(targetCount * 0.18))),
    [CEILING_SURFACE_TYPES.SOFFIT]: Math.min(ctx.soffitBays.length, Math.max(3, Math.floor(targetCount * 0.4))),
  };

  const pick = (cand) => {
    if (usedKeys.has(cand.key)) return false;
    const ck = `${cand.row},${cand.col}`;
    if ((cellCount.get(ck) || 0) >= (cand.stress > 0.56 ? 2 : 1)) return false;
    usedKeys.add(cand.key);
    cellCount.set(ck, (cellCount.get(ck) || 0) + 1);
    surfaceSelected[cand.surface] += 1;
    selected.push(cand);
    return true;
  };

  for (const surf of [CEILING_SURFACE_TYPES.BEAM, CEILING_SURFACE_TYPES.RIB, CEILING_SURFACE_TYPES.SOFFIT]) {
    for (let i = 0; i < candidates.length && surfaceSelected[surf] < minQuota[surf] && selected.length < targetCount; i += 1) {
      if (candidates[i].surface === surf) pick(candidates[i]);
    }
  }
  for (let i = 0; i < candidates.length && selected.length < targetCount; i += 1) {
    pick(candidates[i]);
  }
  if (selected.length === 0) return null;

  for (let i = selected.length - 1; i > 0; i -= 1) {
    const j = Math.floor(ceilingRng() * (i + 1));
    const tmp = selected[i];
    selected[i] = selected[j];
    selected[j] = tmp;
  }

  const familyCounts = {
    [CEILING_DAMAGE_FAMILIES.SOFFIT_SLAB_DELAMINATION]: 0,
    [CEILING_DAMAGE_FAMILIES.BEAM_EDGE_SPALL]: 0,
    [CEILING_DAMAGE_FAMILIES.RIB_SHEAR_FRACTURE]: 0,
    [CEILING_DAMAGE_FAMILIES.CEILING_BRANCH_CRACK_NETWORK]: 0,
  };
  const surfaceCounts = {
    [CEILING_SURFACE_TYPES.SOFFIT]: 0,
    [CEILING_SURFACE_TYPES.BEAM]: 0,
    [CEILING_SURFACE_TYPES.RIB]: 0,
  };
  const missingSoffit = new Set([
    CEILING_DAMAGE_FAMILIES.SOFFIT_SLAB_DELAMINATION,
    CEILING_DAMAGE_FAMILIES.CEILING_BRANCH_CRACK_NETWORK,
  ]);

  let emittedSites = 0;
  let rebarRodCount = 0;
  let aggregateNoduleCount = 0;
  const maxRebarSites = Math.max(1, Math.floor(targetCount * 0.18));
  let rebarSites = 0;

  for (let i = 0; i < selected.length; i += 1) {
    const item = selected[i];
    const baseTone = sampleConcreteCellTone(item.row, item.col, 17);
    const scaleMul = 0.72 + ceilingRng() * 0.62;

    if (item.surface === CEILING_SURFACE_TYPES.SOFFIT) {
      const bay = item.bay;
      const family = missingSoffit.size > 0
        ? Array.from(missingSoffit)[0]
        : ceilingRng() < 0.52
          ? CEILING_DAMAGE_FAMILIES.SOFFIT_SLAB_DELAMINATION
          : CEILING_DAMAGE_FAMILIES.CEILING_BRANCH_CRACK_NETWORK;

      let placement = null;
      for (let attempt = 0; attempt < 4 && !placement; attempt += 1) {
        const shrink = attempt === 0 ? 1 : attempt === 1 ? 0.78 : attempt === 2 ? 0.6 : 0.45;
        const hw = clamp(0.32 * scaleMul * shrink, 0.16, bay.widthX * 0.42);
        const hd = clamp(0.28 * scaleMul * shrink, 0.14, bay.depthZ * 0.42);
        const cx = lerp(bay.minX + hw + 0.04, bay.maxX - hw - 0.04, ceilingRng());
        const cz = lerp(bay.minZ + hd + 0.04, bay.maxZ - hd - 0.04, ceilingRng());
        const box = {
          minX: cx - hw,
          maxX: cx + hw,
          minY: ctx.soffitY - MAX_CEILING_SOFFIT_PROTRUSION,
          maxY: ctx.soffitY + 0.01,
          minZ: cz - hd,
          maxZ: cz + hd,
        };
        if (
          !doesWorldBoxOverlapHash(box, ctx.infraHash, 0.06) &&
          !doesWorldBoxOverlapHash(box, ctx.structuralHash, 0.05) &&
          !doesWorldBoxOverlapHash(box, placedHash, 0.08)
        ) {
          placement = { cx, cz, hw, hd, box, scaleMul: scaleMul * shrink };
        }
      }
      if (!placement) continue;

      const chunkIdx = chunkLayout.getChunkIndex(placement.cx, placement.cz);
      const plane = createPlaneFrame(0, ctx.soffitY, 0, 1, 0, 0, 0, 0, -1, 0, -1, 0);
      const minU = placement.box.minX;
      const maxU = placement.box.maxX;
      const minV = -placement.box.maxZ;
      const maxV = -placement.box.minZ;

      if (family === CEILING_DAMAGE_FAMILIES.CEILING_BRANCH_CRACK_NETWORK) {
        const res = emitCeilingBranchCrackNetwork(
          crackAccs[chunkIdx],
          spallAccs[chunkIdx],
          cavityAccs[chunkIdx],
          plane,
          ceilingRng,
          baseTone,
          { minU, maxU, minV, maxV, scaleMul: placement.scaleMul }
        );
        aggregateNoduleCount += res.nodules;
      } else {
        const allowRebar =
          rebarSites < maxRebarSites &&
          (rebarRodCount === 0 || (qualityPreset !== 'performance' && item.stress > 0.45 && ceilingRng() < 0.4));
        const res = emitSoffitSlabDelamination(
          spallAccs[chunkIdx],
          cavityAccs[chunkIdx],
          crackAccs[chunkIdx],
          rebarAccs[chunkIdx],
          plane,
          ceilingRng,
          baseTone,
          {
            centerU: placement.cx,
            centerV: -placement.cz,
            halfU: placement.hw,
            halfV: placement.hd,
            tiltAngle: (ceilingRng() - 0.5) * Math.PI,
            minU,
            maxU,
            minV,
            maxV,
            includeRebar: allowRebar,
          }
        );
        aggregateNoduleCount += res.nodules;
        if (res.rods > 0) {
          rebarSites += 1;
          rebarRodCount += res.rods;
        }
      }

      addBoxToHash(placedHash, placement.box);
      emittedSites += 1;
      missingSoffit.delete(family);
      familyCounts[family] += 1;
      surfaceCounts[CEILING_SURFACE_TYPES.SOFFIT] += 1;
    } else {
      const isBeam = item.surface === CEILING_SURFACE_TYPES.BEAM;
      const seg = isBeam ? item.beam : item.rib;
      const alongLen = seg.alongAxis === 'x' ? seg.sx : seg.sz;
      const halfLat = (seg.alongAxis === 'x' ? seg.sz : seg.sx) * 0.5;
      const availAlong = alongLen - 0.48;
      if (availAlong < 0.36) continue;

      let placement = null;
      for (let attempt = 0; attempt < 4 && !placement; attempt += 1) {
        const shrink = attempt === 0 ? 1 : 0.72;
        const spallLen = clamp((0.42 + ceilingRng() * 0.54) * scaleMul * shrink, 0.3, availAlong * 0.72);
        const maxOff = availAlong * 0.5 - spallLen * 0.5;
        if (maxOff < 0) continue;
        const cAlong = lerp(-maxOff, maxOff, ceilingRng());
        const a0 = cAlong - spallLen * 0.5;
        const a1 = cAlong + spallLen * 0.5;
        const sideSign = ceilingRng() < 0.5 ? -1 : 1;
        const mode = ceilingRng() < 0.72 ? 'arris_wrap' : 'soffit_breakout';
        const inwardReach = clamp(0.16 + ceilingRng() * 0.2, 0.12, halfLat * 1.05);
        const upReach = clamp(0.12 + ceilingRng() * 0.16, 0.1, (seg.maxY - seg.minY) * 0.72);

        const box = seg.alongAxis === 'x'
          ? {
              minX: seg.cx + a0 - 0.06,
              maxX: seg.cx + a1 + 0.06,
              minY: Math.max(CEILING_MIN_CLEAR_HEIGHT, seg.minY - MAX_CEILING_BEAM_PROTRUSION),
              maxY: Math.min(seg.maxY, seg.minY + upReach + 0.08),
              minZ: seg.cz - halfLat - 0.04,
              maxZ: seg.cz + halfLat + 0.04,
            }
          : {
              minX: seg.cx - halfLat - 0.04,
              maxX: seg.cx + halfLat + 0.04,
              minY: Math.max(CEILING_MIN_CLEAR_HEIGHT, seg.minY - MAX_CEILING_BEAM_PROTRUSION),
              maxY: Math.min(seg.maxY, seg.minY + upReach + 0.08),
              minZ: seg.cz + a0 - 0.06,
              maxZ: seg.cz + a1 + 0.06,
            };

        if (
          !doesWorldBoxOverlapHash(box, ctx.infraHash, 0.06) &&
          !doesWorldBoxOverlapHash(box, ctx.structuralHash, 0.04, seg.id) &&
          !doesWorldBoxOverlapHash(box, placedHash, 0.08)
        ) {
          placement = { a0, a1, sideSign, inwardReach, upReach, mode, box };
        }
      }
      if (!placement) continue;

      const chunkIdx = chunkLayout.getChunkIndex(
        (placement.box.minX + placement.box.maxX) * 0.5,
        (placement.box.minZ + placement.box.maxZ) * 0.5
      );
      const allowRebar =
        rebarSites < maxRebarSites &&
        (rebarRodCount === 0 ||
          (qualityPreset !== 'performance' && item.stress > 0.45 && ceilingRng() < 0.35));

      const emitFn = isBeam ? emitBeamEdgeSpall : emitRibShearFracture;
      const res = emitFn(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        rebarAccs[chunkIdx],
        seg,
        ceilingRng,
        baseTone,
        {
          alongStart: placement.a0,
          alongEnd: placement.a1,
          sideSign: placement.sideSign,
          inwardReach: placement.inwardReach,
          upReach: placement.upReach,
          mode: placement.mode,
          includeRebar: allowRebar,
        }
      );

      aggregateNoduleCount += res.nodules;
      if (res.rods > 0) {
        rebarSites += 1;
        rebarRodCount += res.rods;
      }
      addBoxToHash(placedHash, placement.box);
      emittedSites += 1;
      familyCounts[isBeam ? CEILING_DAMAGE_FAMILIES.BEAM_EDGE_SPALL : CEILING_DAMAGE_FAMILIES.RIB_SHEAR_FRACTURE] += 1;
      surfaceCounts[item.surface] += 1;
    }
  }

  let minCeilingY = Infinity;
  for (const accList of [spallAccs, cavityAccs, crackAccs, rebarAccs]) {
    for (let i = 0; i < accList.length; i += 1) {
      const pos = accList[i].positions;
      for (let k = 1; k < pos.length; k += 3) {
        if (pos[k] < minCeilingY) minCeilingY = pos[k];
      }
    }
  }
  if (!Number.isFinite(minCeilingY)) minCeilingY = ctx.soffitY;

  return {
    totalSites: emittedSites,
    familyCounts,
    surfaceCounts,
    rebarRodCount,
    aggregateNoduleCount,
    minCeilingY,
    spallAccs,
    cavityAccs,
    crackAccs,
    rebarAccs,
  };
}

// ===========================================================================
// STAGE 3: FLOOR STRUCTURAL DETERIORATION
// ===========================================================================

function buildFloorExclusionContext(maze, shaftCutouts) {
  const exclusionBoxes = [];

  // P01 props
  const props = Array.isArray(maze?.environmentalProps) ? maze.environmentalProps : [];
  for (let i = 0; i < props.length; i += 1) {
    const p = props[i];
    if (p.type === 'electrical_panel') continue;
    const tf = resolvePropWorldTransform(maze, p);
    if (!tf) continue;
    const spec = PROP_PLACEMENT_SPECS?.[p.type];
    const hw = (spec?.halfW ?? 0.55) * tf.scale + 0.16;
    const hd = (spec?.halfD ?? 0.55) * tf.scale + 0.16;
    addOrientedBoxAABB(exclusionBoxes, tf.x, tf.z, tf.yaw, hw, hd, -0.1, 0.4, 'prop');
  }

  // P02 floor & wall decoys
  const decoys = collectHazardDecoyList(maze, ['floorGrateDecoys', 'wallCollapseDecoys', 'waterTankDecoys']);
  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const wp = Number.isFinite(d.x) && Number.isFinite(d.z)
      ? { x: d.x, z: d.z }
      : gridToWorld(d.row, d.col, maze);
    if (!wp) continue;
    const rad = d._layer === 'floorGrateDecoys' ? 1.15 : 0.9;
    exclusionBoxes.push({
      minX: wp.x - rad,
      maxX: wp.x + rad,
      minY: -0.1,
      maxY: 0.4,
      minZ: wp.z - rad,
      maxZ: wp.z + rad,
      kind: 'decoy',
    });
  }

  // Collectibles & keycards
  const items = [
    ...(Array.isArray(maze?.collectibles?.items) ? maze.collectibles.items : []),
    ...(Array.isArray(maze?.keycards) ? maze.keycards : []),
  ];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const wp = Number.isFinite(it.x) && Number.isFinite(it.z)
      ? { x: it.x, z: it.z }
      : gridToWorld(it.row, it.col, maze);
    if (!wp) continue;
    exclusionBoxes.push({
      minX: wp.x - 0.55,
      maxX: wp.x + 0.55,
      minY: -0.1,
      maxY: 0.4,
      minZ: wp.z - 0.55,
      maxZ: wp.z + 0.55,
      kind: 'collectible',
    });
  }

  // Elevator shaft cutouts + Floor Hatch pit openings
  const hatchCutouts =
    Array.isArray(maze?.floorHatchCutouts) && maze.floorHatchCutouts.length > 0
      ? maze.floorHatchCutouts
      : resolveFloorHatchCutouts(maze);
  const floorCutouts = [...shaftCutouts, ...hatchCutouts];
  for (let i = 0; i < floorCutouts.length; i += 1) {
    const c = floorCutouts[i];
    exclusionBoxes.push({
      minX: c.minX - 0.3,
      maxX: c.maxX + 0.3,
      minY: -0.1,
      maxY: 0.4,
      minZ: c.minZ - 0.3,
      maxZ: c.maxZ + 0.3,
      kind: c.kind === 'hiding_spot' ? 'floor_hatch' : 'elevator_shaft',
    });
  }

  return {
    exclusionBoxes,
    exclusionHash: buildBoxSpatialHash(exclusionBoxes),
    floorCutouts,
  };
}

function buildFloorStructuralDeterioration(maze, { worldSeed, densityScale, shaftCutouts, chunkLayout }) {
  const grid = maze?.grid;
  const rows = grid?.length || 0;
  const cols = grid?.[0]?.length || 0;
  if (rows === 0 || cols === 0) return null;

  const floorRng = createRng(`${worldSeed}-floor-structural-deterioration-v1`);
  const floorSeedNum = normalizeSeedNumber(`${worldSeed}-floor`);
  const protectedCells = buildProtectedCellSet(maze);
  const ctx = buildFloorExclusionContext(maze, shaftCutouts);
  const placedHash = new Map();

  const spallAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const cavityAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);
  const crackAccs = createGeometryAccumulatorArray(chunkLayout.totalChunks);

  const halfCell = CELL_SIZE * 0.5;
  const cells = [];
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH || protectedCells.has(`${r},${c}`)) continue;
      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;
      if (
        doesBoxOverlapAny(
          { minX: wp.x - 0.25, maxX: wp.x + 0.25, minZ: wp.z - 0.25, maxZ: wp.z + 0.25 },
          ctx.floorCutouts,
          0.3
        )
      ) {
        continue;
      }
      const wallN = grid[r - 1]?.[c] === CELL_TYPES.WALL;
      const wallS = grid[r + 1]?.[c] === CELL_TYPES.WALL;
      const wallW = grid[r]?.[c - 1] === CELL_TYPES.WALL;
      const wallE = grid[r]?.[c + 1] === CELL_TYPES.WALL;

      const minX = wp.x - halfCell + (wallW ? FLOOR_PILASTER_SKIRT_MARGIN : FLOOR_WALL_SKIRT_MARGIN);
      const maxX = wp.x + halfCell - (wallE ? FLOOR_PILASTER_SKIRT_MARGIN : FLOOR_WALL_SKIRT_MARGIN);
      const minZ = wp.z - halfCell + (wallN ? FLOOR_PILASTER_SKIRT_MARGIN : FLOOR_WALL_SKIRT_MARGIN);
      const maxZ = wp.z + halfCell - (wallS ? FLOOR_PILASTER_SKIRT_MARGIN : FLOOR_WALL_SKIRT_MARGIN);
      if (maxX - minX < 1.2 || maxZ - minZ < 1.2) continue;

      const stress = sampleRegionalDamageField(r, c, rows, cols, floorSeedNum);
      cells.push({
        row: r,
        col: c,
        wp,
        minX,
        maxX,
        minZ,
        maxZ,
        wallN,
        wallS,
        wallW,
        wallE,
        hasCorner: (wallN || wallS) && (wallW || wallE),
        stress,
        score: (stress < 0.26 ? stress * 0.34 : stress * 0.74) + floorRng() * 0.34,
      });
    }
  }
  if (cells.length === 0) return null;
  cells.sort((a, b) => b.score - a.score);

  const targetCount = clamp(
    Math.round(cells.length * 0.34 * (0.86 + floorRng() * 0.28) * densityScale),
    Math.min(6, cells.length),
    Math.round(86 * densityScale)
  );
  const selected = cells.slice(0, targetCount);
  for (let i = selected.length - 1; i > 0; i -= 1) {
    const j = Math.floor(floorRng() * (i + 1));
    const tmp = selected[i];
    selected[i] = selected[j];
    selected[j] = tmp;
  }

  const familyCounts = {
    [FLOOR_DAMAGE_FAMILIES.SLAB_EXPANSION_JOINT_SPALL]: 0,
    [FLOOR_DAMAGE_FAMILIES.FLOOR_FLAKE_POCKMARK]: 0,
    [FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE]: 0,
    [FLOOR_DAMAGE_FAMILIES.FLOOR_SETTLEMENT_CRACK]: 0,
  };
  const missingFamilies = new Set(Object.values(FLOOR_DAMAGE_FAMILIES));
  const floorPlane = createPlaneFrame(0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 1, 0);

  let emittedSites = 0;
  let aggregateNoduleCount = 0;

  for (let i = 0; i < selected.length; i += 1) {
    const cell = selected[i];
    const baseTone = sampleConcreteCellTone(cell.row, cell.col, 31);
    const scaleMul = 0.72 + floorRng() * 0.58;

    let family;
    if (missingFamilies.has(FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE) && cell.hasCorner) {
      family = FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE;
    } else if (missingFamilies.size > 0 && i < 10) {
      const nonCorner = Array.from(missingFamilies).filter(
        (f) => f !== FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE || cell.hasCorner
      );
      family = nonCorner[0] || FLOOR_DAMAGE_FAMILIES.FLOOR_FLAKE_POCKMARK;
    } else {
      const r = floorRng();
      if (r < 0.26) family = FLOOR_DAMAGE_FAMILIES.SLAB_EXPANSION_JOINT_SPALL;
      else if (r < 0.54) family = FLOOR_DAMAGE_FAMILIES.FLOOR_FLAKE_POCKMARK;
      else if (r < 0.74 && cell.hasCorner) family = FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE;
      else family = FLOOR_DAMAGE_FAMILIES.FLOOR_SETTLEMENT_CRACK;
    }

    let placement = null;
    for (let attempt = 0; attempt < 4 && !placement; attempt += 1) {
      const shrink = attempt === 0 ? 1 : attempt === 1 ? 0.78 : 0.6;
      const spanX = cell.maxX - cell.minX;
      const spanZ = cell.maxZ - cell.minZ;
      const hw = clamp(0.48 * scaleMul * shrink, 0.22, spanX * 0.42);
      const hd = clamp(0.44 * scaleMul * shrink, 0.2, spanZ * 0.42);

      let cx;
      let cz;
      if (family === FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE) {
        cx = cell.wallW ? cell.minX + hw : cell.wallE ? cell.maxX - hw : (cell.minX + cell.maxX) * 0.5;
        cz = cell.wallN ? cell.minZ + hd : cell.wallS ? cell.maxZ - hd : (cell.minZ + cell.maxZ) * 0.5;
      } else {
        cx = lerp(cell.minX + hw, cell.maxX - hw, floorRng());
        cz = lerp(cell.minZ + hd, cell.maxZ - hd, floorRng());
      }

      const b = {
        minX: clamp(cx - hw, cell.minX, cell.maxX),
        maxX: clamp(cx + hw, cell.minX, cell.maxX),
        minY: 0,
        maxY: FLOOR_RELIEF_MAX_Y + 0.01,
        minZ: clamp(cz - hd, cell.minZ, cell.maxZ),
        maxZ: clamp(cz + hd, cell.minZ, cell.maxZ),
      };
      if (b.maxX - b.minX < 0.34 || b.maxZ - b.minZ < 0.34) continue;
      if (
        !doesWorldBoxOverlapHash(b, ctx.exclusionHash, 0.08) &&
        !doesWorldBoxOverlapHash(b, placedHash, 0.1)
      ) {
        placement = { cx, cz, hw, hd, b, scaleMul: scaleMul * shrink };
      }
    }
    if (!placement) continue;

    const { b } = placement;
    const chunkIdx = chunkLayout.getChunkIndex(placement.cx, placement.cz);
    const minU = b.minX;
    const maxU = b.maxX;
    const minV = -b.maxZ;
    const maxV = -b.minZ;
    const centerU = (minU + maxU) * 0.5;
    const centerV = (minV + maxV) * 0.5;

    let res = { nodules: 0 };
    if (family === FLOOR_DAMAGE_FAMILIES.SLAB_EXPANSION_JOINT_SPALL) {
      const alongU = maxU - minU >= maxV - minV;
      res = emitFloorSlabExpansionJointSpall(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        floorPlane,
        floorRng,
        baseTone,
        {
          centerU,
          centerV,
          totalLen: (alongU ? maxU - minU : maxV - minV) * 0.88,
          halfBand: clamp(0.1 + floorRng() * 0.07, 0.08, 0.19),
          alongU,
          minU,
          maxU,
          minV,
          maxV,
        }
      );
    } else if (family === FLOOR_DAMAGE_FAMILIES.FLOOR_FLAKE_POCKMARK) {
      res = emitFloorFlakePockmark(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        floorPlane,
        floorRng,
        baseTone,
        {
          centerU,
          centerV,
          halfU: (maxU - minU) * 0.42,
          halfV: (maxV - minV) * 0.42,
          tiltAngle: (floorRng() - 0.5) * Math.PI,
          minU,
          maxU,
          minV,
          maxV,
          allowSatellite: floorRng() < 0.45,
        }
      );
    } else if (family === FLOOR_DAMAGE_FAMILIES.CORNER_IMPACT_FRACTURE) {
      const dirSignU = cell.wallW ? 1 : -1;
      const dirSignV = cell.wallS ? 1 : -1;
      res = emitFloorCornerImpactFracture(
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        crackAccs[chunkIdx],
        floorPlane,
        floorRng,
        baseTone,
        {
          anchorU: dirSignU > 0 ? minU : maxU,
          anchorV: dirSignV > 0 ? minV : maxV,
          dirSignU,
          dirSignV,
          width: (maxU - minU) * 0.88,
          height: (maxV - minV) * 0.88,
          minU,
          maxU,
          minV,
          maxV,
        }
      );
    } else {
      res = emitFloorSettlementCrack(
        crackAccs[chunkIdx],
        spallAccs[chunkIdx],
        cavityAccs[chunkIdx],
        floorPlane,
        floorRng,
        baseTone,
        {
          minU,
          maxU,
          minV,
          maxV,
          scaleMul: placement.scaleMul,
          preferHorizontal: floorRng() < 0.5,
        }
      );
    }

    aggregateNoduleCount += res.nodules;
    addBoxToHash(placedHash, b);
    emittedSites += 1;
    missingFamilies.delete(family);
    familyCounts[family] += 1;
  }

  let minReliefY = Infinity;
  let maxReliefY = -Infinity;
  for (const accList of [spallAccs, cavityAccs, crackAccs]) {
    for (let i = 0; i < accList.length; i += 1) {
      const pos = accList[i].positions;
      for (let k = 1; k < pos.length; k += 3) {
        const y = pos[k];
        if (y < minReliefY) minReliefY = y;
        if (y > maxReliefY) maxReliefY = y;
      }
    }
  }
  if (!Number.isFinite(minReliefY)) minReliefY = 0;
  if (!Number.isFinite(maxReliefY)) maxReliefY = 0;

  return {
    totalSites: emittedSites,
    familyCounts,
    aggregateNoduleCount,
    minReliefY,
    maxReliefY,
    spallAccs,
    cavityAccs,
    crackAccs,
  };
}

// ===========================================================================
// PUBLIC SCENE BUILDER, LIVE QUALITY SYNC & DISPOSAL
// ===========================================================================

function appendChunkedAccumulatorLayer(
  root,
  layerName,
  accs,
  material,
  chunkLayout,
  castShadow,
  receiveShadow
) {
  if (!accs || accs.length === 0) return null;
  const chunkEntries = [];
  for (let i = 0; i < accs.length; i += 1) {
    const geo = finalizeAccumulatorGeometry(accs[i]);
    if (geo) {
      chunkEntries.push({ chunkIndex: i, geometry: geo });
    }
  }
  if (chunkEntries.length === 0) return null;

  const node = buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow,
    receiveShadow,
    layout: chunkLayout,
  });
  if (node) {
    node.traverse((child) => {
      if (child.isMesh) {
        child.userData.layerName = layerName;
        child.userData.isStructuralDeterioration = true;
      }
    });
    root.add(node);
  }
  return node;
}

export function buildStructuralDeterioration(maze, options = {}) {
  if (!maze || !Array.isArray(maze.grid) || maze.grid.length === 0) return null;

  const qualityPreset = normalizeQualityPreset(
    options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
  );
  const densityScale = QUALITY_DENSITY_SCALE[qualityPreset] ?? 1.0;
  const worldSeed = maze.seed ?? options.seed ?? 'abyss-default';
  const chunkLayout = options.chunkLayout || createMazeChunkLayout(maze);
  const shaftCutouts = Array.isArray(options.excludedCutouts)
    ? options.excludedCutouts
    : resolveElevatorShaftCutouts(maze);

  const mats = getStructuralDeteriorationMaterials({ qualityPreset });
  const receiveShadow = qualityPreset !== 'performance';
  const castWallSpallShadow = qualityPreset === 'high';

  const wallResult = buildWallStructuralDeterioration(maze, {
    worldSeed,
    qualityPreset,
    densityScale,
    shaftCutouts,
    chunkLayout,
  });
  const ceilingResult = buildCeilingStructuralDeterioration(maze, {
    options,
    worldSeed,
    qualityPreset,
    densityScale,
    shaftCutouts,
    chunkLayout,
  });
  const floorResult = buildFloorStructuralDeterioration(maze, {
    worldSeed,
    densityScale,
    shaftCutouts,
    chunkLayout,
  });

  const group = new THREE.Group();
  group.name = 'structural-deterioration-group';

  const layerNodes = {};
  if (wallResult) {
    layerNodes['deterioration-concrete-spall'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-concrete-spall',
      wallResult.spallAccs,
      mats.spallConcrete,
      chunkLayout,
      castWallSpallShadow,
      receiveShadow
    );
    layerNodes['deterioration-cavity-core'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-cavity-core',
      wallResult.cavityAccs,
      mats.cavityInterior,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-crack-fissures'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-crack-fissures',
      wallResult.crackAccs,
      mats.fracturedCrack,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-exposed-rebar'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-exposed-rebar',
      wallResult.rebarAccs,
      mats.exposedRebar,
      chunkLayout,
      false,
      receiveShadow
    );
  }

  if (ceilingResult) {
    layerNodes['deterioration-ceiling-spall'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-ceiling-spall',
      ceilingResult.spallAccs,
      mats.ceilingSpallConcrete,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-ceiling-cavity'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-ceiling-cavity',
      ceilingResult.cavityAccs,
      mats.ceilingCavityInterior,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-ceiling-cracks'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-ceiling-cracks',
      ceilingResult.crackAccs,
      mats.fracturedCrack,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-ceiling-rebar'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-ceiling-rebar',
      ceilingResult.rebarAccs,
      mats.exposedRebar,
      chunkLayout,
      false,
      receiveShadow
    );
  }

  if (floorResult) {
    layerNodes['deterioration-floor-spall'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-floor-spall',
      floorResult.spallAccs,
      mats.floorSpallConcrete,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-floor-cavity'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-floor-cavity',
      floorResult.cavityAccs,
      mats.floorCavityInterior,
      chunkLayout,
      false,
      receiveShadow
    );
    layerNodes['deterioration-floor-cracks'] = appendChunkedAccumulatorLayer(
      group,
      'deterioration-floor-cracks',
      floorResult.crackAccs,
      mats.floorFracturedCrack,
      chunkLayout,
      false,
      receiveShadow
    );
  }

  const activeLayers = Object.keys(layerNodes).filter((k) => Boolean(layerNodes[k]));
  group.userData = {
    isStructuralDeterioration: true,
    qualityPreset,
    densityScale,
    worldSeed,
    activeLayers,
    limits: {
      maxWallProtrusion: MAX_WALL_PROTRUSION,
      maxFloorChipReach: MAX_FLOOR_CHIP_REACH,
      maxCeilingSoffitProtrusion: MAX_CEILING_SOFFIT_PROTRUSION,
      maxCeilingBeamProtrusion: MAX_CEILING_BEAM_PROTRUSION,
      ceilingMinClearHeight: CEILING_MIN_CLEAR_HEIGHT,
      floorReliefMinY: FLOOR_RELIEF_MIN_Y,
      floorReliefMaxY: FLOOR_RELIEF_MAX_Y,
    },
    stats: {
      wall: wallResult
        ? {
            totalSites: wallResult.totalSites,
            familyCounts: wallResult.familyCounts,
            profileCounts: wallResult.profileCounts,
            rebarRodCount: wallResult.rebarRodCount,
            aggregateNoduleCount: wallResult.aggregateNoduleCount,
            wallFootChipCount: wallResult.wallFootChipCount,
          }
        : null,
      ceiling: ceilingResult
        ? {
            totalSites: ceilingResult.totalSites,
            familyCounts: ceilingResult.familyCounts,
            surfaceCounts: ceilingResult.surfaceCounts,
            rebarRodCount: ceilingResult.rebarRodCount,
            aggregateNoduleCount: ceilingResult.aggregateNoduleCount,
            minCeilingY: ceilingResult.minCeilingY,
          }
        : null,
      floor: floorResult
        ? {
            totalSites: floorResult.totalSites,
            familyCounts: floorResult.familyCounts,
            aggregateNoduleCount: floorResult.aggregateNoduleCount,
            minReliefY: floorResult.minReliefY,
            maxReliefY: floorResult.maxReliefY,
          }
        : null,
    },
  };

  return group;
}

export function syncStructuralDeteriorationQuality(
  deteriorationGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!deteriorationGroup) return false;
  const resolvedPreset = normalizeQualityPreset(qualityPreset);
  const receiveShadow = resolvedPreset !== 'performance';
  const castWallSpallShadow = resolvedPreset === 'high';
  const mats = getStructuralDeteriorationMaterials({ qualityPreset: resolvedPreset });

  const byLayer = {
    'deterioration-concrete-spall': mats.spallConcrete,
    'deterioration-cavity-core': mats.cavityInterior,
    'deterioration-crack-fissures': mats.fracturedCrack,
    'deterioration-exposed-rebar': mats.exposedRebar,
    'deterioration-ceiling-spall': mats.ceilingSpallConcrete,
    'deterioration-ceiling-cavity': mats.ceilingCavityInterior,
    'deterioration-ceiling-cracks': mats.fracturedCrack,
    'deterioration-ceiling-rebar': mats.exposedRebar,
    'deterioration-floor-spall': mats.floorSpallConcrete,
    'deterioration-floor-cavity': mats.floorCavityInterior,
    'deterioration-floor-cracks': mats.floorFracturedCrack,
  };

  deteriorationGroup.traverse((node) => {
    if (!node.isMesh) return;
    const layerName = node.userData?.layerName || node.name;
    const nextMat = byLayer[layerName];
    if (nextMat && node.material !== nextMat) {
      node.material = nextMat;
    }
    node.receiveShadow = receiveShadow;
    if (layerName === 'deterioration-concrete-spall') {
      node.castShadow = castWallSpallShadow;
    } else {
      node.castShadow = false;
    }
  });

  if (deteriorationGroup.userData) {
    deteriorationGroup.userData.qualityPreset = resolvedPreset;
  }
  return true;
}

export function disposeStructuralDeterioration(deteriorationGroup) {
  if (!deteriorationGroup) return;
  const geometries = new Set();
  deteriorationGroup.traverse((node) => {
    if (node.geometry && !node.geometry.userData?.isSharedResource) {
      geometries.add(node.geometry);
    }
  });
  geometries.forEach((geo) => {
    try {
      geo.dispose();
    } catch {
      // Ignore already-disposed geometries.
    }
  });
  if (deteriorationGroup.parent) {
    deteriorationGroup.parent.remove(deteriorationGroup);
  }
  deteriorationGroup.clear?.();
}
