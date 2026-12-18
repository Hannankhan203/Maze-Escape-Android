import * as THREE from 'three';
import { CEILING_VENT_PALETTE, getGalvanizedMetalTextureSet } from '../buildCeilingVents';
import { MAZE_CEILING_PALETTE } from '../buildMazeCeiling';
import {
  getEnvironmentalPropMaterials,
  getEnvironmentalPropTextureSet,
} from '../buildEnvironmentalProps';
import { getMazeSurfaceTextureSet } from '../mazeSurfaceTextures';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from '../renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  markSharedResource,
  registerSharedPoolClearer,
} from '../sharedResources';

/**
 * Shared procedural geometry pool and preset-tiered material bundle cache for
 * THE ABYSS Android Active Hazards (P03).
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`
 *
 * Android adaptation:
 * - Zero `CanvasTexture` and zero `onBeforeCompile` GLSL patches.
 * - Reuses shared procedural `Uint8Array` DataTextures from
 *   `environmentalPropTextures.js`, `mazeSurfaceTextures.js`, and
 *   `buildCeilingVents.js`.
 * - Tiered material rendering (`performance` => `MeshLambertMaterial` without
 *   bump/roughness maps; `balanced` => `MeshStandardMaterial` + roughness;
 *   `high` => `MeshStandardMaterial` + roughness + bump) with LRU preset pruning
 *   and `registerSharedPoolClearer` lifecycle cleanup.
 */

export const HAZARD_PALETTE = Object.freeze({
  ceilingConcrete: MAZE_CEILING_PALETTE?.deck ?? 0x384351,
  ceilingSpall: 0x3b485a,
  ceilingCavity: 0x101722,
  ceilingCrack: 0x0b1018,
  ceilingRebar: 0x623b28,
  ceilingDust: 0xaab4bf,
  woodRotten: 0x5c3e26,
  woodDarkRot: 0x3b2618,
  woodSplinter: 0x6d4b30,
  rustPipe: 0x6a3c26,
  darkPipe: 0x343e48,
  steamPipe: 0x4b5663,
  steamInsul: 0x736c5b,
  steamValve: 0x8f2924,
  steamBrass: 0xa88444,
  steamColor: 0xe6edf4,
  copperWire: 0xc8743a,
  sparkYellow: 0xffe488,
  arcWhiteBlue: 0xdff6ff,
  grateIron: 0x2e3742,
  grateRust: 0x5c3322,
  gratePit: 0x05080e,
  grateSubPipe: 0x182230,
  wallConcrete: 0x3b485a,
  wallCavity: 0x101722,
  wallCrack: 0x0b1018,
  wallRebar: 0x5c3422,
  wallDust: 0xa8b2be,
  wallRubble: 0x2e3f59,
  waterTankSteel: 0x3f5463,
  waterTankRim: 0x26323c,
  waterRust: 0x5b3320,
  waterLeak: 0x67b7d8,
  waterSurge: 0x4c96b8,
  machineryHousing: 0x3b4856,
  machineryAccent: 0x886426,
  machineryChain: 0x4d5764,
  ductGalvanized: CEILING_VENT_PALETTE?.ductSteel ?? 0x6b7785,
  ductHardware: CEILING_VENT_PALETTE?.hardwareIron ?? 0x3c4550,
  ductCavity: CEILING_VENT_PALETTE?.cavityVoid ?? 0x0c1118,
  ductRust: 0x573422,
  shadowStain: 0x0a0d12,
});

const hazardGeoPool = new Map();
const hazardMatBundles = new Map();
const hazardPresetLastUsed = new Map();
let hazardLruSeq = 0;

function touchHazardPresetLru(presetId) {
  hazardLruSeq += 1;
  hazardPresetLastUsed.set(presetId, hazardLruSeq);
}

/**
 * Retrieves or builds a pooled shared `THREE.BufferGeometry`.
 * All returned geometries are marked `isSharedResource: true` and have bounds
 * precomputed.
 */
export function getPooledHazardGeometry(key, factory) {
  let geo = hazardGeoPool.get(key);
  if (!geo) {
    geo = factory();
    if (!geo) return null;
    if (!geo.boundingBox) {
      geo.computeBoundingBox();
    }
    if (!geo.boundingSphere) {
      geo.computeBoundingSphere();
    }
    markSharedResource(geo);
    hazardGeoPool.set(key, geo);
  }
  return geo;
}

function createHazardSharedMaterial(standardParams, { useLambert = false } = {}) {
  const mat = createTieredMaterial(standardParams, { useLambert });
  return markSharedResource(mat);
}

/**
 * Creates a non-shared instance-owned material (for dynamic per-instance opacity/
 * emissive state changes in P04+) that tracks its `materialKey` for live quality
 * preset synchronization and disposes cleanly in `disposeHazardMesh`.
 */
export function createHazardInstanceMaterial(
  standardParams,
  { qualityPreset = DEFAULT_RENDER_QUALITY_PRESET, materialKey = null } = {}
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const useLambert = presetId === 'performance';
  const mat = createTieredMaterial(standardParams, { useLambert });
  mat.userData = {
    ...(mat.userData || {}),
    isHazardInstanceMaterial: true,
    materialKey: materialKey || null,
    qualityPreset: presetId,
  };
  if (mat.userData?.tierPeer?.userData) {
    mat.userData.tierPeer.userData.isHazardInstanceMaterial = true;
    mat.userData.tierPeer.userData.materialKey = materialKey || null;
    mat.userData.tierPeer.userData.qualityPreset = presetId;
  }
  return mat;
}

/**
 * Returns the cached pooled material bundle for `qualityPreset`.
 * Reuses existing `getEnvironmentalPropMaterials`, `getMazeSurfaceTextureSet`,
 * `getEnvironmentalPropTextureSet`, and `getGalvanizedMetalTextureSet` pools.
 */
export function getHazardMaterialBundle(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const existing = hazardMatBundles.get(presetId);
  if (existing) {
    touchHazardPresetLru(presetId);
    return existing;
  }

  const useLambert = presetId === 'performance';
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);

  const envMats = getEnvironmentalPropMaterials({ qualityPreset: presetId });
  const propTextures = getEnvironmentalPropTextureSet(presetId);
  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: presetId });
  const wallTex = surfaceSet?.wall || null;
  const ceilingTex = surfaceSet?.ceiling || wallTex;
  const galvTex = getGalvanizedMetalTextureSet(presetId);
  const rustTex = propTextures?.rustMetal || null;
  const steelTex = propTextures?.steelGrime || null;
  const paintTex = propTextures?.agedPaint || null;
  const woodTex = propTextures?.weatheredWood || null;

  const ownMats = [];
  const makeOwn = (key, params) => {
    const mat = createHazardSharedMaterial(params, { useLambert });
    mat.userData = {
      ...(mat.userData || {}),
      hazardSharedKey: key,
      qualityPreset: presetId,
    };
    if (mat.userData?.tierPeer?.userData) {
      mat.userData.tierPeer.userData.hazardSharedKey = key;
      mat.userData.tierPeer.userData.qualityPreset = presetId;
    }
    ownMats.push(mat);
    return mat;
  };

  const woodRotten = makeOwn('woodRotten', {
    color: HAZARD_PALETTE.woodRotten,
    map: woodTex?.map || null,
    roughnessMap: useRoughness ? woodTex?.roughnessMap || null : null,
    bumpMap: useBump ? woodTex?.bumpMap || null : null,
    bumpScale: 0.024,
    roughness: 0.92,
    metalness: 0.04,
    vertexColors: true,
  });

  const bundle = {
    presetId,
    useLambert,
    useRoughness,
    useBump,
    ownMats,

    // Reused P01 environmental prop materials (owned by environmentalPropTextures pool)
    'env:darkSteel': envMats.darkSteel,
    'env:rustyMetal': envMats.rustyMetal,
    'env:lockerBlue': envMats.lockerPaint || envMats.panelPaint || envMats.darkSteel,
    'env:warningYellow': envMats.hazardYellow || envMats.brassAccent || envMats.rustyMetal,
    'env:cableBlack': envMats.cableBlack,
    'env:weatheredWood': woodRotten,
    'env:weatheredTimber': envMats.deskWood || envMats.crateWood || envMats.chairWood,
    'env:paperWhite': envMats.paperStained,
    'env:debrisConcrete': envMats.debrisMasonry,
    'env:panelPaint': envMats.panelPaint || envMats.darkSteel,
    'env:panelInterior': envMats.panelInterior || envMats.darkSteel,
    'env:brassAccent': envMats.brassAccent || envMats.hazardYellow || envMats.rustyMetal,

    // Shadow / decal matte dark
    shadowStain: makeOwn('shadowStain', {
      color: HAZARD_PALETTE.shadowStain,
      roughness: 0.98,
      metalness: 0.0,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),

    // Highlight / active tint helpers
    highlightFurniture: makeOwn('highlightFurniture', {
      color: 0x8f7448,
      roughness: 0.72,
      metalness: 0.25,
      emissive: 0x4d3a1a,
      emissiveIntensity: 0.45,
    }),
    highlightPipes: makeOwn('highlightPipes', {
      color: 0x7b5638,
      roughness: 0.65,
      metalness: 0.48,
      emissive: 0x4d3a1a,
      emissiveIntensity: 0.45,
    }),

    // Ceiling collapse materials
    ceilingSoffit: makeOwn('ceilingSoffit', {
      color: HAZARD_PALETTE.ceilingConcrete,
      map: ceilingTex?.map || null,
      roughnessMap: useRoughness ? ceilingTex?.roughnessMap || null : null,
      bumpMap: useBump ? ceilingTex?.bumpMap || null : null,
      bumpScale: 0.056,
      roughness: 0.96,
      metalness: 0.015,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    ceilingSpall: makeOwn('ceilingSpall', {
      color: HAZARD_PALETTE.ceilingSpall,
      map: ceilingTex?.map || null,
      roughnessMap: useRoughness ? ceilingTex?.roughnessMap || null : null,
      bumpMap: useBump ? ceilingTex?.bumpMap || null : null,
      bumpScale: 0.062,
      roughness: 0.96,
      metalness: 0.015,
    }),
    ceilingCavity: makeOwn('ceilingCavity', {
      color: HAZARD_PALETTE.ceilingCavity,
      map: ceilingTex?.map || null,
      roughnessMap: useRoughness ? ceilingTex?.roughnessMap || null : null,
      bumpMap: useBump ? ceilingTex?.bumpMap || null : null,
      bumpScale: 0.07,
      roughness: 0.97,
      metalness: 0.01,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    ceilingCrack: makeOwn('ceilingCrack', {
      color: HAZARD_PALETTE.ceilingCrack,
      roughness: 0.98,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    ceilingRebar: makeOwn('ceilingRebar', {
      color: HAZARD_PALETTE.ceilingRebar,
      map: rustTex?.map || null,
      roughnessMap: useRoughness ? rustTex?.roughnessMap || null : null,
      bumpMap: useBump ? rustTex?.bumpMap || null : null,
      bumpScale: 0.02,
      roughness: 0.86,
      metalness: 0.42,
    }),

    // Rotten furniture materials
    woodRotten,
    furnitureCrate: makeOwn('furnitureCrate', {
      color: HAZARD_PALETTE.woodSplinter,
      map: woodTex?.map || null,
      roughnessMap: useRoughness ? woodTex?.roughnessMap || null : null,
      bumpMap: useBump ? woodTex?.bumpMap || null : null,
      bumpScale: 0.018,
      roughness: 0.9,
      metalness: 0.04,
    }),

    // Falling pipes materials
    pipeDark: makeOwn('pipeDark', {
      color: HAZARD_PALETTE.darkPipe,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.016,
      roughness: 0.62,
      metalness: 0.68,
    }),
    pipeRust: makeOwn('pipeRust', {
      color: HAZARD_PALETTE.rustPipe,
      map: rustTex?.map || null,
      roughnessMap: useRoughness ? rustTex?.roughnessMap || null : null,
      bumpMap: useBump ? rustTex?.bumpMap || null : null,
      bumpScale: 0.022,
      roughness: 0.78,
      metalness: 0.48,
    }),

    // Steam pipe materials
    steamPipe: makeOwn('steamPipe', {
      color: HAZARD_PALETTE.steamPipe,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.016,
      roughness: 0.56,
      metalness: 0.66,
    }),
    steamInsul: makeOwn('steamInsul', {
      color: HAZARD_PALETTE.steamInsul,
      map: paintTex?.map || null,
      roughnessMap: useRoughness ? paintTex?.roughnessMap || null : null,
      bumpMap: useBump ? paintTex?.bumpMap || null : null,
      bumpScale: 0.02,
      roughness: 0.88,
      metalness: 0.08,
    }),
    steamValveRed: makeOwn('steamValveRed', {
      color: HAZARD_PALETTE.steamValve,
      map: paintTex?.map || null,
      roughnessMap: useRoughness ? paintTex?.roughnessMap || null : null,
      bumpMap: useBump ? paintTex?.bumpMap || null : null,
      bumpScale: 0.014,
      roughness: 0.58,
      metalness: 0.38,
    }),
    steamBrass: makeOwn('steamBrass', {
      color: HAZARD_PALETTE.steamBrass,
      roughness: 0.44,
      metalness: 0.76,
    }),
    steamGaugeFace: makeOwn('steamGaugeFace', {
      color: 0xd9d4c6,
      roughness: 0.75,
      metalness: 0.05,
    }),

    // Exposed electrical wiring materials
    copperWire: makeOwn('copperWire', {
      color: HAZARD_PALETTE.copperWire,
      roughness: 0.34,
      metalness: 0.86,
    }),

    // Collapsing floor grate materials
    grateIron: makeOwn('grateIron', {
      color: HAZARD_PALETTE.grateIron,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.022,
      roughness: 0.72,
      metalness: 0.62,
    }),
    grateRust: makeOwn('grateRust', {
      color: HAZARD_PALETTE.grateRust,
      map: rustTex?.map || null,
      roughnessMap: useRoughness ? rustTex?.roughnessMap || null : null,
      bumpMap: useBump ? rustTex?.bumpMap || null : null,
      bumpScale: 0.026,
      roughness: 0.84,
      metalness: 0.42,
    }),
    grateBolt: makeOwn('grateBolt', {
      color: 0x4b5563,
      roughness: 0.54,
      metalness: 0.72,
    }),
    grateShaftWall: makeOwn('grateShaftWall', {
      color: HAZARD_PALETTE.wallConcrete,
      map: wallTex?.map || null,
      roughnessMap: useRoughness ? wallTex?.roughnessMap || null : null,
      bumpMap: useBump ? wallTex?.bumpMap || null : null,
      bumpScale: 0.045,
      roughness: 0.96,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    gratePitSump: makeOwn('gratePitSump', {
      color: HAZARD_PALETTE.gratePit,
      roughness: 0.98,
      metalness: 0.02,
    }),
    grateSubPipe: makeOwn('grateSubPipe', {
      color: HAZARD_PALETTE.grateSubPipe,
      roughness: 0.86,
      metalness: 0.4,
    }),

    // Wall collapse materials
    wallConcrete: makeOwn('wallConcrete', {
      color: HAZARD_PALETTE.wallConcrete,
      map: wallTex?.map || null,
      roughnessMap: useRoughness ? wallTex?.roughnessMap || null : null,
      bumpMap: useBump ? wallTex?.bumpMap || null : null,
      bumpScale: 0.048,
      roughness: 0.96,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    wallRubble: makeOwn('wallRubble', {
      color: HAZARD_PALETTE.wallRubble,
      map: wallTex?.map || null,
      roughnessMap: useRoughness ? wallTex?.roughnessMap || null : null,
      bumpMap: useBump ? wallTex?.bumpMap || null : null,
      bumpScale: 0.056,
      roughness: 0.96,
      metalness: 0.02,
    }),
    wallCavity: makeOwn('wallCavity', {
      color: HAZARD_PALETTE.wallCavity,
      map: wallTex?.map || null,
      roughnessMap: useRoughness ? wallTex?.roughnessMap || null : null,
      bumpMap: useBump ? wallTex?.bumpMap || null : null,
      bumpScale: 0.06,
      roughness: 0.97,
      metalness: 0.01,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    wallCrack: makeOwn('wallCrack', {
      color: HAZARD_PALETTE.wallCrack,
      roughness: 0.98,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    wallRebar: makeOwn('wallRebar', {
      color: HAZARD_PALETTE.wallRebar,
      map: rustTex?.map || null,
      roughnessMap: useRoughness ? rustTex?.roughnessMap || null : null,
      bumpMap: useBump ? rustTex?.bumpMap || null : null,
      bumpScale: 0.018,
      roughness: 0.86,
      metalness: 0.42,
    }),

    // Water tank materials
    waterTankSteel: makeOwn('waterTankSteel', {
      color: HAZARD_PALETTE.waterTankSteel,
      map: paintTex?.map || null,
      roughnessMap: useRoughness ? paintTex?.roughnessMap || null : null,
      bumpMap: useBump ? paintTex?.bumpMap || null : null,
      bumpScale: 0.024,
      roughness: 0.68,
      metalness: 0.56,
    }),
    waterTankRim: makeOwn('waterTankRim', {
      color: HAZARD_PALETTE.waterTankRim,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.018,
      roughness: 0.58,
      metalness: 0.68,
    }),
    waterRust: makeOwn('waterRust', {
      color: HAZARD_PALETTE.waterRust,
      map: rustTex?.map || null,
      roughnessMap: useRoughness ? rustTex?.roughnessMap || null : null,
      bumpMap: useBump ? rustTex?.bumpMap || null : null,
      bumpScale: 0.024,
      roughness: 0.84,
      metalness: 0.42,
    }),
    waterBand: makeOwn('waterBand', {
      color: 0x3b7694,
      roughness: 0.35,
      metalness: 0.12,
    }),
    waterPuddle: makeOwn('waterPuddle', {
      color: HAZARD_PALETTE.waterSurge,
      roughness: 0.18,
      metalness: 0.18,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),

    // Suspended machinery materials
    machineryHousing: makeOwn('machineryHousing', {
      color: HAZARD_PALETTE.machineryHousing,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.022,
      roughness: 0.62,
      metalness: 0.6,
    }),
    machineryAccent: makeOwn('machineryAccent', {
      color: HAZARD_PALETTE.machineryAccent,
      map: paintTex?.map || null,
      roughnessMap: useRoughness ? paintTex?.roughnessMap || null : null,
      bumpMap: useBump ? paintTex?.bumpMap || null : null,
      bumpScale: 0.014,
      roughness: 0.68,
      metalness: 0.28,
    }),
    machineryChain: makeOwn('machineryChain', {
      color: HAZARD_PALETTE.machineryChain,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.016,
      roughness: 0.56,
      metalness: 0.72,
    }),

    // Ventilation duct materials
    ductGalvanized: makeOwn('ductGalvanized', {
      color: HAZARD_PALETTE.ductGalvanized,
      map: galvTex?.map || null,
      roughnessMap: useRoughness ? galvTex?.roughnessMap || null : null,
      bumpMap: useBump ? galvTex?.bumpMap || null : null,
      bumpScale: 0.02,
      roughness: 0.52,
      metalness: 0.72,
    }),
    ductHardware: makeOwn('ductHardware', {
      color: HAZARD_PALETTE.ductHardware,
      map: steelTex?.map || null,
      roughnessMap: useRoughness ? steelTex?.roughnessMap || null : null,
      bumpMap: useBump ? steelTex?.bumpMap || null : null,
      bumpScale: 0.016,
      roughness: 0.64,
      metalness: 0.62,
    }),
    ductCavity: makeOwn('ductCavity', {
      color: HAZARD_PALETTE.ductCavity,
      roughness: 0.96,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    ductRust: makeOwn('ductRust', {
      color: HAZARD_PALETTE.ductRust,
      map: rustTex?.map || null,
      roughnessMap: useRoughness ? rustTex?.roughnessMap || null : null,
      bumpMap: useBump ? rustTex?.bumpMap || null : null,
      bumpScale: 0.022,
      roughness: 0.84,
      metalness: 0.42,
    }),
  };

  hazardMatBundles.set(presetId, bundle);
  touchHazardPresetLru(presetId);
  return bundle;
}

/**
 * Resolves a pooled material by key from a bundle, falling back to `env:darkSteel`.
 */
export function resolveBundleMaterial(bundle, key) {
  if (!bundle || !key) return null;
  if (bundle[key]) return bundle[key];
  return bundle['env:darkSteel'] || null;
}

/**
 * Synchronizes a hazard root (or container group) to `qualityPreset`, swapping
 * shared pooled materials (`userData.sharedMaterialKey`) and instance-owned
 * tiered materials (`userData.materialKey`) without rebuilding geometry.
 */
export function syncHazardsQuality(
  hazardsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  options = {}
) {
  if (!hazardsGroup) return false;
  const presetId = normalizeQualityPreset(qualityPreset);
  const bundle = getHazardMaterialBundle(presetId);
  const useLambert = presetId === 'performance';
  const particlesEnabled = options?.particlesEnabled;
  const reducedMotion = options?.reducedMotion;

  hazardsGroup.traverse((node) => {
    if (!node) return;
    if (node.userData?.hazardParticleBuffer) {
      if (typeof particlesEnabled === 'boolean') {
        node.userData.particlesEnabled = particlesEnabled;
      }
      if (typeof reducedMotion === 'boolean') {
        node.userData.reducedMotion = reducedMotion;
      }
      if (node.userData.particlesEnabled === false || node.userData.reducedMotion === true) {
        node.visible = false;
      }
    }

    if (!node.isMesh || !node.material) return;

    const sharedKey =
      node.userData?.sharedMaterialKey ||
      node.material?.userData?.hazardSharedKey ||
      null;
    if (sharedKey && bundle[sharedKey]) {
      node.material = bundle[sharedKey];
      return;
    }

    if (node.material?.userData?.isHazardInstanceMaterial) {
      const nextTierMat = getMaterialForQualityTier(node.material, useLambert);
      if (nextTierMat && nextTierMat !== node.material) {
        node.material = nextTierMat;
      }
    }
  });

  if (hazardsGroup.userData && typeof hazardsGroup.userData === 'object') {
    hazardsGroup.userData.qualityPreset = presetId;
    if (typeof particlesEnabled === 'boolean') {
      hazardsGroup.userData.particlesEnabled = particlesEnabled;
    }
    if (typeof reducedMotion === 'boolean') {
      hazardsGroup.userData.reducedMotion = reducedMotion;
    }
  }

  return true;
}

/**
 * Evicts unused quality preset material bundles beyond `maxPresets` using LRU order.
 */
export function pruneUnusedHazardPools(
  activePreset = DEFAULT_RENDER_QUALITY_PRESET,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS, force = false } = {}
) {
  const activeId = normalizeQualityPreset(activePreset);
  touchHazardPresetLru(activeId);

  if (!force && getActiveSharedPoolOwnerCount() > 1) {
    return 0;
  }

  const limit = Math.max(1, Math.floor(maxPresets));
  if (hazardMatBundles.size <= limit) return 0;

  const candidates = [];
  for (const presetId of hazardMatBundles.keys()) {
    if (presetId === activeId) continue;
    candidates.push({
      presetId,
      lastUsed: hazardPresetLastUsed.get(presetId) ?? 0,
    });
  }
  candidates.sort((a, b) => a.lastUsed - b.lastUsed);

  let evicted = 0;
  while (hazardMatBundles.size > limit && candidates.length > 0) {
    const { presetId } = candidates.shift();
    const bundle = hazardMatBundles.get(presetId);
    if (bundle) {
      for (let i = 0; i < bundle.ownMats.length; i += 1) {
        disposeMaterialWithTierPeer(bundle.ownMats[i]);
      }
      hazardMatBundles.delete(presetId);
    }
    hazardPresetLastUsed.delete(presetId);
    evicted += 1;
  }
  return evicted;
}

/**
 * Disposes all pooled hazard geometries and material bundles. Registered with
 * `registerSharedPoolClearer` so `disposeAllSharedPools()` cleans everything on
 * final scene owner teardown.
 */
export function disposeHazardPools() {
  for (const geo of hazardGeoPool.values()) {
    try {
      geo.dispose?.();
    } catch {
      // Ignore already disposed pooled geometry.
    }
  }
  hazardGeoPool.clear();

  for (const bundle of hazardMatBundles.values()) {
    if (!bundle?.ownMats) continue;
    for (let i = 0; i < bundle.ownMats.length; i += 1) {
      disposeMaterialWithTierPeer(bundle.ownMats[i]);
    }
  }
  hazardMatBundles.clear();
  hazardPresetLastUsed.clear();
}

export function getHazardPoolStats() {
  return {
    geometries: hazardGeoPool.size,
    materialBundles: hazardMatBundles.size,
    cachedPresets: Array.from(hazardMatBundles.keys()),
  };
}

registerSharedPoolClearer(disposeHazardPools);
