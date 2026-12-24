import * as THREE from 'three';
import { CELL_SIZE } from '../world/worldCoords';
import { resolveFloorHatchCutouts } from '../generation/hidingSpotPlacement';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDERER_DEFAULTS,
  resolveRenderConfig,
  shouldUseSecondaryFillLight,
} from './renderConfig';
import { subtractCutoutRectsFromBoxes } from './buildElevatorScenery';
import { buildMergedBoxesWithCulling } from './geometryOptimization';
import {
  getMazeSurfaceTextureSet,
  resolveTextureQualityPreset,
  syncMaterialSurfaceBundle,
} from './mazeSurfaceTextures';
import {
  buildUndergroundBackdrop,
  buildUndergroundBackdropAsync,
  disposeUndergroundBackdrop,
  syncUndergroundBackdropQuality,
  updateUndergroundBackdrop,
} from './undergroundBackdrop';
import {
  createTieredMaterial,
  isSharedResource,
  nowMs,
  yieldToEventLoop,
} from './sharedResources';

/**
 * Subterranean environment, vault plinth, atmospheric dust, fog, and global
 * industrial lighting controller for THE ABYSS Android.
 *
 * Strict mobile safeguards:
 * - Zero shadow maps, zero PMREM/RoomEnvironment, zero post-processing.
 * - Zero PointLights or SpotLights in the global environment rig (localized
 *   ceiling lights are strictly budget-managed in buildCeilingLights.js).
 * - Preserves canonical fog (0x0b111b, density 0.0072) and readable corridors
 *   across all presets, including Performance (0 dynamic PointLights).
 * - Uses preallocated Points buffer with `setDrawRange` so preset toggles
 *   never reallocate GPU buffers or rebuild geometry.
 */

export const ENVIRONMENT_DEFAULTS = Object.freeze({
  backgroundHex: 0x0b111b,
  fogHex: 0x0b111b,
  fogDensity: 0.0072,
  plinthColorHex: 0x162031,
  plinthThickness: 0.42,
  plinthTopY: -0.26, // Strictly beneath maze floor slab (y = -0.25) -> zero Z-fighting
  maxVaultDustPoints: 90,
});

// Subtle lighting balance profiles:
// On Performance (0 dynamic PointLights), slightly warmer/brighter global fill
// keeps corridors readable without washing out fog depth.
const GLOBAL_LIGHTING_PROFILES = Object.freeze({
  standard: Object.freeze({
    performance: Object.freeze({
      ambientIntensity: 0.66,
      hemiIntensity: 0.94,
      keyIntensity: 0.96,
      fillIntensity: 0.52,
    }),
    balanced: Object.freeze({
      ambientIntensity: 0.52,
      hemiIntensity: 0.82,
      keyIntensity: 0.9,
      fillIntensity: 0.46,
    }),
    high: Object.freeze({
      ambientIntensity: 0.48,
      hemiIntensity: 0.78,
      keyIntensity: 0.88,
      fillIntensity: 0.44,
    }),
  }),
  highContrast: Object.freeze({
    performance: Object.freeze({
      ambientIntensity: 0.88,
      hemiIntensity: 1.22,
      keyIntensity: 1.2,
      fillIntensity: 0.68,
    }),
    balanced: Object.freeze({
      ambientIntensity: 0.74,
      hemiIntensity: 1.1,
      keyIntensity: 1.14,
      fillIntensity: 0.62,
    }),
    high: Object.freeze({
      ambientIntensity: 0.7,
      hemiIntensity: 1.06,
      keyIntensity: 1.12,
      fillIntensity: 0.6,
    }),
  }),
});

function hashFloat(i, seed = 313) {
  let h = (i * 374761393 + seed * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function buildVaultDustPoints(mazeWidth, mazeDepth, maxPoints) {
  const count = Math.max(1, maxPoints);
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  const halfW = mazeWidth * 0.5 + 3.0;
  const halfD = mazeDepth * 0.5 + 3.0;

  for (let i = 0; i < count; i += 1) {
    const x = (hashFloat(i, 41) * 2 - 1) * halfW;
    const y = 0.55 + hashFloat(i, 73) * 2.55;
    const z = (hashFloat(i, 109) * 2 - 1) * halfD;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    phases[i] = hashFloat(i, 151) * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setDrawRange(0, 0);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new THREE.PointsMaterial({
    color: 0x8ea9c9,
    size: 0.065,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    fog: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'environment-vault-dust';
  points.frustumCulled = false;
  points.visible = false;
  points.userData = {
    maxPoints: count,
    activeCount: 0,
    lastUpdateSec: -1,
    basePositions,
    phases,
  };

  return points;
}

function createEnvironmentBase(
  maze,
  {
    renderConfig = null,
    shaftCutouts = [],
    surfaceSet = null,
  } = {}
) {
  const config = resolveRenderConfig(renderConfig || {});
  const preset = resolveTextureQualityPreset(config.presetId);
  const resolvedSurfaceSet =
    surfaceSet || getMazeSurfaceTextureSet({ qualityPreset: preset });

  const rows = maze?.grid?.length || maze?.rows || 13;
  const cols = maze?.grid?.[0]?.length || maze?.cols || 13;
  const mazeWidth = cols * CELL_SIZE;
  const mazeDepth = rows * CELL_SIZE;

  const root = new THREE.Group();
  root.name = 'environment-root';

  // -------------------------------------------------------------------------
  // 1. Global Shadowless Subterranean Lighting Rig (0 PointLights/SpotLights)
  // -------------------------------------------------------------------------
  const lightingGroup = new THREE.Group();
  lightingGroup.name = 'environment-global-lighting';

  const ambientLight = new THREE.AmbientLight(0x31445f, 0.56);
  const hemiLight = new THREE.HemisphereLight(0x52729e, 0x172233, 0.86);

  const keyLight = new THREE.DirectionalLight(0xd4e5f8, 0.92);
  keyLight.position.set(18, 28, 14);
  keyLight.castShadow = false;

  const useFillLightInitial =
    shouldUseSecondaryFillLight(preset) &&
    config.environment?.enableFillLight !== false;
  const fillLight = new THREE.DirectionalLight(0x5c7ca6, 0.48);
  fillLight.position.set(-20, 14, -18);
  fillLight.castShadow = false;
  fillLight.visible = useFillLightInitial;

  // Keep spiritLanternLight visible=true at intensity=0 when inactive across
  // all presets so NUM_POINT_LIGHTS remains constant and Spirit Lantern toggles
  // do not trigger mid-game shader-program variant switches or recompiles.
  const spiritLanternLight = new THREE.PointLight(0xfde68a, 0, 42, 1.3);
  spiritLanternLight.name = 'environment-spirit-lantern-light';
  spiritLanternLight.castShadow = false;
  spiritLanternLight.visible = true;
  spiritLanternLight.position.set(0, 1.65, 0);

  lightingGroup.add(ambientLight, hemiLight, keyLight, fillLight, spiritLanternLight);
  root.add(lightingGroup);

  // -------------------------------------------------------------------------
  // 2. Outer Recessed Concrete Vault Plinth (High preset only, lazy on upgrade)
  // -------------------------------------------------------------------------
  const showBackdropInitially =
    preset === 'high' && config.environment?.backdropEnabled !== false;
  let plinthMesh = null;
  let plinthMat = null;
  if (showBackdropInitially) {
    const builtPlinth = buildVaultPlinth(
      maze,
      mazeWidth,
      mazeDepth,
      resolvedSurfaceSet.floor
    );
    plinthMesh = builtPlinth.plinthMesh;
    plinthMat = builtPlinth.plinthMat;
    plinthMesh.visible = true;
    root.add(plinthMesh);
  }

  return {
    root,
    config,
    preset,
    resolvedSurfaceSet,
    mazeWidth,
    mazeDepth,
    lightingGroup,
    lights: {
      ambientLight,
      hemiLight,
      keyLight,
      fillLight,
      spiritLanternLight,
    },
    useFillLightInitial,
    plinthMesh,
    plinthMat,
    showBackdropInitially,
    maze,
    shaftCutouts,
  };
}

function buildVaultPlinth(maze, mazeWidth, mazeDepth, floorSurfaceBundle) {
  const plinthWidth = mazeWidth + 4.4;
  const plinthDepth = mazeDepth + 4.4;
  const hatchCutouts =
    Array.isArray(maze?.floorHatchCutouts) && maze.floorHatchCutouts.length > 0
      ? maze.floorHatchCutouts
      : resolveFloorHatchCutouts(maze);
  let plinthGeo = null;
  if (hatchCutouts.length > 0) {
    const basePlinthBoxes = [
      {
        cx: 0,
        cy: 0,
        cz: 0,
        sx: plinthWidth,
        sy: ENVIRONMENT_DEFAULTS.plinthThickness,
        sz: plinthDepth,
        cullFaces: 0,
      },
    ];
    const plinthPieces = subtractCutoutRectsFromBoxes(
      basePlinthBoxes,
      hatchCutouts,
      0.004
    );
    plinthGeo = buildMergedBoxesWithCulling(plinthPieces, {
      tileUnits: CELL_SIZE * 2,
      worldTileUVs: false,
      storeBoxBounds: false,
      includeVertexColors: false,
    });
  }
  if (!plinthGeo) {
    plinthGeo = new THREE.BoxGeometry(
      plinthWidth,
      ENVIRONMENT_DEFAULTS.plinthThickness,
      plinthDepth
    );
  }
  const plinthMat = createTieredMaterial(
    {
      color: ENVIRONMENT_DEFAULTS.plinthColorHex,
      map: floorSurfaceBundle?.map || null,
      vertexColors: false,
    },
    { useLambert: true, lambertColorLift: 0.03 }
  );
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.name = 'environment-vault-plinth';
  plinthMesh.position.y =
    ENVIRONMENT_DEFAULTS.plinthTopY - ENVIRONMENT_DEFAULTS.plinthThickness * 0.5;
  plinthMesh.castShadow = false;
  plinthMesh.receiveShadow = false;
  return { plinthMesh, plinthMat };
}

function finalizeEnvironment(base, backdropGroup = null) {
  const {
    root,
    config,
    preset,
    mazeWidth,
    mazeDepth,
    lightingGroup,
    lights,
    useFillLightInitial,
    plinthMesh,
    plinthMat,
    maze,
    shaftCutouts,
  } = base;

  if (backdropGroup) {
    backdropGroup.visible = true;
    root.add(backdropGroup);
  }

  // -------------------------------------------------------------------------
  // 4. Subtle Floating Subterranean Dust Motes (Preset-Gated, omitted on LOW)
  // -------------------------------------------------------------------------
  let dustPoints = null;
  if (preset !== 'performance') {
    dustPoints = buildVaultDustPoints(
      mazeWidth,
      mazeDepth,
      ENVIRONMENT_DEFAULTS.maxVaultDustPoints
    );
    root.add(dustPoints);
  }

  root.userData = {
    isEnvironmentRoot: true,
    lightingGroup,
    lights,
    useFillLight: useFillLightInitial,
    spiritLanternWeight: 0,
    baseLightIntensities: null,
    baseFogDensity:
      config.environment?.fogDensity ?? ENVIRONMENT_DEFAULTS.fogDensity,
    fogEnabled: Boolean(config.environment?.fogEnabled),
    plinthMesh,
    plinthMat,
    backdropGroup,
    maze,
    mazeWidth,
    mazeDepth,
    shaftCutouts,
    dustPoints,
    activePreset: preset,
    _lightingSteadyState: false,
  };

  return root;
}

export function buildEnvironment(
  maze,
  {
    renderConfig = null,
    shaftCutouts = [],
    surfaceSet = null,
  } = {}
) {
  const base = createEnvironmentBase(maze, {
    renderConfig,
    shaftCutouts,
    surfaceSet,
  });

  // -------------------------------------------------------------------------
  // 3. Surrounding Underground Facility Backdrop (High preset only)
  // -------------------------------------------------------------------------
  let backdropGroup = null;
  if (base.showBackdropInitially) {
    backdropGroup = buildUndergroundBackdrop(maze, {
      qualityPreset: base.preset,
      shaftCutouts,
      surfaceSet: base.resolvedSurfaceSet,
    });
  }

  return finalizeEnvironment(base, backdropGroup);
}

/**
 * Cancellable async variant of `buildEnvironment` that checkpoints between
 * High-preset underground backdrop construction stages.
 */
export async function buildEnvironmentAsync(
  maze,
  {
    renderConfig = null,
    shaftCutouts = [],
    surfaceSet = null,
    checkpoint = null,
  } = {}
) {
  const base = createEnvironmentBase(maze, {
    renderConfig,
    shaftCutouts,
    surfaceSet,
  });

  let backdropGroup = null;
  if (base.showBackdropInitially) {
    backdropGroup = await buildUndergroundBackdropAsync(maze, {
      qualityPreset: base.preset,
      shaftCutouts,
      surfaceSet: base.resolvedSurfaceSet,
      checkpoint,
    });
    if (!backdropGroup) {
      base.root.userData = {
        lights: base.lights,
        lightingGroup: base.lightingGroup,
      };
      disposeEnvironment(base.root);
      return null;
    }
  }

  if (checkpoint && !(await checkpoint())) {
    base.root.userData = {
      lights: base.lights,
      lightingGroup: base.lightingGroup,
      backdropGroup,
    };
    disposeEnvironment(base.root);
    return null;
  }

  return finalizeEnvironment(base, backdropGroup);
}

/**
 * Applies background, fog, global lighting balance, backdrop detail tier,
 * and dust mote budget live without rebuilding scene geometry.
 */
export function applyEnvironmentConfig(envRoot, scene, renderConfig) {
  if (!envRoot || !envRoot.userData?.isEnvironmentRoot) return;
  const config = resolveRenderConfig(renderConfig || {});
  const preset = resolveTextureQualityPreset(config.presetId);
  const ud = envRoot.userData;

  const bgHex =
    config.renderer?.backgroundColorHex ??
    RENDERER_DEFAULTS.backgroundColorHex ??
    ENVIRONMENT_DEFAULTS.backgroundHex;
  const fogHex = config.environment?.fogColorHex ?? ENVIRONMENT_DEFAULTS.fogHex;
  const fogDensity =
    config.environment?.fogDensity ?? ENVIRONMENT_DEFAULTS.fogDensity;

  if (scene) {
    if (scene.background && scene.background.isColor) {
      scene.background.setHex(bgHex);
    } else {
      scene.background = new THREE.Color(bgHex);
    }

    if (config.environment?.fogEnabled) {
      if (scene.fog && scene.fog.isFogExp2) {
        scene.fog.color.setHex(fogHex);
        scene.fog.density = fogDensity;
      } else {
        scene.fog = new THREE.FogExp2(fogHex, fogDensity);
      }
    } else {
      scene.fog = null;
    }
  }

  // Global shadowless illumination tuned per preset + highContrast setting
  const isPerformance = preset === 'performance';
  const useFillLight =
    shouldUseSecondaryFillLight(preset) &&
    config.environment?.enableFillLight !== false;
  const tierTable = config.highContrast
    ? GLOBAL_LIGHTING_PROFILES.highContrast
    : GLOBAL_LIGHTING_PROFILES.standard;
  const lightProfile = tierTable[preset] || tierTable.performance;

  // On Low (`performance`) and Balanced, disable secondary directional fillLight
  // to keep per-fragment directional light count at 1 while folding a gentle
  // ambient/hemisphere fill compensation so corridor visibility stays balanced.
  const effectiveAmbient = isPerformance
    ? lightProfile.ambientIntensity + 0.12
    : !useFillLight
      ? lightProfile.ambientIntensity + 0.1
      : lightProfile.ambientIntensity;
  const effectiveHemi = isPerformance
    ? lightProfile.hemiIntensity + 0.16
    : !useFillLight
      ? lightProfile.hemiIntensity + 0.14
      : lightProfile.hemiIntensity;
  const effectiveFill = useFillLight ? lightProfile.fillIntensity : 0;

  ud.useFillLight = useFillLight;
  ud.baseLightIntensities = {
    ambient: effectiveAmbient,
    hemi: effectiveHemi,
    key: lightProfile.keyIntensity,
    fill: effectiveFill,
  };
  ud.baseFogDensity = fogDensity;
  ud.fogEnabled = Boolean(config.environment?.fogEnabled);

  const w = Number.isFinite(ud.spiritLanternWeight) ? ud.spiritLanternWeight : 0;
  ud.lights.ambientLight.intensity = effectiveAmbient + 0.24 * w;
  ud.lights.hemiLight.intensity = effectiveHemi + 0.28 * w;
  ud.lights.keyLight.intensity = lightProfile.keyIntensity;
  ud.lights.fillLight.visible = useFillLight;
  ud.lights.fillLight.intensity = useFillLight ? effectiveFill + 0.14 * w : 0;
  if (ud.lights.spiritLanternLight) {
    if (!ud.lights.spiritLanternLight.visible) {
      ud.lights.spiritLanternLight.visible = true;
    }
    ud.lights.spiritLanternLight.intensity = 2.6 * w;
  }
  if (ud.fogEnabled && scene?.fog?.isFogExp2) {
    scene.fog.density = fogDensity * (1 - 0.48 * w);
  }

  // Exterior backdrop & sub-floor plinth are rendered only on High (completely
  // invisible behind enclosed maze walls/ceilings in Low and Balanced), saving
  // vertex/draw/stencil overhead on lower presets.
  const showBackdrop =
    preset === 'high' && config.environment?.backdropEnabled !== false;
  const surfaceSet = showBackdrop
    ? getMazeSurfaceTextureSet({ qualityPreset: preset })
    : null;

  if (showBackdrop && !ud.backdropGroup && ud.maze) {
    const lazyBackdrop = buildUndergroundBackdrop(ud.maze, {
      qualityPreset: preset,
      shaftCutouts: ud.shaftCutouts || [],
      surfaceSet,
    });
    if (lazyBackdrop) {
      ud.backdropGroup = lazyBackdrop;
      envRoot.add(lazyBackdrop);
    }
  }

  if (ud.backdropGroup) {
    syncUndergroundBackdropQuality(ud.backdropGroup, preset);
    ud.backdropGroup.visible = showBackdrop;
  }

  if (showBackdrop && !ud.plinthMesh && ud.maze) {
    const builtPlinth = buildVaultPlinth(
      ud.maze,
      ud.mazeWidth || 13 * CELL_SIZE,
      ud.mazeDepth || 13 * CELL_SIZE,
      surfaceSet?.floor
    );
    ud.plinthMesh = builtPlinth.plinthMesh;
    ud.plinthMat = builtPlinth.plinthMat;
    envRoot.add(ud.plinthMesh);
  }

  if (ud.plinthMesh) {
    ud.plinthMesh.visible = showBackdrop;
  }

  // Plinth albedo texture sync (only needed when plinth is visible on High)
  if (showBackdrop && ud.plinthMat && surfaceSet?.floor) {
    syncMaterialSurfaceBundle(ud.plinthMat, surfaceSet.floor, false, false, false);
  }

  // Dust motes strictly gated by preset & particlesEnabled (omitted on performance)
  const dustEnabled =
    Boolean(config.environment?.particlesEnabled) &&
    preset !== 'performance' &&
    (config.environment?.maxParticles || 0) > 0;
  if (dustEnabled && !ud.dustPoints) {
    ud.dustPoints = buildVaultDustPoints(
      ud.mazeWidth || 13 * CELL_SIZE,
      ud.mazeDepth || 13 * CELL_SIZE,
      ENVIRONMENT_DEFAULTS.maxVaultDustPoints
    );
    envRoot.add(ud.dustPoints);
  }
  if (ud.dustPoints) {
    const activeCount = dustEnabled
      ? Math.min(
          ud.dustPoints.userData.maxPoints,
          Math.max(0, Math.floor(config.environment.maxParticles))
        )
      : 0;
    ud.dustPoints.visible = activeCount > 0;
    ud.dustPoints.userData.activeCount = activeCount;
    ud.dustPoints.userData.lastUpdateSec = -1;
    ud.dustPoints.geometry.setDrawRange(0, activeCount);
  }

  ud._lightingSteadyState = false;
  ud.activePreset = preset;
}

/**
 * Cooperatively builds and attaches the High-preset underground cavern backdrop
 * while keeping it hidden (`visible = false`) until `applyEnvironmentConfig`
 * commits High. Safely disposes any partial or stale group on cancellation.
 */
export async function prepareEnvironmentBackdropAsync(
  envRoot,
  renderConfig,
  { shouldCancel = null, budgetMs = 6 } = {}
) {
  if (!envRoot || !envRoot.userData?.isEnvironmentRoot) return false;
  const ud = envRoot.userData;
  if (ud.isDisposed) return false;

  const isCancelled = () =>
    ud.isDisposed ||
    (typeof shouldCancel === 'function' && Boolean(shouldCancel()));
  if (isCancelled()) return false;

  const config = resolveRenderConfig(renderConfig || {});
  const preset = resolveTextureQualityPreset(config.presetId);
  const showBackdrop =
    preset === 'high' && config.environment?.backdropEnabled !== false;
  if (!showBackdrop || !ud.maze) return true;
  if (ud.backdropGroup) return true;

  let lastYieldAtMs = nowMs();
  const safeBudgetMs = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : 6;
  const checkpoint = async (forceYield = false) => {
    if (isCancelled()) return false;
    if (forceYield || nowMs() - lastYieldAtMs >= safeBudgetMs) {
      await yieldToEventLoop();
      lastYieldAtMs = nowMs();
      if (isCancelled()) return false;
    }
    return true;
  };

  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: preset });
  const builtBackdrop = await buildUndergroundBackdropAsync(ud.maze, {
    qualityPreset: preset,
    shaftCutouts: ud.shaftCutouts || [],
    surfaceSet,
    checkpoint,
  });

  if (!builtBackdrop) {
    return false;
  }

  if (isCancelled() || ud.backdropGroup) {
    disposeUndergroundBackdrop(builtBackdrop);
    return !isCancelled() && Boolean(ud.backdropGroup);
  }

  // Keep hidden until atomic High visual config commit enables it cleanly.
  builtBackdrop.visible = false;
  ud.backdropGroup = builtBackdrop;
  envRoot.add(builtBackdrop);
  return true;
}

/**
 * Collects unique textures owned by an attached underground backdrop group
 * (such as the procedural warning-beacon halo DataTexture) for cooperative
 * pre-upload before activating High visual settings.
 */
export function collectEnvironmentBackdropTextures(envRoot) {
  const ud = envRoot?.userData;
  const backdropGroup = ud?.backdropGroup;
  if (!backdropGroup || ud?.isDisposed) return [];
  const unique = new Set();
  backdropGroup.traverse((node) => {
    const mat = node?.material;
    if (!mat) return;
    const mats = Array.isArray(mat) ? mat : [mat];
    for (let i = 0; i < mats.length; i += 1) {
      const m = mats[i];
      if (!m) continue;
      if (m.map && m.map.isTexture && !m.map.isRenderTargetTexture && !m.map.userData?.isDisposed) {
        unique.add(m.map);
      }
      if (
        m.alphaMap &&
        m.alphaMap.isTexture &&
        !m.alphaMap.isRenderTargetTexture &&
        !m.alphaMap.userData?.isDisposed
      ) {
        unique.add(m.alphaMap);
      }
    }
  });
  return Array.from(unique);
}

/**
 * Advances subtle atmospheric motion (distant warning beacons + gentle dust
 * drift). Automatically freezes when paused, reducedMotion, or performance.
 */
export function stepEnvironmentAtmosphere(
  envRoot,
  elapsedSec,
  {
    reducedMotion = false,
    paused = false,
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  } = {}
) {
  if (!envRoot || !envRoot.userData?.isEnvironmentRoot) return;
  if (paused || reducedMotion || qualityPreset === 'performance') return;

  const ud = envRoot.userData;
  if (ud.backdropGroup && ud.backdropGroup.visible) {
    updateUndergroundBackdrop(ud.backdropGroup, elapsedSec, {
      reducedMotion,
      qualityPreset,
    });
  }

  const dust = ud.dustPoints;
  if (dust && dust.visible && dust.userData.activeCount > 0) {
    // Dust drifts very slowly (0.16–0.24 rad/s); updating at ~20 Hz cuts CPU and
    // WebGL bufferSubData uploads by ~67% with imperceptible visual difference.
    const lastSec = dust.userData.lastUpdateSec;
    if (lastSec >= 0 && elapsedSec >= lastSec && elapsedSec - lastSec < 0.05) {
      return;
    }
    dust.userData.lastUpdateSec = elapsedSec;

    const posAttr = dust.geometry.attributes.position;
    const arr = posAttr.array;
    const base = dust.userData.basePositions;
    const phases = dust.userData.phases;
    const count = dust.userData.activeCount;

    for (let i = 0; i < count; i += 1) {
      const i3 = i * 3;
      const ph = phases[i];
      arr[i3] = base[i3] + Math.sin(elapsedSec * 0.18 + ph) * 0.18;
      arr[i3 + 1] = base[i3 + 1] + Math.sin(elapsedSec * 0.24 + ph * 1.7) * 0.12;
      arr[i3 + 2] = base[i3 + 2] + Math.cos(elapsedSec * 0.16 + ph * 0.9) * 0.18;
    }
    if (typeof posAttr.clearUpdateRanges === 'function') {
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(0, count * 3);
    }
    posAttr.needsUpdate = true;
  }
}

/**
 * Smoothly blends warm Spirit Lantern player illumination and temporary fog
 * lifting without toggling light visibility or recompiling WebGL shaders.
 */
export function stepSpiritLanternLighting(
  envRoot,
  scene,
  {
    active = false,
    playerPosition = null,
    dt = 0.016,
    reducedMotion = false,
    lightScale = 1,
    lightsUnderHorror = false,
  } = {}
) {
  if (!envRoot || !envRoot.userData?.isEnvironmentRoot) return 0;
  const ud = envRoot.userData;
  const targetWeight = active ? 1 : 0;
  const prevWeight = Number.isFinite(ud.spiritLanternWeight)
    ? ud.spiritLanternWeight
    : 0;

  let nextWeight = prevWeight;
  if (reducedMotion || dt <= 0) {
    nextWeight = targetWeight;
  } else if (prevWeight !== targetWeight) {
    const step = dt / 0.38;
    if (targetWeight > prevWeight) {
      nextWeight = Math.min(1, prevWeight + step);
    } else {
      nextWeight = Math.max(0, prevWeight - step);
    }
  }
  ud.spiritLanternWeight = nextWeight;

  const isPerformance = ud.activePreset === 'performance';
  const lantern = ud.lights?.spiritLanternLight;
  if (lantern) {
    if (!lantern.visible) {
      lantern.visible = true;
    }
    if (
      (active || nextWeight > 0) &&
      playerPosition &&
      Number.isFinite(playerPosition.x) &&
      Number.isFinite(playerPosition.z)
    ) {
      lantern.position.set(
        playerPosition.x,
        (Number.isFinite(playerPosition.y) ? playerPosition.y : 0) + 1.65,
        playerPosition.z
      );
    }
    lantern.intensity = 2.6 * nextWeight;
  }

  const s = Number.isFinite(lightScale)
    ? Math.max(0.03, Math.min(1.25, lightScale))
    : 1;
  const underHorror = Boolean(lightsUnderHorror || Math.abs(s - 1) > 1e-4);
  const devBrightnessActive = Boolean(ud.devBrightnessOverrideActive);

  // Fast path: when lantern is off, no horror darkening, and base state was
  // already applied, skip redundant intensity & fog writes.
  // Always keep spiritLanternLight.visible === true (invariant enforced above).
  if (
    nextWeight === 0 &&
    prevWeight === 0 &&
    !underHorror &&
    !devBrightnessActive &&
    ud._lightingSteadyState === true
  ) {
    return 0;
  }

  const baseLights = ud.baseLightIntensities;
  if (!devBrightnessActive && baseLights && ud.lights) {
    const horrorAmbient = baseLights.ambient * s;
    const horrorHemi = baseLights.hemi * s;
    const horrorKey = baseLights.key * s;
    const horrorFill = baseLights.fill * s;

    if (ud.lights.ambientLight) {
      ud.lights.ambientLight.intensity =
        nextWeight > 0
          ? Math.max(horrorAmbient, baseLights.ambient + 0.24 * nextWeight)
          : underHorror
            ? horrorAmbient
            : baseLights.ambient;
    }
    if (ud.lights.hemiLight) {
      ud.lights.hemiLight.intensity =
        nextWeight > 0
          ? Math.max(horrorHemi, baseLights.hemi + 0.28 * nextWeight)
          : underHorror
            ? horrorHemi
            : baseLights.hemi;
    }
    if (ud.lights.keyLight) {
      ud.lights.keyLight.intensity = underHorror ? horrorKey : baseLights.key;
    }
    if (ud.lights.fillLight) {
      const useFillLight =
        ud.useFillLight !== undefined ? Boolean(ud.useFillLight) : !isPerformance;
      if (!useFillLight) {
        ud.lights.fillLight.intensity = 0;
      } else {
        ud.lights.fillLight.intensity =
          nextWeight > 0
            ? Math.max(horrorFill, baseLights.fill + 0.14 * nextWeight)
            : underHorror
              ? horrorFill
              : baseLights.fill;
      }
    }
  }

  if (!devBrightnessActive && ud.fogEnabled && scene?.fog?.isFogExp2) {
    const baseDensity = Number.isFinite(ud.baseFogDensity)
      ? ud.baseFogDensity
      : ENVIRONMENT_DEFAULTS.fogDensity;
    scene.fog.density = baseDensity * (1 - 0.48 * nextWeight);
  }

  ud._lightingSteadyState =
    nextWeight === 0 && !underHorror && !devBrightnessActive;

  return nextWeight;
}

export function disposeEnvironment(envRoot, scene = null) {
  if (!envRoot) return false;
  const ud = envRoot.userData || {};
  ud.isDisposed = true;

  if (ud.backdropGroup) {
    disposeUndergroundBackdrop(ud.backdropGroup);
    ud.backdropGroup = null;
  }
  ud.maze = null;
  ud.shaftCutouts = null;

  if (ud.lights) {
    const list = Object.values(ud.lights);
    for (let i = 0; i < list.length; i += 1) {
      try {
        list[i]?.dispose?.();
      } catch {
        // Ignore teardown errors on lost context.
      }
    }
    ud.lightingGroup?.clear?.();
  }

  const disposedGeos = new Set();
  const disposedMats = new Set();

  envRoot.traverse((node) => {
    if (node.geometry && !isSharedResource(node.geometry) && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore teardown errors.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (m && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          try {
            m.dispose?.();
          } catch {
            // Ignore teardown errors.
          }
        }
      }
    }
  });

  if (envRoot.parent) {
    envRoot.parent.remove(envRoot);
  }
  envRoot.clear();

  if (scene) {
    scene.fog = null;
  }

  return true;
}
