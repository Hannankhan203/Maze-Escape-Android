// Procedural 3D enemy builder for Wraith, Phantom, and Revenant archetypes.
import * as THREE from 'three';
import { normalizeEnemyType } from '../generation/enemyPlacement.js';
import { gridToWorld } from '../world/worldCoords.js';
import {
  buildPhantomForearmGeometry,
  buildPhantomHandGeometry,
  buildPhantomHeadAndEyesGeometries,
  buildPhantomNeckGeometry,
  buildPhantomShinAndFootGeometry,
  buildPhantomSleeveRagGeometry,
  buildPhantomThighTrouserGeometry,
  buildPhantomTorsoGeometries,
  buildPhantomUpperArmGeometry,
} from './phantomGeometry.js';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig.js';
import {
  buildRevenantForearmGeometry,
  buildRevenantHandGeometry,
  buildRevenantHeadAndEyesGeometries,
  buildRevenantLegShadowGeometry,
  buildRevenantNeckGeometry,
  buildRevenantParticlesGeometries,
  buildRevenantShoulderRagGeometry,
  buildRevenantTorsoGeometries,
  buildRevenantUpperArmGeometry,
} from './revenantGeometry.js';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources.js';
import {
  buildWraithClawHandGeometry,
  buildWraithForearmGeometry,
  buildWraithHeadAndEyesGeometries,
  buildWraithNeckGeometry,
  buildWraithRobeAndMistGeometries,
  buildWraithTorsoGeometry,
  buildWraithUpperArmGeometry,
} from './wraithGeometry.js';

export const ENEMY_PALETTE = {
  chassis: 0x18212e,
  plating: 0x27354b,
  joints: 0x111824,
  spines: 0x3e516e,
  accentHardware: 0x64748b,
  sensorNormal: 0xf59e0b,
  sensorNormalEmissive: 0xd97706,
  sensorAlert: 0xf97316,
  sensorAlertEmissive: 0xea580c,
  sensorChase: 0xef4444,
  sensorChaseEmissive: 0xdc2626,
};

export const ENEMY_VISUAL_PRESETS = {
  wraith: {
    scaleX: 1.0,
    scaleY: 1.0,
    scaleZ: 1.0,
    chassis: 0x10141c,
    plating: 0x9ab0c4,
    spines: 0x1a2230,
    hardware: 0x7a96ad,
    sensorNormal: 0x7dd3fc,
    sensorAlert: 0xa5f3fc,
    sensorChase: 0xf43f5e,
    lightDistance: 8.5,
    lightIntensity: 2.2,
  },
  phantom: {
    scaleX: 0.9,
    scaleY: 0.93,
    scaleZ: 0.95,
    chassis: 0x2c2722,
    plating: 0x7b8072,
    spines: 0x1d1a18,
    hardware: 0x64685e,
    sensorNormal: 0x14b8a6,
    sensorAlert: 0xfacc15,
    sensorChase: 0xf43f5e,
    lightDistance: 10.0,
    lightIntensity: 2.4,
  },
  revenant: {
    scaleX: 1.12,
    scaleY: 1.18,
    scaleZ: 1.12,
    chassis: 0x0b0912,
    plating: 0x1a1529,
    spines: 0x2d2444,
    hardware: 0xc4b5fd,
    sensorNormal: 0xf97316,
    sensorAlert: 0xfb923c,
    sensorChase: 0xff1e00,
    lightDistance: 8.0,
    lightIntensity: 2.6,
  },
};

export const ENEMY_ARCHETYPE_MODEL_RADII = Object.freeze({
  wraith: 0.55,
  phantom: 0.5,
  revenant: 0.64,
});

export const DEFAULT_ENEMY_MODEL_CONFIG = {
  height: 2.15,
  eyeHeight: 1.88,
  radius: 0.55,
  lightIntensity: 2.2,
  lightDistance: 8.5,
};

const enemyGeoPool = new Map();
const enemyMatPool = new Map();
const enemyTexPool = new Map();

function shouldUseLambertForPreset(qualityPreset) {
  return normalizeQualityPreset(qualityPreset) === 'performance';
}

function getDetailLevelForPreset(qualityPreset) {
  return normalizeQualityPreset(qualityPreset) === 'performance' ? 'low' : 'high';
}

function getPooledGeometry(key, factory) {
  let geo = enemyGeoPool.get(key);
  if (!geo) {
    geo = markSharedResource(factory());
    enemyGeoPool.set(key, geo);
  }
  return geo;
}

function setPooledGeometryIfMissing(key, geo) {
  if (!geo) return null;
  if (!enemyGeoPool.has(key)) {
    enemyGeoPool.set(key, markSharedResource(geo));
    return geo;
  }
  try {
    geo.dispose?.();
  } catch {
    // Guard against already-lost GL context.
  }
  return enemyGeoPool.get(key);
}

function getPooledMaterial(key, factory) {
  let mat = enemyMatPool.get(key);
  if (!mat) {
    mat = markSharedResource(factory());
    enemyMatPool.set(key, mat);
  }
  return mat;
}

function getPooledTieredMaterial(key, standardParams, { useLambert, lambertColorLift = 0.04 } = {}) {
  const canonical = getPooledMaterial(key, () =>
    createTieredMaterial(standardParams, {
      useLambert: Boolean(useLambert),
      lambertColorLift,
    })
  );
  return getMaterialForQualityTier(canonical, Boolean(useLambert));
}

function getRevenantMoteTexture() {
  const key = 'revenant:moteSprite';
  let tex = enemyTexPool.get(key);
  if (tex) return tex;

  const size = 16;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r2 = dx * dx + dy * dy;
      const falloff = r2 >= 1 ? 0 : Math.pow(1 - r2, 1.8);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(falloff * 255);
    }
  }

  tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  markSharedResource(tex);
  enemyTexPool.set(key, tex);
  return tex;
}

export function disposeEnemyPools() {
  for (const geo of enemyGeoPool.values()) {
    try {
      geo?.dispose?.();
    } catch {
      // Guard teardown against already-lost GL contexts.
    }
  }
  enemyGeoPool.clear();

  for (const mat of enemyMatPool.values()) {
    disposeMaterialWithTierPeer(mat, { allowShared: true });
  }
  enemyMatPool.clear();

  for (const tex of enemyTexPool.values()) {
    try {
      tex?.dispose?.();
    } catch {
      // Guard teardown against already-lost GL contexts.
    }
  }
  enemyTexPool.clear();
}

export function getEnemyPoolStats() {
  return {
    geometries: enemyGeoPool.size,
    materials: enemyMatPool.size,
    textures: enemyTexPool.size,
  };
}

registerSharedPoolClearer(disposeEnemyPools);

function ensureWraithPooledGeometries(qualityPreset) {
  const detail = getDetailLevelForPreset(qualityPreset);
  const suffix = `:${detail}`;

  if (
    !enemyGeoPool.has(`wraith:headSkin${suffix}`) ||
    !enemyGeoPool.has(`wraith:eyes${suffix}`)
  ) {
    const { headSkin, eyes } = buildWraithHeadAndEyesGeometries({ detail });
    setPooledGeometryIfMissing(`wraith:headSkin${suffix}`, headSkin);
    setPooledGeometryIfMissing(`wraith:eyes${suffix}`, eyes);
  }

  if (
    !enemyGeoPool.has(`wraith:robeTorso${suffix}`) ||
    !enemyGeoPool.has(`wraith:robeVeilUpper${suffix}`) ||
    !enemyGeoPool.has(`wraith:robeSkirt${suffix}`) ||
    !enemyGeoPool.has(`wraith:mistVeil${suffix}`) ||
    !enemyGeoPool.has(`wraith:mistTendril${suffix}`)
  ) {
    const robeAndMist = buildWraithRobeAndMistGeometries({ detail });
    setPooledGeometryIfMissing(`wraith:robeTorso${suffix}`, robeAndMist.robeTorso);
    setPooledGeometryIfMissing(`wraith:robeVeilUpper${suffix}`, robeAndMist.robeVeilUpper);
    setPooledGeometryIfMissing(`wraith:robeSkirt${suffix}`, robeAndMist.robeSkirt);
    setPooledGeometryIfMissing(`wraith:mistVeil${suffix}`, robeAndMist.mistVeil);
    setPooledGeometryIfMissing(`wraith:mistTendril${suffix}`, robeAndMist.mistTendril);
  }

  getPooledGeometry(`wraith:torsoSkin${suffix}`, () =>
    buildWraithTorsoGeometry({ detail })
  );
  getPooledGeometry(`wraith:neckSkin${suffix}`, () =>
    buildWraithNeckGeometry({ detail })
  );

  for (const sign of [-1, 1]) {
    const capSide = sign < 0 ? 'Left' : 'Right';
    getPooledGeometry(`wraith:upperArm${capSide}${suffix}`, () =>
      buildWraithUpperArmGeometry(sign, { detail })
    );
    getPooledGeometry(`wraith:forearm${capSide}${suffix}`, () =>
      buildWraithForearmGeometry(sign, { detail })
    );
    getPooledGeometry(`wraith:clawHand${capSide}${suffix}`, () =>
      buildWraithClawHandGeometry(sign, { detail })
    );
  }

  return suffix;
}

function ensurePhantomPooledGeometries(qualityPreset) {
  const detail = getDetailLevelForPreset(qualityPreset);
  const suffix = `:${detail}`;

  if (
    !enemyGeoPool.has(`phantom:torsoFlesh${suffix}`) ||
    !enemyGeoPool.has(`phantom:torsoClothes${suffix}`)
  ) {
    const { torsoFlesh, torsoClothes } = buildPhantomTorsoGeometries({ detail });
    setPooledGeometryIfMissing(`phantom:torsoFlesh${suffix}`, torsoFlesh);
    setPooledGeometryIfMissing(`phantom:torsoClothes${suffix}`, torsoClothes);
  }

  if (
    !enemyGeoPool.has(`phantom:headFlesh${suffix}`) ||
    !enemyGeoPool.has(`phantom:headHair${suffix}`) ||
    !enemyGeoPool.has(`phantom:eyes${suffix}`)
  ) {
    const { headFlesh, headHair, eyes } = buildPhantomHeadAndEyesGeometries({ detail });
    setPooledGeometryIfMissing(`phantom:headFlesh${suffix}`, headFlesh);
    setPooledGeometryIfMissing(`phantom:headHair${suffix}`, headHair);
    setPooledGeometryIfMissing(`phantom:eyes${suffix}`, eyes);
  }

  getPooledGeometry(`phantom:neckFlesh${suffix}`, () =>
    buildPhantomNeckGeometry({ detail })
  );
  getPooledGeometry(`phantom:sleeveRag${suffix}`, () =>
    buildPhantomSleeveRagGeometry({ detail })
  );
  getPooledGeometry(`phantom:thighTrouser${suffix}`, () =>
    buildPhantomThighTrouserGeometry({ detail })
  );
  getPooledGeometry(`phantom:shinFootLeft${suffix}`, () =>
    buildPhantomShinAndFootGeometry(false, { detail })
  );
  getPooledGeometry(`phantom:shinFootRight${suffix}`, () =>
    buildPhantomShinAndFootGeometry(true, { detail })
  );

  for (const sign of [-1, 1]) {
    const capSide = sign < 0 ? 'Left' : 'Right';
    getPooledGeometry(`phantom:upperArm${capSide}${suffix}`, () =>
      buildPhantomUpperArmGeometry(sign, { detail })
    );
    getPooledGeometry(`phantom:forearm${capSide}${suffix}`, () =>
      buildPhantomForearmGeometry(sign, { detail })
    );
    getPooledGeometry(`phantom:hand${capSide}${suffix}`, () =>
      buildPhantomHandGeometry(sign, { detail })
    );
  }

  return suffix;
}

function ensureRevenantPooledGeometries(qualityPreset) {
  const normalizedPreset = normalizeQualityPreset(qualityPreset);
  const detail = getDetailLevelForPreset(normalizedPreset);
  const suffix = `:${detail}`;
  const particleSuffix = `:${normalizedPreset}`;

  if (
    !enemyGeoPool.has(`revenant:torsoCore${suffix}`) ||
    !enemyGeoPool.has(`revenant:torsoShroud${suffix}`)
  ) {
    const { torsoCore, torsoShroud } = buildRevenantTorsoGeometries({ detail });
    setPooledGeometryIfMissing(`revenant:torsoCore${suffix}`, torsoCore);
    setPooledGeometryIfMissing(`revenant:torsoShroud${suffix}`, torsoShroud);
  }

  if (
    !enemyGeoPool.has(`revenant:headCore${suffix}`) ||
    !enemyGeoPool.has(`revenant:headVeil${suffix}`) ||
    !enemyGeoPool.has(`revenant:eyes${suffix}`)
  ) {
    const { headCore, headVeil, eyes } = buildRevenantHeadAndEyesGeometries({ detail });
    setPooledGeometryIfMissing(`revenant:headCore${suffix}`, headCore);
    setPooledGeometryIfMissing(`revenant:headVeil${suffix}`, headVeil);
    setPooledGeometryIfMissing(`revenant:eyes${suffix}`, eyes);
  }

  if (
    !enemyGeoPool.has(`revenant:particlesInner${particleSuffix}`) ||
    !enemyGeoPool.has(`revenant:particlesOuter${particleSuffix}`)
  ) {
    const { particlesInner, particlesOuter } = buildRevenantParticlesGeometries({
      tier: normalizedPreset,
    });
    setPooledGeometryIfMissing(
      `revenant:particlesInner${particleSuffix}`,
      particlesInner
    );
    setPooledGeometryIfMissing(
      `revenant:particlesOuter${particleSuffix}`,
      particlesOuter
    );
  }

  getPooledGeometry(`revenant:neckCore${suffix}`, () =>
    buildRevenantNeckGeometry({ detail })
  );
  getPooledGeometry(`revenant:upperArm${suffix}`, () =>
    buildRevenantUpperArmGeometry({ detail })
  );
  getPooledGeometry(`revenant:forearm${suffix}`, () =>
    buildRevenantForearmGeometry({ detail })
  );
  getPooledGeometry(`revenant:shoulderRag${suffix}`, () =>
    buildRevenantShoulderRagGeometry({ detail })
  );
  getPooledGeometry(`revenant:legShadow${suffix}`, () =>
    buildRevenantLegShadowGeometry({ detail })
  );

  for (const sign of [-1, 1]) {
    const capSide = sign < 0 ? 'Left' : 'Right';
    getPooledGeometry(`revenant:hand${capSide}${suffix}`, () =>
      buildRevenantHandGeometry(sign, { detail })
    );
  }

  return { suffix, particleSuffix };
}

const REVENANT_VORTEX_CLOUD_MIN_Y = 0.12;
const REVENANT_VORTEX_CLOUD_SPAN_Y = 1.96;
const REVENANT_VORTEX_TWO_PI = Math.PI * 2;

function createRevenantVortexGeometry(templateGeo, qualityPreset) {
  if (!templateGeo) return null;
  const srcPosAttr = templateGeo.getAttribute('position');
  const srcColAttr = templateGeo.getAttribute('color');
  const srcPhaseAttr = templateGeo.getAttribute('aPhase');
  if (!srcPosAttr || !srcColAttr || !srcPhaseAttr) {
    return templateGeo;
  }

  const positions = new Float32Array(srcPosAttr.array);
  const colors = new Float32Array(srcColAttr.array);
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  if (typeof posAttr.setUsage === 'function') {
    posAttr.setUsage(THREE.DynamicDrawUsage);
  }
  if (typeof colAttr.setUsage === 'function') {
    colAttr.setUsage(THREE.DynamicDrawUsage);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.boundingBox = new THREE.Box3(
    new THREE.Vector3(-0.9, 0.05, -0.9),
    new THREE.Vector3(0.9, 2.2, 0.9)
  );
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.12, 0), 1.4);
  geo.userData = {
    isRevenantVortexBuffer: true,
    vortexTier: normalizeQualityPreset(qualityPreset),
    vortexDirty: true,
    vortexSource: {
      count: srcPhaseAttr.count,
      basePos: srcPosAttr.array,
      baseCol: srcColAttr.array,
      phases: srcPhaseAttr.array,
    },
  };
  return geo;
}

export function resetRevenantVortexGeometry(vortexGeo) {
  const src = vortexGeo?.userData?.vortexSource;
  if (!src) return false;
  const posAttr = vortexGeo.getAttribute('position');
  const colAttr = vortexGeo.getAttribute('color');
  if (posAttr?.array && src.basePos && posAttr.array.length === src.basePos.length) {
    posAttr.array.set(src.basePos);
    posAttr.needsUpdate = true;
  }
  if (colAttr?.array && src.baseCol && colAttr.array.length === src.baseCol.length) {
    colAttr.array.set(src.baseCol);
    colAttr.needsUpdate = true;
  }
  vortexGeo.userData.vortexDirty = true;
  return true;
}

export function updateRevenantVortexGeometry(
  vortexGeo,
  spectralTime = 0,
  alertBoost = 0,
  motionScale = 1.0
) {
  const src = vortexGeo?.userData?.vortexSource;
  if (!src) return false;
  const posAttr = vortexGeo.getAttribute('position');
  const colAttr = vortexGeo.getAttribute('color');
  if (!posAttr?.array || !colAttr?.array) return false;

  const posArr = posAttr.array;
  const colArr = colAttr.array;
  const { basePos, baseCol, phases, count } = src;

  const safeBoost = alertBoost < 0 ? 0 : alertBoost > 1 ? 1 : alertBoost;
  const safeMotion = motionScale < 0 ? 0 : motionScale;
  const speedMotion = safeMotion > 0.2 ? safeMotion : 0.2;
  const moteSpeed = (0.18 + safeBoost * 0.14) * speedMotion;
  const timeOffset = spectralTime * moteSpeed;
  const swirlRadius = (0.045 + 0.032 * safeBoost) * safeMotion;
  const fadeGain = 0.88 + 0.28 * safeBoost;

  for (let i = 0; i < count; i += 1) {
    const phase = phases[i];
    const rawLife = phase + timeOffset;
    const moteLife = rawLife - Math.floor(rawLife);
    const i3 = i * 3;

    const rawRelY = (basePos[i3 + 1] - REVENANT_VORTEX_CLOUD_MIN_Y) + moteLife * REVENANT_VORTEX_CLOUD_SPAN_Y;
    const wrappedRelY =
      rawRelY - Math.floor(rawRelY / REVENANT_VORTEX_CLOUD_SPAN_Y) * REVENANT_VORTEX_CLOUD_SPAN_Y;
    const targetY = wrappedRelY + REVENANT_VORTEX_CLOUD_MIN_Y;

    const swirlAngle = (moteLife + phase) * REVENANT_VORTEX_TWO_PI;
    const moteFade = Math.sin(moteLife * Math.PI);
    const brightness = moteFade * fadeGain;

    posArr[i3] = basePos[i3] + Math.cos(swirlAngle) * swirlRadius;
    posArr[i3 + 1] = targetY;
    posArr[i3 + 2] = basePos[i3 + 2] + Math.sin(swirlAngle) * swirlRadius;

    const r = baseCol[i3] * brightness;
    const g = baseCol[i3 + 1] * brightness;
    const b = baseCol[i3 + 2] * brightness;
    colArr[i3] = r > 1 ? 1 : r;
    colArr[i3 + 1] = g > 1 ? 1 : g;
    colArr[i3 + 2] = b > 1 ? 1 : b;
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  vortexGeo.userData.vortexDirty = false;
  return true;
}

function getMeshGeometryForPreset(enemyType, baseKey, qualityPreset) {
  const normalizedPreset = normalizeQualityPreset(qualityPreset);
  const detail = getDetailLevelForPreset(normalizedPreset);

  if (
    baseKey === 'revenant:particlesInner' ||
    baseKey === 'revenant:particlesOuter'
  ) {
    ensureRevenantPooledGeometries(normalizedPreset);
    return enemyGeoPool.get(`${baseKey}:${normalizedPreset}`) || null;
  }

  if (enemyType === 'wraith') {
    ensureWraithPooledGeometries(normalizedPreset);
    return enemyGeoPool.get(`${baseKey}:${detail}`) || null;
  }
  if (enemyType === 'phantom') {
    ensurePhantomPooledGeometries(normalizedPreset);
    return enemyGeoPool.get(`${baseKey}:${detail}`) || null;
  }
  if (enemyType === 'revenant') {
    ensureRevenantPooledGeometries(normalizedPreset);
    return enemyGeoPool.get(`${baseKey}:${detail}`) || null;
  }
  return null;
}

function createEnemyMaterials(enemyType, preset, useLambert) {
  const joints = getPooledTieredMaterial(
    'shared:joints',
    {
      color: ENEMY_PALETTE.joints,
      roughness: 0.9,
      metalness: 0.12,
    },
    { useLambert, lambertColorLift: 0.03 }
  );

  if (enemyType === 'wraith') {
    const chassis = getPooledTieredMaterial(
      'wraith:chassis',
      {
        color: preset.chassis,
        roughness: 0.94,
        metalness: 0.02,
        side: THREE.DoubleSide,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.03 }
    );

    const plating = getPooledTieredMaterial(
      'wraith:plating',
      {
        color: preset.plating,
        roughness: 0.72,
        metalness: 0.04,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.04 }
    );

    const spines = getPooledTieredMaterial(
      'wraith:spines',
      {
        color: preset.spines,
        roughness: 0.9,
        metalness: 0.02,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.03 }
    );

    const hardware = getPooledTieredMaterial(
      'wraith:hardware',
      {
        color: preset.hardware,
        emissive: 0x1e3a52,
        emissiveIntensity: 0.36,
        roughness: 0.85,
        metalness: 0.0,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.04 }
    );

    const sensor = createTieredMaterial(
      {
        color: preset.sensorNormal,
        emissive: preset.sensorNormal,
        emissiveIntensity: 0.85,
        roughness: 0.25,
        metalness: 0.05,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.08 }
    );

    return { chassis, plating, joints, spines, hardware, sensor };
  }

  if (enemyType === 'phantom') {
    const chassis = getPooledTieredMaterial(
      'phantom:chassis',
      {
        color: preset.chassis,
        roughness: 0.96,
        metalness: 0.01,
        side: THREE.DoubleSide,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.04 }
    );

    const plating = getPooledTieredMaterial(
      'phantom:plating',
      {
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.02,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.03 }
    );

    const spines = getPooledTieredMaterial(
      'phantom:spines',
      {
        color: preset.spines,
        roughness: 0.96,
        metalness: 0.0,
        side: THREE.DoubleSide,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.03 }
    );

    const sensor = createTieredMaterial(
      {
        color: preset.sensorNormal,
        emissive: preset.sensorNormal,
        emissiveIntensity: 0.32,
        roughness: 0.42,
        metalness: 0.04,
        vertexColors: true,
      },
      { useLambert, lambertColorLift: 0.06 }
    );

    return { chassis, plating, joints, spines, hardware: chassis, sensor };
  }

  const chassis = getPooledTieredMaterial(
    'revenant:chassis',
    {
      color: preset.chassis,
      roughness: 0.88,
      metalness: 0.04,
      transparent: false,
      vertexColors: true,
    },
    { useLambert, lambertColorLift: 0.03 }
  );

  const plating = getPooledTieredMaterial(
    'revenant:plating',
    {
      color: preset.plating,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexColors: true,
    },
    { useLambert, lambertColorLift: 0.04 }
  );

  const spines = getPooledTieredMaterial(
    'revenant:spines',
    {
      color: preset.spines,
      emissive: 0x160e2a,
      emissiveIntensity: 0.4,
      roughness: 0.8,
      metalness: 0.0,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexColors: true,
    },
    { useLambert, lambertColorLift: 0.04 }
  );

  const particleUniforms = {
    uTime: { value: 0 },
    uMotionScale: { value: 1 },
    uAlertBoost: { value: 0 },
  };
  const moteTex = getRevenantMoteTexture();
  const hardware = new THREE.PointsMaterial({
    color: 0xffffff,
    map: moteTex,
    alphaTest: 0.01,
    size: 0.088,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  hardware.userData.particleUniforms = particleUniforms;

  const sensor = createTieredMaterial(
    {
      color: preset.sensorNormal,
      emissive: preset.sensorNormal,
      emissiveIntensity: 0.95,
      roughness: 0.22,
      metalness: 0.04,
      vertexColors: true,
    },
    { useLambert, lambertColorLift: 0.08 }
  );

  return { chassis, plating, joints, spines, hardware, sensor, particleUniforms };
}

function buildWraithRig(
  rigScaleGroup,
  mats,
  sensorLightEnabled,
  preset,
  config,
  qualityPreset
) {
  const hipHeight = 1.08;
  const lowerRobeOffsetY = 0.04;
  const neckPivotOffsetY = 0.71;
  const headPivotOffsetY = 0.2;
  const shoulderOffsetY = 0.675;

  const suffix = ensureWraithPooledGeometries(qualityPreset);

  const torsoGeo = enemyGeoPool.get(`wraith:torsoSkin${suffix}`);
  const neckGeo = enemyGeoPool.get(`wraith:neckSkin${suffix}`);
  const headGeo = enemyGeoPool.get(`wraith:headSkin${suffix}`);
  const eyesGeo = enemyGeoPool.get(`wraith:eyes${suffix}`);
  const robeTorsoGeo = enemyGeoPool.get(`wraith:robeTorso${suffix}`);
  const robeVeilUpperGeo = enemyGeoPool.get(`wraith:robeVeilUpper${suffix}`);
  const robeSkirtGeo = enemyGeoPool.get(`wraith:robeSkirt${suffix}`);
  const mistVeilGeo = enemyGeoPool.get(`wraith:mistVeil${suffix}`);
  const mistTendrilGeo = enemyGeoPool.get(`wraith:mistTendril${suffix}`);

  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.name = 'maze-enemy-upper-body';
  upperBodyPivot.position.set(0, hipHeight, 0);
  rigScaleGroup.add(upperBodyPivot);

  const legPivots = { left: null, right: null };
  const tendrilOffsets = [-0.11, 0.11];
  for (let i = 0; i < tendrilOffsets.length; i += 1) {
    const sideTag = i === 0 ? 'left' : 'right';
    const legPivot = new THREE.Group();
    legPivot.name = `maze-enemy-leg-pivot-${sideTag}`;
    legPivot.position.set(tendrilOffsets[i], 0.02, 0.02);
    upperBodyPivot.add(legPivot);
    legPivots[sideTag] = legPivot;

    const tendril = new THREE.Mesh(mistTendrilGeo, mats.hardware);
    tendril.name = `maze-enemy-wraith-mist-tendril-${sideTag}`;
    if (i === 1) {
      tendril.rotation.y = Math.PI * 0.65;
    }
    tendril.renderOrder = 2;
    tendril.userData.geoPoolKey = 'wraith:mistTendril';
    legPivot.add(tendril);
  }

  const torsoMesh = new THREE.Mesh(torsoGeo, mats.plating);
  torsoMesh.name = 'maze-enemy-wraith-torso';
  torsoMesh.userData.geoPoolKey = 'wraith:torsoSkin';
  upperBodyPivot.add(torsoMesh);

  const robeUpperMesh = new THREE.Mesh(robeTorsoGeo, mats.chassis);
  robeUpperMesh.name = 'maze-enemy-wraith-robe-upper';
  robeUpperMesh.userData.geoPoolKey = 'wraith:robeTorso';
  upperBodyPivot.add(robeUpperMesh);

  const robeVeilUpperMesh = new THREE.Mesh(robeVeilUpperGeo, mats.spines);
  robeVeilUpperMesh.name = 'maze-enemy-wraith-veil-upper';
  robeVeilUpperMesh.renderOrder = 2;
  robeVeilUpperMesh.userData.geoPoolKey = 'wraith:robeVeilUpper';
  upperBodyPivot.add(robeVeilUpperMesh);

  const lowerRobePivot = new THREE.Group();
  lowerRobePivot.name = 'maze-enemy-wraith-lower-robe-pivot';
  lowerRobePivot.position.set(0, lowerRobeOffsetY, 0);
  upperBodyPivot.add(lowerRobePivot);

  const robeSkirtMesh = new THREE.Mesh(robeSkirtGeo, mats.chassis);
  robeSkirtMesh.name = 'maze-enemy-wraith-robe-skirt';
  robeSkirtMesh.userData.geoPoolKey = 'wraith:robeSkirt';
  lowerRobePivot.add(robeSkirtMesh);

  const mistSkirtMesh = new THREE.Mesh(mistVeilGeo, mats.hardware);
  mistSkirtMesh.name = 'maze-enemy-wraith-mist-skirt';
  mistSkirtMesh.renderOrder = 2;
  mistSkirtMesh.userData.geoPoolKey = 'wraith:mistVeil';
  lowerRobePivot.add(mistSkirtMesh);

  const neckPivot = new THREE.Group();
  neckPivot.name = 'maze-enemy-wraith-neck-pivot';
  neckPivot.position.set(0, neckPivotOffsetY, -0.015);
  upperBodyPivot.add(neckPivot);

  const neckMesh = new THREE.Mesh(neckGeo, mats.plating);
  neckMesh.name = 'maze-enemy-wraith-neck';
  neckMesh.userData.geoPoolKey = 'wraith:neckSkin';
  neckPivot.add(neckMesh);

  const headPivot = new THREE.Group();
  headPivot.name = 'maze-enemy-head-pivot';
  headPivot.position.set(0, headPivotOffsetY, -0.012);
  neckPivot.add(headPivot);

  const headMesh = new THREE.Mesh(headGeo, mats.plating);
  headMesh.name = 'maze-enemy-wraith-head';
  headMesh.userData.geoPoolKey = 'wraith:headSkin';
  headPivot.add(headMesh);

  const sensorMesh = new THREE.Mesh(eyesGeo, mats.sensor);
  sensorMesh.name = 'maze-enemy-sensor-eye';
  sensorMesh.userData.geoPoolKey = 'wraith:eyes';
  headPivot.add(sensorMesh);

  let sensorLight = null;
  if (sensorLightEnabled) {
    sensorLight = new THREE.PointLight(
      preset.sensorNormal,
      config.lightIntensity,
      config.lightDistance,
      2
    );
    sensorLight.name = 'maze-enemy-sensor-light';
    sensorLight.position.set(0, 0.145, -0.24);
    headPivot.add(sensorLight);
  }

  const armPivots = { left: null, right: null };
  const elbowPivots = { left: null, right: null };
  const wristPivots = { left: null, right: null };
  const signs = [-1, 1];

  for (let i = 0; i < signs.length; i += 1) {
    const sign = signs[i];
    const sideTag = sign < 0 ? 'left' : 'right';
    const capSide = sign < 0 ? 'Left' : 'Right';

    const upperArmGeo = enemyGeoPool.get(`wraith:upperArm${capSide}${suffix}`);
    const forearmGeo = enemyGeoPool.get(`wraith:forearm${capSide}${suffix}`);
    const clawHandGeo = enemyGeoPool.get(`wraith:clawHand${capSide}${suffix}`);

    const armPivot = new THREE.Group();
    armPivot.name = `maze-enemy-arm-pivot-${sideTag}`;
    armPivot.position.set(sign * 0.215, shoulderOffsetY, -0.005);
    upperBodyPivot.add(armPivot);
    armPivots[sideTag] = armPivot;

    const upperArmMesh = new THREE.Mesh(upperArmGeo, mats.plating);
    upperArmMesh.name = `maze-enemy-wraith-upper-arm-${sideTag}`;
    upperArmMesh.userData.geoPoolKey = `wraith:upperArm${capSide}`;
    armPivot.add(upperArmMesh);

    const elbowPivot = new THREE.Group();
    elbowPivot.name = `maze-enemy-elbow-pivot-${sideTag}`;
    elbowPivot.position.set(sign * 0.008, -0.42, 0);
    armPivot.add(elbowPivot);
    elbowPivots[sideTag] = elbowPivot;

    const forearmMesh = new THREE.Mesh(forearmGeo, mats.plating);
    forearmMesh.name = `maze-enemy-wraith-forearm-${sideTag}`;
    forearmMesh.userData.geoPoolKey = `wraith:forearm${capSide}`;
    elbowPivot.add(forearmMesh);

    const wristPivot = new THREE.Group();
    wristPivot.name = `maze-enemy-wrist-pivot-${sideTag}`;
    wristPivot.position.set(sign * 0.003, -0.44, 0);
    elbowPivot.add(wristPivot);
    wristPivots[sideTag] = wristPivot;

    const clawHandMesh = new THREE.Mesh(clawHandGeo, mats.plating);
    clawHandMesh.name = `maze-enemy-wraith-claw-hand-${sideTag}`;
    clawHandMesh.userData.geoPoolKey = `wraith:clawHand${capSide}`;
    wristPivot.add(clawHandMesh);
  }

  return {
    scaleGroup: rigScaleGroup,
    upperBodyPivot,
    lowerRobePivot,
    neckPivot,
    headPivot,
    leftLegPivot: legPivots.left,
    rightLegPivot: legPivots.right,
    leftArmPivot: armPivots.left,
    rightArmPivot: armPivots.right,
    leftElbowPivot: elbowPivots.left,
    rightElbowPivot: elbowPivots.right,
    leftWristPivot: wristPivots.left,
    rightWristPivot: wristPivots.right,
    sensorMesh,
    sensorLight,
    eyeMat: mats.sensor,
    palette: preset,
    materials: mats,
    restPose: {
      hipHeight,
      lowerRobeOffsetY,
      neckPivotOffsetY,
      shoulderOffsetY,
      headPivotOffsetY,
    },
  };
}

function buildPhantomRig(
  rigScaleGroup,
  mats,
  sensorLightEnabled,
  preset,
  config,
  qualityPreset
) {
  const hipHeight = 0.948;
  const neckPivotOffsetY = 0.62;
  const headPivotOffsetY = 0.14;
  const leftShoulderOffsetY = 0.545;
  const rightShoulderOffsetY = 0.6;

  const suffix = ensurePhantomPooledGeometries(qualityPreset);

  const torsoFleshGeo = enemyGeoPool.get(`phantom:torsoFlesh${suffix}`);
  const torsoClothesGeo = enemyGeoPool.get(`phantom:torsoClothes${suffix}`);
  const neckGeo = enemyGeoPool.get(`phantom:neckFlesh${suffix}`);
  const headGeo = enemyGeoPool.get(`phantom:headFlesh${suffix}`);
  const hairGeo = enemyGeoPool.get(`phantom:headHair${suffix}`);
  const eyesGeo = enemyGeoPool.get(`phantom:eyes${suffix}`);
  const sleeveRagGeo = enemyGeoPool.get(`phantom:sleeveRag${suffix}`);
  const thighTrouserGeo = enemyGeoPool.get(`phantom:thighTrouser${suffix}`);

  const legPivots = { left: null, right: null };
  const kneePivots = { left: null, right: null };
  const legSpecs = [
    { sideTag: 'left', capSide: 'Left', isRight: false, x: -0.145, z: 0.02, rotZ: -0.04 },
    { sideTag: 'right', capSide: 'Right', isRight: true, x: 0.155, z: -0.01, rotZ: 0.025 },
  ];

  for (let i = 0; i < legSpecs.length; i += 1) {
    const spec = legSpecs[i];
    const shinFootGeo = enemyGeoPool.get(`phantom:shinFoot${spec.capSide}${suffix}`);

    const legPivot = new THREE.Group();
    legPivot.name = `maze-enemy-leg-pivot-${spec.sideTag}`;
    legPivot.position.set(spec.x, hipHeight, spec.z);
    legPivot.rotation.z = spec.rotZ;
    rigScaleGroup.add(legPivot);
    legPivots[spec.sideTag] = legPivot;

    const thighMesh = new THREE.Mesh(thighTrouserGeo, mats.chassis);
    thighMesh.name = `maze-enemy-phantom-thigh-${spec.sideTag}`;
    if (spec.isRight) thighMesh.rotation.y = 0.28;
    thighMesh.userData.geoPoolKey = 'phantom:thighTrouser';
    legPivot.add(thighMesh);

    const kneePivot = new THREE.Group();
    kneePivot.name = `maze-enemy-knee-pivot-${spec.sideTag}`;
    kneePivot.position.set(0, -0.44, 0);
    kneePivot.rotation.x = spec.isRight ? -0.06 : -0.14;
    legPivot.add(kneePivot);
    kneePivots[spec.sideTag] = kneePivot;

    const shinMesh = new THREE.Mesh(shinFootGeo, mats.plating);
    shinMesh.name = `maze-enemy-phantom-shin-${spec.sideTag}`;
    shinMesh.userData.geoPoolKey = `phantom:shinFoot${spec.capSide}`;
    kneePivot.add(shinMesh);
  }

  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.name = 'maze-enemy-upper-body';
  upperBodyPivot.position.set(0, hipHeight, 0);
  upperBodyPivot.rotation.set(-0.14, 0.05, -0.055);
  rigScaleGroup.add(upperBodyPivot);

  const torsoFleshMesh = new THREE.Mesh(torsoFleshGeo, mats.plating);
  torsoFleshMesh.name = 'maze-enemy-phantom-flesh';
  torsoFleshMesh.userData.geoPoolKey = 'phantom:torsoFlesh';
  upperBodyPivot.add(torsoFleshMesh);

  const torsoClothesMesh = new THREE.Mesh(torsoClothesGeo, mats.chassis);
  torsoClothesMesh.name = 'maze-enemy-phantom-torso';
  torsoClothesMesh.userData.geoPoolKey = 'phantom:torsoClothes';
  upperBodyPivot.add(torsoClothesMesh);

  const neckPivot = new THREE.Group();
  neckPivot.name = 'maze-enemy-phantom-neck-pivot';
  neckPivot.position.set(0.01, neckPivotOffsetY, -0.018);
  neckPivot.rotation.set(-0.12, -0.03, 0.085);
  upperBodyPivot.add(neckPivot);

  const neckMesh = new THREE.Mesh(neckGeo, mats.plating);
  neckMesh.name = 'maze-enemy-phantom-neck';
  neckMesh.userData.geoPoolKey = 'phantom:neckFlesh';
  neckPivot.add(neckMesh);

  const headPivot = new THREE.Group();
  headPivot.name = 'maze-enemy-head-pivot';
  headPivot.position.set(0.008, headPivotOffsetY, -0.012);
  headPivot.rotation.set(0.1, 0.02, -0.11);
  neckPivot.add(headPivot);

  const headMesh = new THREE.Mesh(headGeo, mats.plating);
  headMesh.name = 'maze-enemy-phantom-head';
  headMesh.userData.geoPoolKey = 'phantom:headFlesh';
  headPivot.add(headMesh);

  const hairMesh = new THREE.Mesh(hairGeo, mats.spines);
  hairMesh.name = 'maze-enemy-phantom-hair';
  hairMesh.userData.geoPoolKey = 'phantom:headHair';
  headPivot.add(hairMesh);

  const sensorMesh = new THREE.Mesh(eyesGeo, mats.sensor);
  sensorMesh.name = 'maze-enemy-sensor-eye';
  sensorMesh.userData.geoPoolKey = 'phantom:eyes';
  headPivot.add(sensorMesh);

  let sensorLight = null;
  if (sensorLightEnabled) {
    sensorLight = new THREE.PointLight(
      preset.sensorNormal,
      config.lightIntensity,
      config.lightDistance,
      2
    );
    sensorLight.name = 'maze-enemy-sensor-light';
    sensorLight.position.set(0, 0.125, -0.22);
    headPivot.add(sensorLight);
  }

  const armPivots = { left: null, right: null };
  const elbowPivots = { left: null, right: null };
  const wristPivots = { left: null, right: null };
  const armSpecs = [
    {
      sign: -1,
      sideTag: 'left',
      capSide: 'Left',
      posX: -0.205,
      posY: leftShoulderOffsetY,
      posZ: 0.02,
      armRotZ: -0.06,
      elbowRotX: 0.24,
      sleeveRotZ: 0.06,
      sleeveRotY: 0.2,
    },
    {
      sign: 1,
      sideTag: 'right',
      capSide: 'Right',
      posX: 0.215,
      posY: rightShoulderOffsetY,
      posZ: -0.015,
      armRotZ: 0.06,
      elbowRotX: 0.58,
      sleeveRotZ: -0.05,
      sleeveRotY: -0.35,
    },
  ];

  for (let i = 0; i < armSpecs.length; i += 1) {
    const spec = armSpecs[i];
    const upperArmGeo = enemyGeoPool.get(`phantom:upperArm${spec.capSide}${suffix}`);
    const forearmGeo = enemyGeoPool.get(`phantom:forearm${spec.capSide}${suffix}`);
    const handGeo = enemyGeoPool.get(`phantom:hand${spec.capSide}${suffix}`);

    const armPivot = new THREE.Group();
    armPivot.name = `maze-enemy-arm-pivot-${spec.sideTag}`;
    armPivot.position.set(spec.posX, spec.posY, spec.posZ);
    armPivot.rotation.z = spec.armRotZ;
    upperBodyPivot.add(armPivot);
    armPivots[spec.sideTag] = armPivot;

    const upperArmMesh = new THREE.Mesh(upperArmGeo, mats.plating);
    upperArmMesh.name = `maze-enemy-phantom-upper-arm-${spec.sideTag}`;
    upperArmMesh.userData.geoPoolKey = `phantom:upperArm${spec.capSide}`;
    armPivot.add(upperArmMesh);

    const sleeveMesh = new THREE.Mesh(sleeveRagGeo, mats.chassis);
    sleeveMesh.name = `maze-enemy-phantom-sleeve-${spec.sideTag}`;
    sleeveMesh.rotation.set(0, spec.sleeveRotY, spec.sleeveRotZ);
    sleeveMesh.userData.geoPoolKey = 'phantom:sleeveRag';
    armPivot.add(sleeveMesh);

    const elbowPivot = new THREE.Group();
    elbowPivot.name = `maze-enemy-elbow-pivot-${spec.sideTag}`;
    elbowPivot.position.set(spec.sign * 0.008, -0.37, 0);
    elbowPivot.rotation.x = spec.elbowRotX;
    armPivot.add(elbowPivot);
    elbowPivots[spec.sideTag] = elbowPivot;

    const forearmMesh = new THREE.Mesh(forearmGeo, mats.plating);
    forearmMesh.name = `maze-enemy-phantom-forearm-${spec.sideTag}`;
    forearmMesh.userData.geoPoolKey = `phantom:forearm${spec.capSide}`;
    elbowPivot.add(forearmMesh);

    const wristPivot = new THREE.Group();
    wristPivot.name = `maze-enemy-wrist-pivot-${spec.sideTag}`;
    wristPivot.position.set(spec.sign * 0.003, -0.39, 0);
    elbowPivot.add(wristPivot);
    wristPivots[spec.sideTag] = wristPivot;

    const handMesh = new THREE.Mesh(handGeo, mats.plating);
    handMesh.name = `maze-enemy-phantom-hand-${spec.sideTag}`;
    handMesh.userData.geoPoolKey = `phantom:hand${spec.capSide}`;
    wristPivot.add(handMesh);
  }

  return {
    scaleGroup: rigScaleGroup,
    upperBodyPivot,
    neckPivot,
    headPivot,
    leftLegPivot: legPivots.left,
    rightLegPivot: legPivots.right,
    leftKneePivot: kneePivots.left,
    rightKneePivot: kneePivots.right,
    leftArmPivot: armPivots.left,
    rightArmPivot: armPivots.right,
    leftElbowPivot: elbowPivots.left,
    rightElbowPivot: elbowPivots.right,
    leftWristPivot: wristPivots.left,
    rightWristPivot: wristPivots.right,
    sensorMesh,
    sensorLight,
    eyeMat: mats.sensor,
    palette: preset,
    materials: mats,
    restPose: {
      hipHeight,
      neckPivotOffsetY,
      headPivotOffsetY,
      leftShoulderOffsetY,
      rightShoulderOffsetY,
    },
  };
}

function buildRevenantRig(
  rigScaleGroup,
  mats,
  sensorLightEnabled,
  preset,
  config,
  qualityPreset
) {
  const hipHeight = 1.05;
  const neckPivotOffsetY = 0.65;
  const headPivotOffsetY = 0.185;
  const leftShoulderOffsetY = 0.625;
  const rightShoulderOffsetY = 0.555;

  const { suffix, particleSuffix } = ensureRevenantPooledGeometries(qualityPreset);

  const torsoCoreGeo = enemyGeoPool.get(`revenant:torsoCore${suffix}`);
  const torsoShroudGeo = enemyGeoPool.get(`revenant:torsoShroud${suffix}`);
  const neckGeo = enemyGeoPool.get(`revenant:neckCore${suffix}`);
  const headCoreGeo = enemyGeoPool.get(`revenant:headCore${suffix}`);
  const headVeilGeo = enemyGeoPool.get(`revenant:headVeil${suffix}`);
  const eyesGeo = enemyGeoPool.get(`revenant:eyes${suffix}`);
  const upperArmGeo = enemyGeoPool.get(`revenant:upperArm${suffix}`);
  const forearmGeo = enemyGeoPool.get(`revenant:forearm${suffix}`);
  const shoulderRagGeo = enemyGeoPool.get(`revenant:shoulderRag${suffix}`);
  const legShadowGeo = enemyGeoPool.get(`revenant:legShadow${suffix}`);
  const particlesInnerTemplate = enemyGeoPool.get(`revenant:particlesInner${particleSuffix}`);
  const particlesOuterTemplate = enemyGeoPool.get(`revenant:particlesOuter${particleSuffix}`);
  const particlesInnerGeo = createRevenantVortexGeometry(particlesInnerTemplate, qualityPreset);
  const particlesOuterGeo = createRevenantVortexGeometry(particlesOuterTemplate, qualityPreset);

  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.name = 'maze-enemy-upper-body';
  upperBodyPivot.position.set(0, hipHeight, 0);
  upperBodyPivot.rotation.set(-0.11, 0.0, 0.035);
  rigScaleGroup.add(upperBodyPivot);

  const legPivots = { left: null, right: null };
  const legSpecs = [
    { sideTag: 'left', x: -0.17, z: 0.015, rotY: 0.14, rotZ: -0.04 },
    { sideTag: 'right', x: 0.17, z: -0.01, rotY: -0.22, rotZ: 0.035 },
  ];
  for (let i = 0; i < legSpecs.length; i += 1) {
    const spec = legSpecs[i];
    const legPivot = new THREE.Group();
    legPivot.name = `maze-enemy-leg-pivot-${spec.sideTag}`;
    legPivot.position.set(spec.x, 0, spec.z);
    legPivot.rotation.z = spec.rotZ;
    upperBodyPivot.add(legPivot);
    legPivots[spec.sideTag] = legPivot;

    const legMesh = new THREE.Mesh(legShadowGeo, mats.chassis);
    legMesh.name = `maze-enemy-revenant-leg-${spec.sideTag}`;
    legMesh.rotation.y = spec.rotY;
    legMesh.userData.geoPoolKey = 'revenant:legShadow';
    legPivot.add(legMesh);
  }

  const torsoMesh = new THREE.Mesh(torsoCoreGeo, mats.chassis);
  torsoMesh.name = 'maze-enemy-revenant-torso';
  torsoMesh.userData.geoPoolKey = 'revenant:torsoCore';
  upperBodyPivot.add(torsoMesh);

  const shroudPivot = new THREE.Group();
  shroudPivot.name = 'maze-enemy-revenant-shroud-pivot';
  upperBodyPivot.add(shroudPivot);

  const shroudMesh = new THREE.Mesh(torsoShroudGeo, mats.plating);
  shroudMesh.name = 'maze-enemy-revenant-shroud';
  shroudMesh.renderOrder = 2;
  shroudMesh.userData.geoPoolKey = 'revenant:torsoShroud';
  shroudPivot.add(shroudMesh);

  const neckPivot = new THREE.Group();
  neckPivot.name = 'maze-enemy-revenant-neck-pivot';
  neckPivot.position.set(0.014, neckPivotOffsetY, -0.042);
  neckPivot.rotation.set(-0.16, 0.0, -0.09);
  upperBodyPivot.add(neckPivot);

  const neckMesh = new THREE.Mesh(neckGeo, mats.chassis);
  neckMesh.name = 'maze-enemy-revenant-neck';
  neckMesh.userData.geoPoolKey = 'revenant:neckCore';
  neckPivot.add(neckMesh);

  const headPivot = new THREE.Group();
  headPivot.name = 'maze-enemy-head-pivot';
  headPivot.position.set(0.018, headPivotOffsetY, -0.052);
  headPivot.rotation.set(0.1, 0.0, 0.13);
  neckPivot.add(headPivot);

  const headMesh = new THREE.Mesh(headCoreGeo, mats.chassis);
  headMesh.name = 'maze-enemy-revenant-head';
  headMesh.userData.geoPoolKey = 'revenant:headCore';
  headPivot.add(headMesh);

  const veilMesh = new THREE.Mesh(headVeilGeo, mats.spines);
  veilMesh.name = 'maze-enemy-revenant-veil';
  veilMesh.renderOrder = 2;
  veilMesh.userData.geoPoolKey = 'revenant:headVeil';
  headPivot.add(veilMesh);

  const sensorMesh = new THREE.Mesh(eyesGeo, mats.sensor);
  sensorMesh.name = 'maze-enemy-sensor-eye';
  sensorMesh.userData.geoPoolKey = 'revenant:eyes';
  headPivot.add(sensorMesh);

  let sensorLight = null;
  if (sensorLightEnabled) {
    sensorLight = new THREE.PointLight(
      preset.sensorNormal,
      config.lightIntensity,
      config.lightDistance,
      2
    );
    sensorLight.name = 'maze-enemy-sensor-light';
    sensorLight.position.set(0, 0.145, -0.22);
    headPivot.add(sensorLight);
  }

  const armPivots = { left: null, right: null };
  const elbowPivots = { left: null, right: null };
  const wristPivots = { left: null, right: null };
  const armSpecs = [
    {
      sign: -1,
      sideTag: 'left',
      capSide: 'Left',
      posX: -0.26,
      posY: leftShoulderOffsetY,
      posZ: -0.02,
      armRotZ: -0.08,
      ragRotY: 0.25,
    },
    {
      sign: 1,
      sideTag: 'right',
      capSide: 'Right',
      posX: 0.24,
      posY: rightShoulderOffsetY,
      posZ: 0.015,
      armRotZ: 0.09,
      ragRotY: -0.35,
    },
  ];

  for (let i = 0; i < armSpecs.length; i += 1) {
    const spec = armSpecs[i];
    const handGeo = enemyGeoPool.get(`revenant:hand${spec.capSide}${suffix}`);

    const armPivot = new THREE.Group();
    armPivot.name = `maze-enemy-arm-pivot-${spec.sideTag}`;
    armPivot.position.set(spec.posX, spec.posY, spec.posZ);
    armPivot.rotation.z = spec.armRotZ;
    upperBodyPivot.add(armPivot);
    armPivots[spec.sideTag] = armPivot;

    const upperArmMesh = new THREE.Mesh(upperArmGeo, mats.chassis);
    upperArmMesh.name = `maze-enemy-revenant-upper-arm-${spec.sideTag}`;
    upperArmMesh.userData.geoPoolKey = 'revenant:upperArm';
    armPivot.add(upperArmMesh);

    const shoulderRagMesh = new THREE.Mesh(shoulderRagGeo, mats.plating);
    shoulderRagMesh.name = `maze-enemy-revenant-shoulder-rag-${spec.sideTag}`;
    shoulderRagMesh.rotation.y = spec.ragRotY;
    shoulderRagMesh.renderOrder = 2;
    shoulderRagMesh.userData.geoPoolKey = 'revenant:shoulderRag';
    armPivot.add(shoulderRagMesh);

    const elbowPivot = new THREE.Group();
    elbowPivot.name = `maze-enemy-elbow-pivot-${spec.sideTag}`;
    elbowPivot.position.set(0, -0.46, 0);
    elbowPivot.rotation.x = 0.3;
    armPivot.add(elbowPivot);
    elbowPivots[spec.sideTag] = elbowPivot;

    const forearmMesh = new THREE.Mesh(forearmGeo, mats.chassis);
    forearmMesh.name = `maze-enemy-revenant-forearm-${spec.sideTag}`;
    forearmMesh.userData.geoPoolKey = 'revenant:forearm';
    elbowPivot.add(forearmMesh);

    const wristPivot = new THREE.Group();
    wristPivot.name = `maze-enemy-wrist-pivot-${spec.sideTag}`;
    wristPivot.position.set(0, -0.49, 0);
    elbowPivot.add(wristPivot);
    wristPivots[spec.sideTag] = wristPivot;

    const handMesh = new THREE.Mesh(handGeo, mats.chassis);
    handMesh.name = `maze-enemy-revenant-hand-${spec.sideTag}`;
    handMesh.userData.geoPoolKey = `revenant:hand${spec.capSide}`;
    wristPivot.add(handMesh);
  }

  const particleInner = new THREE.Points(particlesInnerGeo, mats.hardware);
  particleInner.name = 'maze-enemy-revenant-particles-inner';
  particleInner.renderOrder = 3;
  particleInner.userData.geoPoolKey = 'revenant:particlesInner';
  particleInner.userData.vortexTier = normalizeQualityPreset(qualityPreset);
  rigScaleGroup.add(particleInner);

  const particleOuter = new THREE.Points(particlesOuterGeo, mats.hardware);
  particleOuter.name = 'maze-enemy-revenant-particles-outer';
  particleOuter.renderOrder = 3;
  particleOuter.userData.geoPoolKey = 'revenant:particlesOuter';
  particleOuter.userData.vortexTier = normalizeQualityPreset(qualityPreset);
  rigScaleGroup.add(particleOuter);

  return {
    scaleGroup: rigScaleGroup,
    upperBodyPivot,
    shroudPivot,
    neckPivot,
    headPivot,
    leftLegPivot: legPivots.left,
    rightLegPivot: legPivots.right,
    leftArmPivot: armPivots.left,
    rightArmPivot: armPivots.right,
    leftElbowPivot: elbowPivots.left,
    rightElbowPivot: elbowPivots.right,
    leftWristPivot: wristPivots.left,
    rightWristPivot: wristPivots.right,
    particleInner,
    particleOuter,
    particleUniforms: mats.particleUniforms || null,
    particleMat: mats.hardware,
    sensorMesh,
    sensorLight,
    eyeMat: mats.sensor,
    palette: preset,
    materials: mats,
    restPose: {
      hipHeight,
      neckPivotOffsetY,
      headPivotOffsetY,
      leftShoulderOffsetY,
      rightShoulderOffsetY,
    },
  };
}

/**
 * Builds a procedural 3D horror enemy character ('wraith', 'phantom', or 'revenant')
 * with Web-matched silhouette, vertex-baked AO, tiered materials, and articulated rig pivots.
 */
export function buildEnemy(options = {}) {
  const enemyType = normalizeEnemyType(options?.type);
  const preset = ENEMY_VISUAL_PRESETS[enemyType] || ENEMY_VISUAL_PRESETS.wraith;

  const archetypeRadius =
    ENEMY_ARCHETYPE_MODEL_RADII[enemyType] ?? DEFAULT_ENEMY_MODEL_CONFIG.radius;

  const config = {
    ...DEFAULT_ENEMY_MODEL_CONFIG,
    radius: archetypeRadius,
    lightIntensity: preset.lightIntensity,
    lightDistance: preset.lightDistance,
    ...(options?.config || {}),
  };

  const sensorLightEnabled =
    typeof options?.sensorLightEnabled === 'boolean'
      ? options.sensorLightEnabled
      : typeof config.sensorLightEnabled === 'boolean'
        ? config.sensorLightEnabled
        : true;

  const normalizedPreset = normalizeQualityPreset(
    options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
  );
  const useLambert = shouldUseLambertForPreset(normalizedPreset);
  const scaleFactor = Number.isFinite(options?.config?.scale)
    ? options.config.scale
    : 1;

  const root = new THREE.Group();
  root.name = `maze-enemy-root-${enemyType}-${options?.id || 'default'}`;
  root.visible = options?.visible !== false;

  const rigScaleGroup = new THREE.Group();
  rigScaleGroup.name = 'maze-enemy-scale-group';
  rigScaleGroup.scale.set(
    preset.scaleX * scaleFactor,
    preset.scaleY * scaleFactor,
    preset.scaleZ * scaleFactor
  );
  root.add(rigScaleGroup);

  const mats = createEnemyMaterials(enemyType, preset, useLambert);

  let rig;
  let modelHeight;

  if (enemyType === 'wraith') {
    rig = buildWraithRig(
      rigScaleGroup,
      mats,
      sensorLightEnabled,
      preset,
      config,
      normalizedPreset
    );
    modelHeight = 2.28 * preset.scaleY * scaleFactor;
  } else if (enemyType === 'phantom') {
    rig = buildPhantomRig(
      rigScaleGroup,
      mats,
      sensorLightEnabled,
      preset,
      config,
      normalizedPreset
    );
    modelHeight = 1.88 * preset.scaleY * scaleFactor;
  } else {
    rig = buildRevenantRig(
      rigScaleGroup,
      mats,
      sensorLightEnabled,
      preset,
      config,
      normalizedPreset
    );
    modelHeight = 2.14 * preset.scaleY * scaleFactor;
  }

  if (
    options?.position &&
    Number.isFinite(options.position.x) &&
    Number.isFinite(options.position.z)
  ) {
    root.position.set(
      options.position.x,
      Number.isFinite(options.position.y) ? options.position.y : 0,
      options.position.z
    );
  } else if (options?.maze && options?.spawnCell) {
    const worldPos = gridToWorld(
      options.spawnCell.row,
      options.spawnCell.col,
      options.maze
    );
    if (worldPos) {
      root.position.set(worldPos.x, 0, worldPos.z);
    }
  }

  if (Number.isFinite(options?.yaw)) {
    root.rotation.y = options.yaw;
  }

  root.userData = {
    isEnemy: true,
    isEnemyModel: true,
    enemyType,
    enemyId: options?.id || enemyType,
    id: options?.id || enemyType,
    height: modelHeight,
    radius: Number.isFinite(config.radius) ? config.radius : archetypeRadius,
    typePalette: preset,
    lightConfig: {
      intensity: config.lightIntensity,
      distance: config.lightDistance,
    },
    sensorLightEnabled: Boolean(sensorLightEnabled),
    watchersEyeRevealEnabled: false,
    qualityPreset: normalizedPreset,
    state: 'patrol',
    _visualState: null,
    _lastStatusOptions: null,
    rig,
  };

  root.traverse((node) => {
    if (node.isMesh) {
      node.castShadow = false;
      node.receiveShadow = false;
    }
  });

  return root;
}

/**
 * Dynamically enables or disables an enemy's localized ocular PointLight in place
 * without resetting AI state or rebuilding the enemy rig.
 */
export function setEnemySensorLightEnabled(enemyGroup, enabled) {
  const rig = enemyGroup?.userData?.rig;
  if (!rig) return false;
  const want = Boolean(enabled);
  enemyGroup.userData.sensorLightEnabled = want;
  const existing = rig.sensorLight;

  if (!want) {
    if (existing) {
      if (existing.parent) {
        existing.parent.remove(existing);
      }
      try {
        existing.dispose?.();
      } catch {
        // Ignore teardown error on lost GL context.
      }
      rig.sensorLight = null;
    }
    return false;
  }

  if (!existing && rig.headPivot) {
    const preset = enemyGroup.userData.typePalette || ENEMY_VISUAL_PRESETS.wraith;
    const lightCfg = enemyGroup.userData.lightConfig || {
      intensity: 1.5,
      distance: 7.5,
    };
    const light = new THREE.PointLight(
      preset.sensorNormal,
      lightCfg.intensity,
      lightCfg.distance,
      2
    );
    light.name = 'maze-enemy-sensor-light';
    if (enemyGroup.userData.enemyType === 'wraith') {
      light.position.set(0, 0.145, -0.24);
    } else if (enemyGroup.userData.enemyType === 'phantom') {
      light.position.set(0, 0.125, -0.22);
    } else {
      light.position.set(0, 0.145, -0.22);
    }
    rig.headPivot.add(light);
    rig.sensorLight = light;

    const prevState = enemyGroup.userData.state || 'patrol';
    const prevFlags = enemyGroup.userData._lastStatusOptions || null;
    enemyGroup.userData._visualState = null;
    updateEnemyVisualState(enemyGroup, prevState, prevFlags);
  }

  return Boolean(rig.sensorLight);
}

function ensureWatchersEyeRevealGroup(enemyGroup) {
  const rig = enemyGroup?.userData?.rig;
  if (!rig) return null;
  if (enemyGroup.userData.watchersEyeReveal) {
    return enemyGroup.userData.watchersEyeReveal;
  }

  const parent = rig.scaleGroup || enemyGroup;
  const group = new THREE.Group();
  group.name = 'maze-enemy-watchers-eye-reveal';
  group.visible = false;
  group.userData = { isWatchersEyeReveal: true };

  const hullGeo = getPooledGeometry(
    'shared:watchersEyeHull',
    () => new THREE.CapsuleGeometry(0.42, 1.05, 4, 10)
  );
  const hullMat = getPooledMaterial(
    'shared:watchersEyeHullMat',
    () =>
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.32,
        depthTest: false,
        depthWrite: false,
        fog: false,
      })
  );
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.name = 'watchers-eye-silhouette';
  hullMesh.position.y = 1.05;
  hullMesh.renderOrder = 60;
  hullMesh.castShadow = false;
  hullMesh.receiveShadow = false;
  hullMesh.userData = { isWatchersEyeReveal: true };
  group.add(hullMesh);

  const wireGeo = getPooledGeometry('shared:watchersEyeWire', () => {
    const cap = new THREE.CapsuleGeometry(0.45, 1.08, 4, 10);
    const edges = new THREE.EdgesGeometry(cap, 22);
    cap.dispose();
    return edges;
  });
  const wireMat = getPooledMaterial(
    'shared:watchersEyeWireMat',
    () =>
      new THREE.LineBasicMaterial({
        color: 0xf0abfc,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
        depthWrite: false,
        fog: false,
      })
  );
  const wireLines = new THREE.LineSegments(wireGeo, wireMat);
  wireLines.name = 'watchers-eye-wire';
  wireLines.position.y = 1.05;
  wireLines.renderOrder = 61;
  wireLines.userData = { isWatchersEyeReveal: true };
  group.add(wireLines);

  const ringGeo = getPooledGeometry(
    'shared:watchersEyeRing',
    () => new THREE.TorusGeometry(0.36, 0.032, 6, 20)
  );
  const ringMat = getPooledMaterial(
    'shared:watchersEyeRingMat',
    () =>
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
        depthWrite: false,
        fog: false,
      })
  );
  const beaconRing = new THREE.Mesh(ringGeo, ringMat);
  beaconRing.name = 'watchers-eye-beacon';
  beaconRing.position.y = 2.38;
  beaconRing.rotation.x = Math.PI / 2;
  beaconRing.renderOrder = 62;
  beaconRing.castShadow = false;
  beaconRing.receiveShadow = false;
  beaconRing.userData = { isWatchersEyeReveal: true };
  group.add(beaconRing);

  group.userData.hullMesh = hullMesh;
  group.userData.beaconRing = beaconRing;

  parent.add(group);
  enemyGroup.userData.watchersEyeReveal = group;
  return group;
}

/**
 * Toggles the Watcher's Eye through-wall spectral silhouette & beacon on an enemy.
 */
export function setEnemyWatchersEyeReveal(enemyGroup, revealed, elapsedSec = 0) {
  if (!enemyGroup?.userData?.rig) return false;
  const want = Boolean(revealed);
  enemyGroup.userData.watchersEyeRevealEnabled = want;
  const existing = enemyGroup.userData.watchersEyeReveal;

  if (!want) {
    if (existing) {
      existing.visible = false;
    }
    return false;
  }

  const revealGroup = existing || ensureWatchersEyeRevealGroup(enemyGroup);
  if (!revealGroup) return false;

  revealGroup.visible = true;
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const pulse = 1 + 0.12 * Math.sin(t * 5.4);
  if (revealGroup.userData?.beaconRing) {
    revealGroup.userData.beaconRing.scale.setScalar(pulse);
    revealGroup.userData.beaconRing.rotation.z = t * 1.8;
  }
  if (revealGroup.userData?.hullMesh) {
    const hullPulse = 1 + 0.03 * Math.sin(t * 4.2);
    revealGroup.userData.hullMesh.scale.set(hullPulse, 1, hullPulse);
  }
  return true;
}

const _tmpSlowColor = new THREE.Color();
const _tmpSlowEmissive = new THREE.Color();
const _tmpTemporalFrostTint = new THREE.Color(0x67e8f9);

/**
 * Updates an enemy's ocular sensor color, illumination, and Revenant particle state
 * based on AI alert and status effects.
 */
export function updateEnemyVisualState(enemyGroup, state = 'patrol', statusOptions = null) {
  if (!enemyGroup?.userData?.rig) return;

  const resolvedState = state || 'patrol';
  enemyGroup.userData.state = resolvedState;
  enemyGroup.userData._lastStatusOptions = statusOptions
    ? { ...statusOptions }
    : null;

  const isIncapacitated =
    Boolean(statusOptions?.incapacitated) || resolvedState === 'incapacitated';
  const isStunned = !isIncapacitated && Boolean(statusOptions?.stunned);
  const isSlowed =
    Boolean(statusOptions?.slowed) && !isStunned && !isIncapacitated;
  const presetSuffix = enemyGroup.userData.qualityPreset || '';
  const cacheKey = `${
    isIncapacitated
      ? `${resolvedState}:incapacitated`
      : isStunned
        ? `${resolvedState}:stunned`
        : isSlowed
          ? `${resolvedState}:slowed`
          : resolvedState
  }:${presetSuffix}`;

  if (enemyGroup.userData._visualState === cacheKey) {
    return;
  }

  const rig = enemyGroup.userData.rig;
  const { sensorMesh, sensorLight } = rig;
  if (!sensorMesh) return;

  const isWraith = enemyGroup.userData.enemyType === 'wraith';
  const isPhantom = enemyGroup.userData.enemyType === 'phantom';
  const isRevenant = enemyGroup.userData.enemyType === 'revenant';
  const preset = enemyGroup.userData.typePalette || ENEMY_VISUAL_PRESETS.wraith;

  let color;
  let emissive;
  let intensity;
  let eyeEmissiveIntensity;
  let deadEyeEmissiveIntensity;
  let revenantEyeEmissiveIntensity;
  let particleOpacity;

  if (isIncapacitated) {
    color = 0x5c3624;
    emissive = 0x3b1d12;
    intensity = 0.08;
    eyeEmissiveIntensity = 0.14;
    deadEyeEmissiveIntensity = 0.09;
    revenantEyeEmissiveIntensity = 0.14;
    particleOpacity = 0.2;
  } else if (isStunned) {
    color = 0x38bdf8;
    emissive = 0x0284c7;
    intensity = 0.25;
    eyeEmissiveIntensity = 0.35;
    deadEyeEmissiveIntensity = 0.2;
    revenantEyeEmissiveIntensity = 0.35;
    particleOpacity = 0.56;
  } else {
    switch (resolvedState) {
      case 'attack':
        color = 0xff0033;
        emissive = 0xff0022;
        intensity = 3.6;
        eyeEmissiveIntensity = 2.1;
        deadEyeEmissiveIntensity = 1.15;
        revenantEyeEmissiveIntensity = 2.25;
        particleOpacity = 0.94;
        break;
      case 'chase':
        color = preset.sensorChase;
        emissive = preset.sensorChase;
        intensity = 2.4;
        eyeEmissiveIntensity = 1.65;
        deadEyeEmissiveIntensity = 0.85;
        revenantEyeEmissiveIntensity = 1.75;
        particleOpacity = 0.88;
        break;
      case 'investigate':
      case 'search':
        color = preset.sensorAlert;
        emissive = preset.sensorAlert;
        intensity = 1.7;
        eyeEmissiveIntensity = 1.15;
        deadEyeEmissiveIntensity = 0.55;
        revenantEyeEmissiveIntensity = 1.25;
        particleOpacity = 0.82;
        break;
      case 'patrol':
      case 'idle':
      default:
        color = preset.sensorNormal;
        emissive = preset.sensorNormal;
        intensity = 1.1;
        eyeEmissiveIntensity = 0.85;
        deadEyeEmissiveIntensity = 0.32;
        revenantEyeEmissiveIntensity = 0.85;
        particleOpacity = 0.78;
        break;
    }
  }

  _tmpSlowColor.setHex(color);
  _tmpSlowEmissive.setHex(emissive);
  if (isSlowed) {
    const slowTintMix = isPhantom ? 0.32 : 0.28;
    _tmpSlowColor.lerp(_tmpTemporalFrostTint, slowTintMix);
    _tmpSlowEmissive.lerp(_tmpTemporalFrostTint, slowTintMix);
    intensity *= 0.78;
    eyeEmissiveIntensity *= 0.76;
    deadEyeEmissiveIntensity *= 0.74;
    revenantEyeEmissiveIntensity *= 0.76;
    particleOpacity *= 0.82;
  }

  const targetEyeIntensity = isWraith
    ? eyeEmissiveIntensity
    : isPhantom
      ? deadEyeEmissiveIntensity
      : isRevenant
        ? revenantEyeEmissiveIntensity
        : eyeEmissiveIntensity;

  const syncSensorMat = (mat) => {
    if (!mat) return;
    if (mat.color) mat.color.copy(_tmpSlowColor);
    if (mat.emissive) mat.emissive.copy(_tmpSlowEmissive);
    if ('emissiveIntensity' in mat) {
      mat.emissiveIntensity = targetEyeIntensity;
    }
    const peer = mat.userData?.tierPeer;
    if (peer) {
      if (peer.color) peer.color.copy(_tmpSlowColor);
      if (peer.emissive) peer.emissive.copy(_tmpSlowEmissive);
      if ('emissiveIntensity' in peer) {
        peer.emissiveIntensity = targetEyeIntensity;
      }
    }
  };

  syncSensorMat(sensorMesh.material);
  rig.eyeMat = sensorMesh.material;

  if (rig.particleMat && rig.particleMat.isPointsMaterial) {
    rig.particleMat.opacity = particleOpacity;
  }

  if (sensorLight) {
    sensorLight.color.copy(_tmpSlowColor);
    const activeLight = Boolean(enemyGroup.userData.sensorLightEnabled);
    sensorLight.intensity = activeLight && !isIncapacitated ? intensity : 0;
    sensorLight.visible = activeLight;
  }

  enemyGroup.userData._visualState = cacheKey;
}

/**
 * Dynamically updates materials (Lambert <-> Standard) and pooled LOD geometries
 * when qualityPreset changes at runtime without rebuilding the enemy rig.
 */
export function setEnemyQualityPreset(enemyRoot, qualityPreset) {
  const rig = enemyRoot?.userData?.rig;
  if (!rig) return false;
  const nextPreset = normalizeQualityPreset(qualityPreset);
  if (enemyRoot.userData.qualityPreset === nextPreset) return false;

  enemyRoot.userData.qualityPreset = nextPreset;
  const useLambert = shouldUseLambertForPreset(nextPreset);
  const matChanged = applyMaterialTierToObject3D(enemyRoot, useLambert);

  const enemyType = enemyRoot.userData.enemyType || 'wraith';
  let geoChanged = false;
  enemyRoot.traverse((node) => {
    const baseKey = node?.userData?.geoPoolKey;
    if (!baseKey) return;
    if (
      baseKey === 'revenant:particlesInner' ||
      baseKey === 'revenant:particlesOuter'
    ) {
      if (node.userData.vortexTier === nextPreset) return;
      const nextTemplate = getMeshGeometryForPreset(enemyType, baseKey, nextPreset);
      if (nextTemplate) {
        const prevGeo = node.geometry;
        const nextVortexGeo = createRevenantVortexGeometry(nextTemplate, nextPreset);
        if (nextVortexGeo && prevGeo !== nextVortexGeo) {
          node.geometry = nextVortexGeo;
          node.userData.vortexTier = nextPreset;
          geoChanged = true;
          if (prevGeo && !isSharedResource(prevGeo)) {
            try {
              prevGeo.dispose?.();
            } catch {
              // Guard against already-lost GL context.
            }
          }
        }
      }
      return;
    }
    const nextGeo = getMeshGeometryForPreset(enemyType, baseKey, nextPreset);
    if (nextGeo && node.geometry !== nextGeo) {
      node.geometry = nextGeo;
      geoChanged = true;
    }
  });

  if (rig.sensorMesh) {
    rig.eyeMat = rig.sensorMesh.material;
  }

  enemyRoot.userData._visualState = null;
  updateEnemyVisualState(
    enemyRoot,
    enemyRoot.userData.state || 'patrol',
    enemyRoot.userData._lastStatusOptions || {
      incapacitated: enemyRoot.userData.state === 'incapacitated',
    }
  );

  return matChanged || geoChanged;
}

/**
 * Safely disposes instance-owned geometries, materials, and lights owned by an enemy model
 * without destroying shared pooled geometries, materials, or textures.
 */
export function disposeEnemy(enemyGroup) {
  if (!enemyGroup) return false;

  const disposedGeos = new Set();
  const disposedMats = new Set();

  enemyGroup.traverse((node) => {
    if (
      node.geometry &&
      !isSharedResource(node.geometry) &&
      !disposedGeos.has(node.geometry)
    ) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Guard against already-lost GL context.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (m && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          disposeMaterialWithTierPeer(m);
        }
      }
    }
    if (typeof node.dispose === 'function' && node !== enemyGroup) {
      try {
        node.dispose();
      } catch {
        // Guard against already-lost GL context.
      }
    }
  });

  const rig = enemyGroup.userData?.rig;
  if (rig) {
    if (rig.sensorLight) {
      if (rig.sensorLight.parent) {
        rig.sensorLight.parent.remove(rig.sensorLight);
      }
      rig.sensorLight = null;
    }
    if (rig.materials && typeof rig.materials === 'object') {
      const matList = Array.isArray(rig.materials)
        ? rig.materials
        : Object.values(rig.materials);
      for (let i = 0; i < matList.length; i += 1) {
        const m = matList[i];
        if (m && m.isMaterial && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          disposeMaterialWithTierPeer(m);
        }
      }
    }
  }

  if (enemyGroup.userData) {
    enemyGroup.userData.watchersEyeReveal = null;
    enemyGroup.userData.highContrastOutline = null;
  }

  if (enemyGroup.parent && typeof enemyGroup.parent.remove === 'function') {
    enemyGroup.parent.remove(enemyGroup);
  }
  enemyGroup.clear?.();

  return true;
}
