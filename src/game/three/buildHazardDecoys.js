import * as THREE from 'three';
import { CELL_SIZE } from '../world/worldCoords';
import {
  CEILING_COLLAPSE_CONSTANTS,
  DECOY_LAYER_KEYS,
  ELECTRICAL_WIRING_CONSTANTS,
  FALLING_PIPES_CONSTANTS,
  FLOOR_GRATE_CONSTANTS,
  STEAM_PIPE_CONSTANTS,
  SUSPENDED_MACHINERY_CONSTANTS,
  VENTILATION_DUCT_CONSTANTS,
  WALL_COLLAPSE_CONSTANTS,
  WATER_TANK_CONSTANTS,
  placeAllHazardDecoysWithReport,
} from '../generation/hazardDecoyPlacement';
import {
  CEILING_VENT_PALETTE,
  getGalvanizedMetalTextureSet,
} from './buildCeilingVents';
import { MAZE_CEILING_CONFIG, MAZE_CEILING_PALETTE } from './buildMazeCeiling';
import { getEnvironmentalPropMaterials } from './buildEnvironmentalProps';
import { getMazeSurfaceTextureSet } from './mazeSurfaceTextures';
import { mergeIndexedGeometries } from './geometryOptimization';
import { createMazeChunkLayout } from './spatialChunking';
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
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  SANDBOX_CATEGORY_IDS,
  isSandboxItemEnabled,
} from '../sandbox/sandboxConfig';

/**
 * Procedural 3D builder for THE ABYSS Android P02:
 * Environmental Hazard Decoys (Prop #16).
 *
 * Implements all nine non-lethal, non-interactive environmental camouflage
 * fixture layers:
 *   1. Floor grates (`maze-floor-grate-decoys`)
 *   2. Wall-collapse camouflage (`maze-wall-collapse-decoys`)
 *   3. Water tanks with condensation drips (`maze-water-tank-decoys`)
 *   4. Suspended machinery (`maze-suspended-machinery-decoys`)
 *   5. Ventilation ducts (`maze-ventilation-duct-decoys`)
 *   6. Ceiling-collapse camouflage (`maze-ceiling-collapse-decoys`)
 *   7. Electrical wiring (`maze-electrical-wiring-decoys`)
 *   8. Steam pipes (`maze-steam-pipe-decoys`)
 *   9. Falling pipe bundles (`maze-falling-pipes-decoys`)
 *
 * Strictly zero CanvasTexture, zero onBeforeCompile GLSL patches, zero dynamic
 * lights, zero damage/status triggers, and zero player-blocking colliders.
 * Reuses Android's shared galvanized metal textures, concrete surface maps,
 * P01 environmental prop materials, spatial chunking, and tiered material pools.
 */

export const HAZARD_DECOY_PALETTE = Object.freeze({
  ceilingConcrete: MAZE_CEILING_PALETTE?.deck ?? 0x384351,
  ceilingSpall: 0x3b485a,
  ceilingCavity: 0x101722,
  ceilingCrack: 0x0b1018,
  ceilingRebar: 0x623b28,
  gratePit: 0x05080e,
  grateSubPipe: 0x182230,
  wallConcrete: 0x3b485a,
  wallCavity: 0x101722,
  wallCrack: 0x0b1018,
  wallRubble: 0x2e3f59,
  tankSeam: 0x151e27,
  waterLeak: 0x67b7d8,
  machineryHousing: 0x3b4856,
  machineryChain: 0x4d5764,
  ductGalvanized: CEILING_VENT_PALETTE?.ductSteel ?? 0x6b7785,
  ductHardware: CEILING_VENT_PALETTE?.hardwareIron ?? 0x3c4550,
  ductCavity: CEILING_VENT_PALETTE?.cavityVoid ?? 0x0c1118,
  ductRust: 0x573422,
  wiringCopper: 0xc8743a,
});

const decoyGeoPool = new Map();
const decoyMatBundles = new Map();
const decoyPresetLastUsed = new Map();
let decoyLruSeq = 0;

function getPooledGeometry(key, factory) {
  let geo = decoyGeoPool.get(key);
  if (!geo) {
    geo = factory();
    if (!geo) return null;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    markSharedResource(geo);
    decoyGeoPool.set(key, geo);
  }
  return geo;
}

function touchPresetLru(presetId) {
  decoyLruSeq += 1;
  decoyPresetLastUsed.set(presetId, decoyLruSeq);
}

function createDecoyOwnedMaterial(standardParams, { useLambert = false } = {}) {
  const mat = createTieredMaterial(standardParams, { useLambert });
  return markSharedResource(mat);
}

/**
 * Returns the cached material dictionary for `qualityPreset`.
 * Reuses P01 `getEnvironmentalPropMaterials`, `getMazeSurfaceTextureSet`, and
 * `getGalvanizedMetalTextureSet` without duplicating procedural textures.
 */
function getDecoyMaterialBundle(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const existing = decoyMatBundles.get(presetId);
  if (existing) {
    touchPresetLru(presetId);
    return existing;
  }

  const useLambert = presetId === 'performance';
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);

  const envMats = getEnvironmentalPropMaterials({ qualityPreset: presetId });
  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: presetId });
  const wallTex = surfaceSet?.wall || null;
  const ceilingTex = surfaceSet?.ceiling || wallTex;
  const galvTex = getGalvanizedMetalTextureSet(presetId);

  const ownMats = [];
  const makeOwn = (params) => {
    const m = createDecoyOwnedMaterial(params, { useLambert });
    ownMats.push(m);
    return m;
  };

  const bundle = {
    presetId,
    ownMats,
    // Reused P01 shared materials (owned by environmentalPropTextures pool)
    'env:darkSteel': envMats.darkSteel,
    'env:rustyMetal': envMats.rustyMetal,
    'env:lockerPaint': envMats.lockerPaint || envMats.panelPaint || envMats.darkSteel,
    'env:hazardYellow': envMats.hazardYellow || envMats.brassAccent || envMats.rustyMetal,
    'env:cableBlack': envMats.cableBlack,
    'env:brassAccent': envMats.brassAccent || envMats.hazardYellow || envMats.rustyMetal,

    // Decoy-owned pooled materials (sharing existing procedural DataTextures)
    'decoy:gratePit': makeOwn({
      color: HAZARD_DECOY_PALETTE.gratePit,
      roughness: 0.98,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'decoy:grateSubPipe': makeOwn({
      color: HAZARD_DECOY_PALETTE.grateSubPipe,
      roughness: 0.86,
      metalness: 0.4,
    }),
    'decoy:wallConcrete': makeOwn({
      color: HAZARD_DECOY_PALETTE.wallConcrete,
      map: wallTex?.map || null,
      roughnessMap: useRoughness ? wallTex?.roughnessMap || null : null,
      bumpMap: useBump ? wallTex?.bumpMap || null : null,
      bumpScale: useBump ? 0.048 : 0,
      roughness: 0.95,
      metalness: 0.015,
      envMapIntensity: 0.48,
    }),
    'decoy:wallRubble': makeOwn({
      color: HAZARD_DECOY_PALETTE.wallRubble,
      map: wallTex?.map || null,
      roughnessMap: useRoughness ? wallTex?.roughnessMap || null : null,
      bumpMap: useBump ? wallTex?.bumpMap || null : null,
      bumpScale: useBump ? 0.048 : 0,
      roughness: 0.95,
      metalness: 0.015,
      envMapIntensity: 0.48,
    }),
    'decoy:wallCrack': makeOwn({
      color: HAZARD_DECOY_PALETTE.wallCrack,
      roughness: 0.98,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    'decoy:tankSeam': makeOwn({
      color: HAZARD_DECOY_PALETTE.tankSeam,
      roughness: 0.96,
      metalness: 0.12,
    }),
    'decoy:waterLeak': makeOwn({
      color: HAZARD_DECOY_PALETTE.waterLeak,
      roughness: 0.14,
      metalness: 0.12,
      transparent: true,
      opacity: WATER_TANK_CONSTANTS.decoyDripOpacity,
      depthWrite: false,
    }),
    'decoy:machineryCable': makeOwn({
      color: HAZARD_DECOY_PALETTE.machineryChain,
      roughness: 0.44,
      metalness: 0.84,
      envMapIntensity: 0.72,
    }),
    'decoy:machineryHousing': makeOwn({
      color: HAZARD_DECOY_PALETTE.machineryHousing,
      map: galvTex?.map || null,
      roughnessMap: useRoughness ? galvTex?.roughnessMap || null : null,
      bumpMap: useBump ? galvTex?.bumpMap || null : null,
      bumpScale: useBump ? 0.018 : 0,
      roughness: 0.62,
      metalness: 0.66,
      envMapIntensity: 0.62,
    }),
    'decoy:ductGalvanized': makeOwn({
      color: HAZARD_DECOY_PALETTE.ductGalvanized,
      map: galvTex?.map || null,
      roughnessMap: useRoughness ? galvTex?.roughnessMap || null : null,
      bumpMap: useBump ? galvTex?.bumpMap || null : null,
      bumpScale: useBump ? 0.026 : 0,
      roughness: 0.82,
      metalness: 0.6,
      envMapIntensity: 0.54,
    }),
    'decoy:ductHardware': makeOwn({
      color: HAZARD_DECOY_PALETTE.ductHardware,
      map: galvTex?.map || null,
      roughnessMap: useRoughness ? galvTex?.roughnessMap || null : null,
      bumpMap: useBump ? galvTex?.bumpMap || null : null,
      bumpScale: useBump ? 0.024 : 0,
      roughness: 0.9,
      metalness: 0.38,
      envMapIntensity: 0.34,
    }),
    'decoy:ductCavity': makeOwn({
      color: HAZARD_DECOY_PALETTE.ductCavity,
      roughness: 0.98,
      metalness: 0.04,
      envMapIntensity: 0.06,
    }),
    'decoy:ductRust': makeOwn({
      color: HAZARD_DECOY_PALETTE.ductRust,
      roughness: 0.93,
      metalness: 0.28,
    }),
    'decoy:ceilingSpall': makeOwn({
      color: HAZARD_DECOY_PALETTE.ceilingSpall,
      map: ceilingTex?.map || null,
      roughnessMap: useRoughness ? ceilingTex?.roughnessMap || null : null,
      bumpMap: useBump ? ceilingTex?.bumpMap || null : null,
      bumpScale: useBump ? 0.045 : 0,
      roughness: 0.95,
      metalness: 0.015,
      envMapIntensity: 0.44,
    }),
    'decoy:ceilingCavity': makeOwn({
      color: HAZARD_DECOY_PALETTE.ceilingCavity,
      roughness: 0.98,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'decoy:ceilingCrack': makeOwn({
      color: HAZARD_DECOY_PALETTE.ceilingCrack,
      roughness: 0.98,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    'decoy:wiringCopper': makeOwn({
      color: HAZARD_DECOY_PALETTE.wiringCopper,
      roughness: 0.45,
      metalness: 0.78,
    }),
  };

  decoyMatBundles.set(presetId, bundle);
  touchPresetLru(presetId);
  return bundle;
}

function disposePresetBundle(bundle) {
  if (!bundle || !Array.isArray(bundle.ownMats)) return;
  for (let i = 0; i < bundle.ownMats.length; i += 1) {
    disposeMaterialWithTierPeer(bundle.ownMats[i], { allowShared: true });
  }
  bundle.ownMats.length = 0;
}

export function pruneUnusedHazardDecoyPools(
  activePreset = DEFAULT_RENDER_QUALITY_PRESET,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const keepPreset = normalizeQualityPreset(activePreset);
  const cap = Math.max(1, Math.floor(Number(maxPresets) || MAX_CACHED_QUALITY_PRESETS));
  if (decoyMatBundles.size <= cap) return 0;

  const evictable = Array.from(decoyMatBundles.keys())
    .filter((id) => id !== keepPreset)
    .sort((a, b) => (decoyPresetLastUsed.get(a) || 0) - (decoyPresetLastUsed.get(b) || 0));

  let disposed = 0;
  while (decoyMatBundles.size > cap && evictable.length > 0) {
    const victimId = evictable.shift();
    const bundle = decoyMatBundles.get(victimId);
    decoyMatBundles.delete(victimId);
    decoyPresetLastUsed.delete(victimId);
    disposePresetBundle(bundle);
    disposed += 1;
  }
  return disposed;
}

export function disposeHazardDecoyPools() {
  for (const geo of decoyGeoPool.values()) {
    try {
      geo?.dispose?.();
    } catch {
      // Ignore already disposed pooled geometry.
    }
  }
  decoyGeoPool.clear();

  for (const bundle of decoyMatBundles.values()) {
    disposePresetBundle(bundle);
  }
  decoyMatBundles.clear();
  decoyPresetLastUsed.clear();
}

export function getHazardDecoyPoolStats() {
  let ownMatCount = 0;
  for (const b of decoyMatBundles.values()) {
    ownMatCount += b.ownMats?.length || 0;
  }
  return {
    geometries: decoyGeoPool.size,
    materialBundles: decoyMatBundles.size,
    ownedMaterials: ownMatCount,
  };
}

registerSharedPoolClearer(disposeHazardDecoyPools);

/* -------------------------------------------------------------------------- */
/* Geometry Helpers                                                           */
/* -------------------------------------------------------------------------- */

function buildMergedParts(parts) {
  const built = [];
  for (let i = 0; i < parts.length; i += 1) {
    const [geo, opts = {}] = parts[i];
    if (!geo) continue;
    if (opts.rx) geo.rotateX(opts.rx);
    if (opts.ry) geo.rotateY(opts.ry);
    if (opts.rz) geo.rotateZ(opts.rz);
    if (opts.x || opts.y || opts.z) {
      geo.translate(opts.x || 0, opts.y || 0, opts.z || 0);
    }
    if (opts.postRx) geo.rotateX(opts.postRx);
    if (opts.postRy) geo.rotateY(opts.postRy);
    if (opts.postRz) geo.rotateZ(opts.postRz);
    if (opts.postX || opts.postY || opts.postZ) {
      geo.translate(opts.postX || 0, opts.postY || 0, opts.postZ || 0);
    }
    built.push(geo);
  }
  return mergeIndexedGeometries(built, { disposeInputs: true });
}

function mergeBoxSpecs(specs) {
  const parts = [];
  for (let i = 0; i < specs.length; i += 1) {
    const s = specs[i];
    const g = new THREE.BoxGeometry(s.sx, s.sy, s.sz);
    if (s.rx) g.rotateX(s.rx);
    if (s.ry) g.rotateY(s.ry);
    if (s.rz) g.rotateZ(s.rz);
    g.translate(s.x || 0, s.y || 0, s.z || 0);
    parts.push(g);
  }
  return mergeIndexedGeometries(parts, { disposeInputs: true });
}

const _strutUp = new THREE.Vector3(0, 1, 0);
const _strutDir = new THREE.Vector3();
const _strutQuat = new THREE.Quaternion();
const _strutMat = new THREE.Matrix4();

function createEndpointAlignedStrut(p0, p1, width, depth) {
  _strutDir.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  const len = _strutDir.length();
  const geo = new THREE.BoxGeometry(width, Math.max(0.02, len), depth);
  if (len > 1e-5) {
    _strutDir.multiplyScalar(1 / len);
    _strutQuat.setFromUnitVectors(_strutUp, _strutDir);
    _strutMat.makeRotationFromQuaternion(_strutQuat);
    _strutMat.setPosition(
      (p0[0] + p1[0]) * 0.5,
      (p0[1] + p1[1]) * 0.5,
      (p0[2] + p1[2]) * 0.5
    );
    geo.applyMatrix4(_strutMat);
  } else {
    geo.translate(p0[0], p0[1], p0[2]);
  }
  return geo;
}

function pushChunkedInstancedBatch(
  meshes,
  chunkLayout,
  baseName,
  geometry,
  material,
  decoyMatKey,
  chunkMatrices,
  { castShadow = false, receiveShadow = true, isPerformance = false } = {}
) {
  if (!geometry || !material) return;
  const nonEmptyChunks = [];
  for (let cIdx = 0; cIdx < chunkMatrices.length; cIdx += 1) {
    if (chunkMatrices[cIdx].length > 0) {
      nonEmptyChunks.push({ chunkIndex: cIdx, matrices: chunkMatrices[cIdx] });
    }
  }
  if (nonEmptyChunks.length === 0) return;

  const splitAcrossChunks = chunkLayout.isChunked && nonEmptyChunks.length > 1;
  for (let i = 0; i < nonEmptyChunks.length; i += 1) {
    const entry = nonEmptyChunks[i];
    const matrices = entry.matrices;
    const count = matrices.length;
    const chunkMeta = chunkLayout.chunks[entry.chunkIndex];
    const inst = new THREE.InstancedMesh(geometry, material, count);
    inst.name =
      splitAcrossChunks && chunkMeta
        ? `${baseName}-chunk-${chunkMeta.cx}-${chunkMeta.cz}`
        : baseName;
    inst.castShadow = Boolean(castShadow);
    inst.receiveShadow = !isPerformance && Boolean(receiveShadow);
    inst.frustumCulled = true;
    for (let k = 0; k < count; k += 1) {
      inst.setMatrixAt(k, matrices[k]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingBox();
    inst.computeBoundingSphere();
    inst.userData = {
      layerName: baseName,
      decoyMatKey,
      receiveShadowOnHigh: Boolean(receiveShadow),
      isSpatialChunk: splitAcrossChunks,
      chunkIndex: chunkMeta ? chunkMeta.index : entry.chunkIndex,
      chunkX: chunkMeta ? chunkMeta.cx : 0,
      chunkZ: chunkMeta ? chunkMeta.cz : 0,
    };
    meshes.push(inst);
  }
}

/* -------------------------------------------------------------------------- */
/* 1. Floor Grates (`maze-floor-grate-decoys`)                                */
/* -------------------------------------------------------------------------- */

function getFloorGrateGeometries() {
  const ix = FLOOR_GRATE_CONSTANTS.pitInnerHalfW; // 0.58
  const iz = FLOOR_GRATE_CONSTANTS.pitInnerHalfD; // 0.64
  const ox = FLOOR_GRATE_CONSTANTS.frameOuterHalfW; // 0.67
  const oz = FLOOR_GRATE_CONSTANTS.frameOuterHalfD; // 0.73
  const frameW = ox - ix;
  const frameD = oz - iz;
  const leafSpanX = 0.55;
  const leafHalfZ = iz - 0.025; // 0.615

  // Low-profile flush recessed illusion over continuous Android floor slab (y = 0.004..0.028)
  const sumpPlateGeo = getPooledGeometry('grate:sumpPlate', () =>
    mergeBoxSpecs([{ x: 0, y: 0.004, z: 0, sx: ix * 2.0, sy: 0.004, sz: iz * 2.0 }])
  );

  const subPipeGeo = getPooledGeometry('grate:subPipe', () => {
    const parts = [];
    for (const px of [-0.23, 0.23]) {
      parts.push([
        new THREE.CylinderGeometry(0.011, 0.011, iz * 1.9, 6),
        { rx: Math.PI * 0.5, x: px, y: 0.009, z: 0 },
      ]);
      for (const fz of [-0.44, 0.44]) {
        parts.push([
          new THREE.CylinderGeometry(0.015, 0.015, 0.032, 6),
          { rx: Math.PI * 0.5, x: px, y: 0.009, z: fz },
        ]);
      }
    }
    parts.push([
      new THREE.CylinderGeometry(0.01, 0.01, ix * 1.9, 6),
      { rz: Math.PI * 0.5, x: 0, y: 0.01, z: -0.32 },
    ]);
    return buildMergedParts(parts);
  });

  const curbAndLeavesGeo = getPooledGeometry('grate:curbAndLeaves', () => {
    const specs = [
      // Outer angle-iron perimeter curb (y = 0.004 .. 0.024)
      { x: 0, y: 0.014, z: -(iz + frameD * 0.5), sx: ox * 2, sy: 0.02, sz: frameD },
      { x: 0, y: 0.014, z: iz + frameD * 0.5, sx: ox * 2, sy: 0.02, sz: frameD },
      { x: -(ix + frameW * 0.5), y: 0.014, z: 0, sx: frameW, sy: 0.02, sz: iz * 2 },
      { x: ix + frameW * 0.5, y: 0.014, z: 0, sx: frameW, sy: 0.02, sz: iz * 2 },
      // 4 hex corner anchor bolts
      { x: -(ox - 0.045), y: 0.026, z: -(oz - 0.045), sx: 0.042, sy: 0.008, sz: 0.042 },
      { x: ox - 0.045, y: 0.026, z: -(oz - 0.045), sx: 0.042, sy: 0.008, sz: 0.042 },
      { x: -(ox - 0.045), y: 0.026, z: oz - 0.045, sx: 0.042, sy: 0.008, sz: 0.042 },
      { x: ox - 0.045, y: 0.026, z: oz - 0.045, sx: 0.042, sy: 0.008, sz: 0.042 },
    ];
    const barZs = [-0.51, -0.34, -0.17, 0, 0.17, 0.34, 0.51];
    // Left leaf (-X -> center) and right leaf (+X -> center)
    for (const dir of [-1, 1]) {
      const hingeX = dir * ix;
      const toCenter = -dir;
      specs.push(
        { x: hingeX + toCenter * 0.018, y: 0.018, z: 0, sx: 0.034, sy: 0.014, sz: leafHalfZ * 2 },
        { x: hingeX + toCenter * 0.19, y: 0.017, z: 0, sx: 0.018, sy: 0.012, sz: leafHalfZ * 1.96 },
        { x: hingeX + toCenter * 0.36, y: 0.017, z: 0, sx: 0.018, sy: 0.012, sz: leafHalfZ * 1.96 },
        { x: hingeX + toCenter * 0.534, y: 0.018, z: 0, sx: 0.028, sy: 0.014, sz: leafHalfZ * 2 }
      );
      for (let b = 0; b < barZs.length; b += 1) {
        specs.push({
          x: hingeX + toCenter * (leafSpanX * 0.5),
          y: 0.018,
          z: barZs[b],
          sx: leafSpanX,
          sy: 0.013,
          sz: 0.024,
        });
      }
    }
    return mergeBoxSpecs(specs);
  });

  const rustSeamGeo = getPooledGeometry('grate:rustSeam', () =>
    mergeBoxSpecs([
      { x: -0.026, y: 0.02, z: 0, sx: 0.032, sy: 0.015, sz: leafHalfZ * 1.92 },
      { x: 0.026, y: 0.02, z: 0, sx: 0.032, sy: 0.015, sz: leafHalfZ * 1.92 },
      { x: 0, y: 0.02, z: 0, sx: ix * 1.9, sy: 0.014, sz: 0.028 },
    ])
  );

  return { sumpPlateGeo, subPipeGeo, curbAndLeavesGeo, rustSeamGeo };
}

export function buildFloorGrateDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getFloorGrateGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;

  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const chunkMatrices = Array.from({ length: layout.totalChunks }, () => []);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const offX = Number.isFinite(d.localPitOffset?.x) ? d.localPitOffset.x : 0;
    const offZ = Number.isFinite(d.localPitOffset?.z) ? d.localPitOffset.z : 0;
    const wx = originX + (d.col + 0.5) * CELL_SIZE + offX;
    const wz = originZ + (d.row + 0.5) * CELL_SIZE + offZ;
    dummy.position.set(wx, 0, wz);
    dummy.rotation.set(0, Number.isFinite(d.grateYaw) ? d.grateYaw : 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chunkMatrices[layout.getChunkIndex(wx, wz)].push(dummy.matrix.clone());
  }

  const group = new THREE.Group();
  group.name = FLOOR_GRATE_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'floorGrateDecoys', decoyCount: decoys.length, decoys };

  const meshes = [];
  pushChunkedInstancedBatch(meshes, layout, 'floor-grate-decoy-sump', geos.sumpPlateGeo, mats['decoy:gratePit'], 'decoy:gratePit', chunkMatrices, { castShadow: false, receiveShadow: false, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'floor-grate-decoy-subpipes', geos.subPipeGeo, mats['decoy:grateSubPipe'], 'decoy:grateSubPipe', chunkMatrices, { castShadow: false, receiveShadow: false, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'floor-grate-decoy-iron', geos.curbAndLeavesGeo, mats['env:darkSteel'], 'env:darkSteel', chunkMatrices, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'floor-grate-decoy-rust', geos.rustSeamGeo, mats['env:rustyMetal'], 'env:rustyMetal', chunkMatrices, { castShadow: false, receiveShadow: true, isPerformance });

  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 2. Wall-Collapse Camouflage (`maze-wall-collapse-decoys`)                  */
/* -------------------------------------------------------------------------- */

const WALL_COLLAPSE_SLAB_LAYOUT = [
  { restX: -0.49, restY: 1.77, odd: false },
  { restX: 0.49, restY: 1.77, odd: true },
  { restX: -0.49, restY: 0.67, odd: false },
  { restX: 0.49, restY: 0.67, odd: true },
];

const WALL_COLLAPSE_CRACK_LAYOUT = [
  { x: 0.0, y: 0.06, rz: 0.14, sy: 1.12 },
  { x: -0.34, y: 0.34, rz: -0.46, sy: 0.82 },
  { x: 0.36, y: 0.24, rz: 0.44, sy: 0.86 },
  { x: -0.28, y: -0.32, rz: 0.56, sy: 0.74 },
  { x: 0.3, y: -0.28, rz: -0.52, sy: 0.78 },
];

function getWallCollapseGeometries() {
  const wallZ = -CELL_SIZE * 0.5;
  const slabW = WALL_COLLAPSE_CONSTANTS.slabWidth;
  const slabH = WALL_COLLAPSE_CONSTANTS.slabHeight;
  const slabT = WALL_COLLAPSE_CONSTANTS.slabThickness;
  const slabRestZ = wallZ + slabT * 0.5;
  const crackBaseZ = wallZ + slabT + 0.002;

  const concreteGeo = getPooledGeometry('wall_collapse:concrete', () => {
    const specs = [
      { x: -1.01, y: 1.22, z: wallZ + 0.006, sx: 0.08, sy: 2.28, sz: 0.012 },
      { x: 1.01, y: 1.22, z: wallZ + 0.006, sx: 0.08, sy: 2.28, sz: 0.012 },
      { x: 0, y: 2.38, z: wallZ + 0.007, sx: 2.1, sy: 0.09, sz: 0.014 },
      { x: 0, y: 0.06, z: wallZ + 0.006, sx: 2.1, sy: 0.12, sz: 0.012 },
      { x: 0, y: 1.22, z: wallZ + 0.005, sx: 1.92, sy: 0.032, sz: 0.01 },
    ];
    for (let i = 0; i < WALL_COLLAPSE_SLAB_LAYOUT.length; i += 1) {
      const sl = WALL_COLLAPSE_SLAB_LAYOUT[i];
      if (!sl.odd) {
        specs.push({ x: sl.restX, y: sl.restY, z: slabRestZ, sx: slabW, sy: slabH, sz: slabT });
      }
    }
    return mergeBoxSpecs(specs);
  });

  const rubbleGeo = getPooledGeometry('wall_collapse:rubble', () => {
    const specs = [];
    for (let i = 0; i < WALL_COLLAPSE_SLAB_LAYOUT.length; i += 1) {
      const sl = WALL_COLLAPSE_SLAB_LAYOUT[i];
      if (sl.odd) {
        specs.push({ x: sl.restX, y: sl.restY, z: slabRestZ, sx: slabW, sy: slabH, sz: slabT });
      }
    }
    return mergeBoxSpecs(specs);
  });

  const cracksGeo = getPooledGeometry('wall_collapse:cracks', () =>
    mergeBoxSpecs(
      WALL_COLLAPSE_CRACK_LAYOUT.map((cs) => ({
        x: cs.x * 0.95,
        y: 1.22 + cs.y * 0.95,
        z: crackBaseZ,
        sx: 0.01,
        sy: 0.56 * cs.sy * 0.95,
        sz: 0.003,
        rz: cs.rz,
      }))
    )
  );

  return { concreteGeo, rubbleGeo, cracksGeo };
}

export function buildWallCollapseDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getWallCollapseGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;

  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const chunkMatrices = Array.from({ length: layout.totalChunks }, () => []);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const cx = originX + (d.col + 0.5) * CELL_SIZE;
    const cz = originZ + (d.row + 0.5) * CELL_SIZE;
    dummy.position.set(cx, 0, cz);
    dummy.rotation.set(0, Number.isFinite(d.wallYaw) ? d.wallYaw : 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chunkMatrices[layout.getChunkIndex(cx, cz)].push(dummy.matrix.clone());
  }

  const group = new THREE.Group();
  group.name = WALL_COLLAPSE_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'wallCollapseDecoys', decoyCount: decoys.length, decoys };

  const meshes = [];
  pushChunkedInstancedBatch(meshes, layout, 'wall-collapse-decoy-concrete', geos.concreteGeo, mats['decoy:wallConcrete'], 'decoy:wallConcrete', chunkMatrices, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'wall-collapse-decoy-rubble', geos.rubbleGeo, mats['decoy:wallRubble'], 'decoy:wallRubble', chunkMatrices, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'wall-collapse-decoy-cracks', geos.cracksGeo, mats['decoy:wallCrack'], 'decoy:wallCrack', chunkMatrices, { castShadow: false, receiveShadow: false, isPerformance });

  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 3. Water Tanks with Condensation Drips (`maze-water-tank-decoys`)          */
/* -------------------------------------------------------------------------- */

function getWaterTankGeometries() {
  const ceilingAnchorY = WATER_TANK_CONSTANTS.ceilingAnchorY;
  const restY = WATER_TANK_CONSTANTS.tankRestY;
  const wallZ = -CELL_SIZE * 0.5;
  const plateZ = wallZ + 0.03;
  const trapezeY = 3.0;
  const strapRestY = 2.74;

  // Base ceiling rig + dual straps + cylindrical domed hull (darkSteel)
  const rigAndHullGeo = getPooledGeometry('water_tank:rigAndHull', () => {
    const endCapLeft = new THREE.SphereGeometry(WATER_TANK_CONSTANTS.tankRadius, 10, 8);
    endCapLeft.scale(0.32, 1, 1);
    const endCapRight = new THREE.SphereGeometry(WATER_TANK_CONSTANTS.tankRadius, 10, 8);
    endCapRight.scale(0.32, 1, 1);

    return buildMergedParts([
      // Ceiling soffit anchor plates (top at y = 3.60)
      [new THREE.BoxGeometry(0.24, 0.04, 0.24), { x: -0.44, y: ceilingAnchorY - 0.02, z: 0 }],
      [new THREE.BoxGeometry(0.24, 0.04, 0.24), { x: 0.44, y: ceilingAnchorY - 0.02, z: 0 }],
      // Vertical threaded hanger rods
      [new THREE.CylinderGeometry(0.024, 0.024, 0.58, 6), { x: -0.44, y: 3.29, z: 0 }],
      [new THREE.CylinderGeometry(0.024, 0.024, 0.58, 6), { x: 0.44, y: 3.29, z: 0 }],
      // Horizontal trapeze I-beam strictly below girders (beamBottomY = 3.04)
      [new THREE.BoxGeometry(1.26, 0.075, 0.16), { x: 0, y: trapezeY, z: 0 }],
      // Clevis brackets & suspension straps
      [new THREE.BoxGeometry(0.09, 0.06, 0.12), { x: -0.44, y: trapezeY - 0.045, z: 0 }],
      [new THREE.BoxGeometry(0.09, 0.06, 0.12), { x: 0.44, y: trapezeY - 0.045, z: 0 }],
      [new THREE.BoxGeometry(0.075, 0.48, 0.026), { x: -0.44, y: strapRestY, z: 0 }],
      [new THREE.BoxGeometry(0.075, 0.48, 0.026), { x: 0.44, y: strapRestY, z: 0 }],
      // Cylindrical horizontal tank hull + domed end caps at y = restY
      [
        new THREE.CylinderGeometry(WATER_TANK_CONSTANTS.tankRadius, WATER_TANK_CONSTANTS.tankRadius, 1.1, 12),
        { rz: Math.PI * 0.5, x: 0, y: restY, z: 0 },
      ],
      [endCapLeft, { x: -0.55, y: restY, z: 0 }],
      [endCapRight, { x: 0.55, y: restY, z: 0 }],
    ]);
  });

  const trimAndRustGeo = getPooledGeometry('water_tank:trimAndRust', () =>
    buildMergedParts([
      // Dual circumferential girth bands
      [new THREE.TorusGeometry(0.398, 0.017, 6, 14), { ry: Math.PI * 0.5, x: -0.44, y: restY, z: 0 }],
      [new THREE.TorusGeometry(0.398, 0.017, 6, 14), { ry: Math.PI * 0.5, x: 0.44, y: restY, z: 0 }],
      // Inlet nozzle stub, flange, inspection handwheel & drain cock
      [new THREE.CylinderGeometry(0.044, 0.056, 0.14, 8), { x: 0.34, y: restY + 0.4, z: -0.06 }],
      [new THREE.CylinderGeometry(0.07, 0.07, 0.028, 8), { x: 0.34, y: restY + 0.42, z: -0.06 }],
      [new THREE.TorusGeometry(0.095, 0.016, 6, 10), { x: -0.32, y: restY + 0.1, z: 0.41 }],
      [new THREE.CylinderGeometry(0.022, 0.026, 0.06, 6), { rx: Math.PI * 0.5, x: -0.32, y: restY - 0.18, z: 0.38 }],
      // Corroded belly rust patch
      [new THREE.BoxGeometry(0.62, 0.2, 0.05), { rx: 0.36, x: 0.06, y: restY - 0.18, z: 0.34 }],
    ])
  );

  const seamGeo = getPooledGeometry('water_tank:seamCrack', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.52, 0.048, 0.036), { rx: 0.48, x: 0.04, y: restY - 0.24, z: 0.32 }],
    ])
  );

  const wallBraceAndTrimGeo = getPooledGeometry('water_tank:wallBraceAndTrim', () => {
    const parts = [
      // Wall ledger anchor plates flush against back wall
      [new THREE.BoxGeometry(1.12, 0.28, 0.06), { x: 0, y: 2.68, z: plateZ }],
      [new THREE.BoxGeometry(1.12, 0.12, 0.06), { x: 0, y: trapezeY, z: plateZ }],
      // 4 anchor bolts
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: -0.44, y: 2.74, z: plateZ + 0.04 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: 0.44, y: 2.74, z: plateZ + 0.04 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: -0.44, y: 2.6, z: plateZ + 0.04 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: 0.44, y: 2.6, z: plateZ + 0.04 }],
      // Floor escutcheon, wall saddle clamps, elbow, union collar, gate valve & gauge
      [new THREE.CylinderGeometry(0.085, 0.095, 0.035, 8), { x: 0.34, y: 0.018, z: wallZ + 0.11 }],
      [new THREE.BoxGeometry(0.14, 0.045, 0.1), { x: 0.34, y: 0.88, z: wallZ + 0.05 }],
      [new THREE.BoxGeometry(0.14, 0.045, 0.1), { x: 0.34, y: 1.86, z: wallZ + 0.05 }],
      [new THREE.BoxGeometry(0.14, 0.045, 0.1), { x: 0.34, y: 2.78, z: wallZ + 0.05 }],
      [new THREE.SphereGeometry(0.056, 8, 6), { x: 0.34, y: 2.94, z: wallZ + 0.11 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.04, 8), { x: 0.34, y: 2.85, z: -0.06 }],
      [new THREE.CylinderGeometry(0.058, 0.058, 0.12, 8), { rx: Math.PI * 0.5, x: 0.34, y: 2.94, z: -0.58 }],
      [new THREE.CylinderGeometry(0.018, 0.018, 0.11, 6), { rz: Math.PI * 0.5, x: 0.4, y: 2.94, z: -0.58 }],
      [new THREE.TorusGeometry(0.09, 0.016, 6, 10), { ry: Math.PI * 0.5, x: 0.46, y: 2.94, z: -0.58 }],
      [new THREE.CylinderGeometry(0.014, 0.014, 0.09, 6), { x: 0.34, y: 3.0, z: -0.4 }],
      [new THREE.CylinderGeometry(0.048, 0.048, 0.03, 10), { rz: Math.PI * 0.5, x: 0.34, y: 3.06, z: -0.4 }],
    ];
    for (const sx of [-0.44, 0.44]) {
      parts.push([
        createEndpointAlignedStrut([sx, 2.68, plateZ + 0.015], [sx, trapezeY, -0.02], 0.064, 0.064),
        {},
      ]);
      parts.push([
        createEndpointAlignedStrut([sx, trapezeY, plateZ + 0.015], [sx, trapezeY, -0.02], 0.06, 0.06),
        {},
      ]);
    }
    return buildMergedParts(parts);
  });

  const supplyWallSteelGeo = getPooledGeometry('water_tank:supplyWallSteel', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.04, 0.04, 2.94, 8), { x: 0.34, y: 1.47, z: wallZ + 0.11 }],
      [new THREE.CylinderGeometry(0.038, 0.038, 1.84, 8), { rx: Math.PI * 0.5, x: 0.34, y: 2.94, z: -0.97 }],
      [new THREE.CylinderGeometry(0.038, 0.042, 0.1, 8), { x: 0.34, y: 2.89, z: -0.06 }],
    ])
  );

  const supplyCeilingSteelGeo = getPooledGeometry('water_tank:supplyCeilingSteel', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.04, 0.042, 0.74, 8), { x: 0.34, y: 3.23, z: -0.06 }],
    ])
  );

  const supplyCeilingTrimGeo = getPooledGeometry('water_tank:supplyCeilingTrim', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.095, 0.105, 0.04, 8), { x: 0.34, y: ceilingAnchorY - 0.02, z: -0.06 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.04, 8), { x: 0.34, y: 2.85, z: -0.06 }],
      [new THREE.CylinderGeometry(0.058, 0.058, 0.12, 8), { x: 0.34, y: 3.16, z: -0.06 }],
      [new THREE.CylinderGeometry(0.018, 0.018, 0.1, 6), { rx: Math.PI * 0.5, x: 0.34, y: 3.16, z: 0.0 }],
      [new THREE.TorusGeometry(0.088, 0.016, 6, 10), { x: 0.34, y: 3.16, z: 0.06 }],
      [new THREE.CylinderGeometry(0.014, 0.014, 0.08, 6), { rz: Math.PI * 0.5, x: 0.4, y: 3.28, z: -0.06 }],
      [new THREE.CylinderGeometry(0.046, 0.046, 0.03, 10), { rx: Math.PI * 0.5, x: 0.44, y: 3.28, z: -0.06 }],
    ])
  );

  const dropGeo = getPooledGeometry(
    'water_tank:droplet',
    () => new THREE.SphereGeometry(0.032, 6, 5)
  );

  return {
    rigAndHullGeo,
    trimAndRustGeo,
    seamGeo,
    wallBraceAndTrimGeo,
    supplyWallSteelGeo,
    supplyCeilingSteelGeo,
    supplyCeilingTrimGeo,
    dropGeo,
  };
}

const _dripDummy = new THREE.Object3D();

function computeDripHash(row, col, seedVal) {
  let h = ((row | 0) * 73856093) ^ ((col | 0) * 19349663) ^ ((seedVal | 0) * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Advances subtle, deterministic visual-only condensation drips beneath
 * non-hazardous water tank decoys using zero per-frame heap allocations.
 * Cleanly hides droplets when `reducedMotion === true` or `paused === true`.
 */
export function stepWaterTankDecoys(waterTankGroup, elapsedSec = 0, options = {}) {
  const ud = waterTankGroup?.userData;
  const decoyDripsInst = ud?.decoyDripsInst;
  const dripStates = ud?.dripStates;
  if (!decoyDripsInst || !Array.isArray(dripStates) || dripStates.length === 0) {
    return false;
  }
  if (options?.paused) return false;

  const reducedMotion = Boolean(options?.reducedMotion);
  const isPerformance =
    options?.qualityPreset === 'performance' ||
    (options?.qualityPreset == null && ud?.qualityPreset === 'performance');
  if (reducedMotion || isPerformance) {
    let dirty = false;
    if (decoyDripsInst.visible !== false) {
      decoyDripsInst.visible = false;
      dirty = true;
    }
    for (let i = 0; i < dripStates.length; i += 1) {
      const st = dripStates[i];
      if (!st || st.lastVisible === false) continue;
      _dripDummy.position.set(st.worldX, st.startY, st.worldZ);
      _dripDummy.rotation.set(0, 0, 0);
      _dripDummy.scale.set(0, 0, 0);
      _dripDummy.updateMatrix();
      decoyDripsInst.setMatrixAt(i, _dripDummy.matrix);
      st.lastVisible = false;
      dirty = true;
    }
    if (dirty) {
      decoyDripsInst.instanceMatrix.needsUpdate = true;
    }
    return dirty;
  }

  if (decoyDripsInst.visible !== true) {
    decoyDripsInst.visible = true;
  }

  const duty = WATER_TANK_CONSTANTS.decoyDripDuty || 0.32;
  const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  let dirty = false;

  for (let i = 0; i < dripStates.length; i += 1) {
    const st = dripStates[i];
    if (!st) continue;

    const raw = safeElapsed / st.intervalSec + st.phase;
    const cycle = raw - Math.floor(raw);
    if (cycle < duty) {
      const u = cycle / duty;
      const dropY = Math.max(0.025, st.startY * (1 - u * u));
      const detachScale =
        Math.min(1, u * 4.5) * (1 - Math.max(0, u - 0.9) * 5);
      if (detachScale > 1e-4) {
        _dripDummy.position.set(st.worldX, dropY, st.worldZ);
        _dripDummy.rotation.set(0, 0, 0);
        _dripDummy.scale.set(
          0.48 * detachScale,
          0.96 * detachScale,
          0.48 * detachScale
        );
        _dripDummy.updateMatrix();
        decoyDripsInst.setMatrixAt(i, _dripDummy.matrix);
        st.lastVisible = true;
        dirty = true;
        continue;
      }
    }

    if (st.lastVisible !== false) {
      _dripDummy.position.set(st.worldX, st.startY, st.worldZ);
      _dripDummy.rotation.set(0, 0, 0);
      _dripDummy.scale.set(0, 0, 0);
      _dripDummy.updateMatrix();
      decoyDripsInst.setMatrixAt(i, _dripDummy.matrix);
      st.lastVisible = false;
      dirty = true;
    }
  }

  if (dirty) {
    decoyDripsInst.instanceMatrix.needsUpdate = true;
  }
  return dirty;
}

export function buildWaterTankDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getWaterTankGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });

  const allChunks = Array.from({ length: layout.totalChunks }, () => []);
  const wallChunks = Array.from({ length: layout.totalChunks }, () => []);
  const ceilChunks = Array.from({ length: layout.totalChunks }, () => []);

  const dummy = new THREE.Object3D();
  const dripStates = new Array(decoys.length);
  const intervalSpan =
    WATER_TANK_CONSTANTS.decoyDripIntervalMaxSec -
    WATER_TANK_CONSTANTS.decoyDripIntervalMinSec;
  const numericSeed = Number.isFinite(Number(maze.seed)) ? Number(maze.seed) : 1337;

  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const cx = originX + (d.col + 0.5) * CELL_SIZE;
    const cz = originZ + (d.row + 0.5) * CELL_SIZE;
    const yaw = Number.isFinite(d.tankYaw) ? d.tankYaw : 0;
    const restY = Number.isFinite(d.tankRestY)
      ? d.tankRestY
      : WATER_TANK_CONSTANTS.tankRestY;

    dummy.position.set(cx, 0, cz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    const matCopy = dummy.matrix.clone();
    const cIdx = layout.getChunkIndex(cx, cz);
    allChunks[cIdx].push(matCopy);
    if (d.mountType === 'ceiling_wall_brace') {
      wallChunks[cIdx].push(matCopy);
    } else {
      ceilChunks[cIdx].push(matCopy);
    }

    const h1 = computeDripHash(d.row, d.col, numericSeed);
    const h2 = computeDripHash(d.row + 17, d.col + 31, numericSeed + 97);
    const intervalSec = Number.isFinite(d.dripIntervalSec)
      ? d.dripIntervalSec
      : WATER_TANK_CONSTANTS.decoyDripIntervalMinSec + h1 * intervalSpan;
    const phase = Number.isFinite(d.dripPhase) ? d.dripPhase : h2;
    const offX = Number.isFinite(d.dripOffsetX) ? d.dripOffsetX : -0.14;
    const offZ = Number.isFinite(d.dripOffsetZ) ? d.dripOffsetZ : 0.29;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    dripStates[i] = {
      worldX: cx + offX * cosY + offZ * sinY,
      startY: restY - 0.34,
      worldZ: cz - offX * sinY + offZ * cosY,
      intervalSec,
      phase,
      lastVisible: null,
    };
  }

  const group = new THREE.Group();
  group.name = WATER_TANK_CONSTANTS.decoyLayerName;

  const meshes = [];
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-rig-hull', geos.rigAndHullGeo, mats['env:darkSteel'], 'env:darkSteel', allChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-trim-rust', geos.trimAndRustGeo, mats['env:rustyMetal'], 'env:rustyMetal', allChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-seam', geos.seamGeo, mats['decoy:tankSeam'], 'decoy:tankSeam', allChunks, { castShadow: false, receiveShadow: false, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-wall-pipe', geos.supplyWallSteelGeo, mats['env:darkSteel'], 'env:darkSteel', wallChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-wall-brace', geos.wallBraceAndTrimGeo, mats['env:rustyMetal'], 'env:rustyMetal', wallChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-ceil-pipe', geos.supplyCeilingSteelGeo, mats['env:darkSteel'], 'env:darkSteel', ceilChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'water-tank-decoy-ceil-trim', geos.supplyCeilingTrimGeo, mats['env:rustyMetal'], 'env:rustyMetal', ceilChunks, { castShadow: false, receiveShadow: true, isPerformance });

  // Single instanced condensation drip pool (skipped on LOW / performance preset)
  let decoyDripsInst = null;
  if (!isPerformance) {
    decoyDripsInst = new THREE.InstancedMesh(
      geos.dropGeo,
      mats['decoy:waterLeak'],
      decoys.length
    );
    decoyDripsInst.name = 'water-tank-decoy-condensation-drips';
    decoyDripsInst.castShadow = false;
    decoyDripsInst.receiveShadow = false;
    decoyDripsInst.frustumCulled = false;
    decoyDripsInst.userData = {
      layerName: 'water-tank-decoy-condensation-drips',
      decoyMatKey: 'decoy:waterLeak',
      receiveShadowOnHigh: false,
    };
  }

  group.userData = {
    decoyLayer: 'waterTankDecoys',
    qualityPreset: presetId,
    decoyCount: decoys.length,
    decoys,
    dripStates,
    decoyDripsInst,
  };

  if (decoyDripsInst) {
    stepWaterTankDecoys(group, 0, { reducedMotion: false, qualityPreset: presetId });
    meshes.push(decoyDripsInst);
  }

  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 4. Suspended Machinery (`maze-suspended-machinery-decoys`)                 */
/* -------------------------------------------------------------------------- */

function getSuspendedMachineryGeometries() {
  const beamCy = SUSPENDED_MACHINERY_CONSTANTS.gantryBeamCenterY; // 2.94
  const beamTopY = SUSPENDED_MACHINERY_CONSTANTS.gantryBeamTopY; // 3.03
  const beamBotY = SUSPENDED_MACHINERY_CONSTANTS.gantryBeamBottomY; // 2.85
  const pivotY = SUSPENDED_MACHINERY_CONSTANTS.pivotY; // 2.86
  const beamH = beamTopY - beamBotY; // 0.18
  const girderBotY = MAZE_CEILING_CONFIG.beamBottomY; // 3.04
  const girderHalfW = MAZE_CEILING_CONFIG.beamWidth * 0.5; // 0.39
  const ribBotY = MAZE_CEILING_CONFIG.ribBottomY; // 3.38
  const ribHalfW = MAZE_CEILING_CONFIG.ribWidth * 0.5; // 0.21
  const halfWallX = CELL_SIZE * 0.5;

  const buildMonorail = (spanX) =>
    buildMergedParts([
      [new THREE.BoxGeometry(spanX, 0.042, 0.22), { y: beamTopY - 0.021 }],
      [new THREE.BoxGeometry(spanX, beamH - 0.084, 0.068), { y: beamCy }],
      [new THREE.BoxGeometry(spanX, 0.042, 0.22), { y: beamBotY + 0.021 }],
      [new THREE.BoxGeometry(0.055, 0.055, 0.23), { x: -(spanX * 0.5 - 0.05), y: beamBotY + 0.04 }],
      [new THREE.BoxGeometry(0.055, 0.055, 0.23), { x: spanX * 0.5 - 0.05, y: beamBotY + 0.04 }],
    ]);

  const railWallGeo = getPooledGeometry('machinery:railWall', () =>
    buildMonorail(CELL_SIZE - 0.06)
  );
  const railCeilGeo = getPooledGeometry('machinery:railCeil', () =>
    buildMonorail(2.36)
  );

  const wallCorbelGeo = getPooledGeometry('machinery:wallCorbel', () => {
    const parts = [];
    for (const side of [-1, 1]) {
      parts.push(
        [new THREE.BoxGeometry(0.06, 0.38, 0.28), { x: side * (halfWallX - 0.03), y: beamCy - 0.05, z: 0 }],
        [new THREE.BoxGeometry(0.18, 0.045, 0.26), { x: side * (halfWallX - 0.11), y: beamBotY - 0.022, z: 0 }],
        [
          createEndpointAlignedStrut(
            [side * (halfWallX - 0.05), beamBotY - 0.21, 0],
            [side * (halfWallX - 0.22), beamBotY - 0.01, 0],
            0.055,
            0.12
          ),
          {},
        ]
      );
    }
    return buildMergedParts(parts);
  });

  const girderSaddleGeo = getPooledGeometry('machinery:girderSaddle', () => {
    const parts = [];
    for (const sx of [-0.72, 0.72]) {
      parts.push([new THREE.BoxGeometry(0.2, 0.035, girderHalfW * 2 + 0.065), { x: sx, y: girderBotY - 0.012, z: 0 }]);
      for (const sz of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
        parts.push(
          [new THREE.BoxGeometry(0.16, 0.21, 0.026), { x: sx, y: girderBotY + 0.085, z: sz }],
          [new THREE.CylinderGeometry(0.018, 0.018, 0.028, 6), { rx: Math.PI * 0.5, x: sx, y: girderBotY + 0.14, z: sz + Math.sign(sz) * 0.016 }]
        );
      }
      parts.push([new THREE.BoxGeometry(0.22, 0.026, 0.25), { x: sx, y: beamTopY - 0.005, z: 0 }]);
    }
    return buildMergedParts(parts);
  });

  const ribHangerGeo = getPooledGeometry('machinery:ribHanger', () => {
    const parts = [];
    const dropSpan = ribBotY - beamTopY;
    const dropMidY = beamTopY + dropSpan * 0.5;
    for (const sx of [-0.72, 0.72]) {
      parts.push([new THREE.BoxGeometry(0.18, 0.032, ribHalfW * 2 + 0.05), { x: sx, y: ribBotY - 0.012, z: 0 }]);
      for (const sz of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
        parts.push([new THREE.BoxGeometry(0.14, 0.13, 0.024), { x: sx, y: ribBotY + 0.045, z: sz }]);
      }
      for (const rz of [-0.075, 0.075]) {
        parts.push([new THREE.CylinderGeometry(0.02, 0.02, dropSpan + 0.02, 6), { x: sx, y: dropMidY, z: rz }]);
      }
      parts.push([new THREE.BoxGeometry(0.2, 0.028, 0.24), { x: sx, y: beamTopY + 0.006, z: 0 }]);
    }
    return buildMergedParts(parts);
  });

  const crossGirderSaddleGeo = getPooledGeometry('machinery:crossGirderSaddle', () => {
    const parts = [
      [new THREE.BoxGeometry(girderHalfW * 2 + 0.065, 0.035, 0.24), { x: 0, y: girderBotY - 0.012, z: 0 }],
    ];
    for (const sx of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
      parts.push(
        [new THREE.BoxGeometry(0.026, 0.21, 0.18), { x: sx, y: girderBotY + 0.085, z: 0 }],
        [new THREE.BoxGeometry(0.32, 0.028, 0.22), { x: Math.sign(sx) * 0.56, y: beamTopY - 0.004, z: 0 }]
      );
    }
    return buildMergedParts(parts);
  });

  const crossRibTrussGeo = getPooledGeometry('machinery:crossRibTruss', () => {
    const dropSpan = ribBotY - beamTopY;
    const dropMidY = beamTopY + dropSpan * 0.5;
    const parts = [
      [new THREE.BoxGeometry(ribHalfW * 2 + 0.05, 0.032, 0.24), { x: 0, y: ribBotY - 0.012, z: 0 }],
      [new THREE.BoxGeometry(0.98, 0.028, 0.22), { x: 0, y: beamTopY + 0.006, z: 0 }],
    ];
    for (const sx of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
      parts.push([new THREE.BoxGeometry(0.024, 0.13, 0.16), { x: sx, y: ribBotY + 0.045, z: 0 }]);
    }
    for (const sx of [-0.15, 0.15]) {
      for (const rz of [-0.075, 0.075]) {
        parts.push([new THREE.CylinderGeometry(0.02, 0.02, dropSpan + 0.02, 6), { x: sx, y: dropMidY, z: rz }]);
      }
      parts.push([
        createEndpointAlignedStrut([sx, ribBotY - 0.02, 0], [Math.sign(sx) * 0.46, beamTopY + 0.01, 0], 0.042, 0.07),
        {},
      ]);
    }
    return buildMergedParts(parts);
  });

  const restY = SUSPENDED_MACHINERY_CONSTANTS.machineryRestY;
  const sheavePinY = pivotY - 0.12;
  const cableSpan = Math.max(0.08, sheavePinY - (restY + 0.265));

  const trolleyAndSkidGeo = getPooledGeometry('machinery:trolleyAndSkid', () =>
    buildMergedParts([
      // Wheeled hoist trolley at y = pivotY
      [new THREE.BoxGeometry(0.48, 0.14, 0.032), { y: pivotY + 0.015, z: -0.135 }],
      [new THREE.BoxGeometry(0.48, 0.14, 0.032), { y: pivotY + 0.015, z: 0.135 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: -0.16, y: pivotY + 0.058, z: -0.095 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: 0.16, y: pivotY + 0.058, z: -0.095 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: -0.16, y: pivotY + 0.058, z: 0.095 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: 0.16, y: pivotY + 0.058, z: 0.095 }],
      [new THREE.BoxGeometry(0.18, 0.055, 0.52), { y: pivotY - 0.055, z: 0 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.048, 10), { rz: Math.PI * 0.5, y: pivotY - 0.1, z: -0.22 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.048, 10), { rz: Math.PI * 0.5, y: pivotY - 0.1, z: 0.22 }],
      // Suspended steel skid frame at y = restY
      [new THREE.BoxGeometry(0.9, 0.068, 0.095), { y: restY - 0.231, z: -0.255 }],
      [new THREE.BoxGeometry(0.9, 0.068, 0.095), { y: restY - 0.231, z: 0.255 }],
      [new THREE.BoxGeometry(0.1, 0.062, 0.66), { x: -0.38, y: restY - 0.228 }],
      [new THREE.BoxGeometry(0.1, 0.062, 0.66), { x: 0.38, y: restY - 0.228 }],
      [new THREE.BoxGeometry(0.09, 0.06, 0.62), { y: restY - 0.228 }],
      [new THREE.BoxGeometry(0.14, 0.11, 0.42), { x: 0.14, y: restY - 0.145 }],
      [new THREE.BoxGeometry(0.16, 0.12, 0.36), { x: -0.31, y: restY - 0.14 }],
      [new THREE.BoxGeometry(0.08, 0.04, 0.52), { y: restY + 0.215 }],
      [new THREE.BoxGeometry(0.06, 0.075, 0.06), { y: restY + 0.235, z: -0.22 }],
      [new THREE.BoxGeometry(0.06, 0.075, 0.06), { y: restY + 0.235, z: 0.22 }],
    ])
  );

  const cablesGeo = getPooledGeometry('machinery:cables', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.018, 0.018, cableSpan, 6), { x: 0, y: sheavePinY - cableSpan * 0.5, z: -0.22 }],
      [new THREE.CylinderGeometry(0.018, 0.018, cableSpan, 6), { x: 0, y: sheavePinY - cableSpan * 0.5, z: 0.22 }],
    ])
  );

  const unitHousingGeo = getPooledGeometry('machinery:unitHousing', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.195, 0.195, 0.54, 12), { rz: Math.PI * 0.5, x: 0.11, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: -0.08, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.01, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.1, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.19, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.28, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.185, 0.175, 0.1, 10), { rz: Math.PI * 0.5, x: 0.4, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.175, 0.175, 0.18, 10), { rx: Math.PI * 0.5, x: -0.34, y: restY + 0.01, z: 0.02 }],
      [new THREE.BoxGeometry(0.16, 0.11, 0.14), { x: 0.12, y: restY + 0.23, z: 0.06 }],
    ])
  );

  const unitTrimGeo = getPooledGeometry('machinery:unitTrim', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.22, 0.28, 0.34), { x: -0.26, y: restY - 0.01, z: -0.03 }],
      [new THREE.CylinderGeometry(0.14, 0.14, 0.055, 10), { rz: Math.PI * 0.5, x: -0.16, y: restY + 0.02 }],
      [new THREE.CylinderGeometry(0.058, 0.068, 0.16, 8), { x: -0.34, y: restY + 0.15, z: 0.08 }],
      [new THREE.CylinderGeometry(0.095, 0.095, 0.03, 10), { x: -0.34, y: restY + 0.235, z: 0.08 }],
      [new THREE.CylinderGeometry(0.085, 0.085, 0.032, 10), { rx: Math.PI * 0.5, x: -0.34, y: restY + 0.01, z: 0.15 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.09, 6), { rz: Math.PI * 0.5, x: 0.22, y: restY + 0.23, z: 0.06 }],
      [new THREE.TorusGeometry(0.048, 0.014, 6, 10), { x: 0, y: restY + 0.275, z: -0.22 }],
      [new THREE.TorusGeometry(0.048, 0.014, 6, 10), { x: 0, y: restY + 0.275, z: 0.22 }],
    ])
  );

  return {
    railWallGeo,
    railCeilGeo,
    wallCorbelGeo,
    hangerMap: {
      girder_saddle: girderSaddleGeo,
      rib_hanger: ribHangerGeo,
      cross_girder_saddle: crossGirderSaddleGeo,
      cross_rib_truss: crossRibTrussGeo,
    },
    trolleyAndSkidGeo,
    cablesGeo,
    unitHousingGeo,
    unitTrimGeo,
  };
}

export function buildSuspendedMachineryDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getSuspendedMachineryGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const makeBuckets = () => Array.from({ length: layout.totalChunks }, () => []);

  const allChunks = makeBuckets();
  const wallRailChunks = makeBuckets();
  const ceilRailChunks = makeBuckets();
  const hangerChunks = {
    girder_saddle: makeBuckets(),
    rib_hanger: makeBuckets(),
    cross_girder_saddle: makeBuckets(),
    cross_rib_truss: makeBuckets(),
  };

  const dummy = new THREE.Object3D();
  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const cx = originX + (d.col + 0.5) * CELL_SIZE;
    const cz = originZ + (d.row + 0.5) * CELL_SIZE;
    dummy.position.set(cx, 0, cz);
    dummy.rotation.set(0, Number.isFinite(d.machineryYaw) ? d.machineryYaw : 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    const m = dummy.matrix.clone();
    const cIdx = layout.getChunkIndex(cx, cz);

    allChunks[cIdx].push(m);
    if (d.mountType === 'wall_to_wall_gantry') {
      wallRailChunks[cIdx].push(m);
    } else {
      ceilRailChunks[cIdx].push(m);
    }
    const hKey = hangerChunks[d.ceilingStructureType]
      ? d.ceilingStructureType
      : 'rib_hanger';
    hangerChunks[hKey][cIdx].push(m);
  }

  const group = new THREE.Group();
  group.name = SUSPENDED_MACHINERY_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'suspendedMachineryDecoys', decoyCount: decoys.length, decoys };

  const meshes = [];
  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-wall-rails', geos.railWallGeo, mats['env:darkSteel'], 'env:darkSteel', wallRailChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-wall-corbels', geos.wallCorbelGeo, mats['env:rustyMetal'], 'env:rustyMetal', wallRailChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-ceil-rails', geos.railCeilGeo, mats['env:darkSteel'], 'env:darkSteel', ceilRailChunks, { castShadow: false, receiveShadow: true, isPerformance });

  for (const [hKey, buckets] of Object.entries(hangerChunks)) {
    pushChunkedInstancedBatch(meshes, layout, `suspended-machinery-decoy-hanger-${hKey}`, geos.hangerMap[hKey], mats['env:darkSteel'], 'env:darkSteel', buckets, { castShadow: false, receiveShadow: true, isPerformance });
  }

  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-trolley-skid', geos.trolleyAndSkidGeo, mats['env:darkSteel'], 'env:darkSteel', allChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-cables', geos.cablesGeo, mats['decoy:machineryCable'], 'decoy:machineryCable', allChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-housings', geos.unitHousingGeo, mats['decoy:machineryHousing'], 'decoy:machineryHousing', allChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'suspended-machinery-decoy-trims', geos.unitTrimGeo, mats['env:rustyMetal'], 'env:rustyMetal', allChunks, { castShadow: false, receiveShadow: true, isPerformance });

  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 5. Ventilation Ducts (`maze-ventilation-duct-decoys`)                      */
/* -------------------------------------------------------------------------- */

function getVentilationDuctGeometries() {
  const ductWidth = VENTILATION_DUCT_CONSTANTS.ductWidth; // 0.66
  const ductHeight = VENTILATION_DUCT_CONSTANTS.ductHeight; // 0.28
  const ductLen = VENTILATION_DUCT_CONSTANTS.ductLen; // 1.80
  const hangerZ = VENTILATION_DUCT_CONSTANTS.hangerZ; // 0.78
  const hangerHalfX = ductWidth * 0.5 + 0.055; // 0.385
  const soffitY = MAZE_CEILING_CONFIG.soffitY; // 3.60
  const girderBotY = MAZE_CEILING_CONFIG.beamBottomY; // 3.04
  const girderHalfW = MAZE_CEILING_CONFIG.beamWidth * 0.5; // 0.39
  const ribBotY = MAZE_CEILING_CONFIG.ribBottomY; // 3.38
  const ribHalfW = MAZE_CEILING_CONFIG.ribWidth * 0.5; // 0.21
  const cradleDropOffset = ductHeight * 0.5 + 0.022;

  const buildRigParts = (structType, restY) => {
    const parts = [];
    if (structType === 'girder_saddle' || structType === 'girder_intersection') {
      for (const hz of [-hangerZ, hangerZ]) {
        parts.push([new THREE.BoxGeometry(girderHalfW * 2 + 0.06, 0.03, 0.12), { x: 0, y: girderBotY - 0.015, z: hz }]);
        for (const sx of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
          parts.push(
            [new THREE.BoxGeometry(0.026, 0.19, 0.1), { x: sx, y: girderBotY + 0.08, z: hz }],
            [new THREE.CylinderGeometry(0.016, 0.016, 0.024, 6), { rz: Math.PI * 0.5, x: sx + Math.sign(sx) * 0.014, y: girderBotY + 0.13, z: hz }]
          );
        }
      }
    } else if (structType === 'cross_girder_saddle') {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([new THREE.BoxGeometry(0.09, 0.024, 0.09), { x: sx, y: soffitY - 0.012, z: hz }]);
        }
      }
      parts.push([new THREE.BoxGeometry(ductWidth + 0.08, 0.028, girderHalfW * 2 + 0.05), { x: 0, y: girderBotY - 0.014, z: 0 }]);
      for (const sz of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
        parts.push([new THREE.BoxGeometry(0.16, 0.18, 0.024), { x: 0, y: girderBotY + 0.075, z: sz }]);
      }
      const tieH = Math.max(0.02, girderBotY - 0.014 - (restY + 0.165));
      const tieCy = restY + 0.165 + tieH * 0.5;
      for (const sx of [-(ductWidth * 0.5 + 0.01), ductWidth * 0.5 + 0.01]) {
        parts.push([new THREE.BoxGeometry(0.024, tieH, 0.08), { x: sx, y: tieCy, z: 0 }]);
      }
    } else if (structType === 'rib_hanger') {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([new THREE.BoxGeometry(0.09, 0.024, 0.09), { x: sx, y: soffitY - 0.012, z: hz }]);
        }
        parts.push([new THREE.BoxGeometry(hangerHalfX * 2 + 0.06, 0.026, 0.095), { x: 0, y: ribBotY - 0.013, z: hz }]);
        for (const sx of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
          parts.push([new THREE.BoxGeometry(0.024, 0.13, 0.085), { x: sx, y: ribBotY + 0.048, z: hz }]);
        }
      }
    } else if (structType === 'cross_rib_truss') {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([new THREE.BoxGeometry(0.09, 0.024, 0.09), { x: sx, y: soffitY - 0.012, z: hz }]);
        }
      }
      parts.push([new THREE.BoxGeometry(ductWidth + 0.08, 0.026, ribHalfW * 2 + 0.045), { x: 0, y: ribBotY - 0.013, z: 0 }]);
      for (const sz of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
        parts.push([new THREE.BoxGeometry(0.14, 0.13, 0.024), { x: 0, y: ribBotY + 0.048, z: sz }]);
      }
      const tieH = Math.max(0.02, ribBotY - 0.013 - (restY + 0.165));
      const tieCy = restY + 0.165 + tieH * 0.5;
      for (const sx of [-(ductWidth * 0.5 + 0.01), ductWidth * 0.5 + 0.01]) {
        parts.push([new THREE.BoxGeometry(0.024, tieH, 0.075), { x: sx, y: tieCy, z: 0 }]);
      }
    } else {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([new THREE.BoxGeometry(0.09, 0.024, 0.09), { x: sx, y: soffitY - 0.012, z: hz }]);
        }
      }
    }
    return parts;
  };

  const buildHangerPair = (structType, restY, pivotY) => {
    const hardwareParts = buildRigParts(structType, restY);
    const cradleY = restY - cradleDropOffset;
    const rodH = Math.max(0.12, pivotY - cradleY);
    const rodCy = pivotY - rodH * 0.5;
    for (const sx of [-hangerHalfX, hangerHalfX]) {
      hardwareParts.push([new THREE.CylinderGeometry(0.014, 0.014, rodH, 6), { x: sx, y: rodCy, z: -hangerZ }]);
    }
    hardwareParts.push(
      [new THREE.BoxGeometry(ductWidth + 0.18, 0.034, 0.064), { x: 0, y: cradleY, z: -hangerZ }],
      [new THREE.CylinderGeometry(0.014, 0.014, rodH, 6), { x: -hangerHalfX, y: rodCy, z: hangerZ }]
    );
    const rustParts = [
      [new THREE.CylinderGeometry(0.014, 0.014, rodH, 6), { x: hangerHalfX, y: rodCy, z: hangerZ }],
      [new THREE.BoxGeometry(ductWidth + 0.18, 0.034, 0.064), { x: 0, y: cradleY, z: hangerZ }],
    ];
    return {
      hardwareGeo: buildMergedParts(hardwareParts),
      rustGeo: buildMergedParts(rustParts),
    };
  };

  const hangerConfigs = {
    girder_saddle: [VENTILATION_DUCT_CONSTANTS.ductRestYGirder, 3.035],
    girder_intersection: [VENTILATION_DUCT_CONSTANTS.ductRestYGirder, 3.035],
    cross_girder_saddle: [VENTILATION_DUCT_CONSTANTS.ductRestYGirder, soffitY],
    rib_hanger: [VENTILATION_DUCT_CONSTANTS.ductRestYRib, soffitY],
    cross_rib_truss: [VENTILATION_DUCT_CONSTANTS.ductRestYRib, soffitY],
    soffit_hanger: [VENTILATION_DUCT_CONSTANTS.ductRestYSoffit, soffitY],
  };

  const hangerGeos = {};
  for (const [stKey, [rY, pY]] of Object.entries(hangerConfigs)) {
    let built = null;
    const ensure = () => {
      if (!built) built = buildHangerPair(stKey, rY, pY);
      return built;
    };
    hangerGeos[stKey] = {
      hardwareGeo: getPooledGeometry(`duct:hanger-hw:${stKey}`, () => ensure().hardwareGeo),
      rustGeo: getPooledGeometry(`duct:hanger-rs:${stKey}`, () => ensure().rustGeo),
    };
  }

  const bodyGalvGeo = getPooledGeometry('duct:bodyGalv', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(ductWidth, ductHeight, ductLen), { z: 0 }],
      [new THREE.BoxGeometry(ductWidth, ductHeight, 0.52), { z: -1.16 }],
      [new THREE.BoxGeometry(ductWidth, ductHeight, 0.52), { z: 1.16 }],
    ])
  );

  const bodyHardwareGeo = getPooledGeometry('duct:bodyHardware', () => {
    const parts = [
      [new THREE.BoxGeometry(ductWidth + 0.06, ductHeight + 0.06, 0.05), { z: -0.92 }],
      [new THREE.BoxGeometry(ductWidth + 0.06, ductHeight + 0.06, 0.05), { z: -0.875 }],
      [new THREE.BoxGeometry(ductWidth + 0.06, ductHeight + 0.06, 0.05), { z: 0 }],
      [new THREE.BoxGeometry(ductWidth + 0.06, ductHeight + 0.06, 0.05), { z: 0.92 }],
      [new THREE.BoxGeometry(0.48, 0.025, 0.62), { y: -ductHeight * 0.5 - 0.01, z: 0.12 }],
    ];
    for (let lv = 0; lv < 5; lv += 1) {
      parts.push([
        new THREE.BoxGeometry(0.38, 0.012, 0.026),
        { rx: 0.42, y: -ductHeight * 0.5 - 0.023, z: -0.08 + lv * 0.1 },
      ]);
    }
    return buildMergedParts(parts);
  });

  const bodyRustGeo = getPooledGeometry('duct:bodyRust', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(ductWidth + 0.06, ductHeight + 0.06, 0.05), { z: 0.875 }],
      [new THREE.BoxGeometry(ductWidth + 0.016, ductHeight + 0.016, 0.24), { z: 0.62 }],
    ])
  );

  const bodyCavityGeo = getPooledGeometry('duct:bodyCavity', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(ductWidth - 0.08, ductHeight - 0.08, 0.024), { z: -0.915 }],
      [new THREE.BoxGeometry(ductWidth - 0.08, ductHeight - 0.08, 0.024), { z: 0.915 }],
      [new THREE.BoxGeometry(0.4, 0.016, 0.52), { y: -ductHeight * 0.5 - 0.016, z: 0.12 }],
    ])
  );

  const bulkheadGalvGeo = getPooledGeometry('duct:bulkheadGalv', () =>
    buildMergedParts([[new THREE.BoxGeometry(ductWidth, ductHeight, 0.48), { z: -1.65 }]])
  );

  const bulkheadHardwareGeo = getPooledGeometry('duct:bulkheadHardware', () =>
    buildMergedParts([[new THREE.BoxGeometry(ductWidth + 0.16, ductHeight + 0.1, 0.12), { z: -1.94 }]])
  );

  return {
    hangerGeos,
    bodyGalvGeo,
    bodyHardwareGeo,
    bodyRustGeo,
    bodyCavityGeo,
    bulkheadGalvGeo,
    bulkheadHardwareGeo,
  };
}

export function buildVentilationDuctDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getVentilationDuctGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const makeBuckets = () => Array.from({ length: layout.totalChunks }, () => []);

  const bodyChunks = makeBuckets();
  const bulkheadChunks = makeBuckets();
  const hangerChunks = {
    girder_saddle: makeBuckets(),
    girder_intersection: makeBuckets(),
    cross_girder_saddle: makeBuckets(),
    rib_hanger: makeBuckets(),
    cross_rib_truss: makeBuckets(),
    soffit_hanger: makeBuckets(),
  };

  const dummy = new THREE.Object3D();
  const localObj = new THREE.Object3D();
  const worldMat = new THREE.Matrix4();

  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const cx = originX + (d.col + 0.5) * CELL_SIZE;
    const cz = originZ + (d.row + 0.5) * CELL_SIZE;
    const cIdx = layout.getChunkIndex(cx, cz);

    dummy.position.set(cx, 0, cz);
    dummy.rotation.set(0, Number.isFinite(d.ductYaw) ? d.ductYaw : 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    const mountMat = dummy.matrix.clone();

    const hKey = hangerChunks[d.ceilingStructureType]
      ? d.ceilingStructureType
      : 'cross_rib_truss';
    hangerChunks[hKey][cIdx].push(mountMat);

    const restY = Number.isFinite(d.ductRestY)
      ? d.ductRestY
      : VENTILATION_DUCT_CONSTANTS.ductRestY;
    localObj.position.set(0, restY, 0);
    localObj.rotation.set(0, 0, 0);
    localObj.scale.set(1, 1, 1);
    localObj.updateMatrix();
    worldMat.multiplyMatrices(mountMat, localObj.matrix);
    const bodyMat = worldMat.clone();
    bodyChunks[cIdx].push(bodyMat);
    if (d.mountType === 'wall_bulkhead_duct') {
      bulkheadChunks[cIdx].push(bodyMat);
    }
  }

  const group = new THREE.Group();
  group.name = VENTILATION_DUCT_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'ventilationDuctDecoys', decoyCount: decoys.length, decoys };

  const meshes = [];
  for (const [stKey, buckets] of Object.entries(hangerChunks)) {
    pushChunkedInstancedBatch(meshes, layout, `vent-duct-decoy-hanger-hw-${stKey}`, geos.hangerGeos[stKey].hardwareGeo, mats['decoy:ductHardware'], 'decoy:ductHardware', buckets, { castShadow: false, receiveShadow: true, isPerformance });
    pushChunkedInstancedBatch(meshes, layout, `vent-duct-decoy-hanger-rust-${stKey}`, geos.hangerGeos[stKey].rustGeo, mats['decoy:ductRust'], 'decoy:ductRust', buckets, { castShadow: false, receiveShadow: true, isPerformance });
  }

  pushChunkedInstancedBatch(meshes, layout, 'vent-duct-decoy-bulkhead-galv', geos.bulkheadGalvGeo, mats['decoy:ductGalvanized'], 'decoy:ductGalvanized', bulkheadChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'vent-duct-decoy-bulkhead-hw', geos.bulkheadHardwareGeo, mats['decoy:ductHardware'], 'decoy:ductHardware', bulkheadChunks, { castShadow: false, receiveShadow: true, isPerformance });

  pushChunkedInstancedBatch(meshes, layout, 'vent-duct-decoy-galv', geos.bodyGalvGeo, mats['decoy:ductGalvanized'], 'decoy:ductGalvanized', bodyChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'vent-duct-decoy-hardware', geos.bodyHardwareGeo, mats['decoy:ductHardware'], 'decoy:ductHardware', bodyChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'vent-duct-decoy-rust', geos.bodyRustGeo, mats['decoy:ductRust'], 'decoy:ductRust', bodyChunks, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'vent-duct-decoy-cavity', geos.bodyCavityGeo, mats['decoy:ductCavity'], 'decoy:ductCavity', bodyChunks, { castShadow: false, receiveShadow: false, isPerformance });

  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 6. Ceiling-Collapse Camouflage (`maze-ceiling-collapse-decoys`)            */
/* -------------------------------------------------------------------------- */

function getCeilingCollapseGeometries() {
  // Flush overhead precast concrete spall/crack bay attached tightly at y = 0 (soffitY)
  const spallGeo = getPooledGeometry('ceiling_collapse:spallPatch', () =>
    mergeBoxSpecs([
      // Perimeter expansion-seam collar framing the spall bay
      { x: 0, y: -0.008, z: -0.44, sx: 0.92, sy: 0.016, sz: 0.05 },
      { x: 0, y: -0.008, z: 0.44, sx: 0.92, sy: 0.016, sz: 0.05 },
      { x: -0.44, y: -0.008, z: 0, sx: 0.05, sy: 0.016, sz: 0.84 },
      { x: 0.44, y: -0.008, z: 0, sx: 0.05, sy: 0.016, sz: 0.84 },
      // Two weathered concrete slab sections flush against the soffit
      { x: -0.21, y: -0.012, z: -0.14, sx: 0.41, sy: 0.018, sz: 0.54 },
      { x: 0.21, y: -0.01, z: 0.14, sx: 0.4, sy: 0.016, sz: 0.52 },
    ])
  );

  const cavityGeo = getPooledGeometry('ceiling_collapse:cavityPatch', () =>
    mergeBoxSpecs([
      { x: 0.14, y: -0.005, z: -0.18, sx: 0.34, sy: 0.008, sz: 0.26 },
      { x: -0.16, y: -0.005, z: 0.22, sx: 0.28, sy: 0.008, sz: 0.22 },
    ])
  );

  const cracksGeo = getPooledGeometry('ceiling_collapse:crackWeb', () =>
    mergeBoxSpecs([
      { x: 0.0, y: -0.022, z: 0.0, sx: 0.014, sy: 0.004, sz: 0.72, ry: 0.24 },
      { x: -0.18, y: -0.022, z: -0.14, sx: 0.012, sy: 0.004, sz: 0.44, ry: -0.68 },
      { x: 0.2, y: -0.022, z: 0.15, sx: 0.012, sy: 0.004, sz: 0.42, ry: 0.78 },
      { x: -0.08, y: -0.022, z: 0.2, sx: 0.01, sy: 0.004, sz: 0.34, ry: -1.12 },
    ])
  );

  const rebarGeo = getPooledGeometry('ceiling_collapse:rebarTips', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.008, 0.008, 0.28, 5), { rz: Math.PI * 0.5, x: 0.14, y: -0.014, z: -0.18 }],
      [new THREE.CylinderGeometry(0.008, 0.008, 0.22, 5), { rx: Math.PI * 0.5, x: -0.16, y: -0.014, z: 0.22 }],
    ])
  );

  return { spallGeo, cavityGeo, cracksGeo, rebarGeo };
}

export function buildCeilingCollapseDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getCeilingCollapseGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const chunkMatrices = Array.from({ length: layout.totalChunks }, () => []);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < decoys.length; i += 1) {
    const d = decoys[i];
    const soffitY = Number.isFinite(d.ceilingSoffitY)
      ? d.ceilingSoffitY
      : CEILING_COLLAPSE_CONSTANTS.soffitY;
    const offX = Number.isFinite(d.localPatchOffset?.x) ? d.localPatchOffset.x : 0;
    const offZ = Number.isFinite(d.localPatchOffset?.z) ? d.localPatchOffset.z : 0;
    const cx = originX + (d.col + 0.5) * CELL_SIZE + offX;
    const cz = originZ + (d.row + 0.5) * CELL_SIZE + offZ;
    dummy.position.set(cx, soffitY, cz);
    dummy.rotation.set(0, Number.isFinite(d.collapseYaw) ? d.collapseYaw : 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chunkMatrices[layout.getChunkIndex(cx, cz)].push(dummy.matrix.clone());
  }

  const group = new THREE.Group();
  group.name = CEILING_COLLAPSE_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'ceilingCollapseDecoys', decoyCount: decoys.length, decoys };

  const meshes = [];
  pushChunkedInstancedBatch(meshes, layout, 'ceiling-collapse-decoy-spall', geos.spallGeo, mats['decoy:ceilingSpall'], 'decoy:ceilingSpall', chunkMatrices, { castShadow: false, receiveShadow: true, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'ceiling-collapse-decoy-cavity', geos.cavityGeo, mats['decoy:ceilingCavity'], 'decoy:ceilingCavity', chunkMatrices, { castShadow: false, receiveShadow: false, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'ceiling-collapse-decoy-cracks', geos.cracksGeo, mats['decoy:ceilingCrack'], 'decoy:ceilingCrack', chunkMatrices, { castShadow: false, receiveShadow: false, isPerformance });
  pushChunkedInstancedBatch(meshes, layout, 'ceiling-collapse-decoy-rebar', geos.rebarGeo, mats['env:rustyMetal'], 'env:rustyMetal', chunkMatrices, { castShadow: false, receiveShadow: false, isPerformance });

  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 7. Electrical Wiring (`maze-electrical-wiring-decoys`)                     */
/* -------------------------------------------------------------------------- */

function getElectricalWiringGeometries() {
  const wallZ = -CELL_SIZE * 0.5;
  const wJuncX = 0.26;
  const wJuncY = 1.62;
  const wBrkX = -0.78;
  const wBrkY = 1.32;
  const wDoorHingeX = wJuncX - 0.205;
  const wDoorHingeZ = wallZ + 0.158;

  const cJuncX = 0.26;
  const cJuncY = 2.86;
  const cBrkX = -0.82;
  const cBrkY = 1.48;

  const wallCableSpecs = [
    { gx: -0.09, tx: -0.14, ty: -0.02, tz: -0.03, rx: 1.05, rz: 0.24 },
    { gx: 0.0, tx: 0.03, ty: -0.07, tz: 0.05, rx: 1.24, rz: -0.08 },
    { gx: 0.09, tx: 0.15, ty: 0.01, tz: -0.04, rx: 1.02, rz: -0.26 },
  ];
  const ceilingCableSpecs = [
    { rx: 0.24, rz: 0.26, tx: -0.13, ty: -0.02, tz: 0.07 },
    { rx: -0.22, rz: -0.28, tx: 0.14, ty: 0.01, tz: -0.05 },
    { rx: 0.3, rz: -0.08, tx: 0.01, ty: -0.07, tz: 0.11 },
  ];

  const decoyWallDarkSteelGeo = getPooledGeometry('wiring:decoyWallDarkSteel', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.52, 0.7, 0.018), { x: wJuncX, y: wJuncY, z: wallZ + 0.009 }],
      [new THREE.CylinderGeometry(0.028, 0.028, 1.68, 8), { x: wJuncX, y: 2.76, z: wallZ + 0.055 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.84, 8), { rz: Math.PI * 0.5, x: -0.36, y: 1.54, z: wallZ + 0.055 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.14, 8), { x: wBrkX, y: 1.48, z: wallZ + 0.055 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 1.15, 8), { x: wBrkX, y: 0.585, z: wallZ + 0.055 }],
      [new THREE.BoxGeometry(0.28, 0.36, 0.014), { x: wBrkX, y: wBrkY, z: wallZ + 0.007 }],
      [new THREE.BoxGeometry(0.022, 0.12, 0.02), { x: 0, y: 0.055, z: 0.014, postRx: -0.58, postX: wBrkX + 0.132, postY: wBrkY, postZ: wallZ + 0.094 }],
    ])
  );

  const decoyWallEnclosureGeo = getPooledGeometry('wiring:decoyWallEnclosure', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.45, 0.62, 0.14), { x: wJuncX, y: wJuncY, z: wallZ + 0.088 }],
      [new THREE.BoxGeometry(0.24, 0.31, 0.11), { x: wBrkX, y: wBrkY, z: wallZ + 0.066 }],
      [new THREE.BoxGeometry(0.41, 0.56, 0.02), { x: wDoorHingeX + 0.205, y: wJuncY, z: wDoorHingeZ + 0.008 }],
    ])
  );

  const decoyWallRustGeo = getPooledGeometry('wiring:decoyWallRust', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.35, 0.42, 0.02), { x: wJuncX, y: wJuncY - 0.04, z: wallZ + 0.145 }],
      [new THREE.CylinderGeometry(0.011, 0.011, 0.055, 6), { x: wDoorHingeX, y: wJuncY + 0.18, z: wDoorHingeZ }],
      [new THREE.CylinderGeometry(0.011, 0.011, 0.055, 6), { x: wDoorHingeX, y: wJuncY - 0.18, z: wDoorHingeZ }],
      [new THREE.CylinderGeometry(0.048, 0.052, 0.032, 8), { x: wJuncX, y: 3.584, z: wallZ + 0.055 }],
      [new THREE.CylinderGeometry(0.048, 0.052, 0.032, 8), { x: wBrkX, y: 0.016, z: wallZ + 0.055 }],
      [new THREE.BoxGeometry(0.11, 0.042, 0.078), { x: wJuncX, y: 2.38, z: wallZ + 0.042 }],
      [new THREE.BoxGeometry(0.11, 0.042, 0.078), { x: wJuncX, y: 2.94, z: wallZ + 0.042 }],
      [new THREE.BoxGeometry(0.055, 0.12, 0.018), { x: wBrkX + 0.118, y: wBrkY, z: wallZ + 0.092 }],
      [new THREE.CylinderGeometry(0.024, 0.028, 0.032, 7), { x: wJuncX - 0.09, y: 1.305, z: wallZ + 0.088 }],
      [new THREE.CylinderGeometry(0.024, 0.028, 0.032, 7), { x: wJuncX, y: 1.305, z: wallZ + 0.088 }],
      [new THREE.CylinderGeometry(0.024, 0.028, 0.032, 7), { x: wJuncX + 0.09, y: 1.305, z: wallZ + 0.088 }],
      [new THREE.BoxGeometry(0.022, 0.055, 0.016), { x: wDoorHingeX + 0.39, y: wJuncY - 0.04, z: wDoorHingeZ + 0.021 }],
      [new THREE.CylinderGeometry(0.016, 0.016, 0.055, 8), { rz: Math.PI * 0.5, x: 0.015, y: 0.11, z: 0.018, postRx: -0.58, postX: wBrkX + 0.132, postY: wBrkY, postZ: wallZ + 0.094 }],
      ...wallCableSpecs.map((cs) => [
        new THREE.CylinderGeometry(0.023, 0.028, 0.045, 7),
        { x: wJuncX + cs.tx * 0.96, y: 1.32 + cs.ty - 0.02, z: -1.38 + cs.tz - 0.045, rx: cs.rx, rz: cs.rz },
      ]),
    ])
  );

  const decoyWallPlaqueGeo = getPooledGeometry('wiring:decoyWallPlaque', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.11, 0.068, 0.008), { x: wBrkX - 0.01, y: wBrkY + 0.06, z: wallZ + 0.123 }],
      [new THREE.BoxGeometry(0.11, 0.068, 0.008), { x: wDoorHingeX + 0.19, y: wJuncY + 0.13, z: wDoorHingeZ + 0.021 }],
    ])
  );

  const decoyWallCableGeo = getPooledGeometry('wiring:decoyWallCable', () =>
    buildMergedParts(
      wallCableSpecs.map((cs) => {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(wJuncX + cs.gx, 1.32 - 0.015, -1.38 - 0.532),
          new THREE.Vector3(wJuncX + cs.gx * 1.12, 1.32 - 0.14, -1.38 - 0.37),
          new THREE.Vector3(wJuncX + cs.tx * 0.85, 1.32 + cs.ty - 0.08, -1.38 + cs.tz - 0.16),
          new THREE.Vector3(wJuncX + cs.tx * 0.96, 1.32 + cs.ty - 0.02, -1.38 + cs.tz - 0.045),
        ]);
        return [new THREE.TubeGeometry(curve, 10, 0.017, 6, false), {}];
      })
    )
  );

  const decoyWallCopperGeo = getPooledGeometry('wiring:decoyWallCopper', () =>
    buildMergedParts(
      wallCableSpecs.map((cs) => [
        new THREE.CylinderGeometry(0.013, 0.007, 0.095, 6),
        { rx: cs.rx + 0.14, rz: cs.rz, x: wJuncX + cs.tx, y: 1.32 + cs.ty, z: -1.38 + cs.tz },
      ])
    )
  );

  const decoyCeilingDarkSteelGeo = getPooledGeometry('wiring:decoyCeilingDarkSteel', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.18, 0.2, 0.05, 10), { x: cJuncX, y: 3.575 }],
      [new THREE.CylinderGeometry(0.18, 0.2, 0.05, 10), { x: cBrkX, y: 3.575 }],
      [new THREE.BoxGeometry(1.36, 0.048, 0.068), { x: -0.28, y: 3.02 }],
      [new THREE.CylinderGeometry(0.032, 0.032, 0.76, 8), { x: cJuncX, y: 2.38 }],
      [new THREE.CylinderGeometry(0.024, 0.024, 1.42, 8), { x: cBrkX, y: 2.31 }],
      [new THREE.BoxGeometry(0.022, 0.12, 0.02), { x: 0, y: 0.055, z: 0.014, postRx: -0.58, postX: cBrkX + 0.132, postY: cBrkY, postZ: 0.025 }],
    ])
  );

  const decoyCeilingEnclosureGeo = getPooledGeometry('wiring:decoyCeilingEnclosure', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.4, 0.26, 0.34), { x: cJuncX, y: cJuncY }],
      [new THREE.BoxGeometry(0.24, 0.31, 0.11), { x: cBrkX, y: cBrkY }],
      [new THREE.BoxGeometry(0.36, 0.22, 0.02), { x: cJuncX, y: cJuncY, z: 0.175 }],
    ])
  );

  const decoyCeilingRustGeo = getPooledGeometry('wiring:decoyCeilingRust', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.016, 0.016, 0.56, 6), { x: cJuncX, y: 3.3 }],
      [new THREE.CylinderGeometry(0.016, 0.016, 0.56, 6), { x: cBrkX, y: 3.3 }],
      [new THREE.CylinderGeometry(0.024, 0.028, 0.032, 7), { x: cJuncX, y: 2.01 }],
      [new THREE.BoxGeometry(0.055, 0.12, 0.018), { x: cBrkX + 0.12, y: cBrkY, z: 0.025 }],
      [new THREE.CylinderGeometry(0.016, 0.016, 0.055, 8), { rz: Math.PI * 0.5, x: 0.015, y: 0.11, z: 0.018, postRx: -0.58, postX: cBrkX + 0.132, postY: cBrkY, postZ: 0.025 }],
      ...ceilingCableSpecs.map((cs) => [
        new THREE.CylinderGeometry(0.023, 0.028, 0.045, 7),
        { x: cJuncX + cs.tx * 0.96, y: 1.65 + cs.ty + 0.035, z: cs.tz * 0.96, rx: cs.rx, rz: cs.rz },
      ]),
    ])
  );

  const decoyCeilingPlaqueGeo = getPooledGeometry('wiring:decoyCeilingPlaque', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.11, 0.068, 0.008), { x: cBrkX, y: cBrkY + 0.06, z: 0.06 }],
      [new THREE.BoxGeometry(0.11, 0.068, 0.008), { x: cJuncX, y: cJuncY + 0.02, z: 0.19 }],
    ])
  );

  const decoyCeilingCableGeo = getPooledGeometry('wiring:decoyCeilingCable', () =>
    buildMergedParts(
      ceilingCableSpecs.map((cs) => {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cJuncX + cs.tx * 0.12, 1.65 + 0.36, cs.tz * 0.12),
          new THREE.Vector3(cJuncX + cs.tx * 0.52, 1.65 + 0.21, cs.tz * 0.52),
          new THREE.Vector3(cJuncX + cs.tx * 0.88, 1.65 + cs.ty + 0.09, cs.tz * 0.88),
          new THREE.Vector3(cJuncX + cs.tx * 0.96, 1.65 + cs.ty + 0.035, cs.tz * 0.96),
        ]);
        return [new THREE.TubeGeometry(curve, 10, 0.017, 6, false), {}];
      })
    )
  );

  const decoyCeilingCopperGeo = getPooledGeometry('wiring:decoyCeilingCopper', () =>
    buildMergedParts(
      ceilingCableSpecs.map((cs) => [
        new THREE.CylinderGeometry(0.013, 0.007, 0.095, 6),
        { rx: cs.rx, rz: cs.rz, x: cJuncX + cs.tx, y: 1.65 + cs.ty, z: cs.tz },
      ])
    )
  );

  return {
    wall: {
      darkSteel: decoyWallDarkSteelGeo,
      enclosure: decoyWallEnclosureGeo,
      rust: decoyWallRustGeo,
      plaque: decoyWallPlaqueGeo,
      cable: decoyWallCableGeo,
      copper: decoyWallCopperGeo,
    },
    ceiling: {
      darkSteel: decoyCeilingDarkSteelGeo,
      enclosure: decoyCeilingEnclosureGeo,
      rust: decoyCeilingRustGeo,
      plaque: decoyCeilingPlaqueGeo,
      cable: decoyCeilingCableGeo,
      copper: decoyCeilingCopperGeo,
    },
  };
}

export function buildElectricalWiringDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getElectricalWiringGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });

  const wallDecoys = [];
  const ceilingDecoys = [];
  for (let i = 0; i < decoys.length; i += 1) {
    if (decoys[i].mountType === 'ceiling') ceilingDecoys.push(decoys[i]);
    else wallDecoys.push(decoys[i]);
  }

  const dummy = new THREE.Object3D();
  const meshes = [];

  const addMountBatch = (list, prefix, geoSet) => {
    if (list.length === 0) return;
    const chunks = Array.from({ length: layout.totalChunks }, () => []);
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      const cx = originX + (d.col + 0.5) * CELL_SIZE;
      const cz = originZ + (d.row + 0.5) * CELL_SIZE;
      dummy.position.set(cx, 0, cz);
      dummy.rotation.set(0, d.mountType === 'wall' && Number.isFinite(d.wallYaw) ? d.wallYaw : 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chunks[layout.getChunkIndex(cx, cz)].push(dummy.matrix.clone());
    }
    const parts = [
      ['steel', geoSet.darkSteel, 'env:darkSteel'],
      ['enclosure', geoSet.enclosure, 'env:lockerPaint'],
      ['rust', geoSet.rust, 'env:rustyMetal'],
      ['plaque', geoSet.plaque, 'env:hazardYellow'],
      ['cable', geoSet.cable, 'env:cableBlack'],
      ['copper', geoSet.copper, 'decoy:wiringCopper'],
    ];
    for (let p = 0; p < parts.length; p += 1) {
      const [suffix, geo, matKey] = parts[p];
      pushChunkedInstancedBatch(meshes, layout, `${prefix}-${suffix}`, geo, mats[matKey], matKey, chunks, {
        castShadow: false,
        receiveShadow: false,
        isPerformance,
      });
    }
  };

  addMountBatch(wallDecoys, 'electrical-wiring-decoy-wall', geos.wall);
  addMountBatch(ceilingDecoys, 'electrical-wiring-decoy-ceil', geos.ceiling);

  const group = new THREE.Group();
  group.name = ELECTRICAL_WIRING_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'electricalWiringDecoys', decoyCount: decoys.length, decoys };
  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 8. Steam Pipes (`maze-steam-pipe-decoys`)                                  */
/* -------------------------------------------------------------------------- */

function getSteamPipeGeometries() {
  const pipeMainY = STEAM_PIPE_CONSTANTS.pipeMainY;
  const ceilingSoffitY = STEAM_PIPE_CONSTANTS.ceilingAnchorY;

  const buildMount = (mountType) => {
    const lineZ = mountType === 'ceiling' ? -1.24 : -1.8;
    const keySuffix = mountType === 'ceiling' ? 'Ceiling' : 'Wall';

    const rustyParts = [
      [new THREE.CylinderGeometry(0.056, 0.056, 2.2, 10), { rz: Math.PI * 0.5, x: 0.1, y: ceilingSoffitY - 0.36, z: lineZ }],
      [new THREE.CylinderGeometry(0.058, 0.058, 1.36, 12), { rz: Math.PI * 0.5, x: 0.1, y: pipeMainY, z: lineZ }],
    ];
    const steelParts = [
      [new THREE.CylinderGeometry(0.016, 0.016, 0.11, 8), { rx: Math.PI * 0.5, x: -0.58, y: pipeMainY - 0.1, z: lineZ + 0.06 }],
      [new THREE.BoxGeometry(0.21, 0.018, 0.018), { x: -0.58, y: pipeMainY - 0.1, z: lineZ + 0.115 }],
      [new THREE.BoxGeometry(0.21, 0.018, 0.018), { rz: Math.PI * 0.5, x: -0.58, y: pipeMainY - 0.1, z: lineZ + 0.115 }],
      [new THREE.CylinderGeometry(0.105, 0.105, 0.028, 12), { rz: Math.PI * 0.5, x: 0.14 - 0.022, y: pipeMainY, z: lineZ }],
      [new THREE.CylinderGeometry(0.105, 0.105, 0.028, 12), { rz: Math.PI * 0.5, x: 0.14 + 0.022, y: pipeMainY, z: lineZ }],
    ];
    const brassParts = [
      [new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), { x: -0.58, y: pipeMainY + 0.11, z: lineZ + 0.03 }],
      [new THREE.CylinderGeometry(0.065, 0.065, 0.032, 12), { rx: Math.PI * 0.5, x: -0.58, y: pipeMainY + 0.19, z: lineZ + 0.055 }],
      [new THREE.CylinderGeometry(0.076, 0.076, 0.13, 10), { x: -0.58, y: pipeMainY - 0.1, z: lineZ }],
      [new THREE.CylinderGeometry(0.115, 0.115, 0.024, 12), { rx: Math.PI * 0.5, x: -0.58, y: pipeMainY - 0.1, z: lineZ + 0.115 }],
    ];

    for (const rx of [-0.58, 0.78]) {
      rustyParts.push([new THREE.CylinderGeometry(0.052, 0.052, 3.58, 10), { x: rx, y: ceilingSoffitY * 0.5, z: lineZ }]);
      steelParts.push(
        [new THREE.CylinderGeometry(0.11, 0.12, 0.036, 12), { x: rx, y: 0.018, z: lineZ }],
        [new THREE.CylinderGeometry(0.11, 0.12, 0.036, 12), { x: rx, y: ceilingSoffitY - 0.018, z: lineZ }],
        [new THREE.CylinderGeometry(0.072, 0.072, 0.11, 10), { x: rx, y: pipeMainY, z: lineZ }],
        [new THREE.CylinderGeometry(0.072, 0.072, 0.11, 10), { x: rx, y: ceilingSoffitY - 0.36, z: lineZ }]
      );
    }

    if (mountType === 'wall') {
      const bracketCoords = [
        { x: -0.58, y: 0.72, horiz: false },
        { x: -0.58, y: 2.35, horiz: false },
        { x: 0.78, y: 0.72, horiz: false },
        { x: 0.78, y: 2.35, horiz: false },
        { x: -0.22, y: pipeMainY, horiz: true },
        { x: 0.48, y: pipeMainY, horiz: true },
      ];
      for (let i = 0; i < bracketCoords.length; i += 1) {
        const bc = bracketCoords[i];
        steelParts.push(
          [new THREE.BoxGeometry(0.14, 0.16, 0.024), { x: bc.x, y: bc.y, z: -1.955 }],
          [new THREE.BoxGeometry(0.036, 0.036, 0.16), { x: bc.x, y: bc.y, z: -1.88 }],
          [new THREE.CylinderGeometry(0.068, 0.068, 0.042, 10), { rz: bc.horiz ? Math.PI * 0.5 : 0, x: bc.x, y: bc.y, z: lineZ }]
        );
      }
    } else {
      for (const sx of [-0.58, 0.1, 0.78]) {
        steelParts.push([new THREE.BoxGeometry(0.04, 0.44, 0.04), { x: sx, y: ceilingSoffitY - 0.22, z: lineZ }]);
      }
    }

    for (let b = 0; b < 4; b += 1) {
      const angle = (b / 4) * Math.PI * 2 + Math.PI * 0.25;
      brassParts.push([
        new THREE.BoxGeometry(0.085, 0.018, 0.018),
        { x: 0.14, y: pipeMainY + Math.cos(angle) * 0.082, z: lineZ + Math.sin(angle) * 0.082 },
      ]);
    }

    return {
      rustyGeo: getPooledGeometry(`steam_pipe:${keySuffix}Rusty`, () => buildMergedParts(rustyParts)),
      steelGeo: getPooledGeometry(`steam_pipe:${keySuffix}Steel`, () => buildMergedParts(steelParts)),
      brassGeo: getPooledGeometry(`steam_pipe:${keySuffix}Brass`, () => buildMergedParts(brassParts)),
      gasketGeo: getPooledGeometry(`steam_pipe:${keySuffix}Gasket`, () =>
        buildMergedParts([[new THREE.CylinderGeometry(0.092, 0.092, 0.018, 12), { rz: Math.PI * 0.5, x: 0.14, y: pipeMainY, z: lineZ }]])
      ),
    };
  };

  return {
    wall: buildMount('wall'),
    ceiling: buildMount('ceiling'),
  };
}

export function buildSteamPipeDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getSteamPipeGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });

  const wallDecoys = [];
  const ceilingDecoys = [];
  for (let i = 0; i < decoys.length; i += 1) {
    if (decoys[i].mountType === 'ceiling') ceilingDecoys.push(decoys[i]);
    else wallDecoys.push(decoys[i]);
  }

  const dummy = new THREE.Object3D();
  const meshes = [];

  const addMountBatch = (list, prefix, geoSet) => {
    if (list.length === 0) return;
    const chunks = Array.from({ length: layout.totalChunks }, () => []);
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      const cx = originX + (d.col + 0.5) * CELL_SIZE;
      const cz = originZ + (d.row + 0.5) * CELL_SIZE;
      dummy.position.set(cx, 0, cz);
      dummy.rotation.set(0, Number.isFinite(d.steamYaw) ? d.steamYaw : 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chunks[layout.getChunkIndex(cx, cz)].push(dummy.matrix.clone());
    }
    const parts = [
      ['rust', geoSet.rustyGeo, 'env:rustyMetal'],
      ['steel', geoSet.steelGeo, 'env:darkSteel'],
      ['brass', geoSet.brassGeo, 'env:brassAccent'],
      ['gasket', geoSet.gasketGeo, 'env:cableBlack'],
    ];
    for (let p = 0; p < parts.length; p += 1) {
      const [suffix, geo, matKey] = parts[p];
      pushChunkedInstancedBatch(meshes, layout, `${prefix}-${suffix}`, geo, mats[matKey], matKey, chunks, {
        castShadow: false,
        receiveShadow: false,
        isPerformance,
      });
    }
  };

  addMountBatch(wallDecoys, 'steam-pipe-decoy-wall', geos.wall);
  addMountBatch(ceilingDecoys, 'steam-pipe-decoy-ceil', geos.ceiling);

  const group = new THREE.Group();
  group.name = STEAM_PIPE_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'steamPipeDecoys', decoyCount: decoys.length, decoys };
  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* 9. Falling Pipe Bundles (`maze-falling-pipes-decoys`)                      */
/* -------------------------------------------------------------------------- */

function getFallingPipesGeometries() {
  const pipeRestY = FALLING_PIPES_CONSTANTS.pipeRestY;
  const ceilingAnchorY = FALLING_PIPES_CONSTANTS.ceilingAnchorY;
  const overheadZ = FALLING_PIPES_CONSTANTS.overheadLocalZ;

  const buildMount = (mountType) => {
    const keySuffix = mountType === 'ceiling' ? 'Ceiling' : 'Wall';

    const pipeParts = [
      [new THREE.CylinderGeometry(0.105, 0.105, 3.52, 12), { rz: Math.PI * 0.5, x: 0, y: pipeRestY, z: overheadZ }],
      [new THREE.CylinderGeometry(0.042, 0.054, 0.11, 8), { rx: Math.PI * 0.42, x: 0.42, y: pipeRestY - 0.01, z: overheadZ + 0.095 }],
    ];
    const steelParts = [
      [new THREE.CylinderGeometry(0.122, 0.122, 0.2, 10), { rz: Math.PI * 0.5, x: 0.42, y: pipeRestY, z: overheadZ }],
      [new THREE.CylinderGeometry(0.03, 0.03, 3.44, 8), { rz: Math.PI * 0.5, x: 0, y: pipeRestY - 0.108, z: overheadZ - 0.045 }],
    ];

    for (const rx of [-1.8, 1.8]) {
      steelParts.push(
        [new THREE.CylinderGeometry(0.145, 0.145, 0.036, 12), { x: rx, y: ceilingAnchorY - 0.018, z: overheadZ }],
        [new THREE.CylinderGeometry(0.136, 0.136, 0.032, 12), { x: rx, y: ceilingAnchorY - 0.33, z: overheadZ }]
      );
      pipeParts.push([new THREE.CylinderGeometry(0.105, 0.105, 0.34, 10), { x: rx, y: ceilingAnchorY - 0.17, z: overheadZ }]);
    }

    for (const hx of [-1.05, 1.05]) {
      steelParts.push(
        [new THREE.BoxGeometry(0.14, 0.024, 0.14), { x: hx, y: ceilingAnchorY - 0.012, z: overheadZ }],
        [new THREE.CylinderGeometry(0.015, 0.015, 0.24, 6), { x: hx, y: ceilingAnchorY - 0.13, z: overheadZ }],
        [new THREE.CylinderGeometry(0.122, 0.122, 0.046, 10), { rz: Math.PI * 0.5, x: hx, y: pipeRestY, z: overheadZ }]
      );
      pipeParts.push(
        [new THREE.CylinderGeometry(0.014, 0.014, 0.22, 6), { x: hx, y: pipeRestY + 0.16, z: overheadZ }],
        [new THREE.BoxGeometry(0.048, 0.078, 0.048), { x: hx, y: pipeRestY + 0.115, z: overheadZ }]
      );
    }

    if (mountType === 'wall') {
      for (const wx of [-1, 1]) {
        steelParts.push(
          [new THREE.BoxGeometry(0.036, 0.36, 0.36), { x: wx * 1.965, y: pipeRestY, z: overheadZ }],
          [new THREE.CylinderGeometry(0.126, 0.126, 0.14, 10), { rz: Math.PI * 0.5, x: wx * 1.89, y: pipeRestY, z: overheadZ }]
        );
        pipeParts.push([
          new THREE.BoxGeometry(0.18, 0.042, 0.052),
          { rz: wx * 0.62, x: wx * 1.87, y: pipeRestY - 0.15, z: overheadZ },
        ]);
      }
    }

    for (const ex of [-1.74, 1.74]) {
      const sign = Math.sign(ex);
      steelParts.push(
        [new THREE.CylinderGeometry(0.12, 0.12, 0.16, 10), { rz: Math.PI * 0.5, x: ex, y: pipeRestY, z: overheadZ }],
        [new THREE.CylinderGeometry(0.132, 0.132, 0.028, 12), { x: sign * 1.8, y: pipeRestY + 0.15, z: overheadZ }]
      );
      pipeParts.push([new THREE.CylinderGeometry(0.105, 0.105, 0.17, 10), { x: sign * 1.8, y: pipeRestY + 0.075, z: overheadZ }]);
    }

    for (const ux of [-0.026, 0.026]) {
      steelParts.push([new THREE.CylinderGeometry(0.142, 0.142, 0.032, 12), { rz: Math.PI * 0.5, x: ux, y: pipeRestY, z: overheadZ }]);
    }
    for (const cx of [-0.68, 0.68]) {
      steelParts.push([new THREE.BoxGeometry(0.052, 0.25, 0.18), { x: cx, y: pipeRestY - 0.015, z: overheadZ - 0.015 }]);
    }

    return {
      pipeMetalGeo: getPooledGeometry(`falling_pipes:${keySuffix}Pipe`, () => buildMergedParts(pipeParts)),
      steelGeo: getPooledGeometry(`falling_pipes:${keySuffix}Steel`, () => buildMergedParts(steelParts)),
      valveGeo: getPooledGeometry(`falling_pipes:${keySuffix}Valve`, () =>
        buildMergedParts([[new THREE.CylinderGeometry(0.082, 0.082, 0.022, 12), { rx: Math.PI * 0.42, x: 0.42, y: pipeRestY - 0.02, z: overheadZ + 0.15 }]])
      ),
      gasketGeo: getPooledGeometry(`falling_pipes:${keySuffix}Gasket`, () =>
        buildMergedParts([[new THREE.CylinderGeometry(0.136, 0.136, 0.018, 12), { rz: Math.PI * 0.5, x: 0, y: pipeRestY, z: overheadZ }]])
      ),
    };
  };

  return {
    wall: buildMount('wall'),
    ceiling: buildMount('ceiling'),
  };
}

export function buildFallingPipesDecoys(
  maze,
  decoys,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze?.grid || !Array.isArray(decoys) || decoys.length === 0) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const mats = getDecoyMaterialBundle(presetId);
  const geos = getFallingPipesGeometries();
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });

  const wallDecoys = [];
  const ceilingDecoys = [];
  for (let i = 0; i < decoys.length; i += 1) {
    if (decoys[i].mountType === 'ceiling') ceilingDecoys.push(decoys[i]);
    else wallDecoys.push(decoys[i]);
  }

  const dummy = new THREE.Object3D();
  const meshes = [];

  const addMountBatch = (list, prefix, geoSet) => {
    if (list.length === 0) return;
    const chunks = Array.from({ length: layout.totalChunks }, () => []);
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      const cx = originX + (d.col + 0.5) * CELL_SIZE;
      const cz = originZ + (d.row + 0.5) * CELL_SIZE;
      dummy.position.set(cx, 0, cz);
      dummy.rotation.set(0, Number.isFinite(d.pipeYaw) ? d.pipeYaw : 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chunks[layout.getChunkIndex(cx, cz)].push(dummy.matrix.clone());
    }
    const parts = [
      ['pipe', geoSet.pipeMetalGeo, 'env:rustyMetal'],
      ['steel', geoSet.steelGeo, 'env:darkSteel'],
      ['valve', geoSet.valveGeo, 'env:hazardYellow'],
      ['gasket', geoSet.gasketGeo, 'env:cableBlack'],
    ];
    for (let p = 0; p < parts.length; p += 1) {
      const [suffix, geo, matKey] = parts[p];
      pushChunkedInstancedBatch(meshes, layout, `${prefix}-${suffix}`, geo, mats[matKey], matKey, chunks, {
        castShadow: false,
        receiveShadow: true,
        isPerformance,
      });
    }
  };

  addMountBatch(wallDecoys, 'falling-pipes-decoy-wall', geos.wall);
  addMountBatch(ceilingDecoys, 'falling-pipes-decoy-ceil', geos.ceiling);

  const group = new THREE.Group();
  group.name = FALLING_PIPES_CONSTANTS.decoyLayerName;
  group.userData = { decoyLayer: 'fallingPipesDecoys', decoyCount: decoys.length, decoys };
  for (let i = 0; i < meshes.length; i += 1) group.add(meshes[i]);
  return group;
}

/* -------------------------------------------------------------------------- */
/* Unified Scene Builder, Quality Sync, Frame Update & Safe Disposal          */
/* -------------------------------------------------------------------------- */

/**
 * Builds all nine non-lethal environmental hazard decoy fixture layers under a
 * single root `THREE.Group` (`maze-hazard-decoys`).
 */
export function buildHazardDecoys(
  maze,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, chunkLayout = null } = {}
) {
  if (!maze || !Array.isArray(maze.grid) || maze.grid.length === 0) {
    return null;
  }

  if (
    maze.sandboxConfig &&
    !isSandboxItemEnabled(
      maze.sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS
    )
  ) {
    return null;
  }

  const presetId = normalizeQualityPreset(qualityPreset);
  const rawDecoys =
    maze.hazardDecoys && typeof maze.hazardDecoys === 'object'
      ? maze.hazardDecoys.byLayer || maze.hazardDecoys
      : placeAllHazardDecoysWithReport(maze).decoys;
  const resolvedDecoys = rawDecoys;

  const layout = chunkLayout || createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const buildOpts = { qualityPreset: presetId, chunkLayout: layout };

  const root = new THREE.Group();
  root.name = 'maze-hazard-decoys';

  const layerBuilders = [
    ['floorGrateDecoys', buildFloorGrateDecoys],
    ['wallCollapseDecoys', buildWallCollapseDecoys],
    ['waterTankDecoys', buildWaterTankDecoys],
    ['suspendedMachineryDecoys', buildSuspendedMachineryDecoys],
    ['ventilationDuctDecoys', buildVentilationDuctDecoys],
    ['ceilingCollapseDecoys', buildCeilingCollapseDecoys],
    ['electricalWiringDecoys', buildElectricalWiringDecoys],
    ['steamPipeDecoys', buildSteamPipeDecoys],
    ['fallingPipesDecoys', buildFallingPipesDecoys],
  ];

  const layerGroups = {};
  const countsByLayer = {};
  let totalDecoys = 0;

  for (let i = 0; i < layerBuilders.length; i += 1) {
    const [key, builder] = layerBuilders[i];
    const items = Array.isArray(resolvedDecoys[key]) ? resolvedDecoys[key] : [];
    countsByLayer[key] = items.length;
    totalDecoys += items.length;
    if (items.length === 0) continue;
    const subGroup = builder(maze, items, buildOpts);
    if (subGroup) {
      layerGroups[key] = subGroup;
      root.add(subGroup);
    }
  }

  root.userData = {
    qualityPreset: presetId,
    totalDecoys,
    layerKeys: DECOY_LAYER_KEYS,
    countsByLayer,
    layerGroups,
    waterTankGroup: layerGroups.waterTankDecoys || null,
  };

  return root;
}

/**
 * Live-switches all nine decoy layers between `performance`, `balanced`, and
 * `high` quality presets without rebuilding any geometry.
 */
export function syncHazardDecoysQuality(
  decoysGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!decoysGroup || typeof decoysGroup.traverse !== 'function') return false;
  const presetId = normalizeQualityPreset(qualityPreset);
  const isPerformance = presetId === 'performance';
  const bundle = getDecoyMaterialBundle(presetId);

  let updated = false;
  decoysGroup.traverse((node) => {
    const matKey = node?.userData?.decoyMatKey;
    if (!matKey || !node.material) return;
    const nextMat = bundle[matKey];
    if (nextMat && node.material !== nextMat) {
      node.material = nextMat;
      updated = true;
    }
    const wantReceive = !isPerformance && Boolean(node.userData.receiveShadowOnHigh);
    if (node.receiveShadow !== wantReceive) {
      node.receiveShadow = wantReceive;
      updated = true;
    }
  });

  if (decoysGroup.userData) {
    decoysGroup.userData.qualityPreset = presetId;
  }
  return updated;
}

/**
 * Steps per-frame animation for the decoy system (strictly limited to subtle
 * visual condensation drips beneath water tank decoys).
 */
export function stepHazardDecoys(decoysGroup, elapsedSec = 0, options = {}) {
  const waterTankGroup = decoysGroup?.userData?.waterTankGroup;
  if (!waterTankGroup) return false;
  return stepWaterTankDecoys(waterTankGroup, elapsedSec, options);
}

/**
 * Safely disposes per-scene `InstancedMesh` instance buffers inside
 * `decoysGroup` while preserving all shared geometries, materials, and
 * procedural textures still referenced by shared pools or other subsystems.
 */
export function disposeHazardDecoys(decoysGroup) {
  if (!decoysGroup) return;
  if (typeof decoysGroup.traverse === 'function') {
    decoysGroup.traverse((node) => {
      if (node && node.isInstancedMesh && typeof node.dispose === 'function') {
        try {
          node.dispose();
        } catch {
          // Ignore teardown errors on already-lost GL contexts.
        }
      }
    });
  }
  if (decoysGroup.parent && typeof decoysGroup.parent.remove === 'function') {
    decoysGroup.parent.remove(decoysGroup);
  }
  if (decoysGroup.userData) {
    decoysGroup.userData.waterTankGroup = null;
    decoysGroup.userData.layerGroups = null;
  }
  decoysGroup.clear?.();
}
