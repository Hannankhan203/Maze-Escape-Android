import * as THREE from 'three';
import { COLLECTIBLE_TYPES } from '../mechanics/collectiblesConfig';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig';
import { mergeIndexedGeometries } from './geometryOptimization';

export const COLLECTIBLE_PALETTE = {
  healthPrimary: 0xf43f5e,
  healthGore: 0xbe123c,
  soulPrimary: 0xa855f7,
  soulCore: 0xe9d5ff,
  compassPrimary: 0x3b82f6,
  veilPrimary: 0x06b6d4,
  energyPrimary: 0x10b981,
  wardingPrimary: 0xf59e0b,
  timePrimary: 0xec4899,
  watchersPrimary: 0x8b5cf6,
  echoPulsePrimary: 0x38bdf8,
  spiritLanternPrimary: 0xfbbf24,
  flareAmmoPrimary: 0xd95b26,
  flareAmmoCase: 0x2a2f36,
  flareAmmoTrim: 0x1a1e24,
  flareAmmoCasing: 0x992f1c,
  flareAmmoBrass: 0xa68542,
  flareAmmoEmber: 0xf59e0b,

  echoPathStep: 0x38bdf8,
  echoPathFinal: 0x6ee7b7,

  keycardChassis: 0x0f172a,
  keycardPrimary: 0x22d3ee,
  keycardCore: 0x67e8f9,
  keycardChip: 0xfbbf24,
  gateUnlock: 0x10b981,
};

const collectibleGeoPool = new Map();
const collectibleMatPool = new Map();

function bakeGeo(geo, pos = null, rot = null) {
  if (rot) {
    if (rot[0]) geo.rotateX(rot[0]);
    if (rot[1]) geo.rotateY(rot[1]);
    if (rot[2]) geo.rotateZ(rot[2]);
  }
  if (pos) {
    geo.translate(pos[0], pos[1], pos[2]);
  }
  return geo;
}

function getPooledGeometry(key, factory) {
  let geo = collectibleGeoPool.get(key);
  if (!geo) {
    geo = markSharedResource(factory());
    collectibleGeoPool.set(key, geo);
  }
  return geo;
}

let _activeCollectibleUseLambert = null;

function createCollectibleMaterial(params) {
  return createTieredMaterial(params, {
    useLambert: Boolean(_activeCollectibleUseLambert),
  });
}

function getPooledMaterial(key, factory) {
  let mat = collectibleMatPool.get(key);
  if (!mat) {
    mat = markSharedResource(factory());
    collectibleMatPool.set(key, mat);
  }
  if (
    _activeCollectibleUseLambert !== null &&
    (mat?.isMeshStandardMaterial || mat?.isMeshLambertMaterial)
  ) {
    return getMaterialForQualityTier(mat, _activeCollectibleUseLambert);
  }
  return mat;
}

function disposeMaterialDirect(material) {
  if (!material) return;
  if (Array.isArray(material)) {
    for (let i = 0; i < material.length; i += 1) {
      disposeMaterialDirect(material[i]);
    }
    return;
  }

  const textureKeys = [
    'map',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'emissiveMap',
    'envMap',
    'lightMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
  ];
  for (let i = 0; i < textureKeys.length; i += 1) {
    const tex = material[textureKeys[i]];
    if (tex && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  }

  disposeMaterialWithTierPeer(material, { allowShared: true });
}

export function syncCollectibleObjectQuality(
  root,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!root) return false;
  const useLambert = normalizeQualityPreset(qualityPreset) === 'performance';
  const changed = applyMaterialTierToObject3D(root, useLambert);
  if (root.userData?.coreMat) {
    root.userData.coreMat = getMaterialForQualityTier(
      root.userData.coreMat,
      useLambert
    );
  }
  return changed;
}

export function disposeCollectiblePools() {
  for (const geo of collectibleGeoPool.values()) {
    geo?.dispose?.();
  }
  collectibleGeoPool.clear();

  for (const mat of collectibleMatPool.values()) {
    disposeMaterialDirect(mat);
  }
  collectibleMatPool.clear();
}

export function getCollectiblePoolStats() {
  return {
    geometries: collectibleGeoPool.size,
    materials: collectibleMatPool.size,
  };
}

registerSharedPoolClearer(disposeCollectiblePools);

function disposeMaterial(material) {
  if (!material) return;
  if (Array.isArray(material)) {
    for (let i = 0; i < material.length; i += 1) {
      disposeMaterial(material[i]);
    }
    return;
  }
  if (isSharedResource(material)) {
    return;
  }
  disposeMaterialDirect(material);
}

export function disposeObject3D(root) {
  if (!root) return;
  if (root.parent && typeof root.parent.remove === 'function') {
    root.parent.remove(root);
  }

  const geometries = new Set();
  const materials = new Set();

  if (typeof root.traverse === 'function') {
    root.traverse((obj) => {
      if (obj.geometry && !isSharedResource(obj.geometry)) {
        geometries.add(obj.geometry);
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          for (let i = 0; i < obj.material.length; i += 1) {
            const m = obj.material[i];
            if (m && !isSharedResource(m)) materials.add(m);
          }
        } else if (!isSharedResource(obj.material)) {
          materials.add(obj.material);
        }
      }
    });
  } else {
    if (root.geometry && !isSharedResource(root.geometry)) geometries.add(root.geometry);
    if (root.material && !isSharedResource(root.material)) materials.add(root.material);
  }

  for (const geo of geometries) {
    if (typeof geo.dispose === 'function') geo.dispose();
  }
  for (const mat of materials) {
    disposeMaterial(mat);
  }

  if (typeof root.clear === 'function') {
    root.clear();
  }
}

function computePhaseOffset(id, row = 0, col = 0) {
  const str = typeof id === 'string' ? id : `${row},${col}`;
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 6283) / 1000;
}

function buildHealthCapsuleParts(group, id, row, col) {
  const glassGeo = getPooledGeometry(
    'item:health_capsule:glass',
    () => new THREE.CylinderGeometry(0.15, 0.15, 0.34, 16)
  );
  const glassMat = getPooledMaterial(
    'item:health_capsule:glass',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.healthPrimary,
        emissive: COLLECTIBLE_PALETTE.healthGore,
        emissiveIntensity: 0.42,
        roughness: 0.18,
        metalness: 0.25,
        transparent: true,
        opacity: 0.86,
      })
  );
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.name = 'health-capsule-vial';
  group.add(glassMesh);

  const capsGeo = getPooledGeometry('item:health_capsule:caps-merged', () =>
    mergeIndexedGeometries(
      [
        bakeGeo(
          new THREE.SphereGeometry(0.156, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
          [0, 0.165, 0]
        ),
        bakeGeo(
          new THREE.SphereGeometry(0.156, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
          [0, -0.165, 0],
          [Math.PI, 0, 0]
        ),
      ],
      { includeVertexColors: false, disposeInputs: true }
    )
  );
  const capMat = getPooledMaterial(
    'item:health_capsule:cap',
    () =>
      createCollectibleMaterial({
        color: 0xdbeafe,
        emissive: 0x475569,
        emissiveIntensity: 0.22,
        roughness: 0.28,
        metalness: 0.85,
      })
  );
  const capsMesh = new THREE.Mesh(capsGeo, capMat);
  capsMesh.name = 'health-capsule-caps';
  group.add(capsMesh);

  const coreGeo = getPooledGeometry(
    'item:health_capsule:core',
    () => new THREE.CylinderGeometry(0.088, 0.088, 0.25, 12)
  );
  const coreMat = getPooledMaterial(
    'item:health_capsule:core',
    () =>
      createCollectibleMaterial({
        color: 0xffe4e6,
        emissive: COLLECTIBLE_PALETTE.healthPrimary,
        emissiveIntensity: 0.92,
        roughness: 0.12,
        metalness: 0.15,
      })
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.name = 'health-capsule-core';
  group.add(coreMesh);

  const crossGeo = getPooledGeometry('item:health_capsule:cross-merged', () =>
    mergeIndexedGeometries(
      [
        new THREE.BoxGeometry(0.18, 0.056, 0.335),
        new THREE.BoxGeometry(0.056, 0.18, 0.335),
      ],
      { includeVertexColors: false, disposeInputs: true }
    )
  );
  const crossMat = getPooledMaterial(
    'item:health_capsule:cross',
    () =>
      createCollectibleMaterial({
        color: 0xffffff,
        emissive: 0xfda4af,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.2,
      })
  );
  const crossMesh = new THREE.Mesh(crossGeo, crossMat);
  crossMesh.name = 'health-capsule-cross';
  group.add(crossMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:health_capsule:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.healthPrimary,
        emissive: COLLECTIBLE_PALETTE.healthPrimary,
        emissiveIntensity: 0.65,
        roughness: 0.22,
        metalness: 0.65,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2.2;
  haloMesh.name = 'health-capsule-halo';
  group.add(haloMesh);

  const baseY = 0.92;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
    id,
    baseY,
    bobAmp: 0.11,
    bobFreq: 2.3,
    spinSpeed: 1.65,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.healthPrimary,
    orbitRings: [haloMesh],
    coreMesh,
    coreMat,
  };
}

function buildSoulShardParts(group, id, row, col) {
  const crystalsGeo = getPooledGeometry('item:soul_shards:crystals-merged', () =>
    mergeIndexedGeometries(
      [
        bakeGeo(new THREE.ConeGeometry(0.145, 0.44, 6), [0, 0.16, 0]),
        bakeGeo(new THREE.ConeGeometry(0.145, 0.24, 6), [0, -0.18, 0], [Math.PI, 0, 0]),
        bakeGeo(
          new THREE.ConeGeometry(0.072, 0.28, 5),
          [-0.14, -0.02, 0.05],
          [0.16, 0.2, 0.48]
        ),
        bakeGeo(
          new THREE.ConeGeometry(0.072, 0.28, 5),
          [0.14, 0.01, -0.05],
          [-0.14, -0.25, -0.44]
        ),
      ],
      { includeVertexColors: false, disposeInputs: true }
    )
  );
  const crystalMat = getPooledMaterial(
    'item:soul_shards:crystal',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.soulPrimary,
        emissive: 0x7e22ce,
        emissiveIntensity: 0.62,
        roughness: 0.14,
        metalness: 0.45,
        transparent: true,
        opacity: 0.92,
      })
  );

  const crystalsMesh = new THREE.Mesh(crystalsGeo, crystalMat);
  crystalsMesh.name = 'soul-shard-crystals';
  group.add(crystalsMesh);

  const coreGeo = getPooledGeometry(
    'item:soul_shards:core',
    () => new THREE.OctahedronGeometry(0.105, 0)
  );
  const coreMat = getPooledMaterial(
    'item:soul_shards:core',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.soulCore,
        emissive: COLLECTIBLE_PALETTE.soulCore,
        emissiveIntensity: 0.95,
        roughness: 0.08,
        metalness: 0.2,
      })
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.y = 0.02;
  coreMesh.name = 'soul-shard-core';
  group.add(coreMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:soul_shards:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.soulCore,
        emissive: COLLECTIBLE_PALETTE.soulPrimary,
        emissiveIntensity: 0.72,
        roughness: 0.22,
        metalness: 0.7,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.set(Math.PI / 2.35, 0.28, 0);
  haloMesh.name = 'soul-shard-halo';
  group.add(haloMesh);

  const baseY = 0.92;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.SOUL_SHARDS,
    id,
    baseY,
    bobAmp: 0.13,
    bobFreq: 2.0,
    spinSpeed: 1.9,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.soulPrimary,
    orbitRings: [haloMesh],
    coreMesh,
    coreMat,
  };
}

function buildEnergyCellParts(group, id, row, col) {
  const coreChamberGeo = getPooledGeometry(
    'item:energy_cell:chamber',
    () => new THREE.CylinderGeometry(0.145, 0.145, 0.34, 8)
  );
  const coreMat = getPooledMaterial(
    'item:energy_cell:core',
    () =>
      createCollectibleMaterial({
        color: 0xa7f3d0,
        emissive: COLLECTIBLE_PALETTE.energyPrimary,
        emissiveIntensity: 0.92,
        roughness: 0.14,
        metalness: 0.25,
      })
  );
  const coreMesh = new THREE.Mesh(coreChamberGeo, coreMat);
  coreMesh.name = 'energy-cell-plasma-core';
  group.add(coreMesh);

  const casingMat = getPooledMaterial(
    'item:energy_cell:casing',
    () =>
      createCollectibleMaterial({
        color: 0x1e293b,
        emissive: 0x064e3b,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.88,
      })
  );
  const casingGeo = getPooledGeometry('item:energy_cell:casing-merged', () =>
    mergeIndexedGeometries(
      [
        bakeGeo(new THREE.CylinderGeometry(0.185, 0.185, 0.085, 6), [0, 0.19, 0]),
        bakeGeo(new THREE.CylinderGeometry(0.185, 0.185, 0.085, 6), [0, -0.19, 0]),
        bakeGeo(new THREE.TorusGeometry(0.165, 0.018, 6, 6), null, [Math.PI / 2, 0, 0]),
      ],
      { includeVertexColors: false, disposeInputs: true }
    )
  );
  const casingMesh = new THREE.Mesh(casingGeo, casingMat);
  casingMesh.name = 'energy-cell-casing';
  group.add(casingMesh);

  const terminalGeo = getPooledGeometry(
    'item:energy_cell:terminal',
    () => new THREE.CylinderGeometry(0.068, 0.068, 0.065, 10)
  );
  const terminalMat = getPooledMaterial(
    'item:energy_cell:terminal',
    () =>
      createCollectibleMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.45,
        roughness: 0.22,
        metalness: 0.9,
      })
  );
  const terminal = new THREE.Mesh(terminalGeo, terminalMat);
  terminal.position.y = 0.26;
  terminal.name = 'energy-cell-terminal';
  group.add(terminal);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:energy_cell:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.energyPrimary,
        emissive: COLLECTIBLE_PALETTE.energyPrimary,
        emissiveIntensity: 0.68,
        roughness: 0.22,
        metalness: 0.72,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2.2;
  haloMesh.name = 'energy-cell-halo';
  group.add(haloMesh);

  const baseY = 0.90;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.ENERGY_CELL,
    id,
    baseY,
    bobAmp: 0.11,
    bobFreq: 2.5,
    spinSpeed: 1.75,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.energyPrimary,
    orbitRings: [haloMesh],
    coreMesh,
    coreMat,
  };
}

function buildEchoRevealParts(group, id, row, col) {
  const prismGeo = getPooledGeometry(
    'item:echo_reveal:prism',
    () => new THREE.OctahedronGeometry(0.24, 0)
  );
  const prismMat = getPooledMaterial(
    'item:echo_reveal:prism',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissive: 0x0284c7,
        emissiveIntensity: 0.52,
        roughness: 0.16,
        metalness: 0.65,
        transparent: true,
        opacity: 0.88,
      })
  );
  const prismMesh = new THREE.Mesh(prismGeo, prismMat);
  prismMesh.name = 'echo-reveal-prism';
  group.add(prismMesh);

  const coreGeo = getPooledGeometry(
    'item:echo_reveal:core',
    () => new THREE.SphereGeometry(0.11, 14, 12)
  );
  const coreMat = getPooledMaterial(
    'item:echo_reveal:core',
    () =>
      createCollectibleMaterial({
        color: 0xe0f2fe,
        emissive: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissiveIntensity: 0.95,
        roughness: 0.1,
        metalness: 0.2,
      })
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.name = 'echo-reveal-eye';
  group.add(coreMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:echo_reveal:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissive: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.78,
      })
  );
  const haloA = new THREE.Mesh(haloGeo, haloMat);
  haloA.rotation.x = Math.PI / 2.2;
  haloA.name = 'echo-reveal-halo-a';
  const haloB = new THREE.Mesh(haloGeo, haloMat);
  haloB.rotation.set(Math.PI / 3.1, Math.PI / 4, 0);
  haloB.name = 'echo-reveal-halo-b';
  group.add(haloA, haloB);

  const baseY = 0.92;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.ECHO_REVEAL,
    id,
    baseY,
    bobAmp: 0.12,
    bobFreq: 2.2,
    spinSpeed: 1.85,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.echoPulsePrimary,
    orbitRings: [haloA, haloB],
    coreMesh,
    coreMat,
  };
}

function buildTimeFragmentParts(group, id, row, col) {
  const gearGeo = getPooledGeometry(
    'item:time_fragment:gear',
    () => new THREE.TorusGeometry(0.28, 0.034, 8, 12)
  );
  const gearMat = getPooledMaterial(
    'item:time_fragment:gear',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.timePrimary,
        emissive: 0x9d174d,
        emissiveIntensity: 0.55,
        roughness: 0.22,
        metalness: 0.85,
      })
  );
  const gearMesh = new THREE.Mesh(gearGeo, gearMat);
  gearMesh.name = 'time-fragment-chronos-ring';
  group.add(gearMesh);

  const hourglassGeo = getPooledGeometry('item:time_fragment:hourglass-merged', () =>
    mergeIndexedGeometries(
      [
        bakeGeo(new THREE.ConeGeometry(0.12, 0.22, 6), [0, 0.11, 0]),
        bakeGeo(new THREE.ConeGeometry(0.12, 0.22, 6), [0, -0.11, 0], [Math.PI, 0, 0]),
      ],
      { includeVertexColors: false, disposeInputs: true }
    )
  );
  const glassMat = getPooledMaterial(
    'item:time_fragment:glass',
    () =>
      createCollectibleMaterial({
        color: 0xfce7f3,
        emissive: COLLECTIBLE_PALETTE.timePrimary,
        emissiveIntensity: 0.45,
        roughness: 0.15,
        metalness: 0.35,
        transparent: true,
        opacity: 0.85,
      })
  );
  const hourglassMesh = new THREE.Mesh(hourglassGeo, glassMat);
  hourglassMesh.name = 'time-fragment-hourglass';
  group.add(hourglassMesh);

  const coreGeo = getPooledGeometry(
    'item:time_fragment:core',
    () => new THREE.OctahedronGeometry(0.09, 0)
  );
  const coreMat = getPooledMaterial(
    'item:time_fragment:core',
    () =>
      createCollectibleMaterial({
        color: 0xffffff,
        emissive: COLLECTIBLE_PALETTE.timePrimary,
        emissiveIntensity: 0.95,
        roughness: 0.1,
        metalness: 0.2,
      })
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.name = 'time-fragment-temporal-core';
  group.add(coreMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:time_fragment:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.timePrimary,
        emissive: COLLECTIBLE_PALETTE.timePrimary,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.8,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2.3;
  haloMesh.name = 'time-fragment-halo';
  group.add(haloMesh);

  const baseY = 0.92;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.TIME_FRAGMENT,
    id,
    baseY,
    bobAmp: 0.12,
    bobFreq: 2.1,
    spinSpeed: 1.6,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.timePrimary,
    orbitRings: [gearMesh, haloMesh],
    coreMesh,
    coreMat,
  };
}

function buildWatchersEyeParts(group, id, row, col) {
  const eyeRimGeo = getPooledGeometry(
    'item:watchers_eye:rim',
    () => new THREE.TorusGeometry(0.26, 0.038, 8, 24)
  );
  const eyeRimMat = getPooledMaterial(
    'item:watchers_eye:rim',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.watchersPrimary,
        emissive: 0x5b21b6,
        emissiveIntensity: 0.6,
        roughness: 0.18,
        metalness: 0.75,
      })
  );
  const rimMesh = new THREE.Mesh(eyeRimGeo, eyeRimMat);
  rimMesh.scale.set(1.25, 0.65, 1);
  rimMesh.name = 'watchers-eye-rim';
  group.add(rimMesh);

  const pupilGeo = getPooledGeometry(
    'item:watchers_eye:pupil',
    () => new THREE.OctahedronGeometry(0.13, 0)
  );
  const pupilMat = getPooledMaterial(
    'item:watchers_eye:core',
    () =>
      createCollectibleMaterial({
        color: 0xf3e8ff,
        emissive: COLLECTIBLE_PALETTE.watchersPrimary,
        emissiveIntensity: 0.98,
        roughness: 0.08,
        metalness: 0.3,
      })
  );
  const pupilMesh = new THREE.Mesh(pupilGeo, pupilMat);
  pupilMesh.name = 'watchers-eye-pupil';
  group.add(pupilMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:watchers_eye:halo',
    () =>
      createCollectibleMaterial({
        color: 0xc084fc,
        emissive: COLLECTIBLE_PALETTE.watchersPrimary,
        emissiveIntensity: 0.72,
        roughness: 0.2,
        metalness: 0.75,
      })
  );
  const haloA = new THREE.Mesh(haloGeo, haloMat);
  haloA.rotation.set(Math.PI / 2.2, 0.35, 0);
  haloA.name = 'watchers-eye-halo-a';
  const haloB = new THREE.Mesh(haloGeo, haloMat);
  haloB.rotation.set(Math.PI / 3.0, -0.4, 0);
  haloB.name = 'watchers-eye-halo-b';
  group.add(haloA, haloB);

  const baseY = 0.92;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.WATCHERS_EYE,
    id,
    baseY,
    bobAmp: 0.13,
    bobFreq: 2.2,
    spinSpeed: 1.7,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.watchersPrimary,
    orbitRings: [haloA, haloB],
    coreMesh: pupilMesh,
    coreMat: pupilMat,
  };
}

function buildEchoPulseParts(group, id, row, col) {
  const sphereGeo = getPooledGeometry(
    'item:echo_pulse:sphere',
    () => new THREE.SphereGeometry(0.14, 16, 14)
  );
  const sphereMat = getPooledMaterial(
    'item:echo_pulse:core',
    () =>
      createCollectibleMaterial({
        color: 0xe0f2fe,
        emissive: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissiveIntensity: 0.95,
        roughness: 0.12,
        metalness: 0.25,
      })
  );
  const coreMesh = new THREE.Mesh(sphereGeo, sphereMat);
  coreMesh.name = 'echo-pulse-core';
  group.add(coreMesh);

  const ringGeo1 = getPooledGeometry(
    'item:echo_pulse:ring1',
    () => new THREE.TorusGeometry(0.24, 0.022, 8, 24)
  );
  const ringGeo2 = getPooledGeometry(
    'item:echo_pulse:ring2',
    () => new THREE.TorusGeometry(0.35, 0.02, 8, 24)
  );
  const ringMat = getPooledMaterial(
    'item:echo_pulse:ring',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissive: COLLECTIBLE_PALETTE.echoPulsePrimary,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.8,
      })
  );
  const ringA = new THREE.Mesh(ringGeo1, ringMat);
  ringA.rotation.x = Math.PI / 2.2;
  ringA.name = 'echo-pulse-ring-inner';
  const ringB = new THREE.Mesh(ringGeo2, ringMat);
  ringB.rotation.set(Math.PI / 3.2, 0.45, 0);
  ringB.name = 'echo-pulse-ring-outer';
  group.add(ringA, ringB);

  const baseY = 0.90;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.ECHO_PULSE,
    id,
    baseY,
    bobAmp: 0.12,
    bobFreq: 2.6,
    spinSpeed: 2.0,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.echoPulsePrimary,
    orbitRings: [ringA, ringB],
    coreMesh,
    coreMat: sphereMat,
  };
}

function buildSpiritLanternParts(group, id, row, col) {
  const cageMat = getPooledMaterial(
    'item:spirit_lantern:cage',
    () =>
      createCollectibleMaterial({
        color: 0x78350f,
        emissive: 0x451a03,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.85,
      })
  );
  const cageGeo = getPooledGeometry('item:spirit_lantern:cage-merged', () => {
    const parts = [
      bakeGeo(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 6), [0, -0.16, 0]),
      bakeGeo(new THREE.ConeGeometry(0.18, 0.14, 6), [0, 0.18, 0]),
      bakeGeo(
        new THREE.TorusGeometry(0.065, 0.016, 6, 12),
        [0, 0.28, 0],
        [Math.PI / 2, 0, 0]
      ),
    ];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2;
      parts.push(
        bakeGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.28, 6), [
          Math.cos(angle) * 0.13,
          0.01,
          Math.sin(angle) * 0.13,
        ])
      );
    }
    return mergeIndexedGeometries(parts, {
      includeVertexColors: false,
      disposeInputs: true,
    });
  });
  const cageMesh = new THREE.Mesh(cageGeo, cageMat);
  cageMesh.name = 'spirit-lantern-cage';
  group.add(cageMesh);

  const emberGeo = getPooledGeometry(
    'item:spirit_lantern:ember',
    () => new THREE.OctahedronGeometry(0.095, 0)
  );
  const emberMat = getPooledMaterial(
    'item:spirit_lantern:core',
    () =>
      createCollectibleMaterial({
        color: 0xfef08a,
        emissive: COLLECTIBLE_PALETTE.spiritLanternPrimary,
        emissiveIntensity: 0.98,
        roughness: 0.1,
        metalness: 0.25,
      })
  );
  const coreMesh = new THREE.Mesh(emberGeo, emberMat);
  coreMesh.position.y = 0.01;
  coreMesh.name = 'spirit-lantern-ember';
  group.add(coreMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:spirit_lantern:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.spiritLanternPrimary,
        emissive: COLLECTIBLE_PALETTE.spiritLanternPrimary,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.75,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2.2;
  haloMesh.name = 'spirit-lantern-halo';
  group.add(haloMesh);

  const baseY = 0.92;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.SPIRIT_LANTERN,
    id,
    baseY,
    bobAmp: 0.11,
    bobFreq: 2.3,
    spinSpeed: 1.65,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.spiritLanternPrimary,
    orbitRings: [haloMesh],
    coreMesh,
    coreMat: emberMat,
  };
}

function buildFlareAmmoParts(group, id, row, col) {
  const carrierGroup = new THREE.Group();
  carrierGroup.name = 'flare-ammo-carrier';
  carrierGroup.rotation.set(0.18, 0.25, -0.14);

  const steelMat = getPooledMaterial(
    'item:flare_ammo:steel',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.flareAmmoCase,
        roughness: 0.68,
        metalness: 0.72,
      })
  );
  const trimMat = getPooledMaterial(
    'item:flare_ammo:trim',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.flareAmmoTrim,
        roughness: 0.78,
        metalness: 0.56,
      })
  );
  const casingMat = getPooledMaterial(
    'item:flare_ammo:casing',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.flareAmmoCasing,
        emissive: 0x451208,
        emissiveIntensity: 0.24,
        roughness: 0.74,
        metalness: 0.14,
      })
  );
  const brassMat = getPooledMaterial(
    'item:flare_ammo:brass',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.flareAmmoBrass,
        emissive: 0x3b2a0c,
        emissiveIntensity: 0.18,
        roughness: 0.34,
        metalness: 0.86,
      })
  );
  const phosphorMat = getPooledMaterial(
    'item:flare_ammo:core',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.flareAmmoEmber,
        emissive: 0xd9480f,
        emissiveIntensity: 0.58,
        roughness: 0.28,
        metalness: 0.22,
      })
  );

  const trayGeo = getPooledGeometry(
    'item:flare_ammo:tray',
    () => new THREE.BoxGeometry(0.28, 0.055, 0.22)
  );
  const trayMesh = new THREE.Mesh(trayGeo, steelMat);
  trayMesh.position.set(0, -0.095, 0);
  trayMesh.name = 'flare-ammo-tray';
  carrierGroup.add(trayMesh);

  const shellOffsets = [-0.062, 0.062];

  // Merge all trim parts (2 rails + strap + 2 shell crimp caps -> 1 mesh)
  const trimMergedGeo = getPooledGeometry('item:flare_ammo:trim-merged', () => {
    const parts = [
      bakeGeo(new THREE.BoxGeometry(0.032, 0.11, 0.23), [-0.132, -0.055, 0]),
      bakeGeo(new THREE.BoxGeometry(0.032, 0.11, 0.23), [0.132, -0.055, 0]),
      bakeGeo(new THREE.BoxGeometry(0.29, 0.024, 0.052), [0, 0.04, 0]),
    ];
    for (let i = 0; i < shellOffsets.length; i += 1) {
      const cap = new THREE.CylinderGeometry(0.048, 0.053, 0.032, 14);
      cap.translate(0, 0.148, 0);
      cap.rotateX(Math.PI / 2);
      cap.translate(shellOffsets[i], 0.025, 0);
      parts.push(cap);
    }
    return mergeIndexedGeometries(parts, {
      includeVertexColors: false,
      disposeInputs: true,
    });
  });
  const trimMesh = new THREE.Mesh(trimMergedGeo, trimMat);
  trimMesh.name = 'flare-ammo-trim';
  carrierGroup.add(trimMesh);

  // Merge both shell bodies -> 1 mesh
  const shellsMergedGeo = getPooledGeometry('item:flare_ammo:shells-merged', () => {
    const parts = [];
    for (let i = 0; i < shellOffsets.length; i += 1) {
      const body = new THREE.CylinderGeometry(0.052, 0.052, 0.29, 14);
      body.rotateX(Math.PI / 2);
      body.translate(shellOffsets[i], 0.025, 0);
      parts.push(body);
    }
    return mergeIndexedGeometries(parts, {
      includeVertexColors: false,
      disposeInputs: true,
    });
  });
  const shellsMesh = new THREE.Mesh(shellsMergedGeo, casingMat);
  shellsMesh.name = 'flare-ammo-shells';
  carrierGroup.add(shellsMesh);

  // Merge both brass heads -> 1 mesh
  const brassMergedGeo = getPooledGeometry('item:flare_ammo:brass-merged', () => {
    const parts = [];
    for (let i = 0; i < shellOffsets.length; i += 1) {
      const head = new THREE.CylinderGeometry(0.056, 0.058, 0.072, 14);
      head.translate(0, -0.118, 0);
      head.rotateX(Math.PI / 2);
      head.translate(shellOffsets[i], 0.025, 0);
      parts.push(head);
    }
    return mergeIndexedGeometries(parts, {
      includeVertexColors: false,
      disposeInputs: true,
    });
  });
  const brassMesh = new THREE.Mesh(brassMergedGeo, brassMat);
  brassMesh.name = 'flare-ammo-brass';
  carrierGroup.add(brassMesh);

  // Merge both glowing phosphor bands -> 1 mesh
  const phosphorMergedGeo = getPooledGeometry('item:flare_ammo:phosphor-merged', () => {
    const parts = [];
    for (let i = 0; i < shellOffsets.length; i += 1) {
      const band = new THREE.CylinderGeometry(0.0545, 0.0545, 0.036, 14);
      band.translate(0, 0.095, 0);
      band.rotateX(Math.PI / 2);
      band.translate(shellOffsets[i], 0.025, 0);
      parts.push(band);
    }
    return mergeIndexedGeometries(parts, {
      includeVertexColors: false,
      disposeInputs: true,
    });
  });
  const primaryTipMesh = new THREE.Mesh(phosphorMergedGeo, phosphorMat);
  primaryTipMesh.name = 'flare-ammo-phosphor-bands';
  carrierGroup.add(primaryTipMesh);

  group.add(carrierGroup);

  const haloGeo = getPooledGeometry(
    'item:flare_ammo:halo',
    () => new THREE.TorusGeometry(0.28, 0.014, 8, 24)
  );
  const haloMat = getPooledMaterial(
    'item:flare_ammo:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.flareAmmoPrimary,
        emissive: 0x9a3412,
        emissiveIntensity: 0.42,
        roughness: 0.42,
        metalness: 0.72,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2.25;
  haloMesh.position.y = -0.05;
  haloMesh.name = 'flare-ammo-halo';
  group.add(haloMesh);

  const baseY = 0.86;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type: COLLECTIBLE_TYPES.FLARE_AMMO,
    id,
    baseY,
    bobAmp: 0.075,
    bobFreq: 1.75,
    spinSpeed: 1.05,
    phaseOffset: computePhaseOffset(id, row, col),
    accentColor: COLLECTIBLE_PALETTE.flareAmmoPrimary,
    orbitRings: [haloMesh],
    coreMesh: primaryTipMesh,
    coreMat: phosphorMat,
    pulseBase: 0.48,
    pulseAmp: 0.16,
    pulseFreq: 2.1,
  };
}

/**
 * Builds a multi-part procedural 3D collectible item mesh supporting all collectible archetypes.
 */
export function buildCollectibleItemMesh(itemData = {}, options = null) {
  const qualityPreset = options?.qualityPreset ?? itemData?.qualityPreset ?? null;
  const prevUseLambert = _activeCollectibleUseLambert;
  if (qualityPreset !== null) {
    _activeCollectibleUseLambert = normalizeQualityPreset(qualityPreset) === 'performance';
  }
  try {
    return buildCollectibleItemMeshInternal(itemData);
  } finally {
    _activeCollectibleUseLambert = prevUseLambert;
  }
}

function buildCollectibleItemMeshInternal(itemData = {}) {
  const type = itemData.type || COLLECTIBLE_TYPES.HEALTH_CAPSULE;
  const id = itemData.id || `item-${type}-${itemData.row ?? 0}-${itemData.col ?? 0}`;
  const group = new THREE.Group();
  group.name = `collectible-item-${type}-${id}`;

  if (type === COLLECTIBLE_TYPES.HEALTH_CAPSULE) {
    buildHealthCapsuleParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.SOUL_SHARDS) {
    buildSoulShardParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.ENERGY_CELL) {
    buildEnergyCellParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.ECHO_REVEAL) {
    buildEchoRevealParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.TIME_FRAGMENT) {
    buildTimeFragmentParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.WATCHERS_EYE) {
    buildWatchersEyeParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.ECHO_PULSE) {
    buildEchoPulseParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.SPIRIT_LANTERN) {
    buildSpiritLanternParts(group, id, itemData.row, itemData.col);
    return group;
  }
  if (type === COLLECTIBLE_TYPES.FLARE_AMMO) {
    buildFlareAmmoParts(group, id, itemData.row, itemData.col);
    return group;
  }

  let primaryColor = COLLECTIBLE_PALETTE.healthPrimary;
  const coreColor = 0xffffff;

  if (type === COLLECTIBLE_TYPES.SPECTRAL_COMPASS) {
    primaryColor = COLLECTIBLE_PALETTE.compassPrimary;
  } else if (type === COLLECTIBLE_TYPES.PHANTOM_VEIL) {
    primaryColor = COLLECTIBLE_PALETTE.veilPrimary;
  } else if (type === COLLECTIBLE_TYPES.WARDING_CHARM) {
    primaryColor = COLLECTIBLE_PALETTE.wardingPrimary;
  }

  const bodyGeo = getPooledGeometry(
    `item:${type}:body`,
    () => new THREE.DodecahedronGeometry(0.24, 0)
  );
  const bodyMat = getPooledMaterial(
    `item:${type}:mat`,
    () =>
      createCollectibleMaterial({
        color: primaryColor,
        emissive: primaryColor,
        emissiveIntensity: 0.45,
        roughness: 0.22,
        metalness: 0.65,
      })
  );
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'item-body';
  group.add(bodyMesh);

  const coreGeo = getPooledGeometry(
    `item:${type}:core`,
    () => new THREE.OctahedronGeometry(0.12, 0)
  );
  const coreMat = getPooledMaterial(
    `item:${type}:core`,
    () =>
      createCollectibleMaterial({
        color: coreColor,
        emissive: coreColor,
        emissiveIntensity: 0.85,
        roughness: 0.1,
        metalness: 0.2,
      })
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.name = 'item-core';
  group.add(coreMesh);

  const haloGeo = getPooledGeometry(
    'item:halo',
    () => new THREE.TorusGeometry(0.36, 0.022, 8, 24)
  );
  const haloMat = getPooledMaterial(
    `item:${type}:halo`,
    () =>
      createCollectibleMaterial({
        color: primaryColor,
        emissive: primaryColor,
        emissiveIntensity: 0.6,
        roughness: 0.25,
        metalness: 0.8,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2.2;
  haloMesh.name = 'item-halo';
  group.add(haloMesh);

  const baseY = 0.90;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'item',
    type,
    id,
    baseY,
    bobAmp: 0.12,
    bobFreq: 2.2,
    spinSpeed: 1.8,
    phaseOffset: computePhaseOffset(id, itemData.row, itemData.col),
    accentColor: primaryColor,
    orbitRings: [haloMesh],
    coreMesh,
    coreMat,
  };

  return group;
}

/**
 * Builds Echo Reveal navigation breadcrumb markers.
 */
export function buildEchoMarkerMesh(cell = {}, index = 0, total = 1) {
  const isGoal = index === total - 1 && total > 1;
  const group = new THREE.Group();
  group.name = `echo-marker-${cell.row ?? 0}-${cell.col ?? 0}`;

  const roleKey = isGoal ? 'goal' : 'step';
  const moteGeo = getPooledGeometry(
    `echo:mote:${roleKey}`,
    () => new THREE.SphereGeometry(isGoal ? 0.2 : 0.14, 16, 16)
  );
  const color = isGoal
    ? COLLECTIBLE_PALETTE.echoPathFinal
    : COLLECTIBLE_PALETTE.echoPathStep;
  const moteMat = getPooledMaterial(
    `echo:mote:${roleKey}`,
    () =>
      createCollectibleMaterial({
        color,
        emissive: color,
        emissiveIntensity: isGoal ? 0.95 : 0.75,
        roughness: 0.15,
        metalness: 0.2,
        transparent: true,
        opacity: 0.9,
      })
  );
  const moteMesh = new THREE.Mesh(moteGeo, moteMat);
  moteMesh.position.y = 0.28;
  group.add(moteMesh);

  const ringGeo = getPooledGeometry(
    'echo:ring',
    () => new THREE.RingGeometry(0.25, 0.32, 24)
  );
  const ringMat = getPooledMaterial(
    `echo:ring:${roleKey}`,
    () =>
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
  );
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.05;
  group.add(ringMesh);

  group.userData = {
    isGoal,
    index,
    phaseOffset: index * 0.45,
    moteMesh,
    ringMesh,
    ringMat,
    moteBaseY: 0.28,
  };

  return group;
}

/**
 * Builds a multi-part procedural 3D Resonance Keycard / Node mesh.
 */
export function buildKeycardMesh(keycardData = {}, options = null) {
  const qualityPreset = options?.qualityPreset ?? keycardData?.qualityPreset ?? null;
  const prevUseLambert = _activeCollectibleUseLambert;
  if (qualityPreset !== null) {
    _activeCollectibleUseLambert = normalizeQualityPreset(qualityPreset) === 'performance';
  }
  try {
    return buildKeycardMeshInternal(keycardData);
  } finally {
    _activeCollectibleUseLambert = prevUseLambert;
  }
}

function buildKeycardMeshInternal(keycardData = {}) {
  const id =
    keycardData.id || `keycard-${keycardData.row ?? 0}-${keycardData.col ?? 0}`;
  const group = new THREE.Group();
  group.name = `collectible-keycard-${id}`;

  const bodyGeo = getPooledGeometry(
    'keycard:body',
    () => new THREE.BoxGeometry(0.44, 0.62, 0.055)
  );
  const bodyMat = getPooledMaterial(
    'keycard:body',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.keycardChassis,
        roughness: 0.42,
        metalness: 0.78,
      })
  );
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'keycard-chassis';
  group.add(bodyMesh);

  const frameGeo = getPooledGeometry(
    'keycard:frame',
    () => new THREE.BoxGeometry(0.48, 0.66, 0.032)
  );
  const frameMat = getPooledMaterial(
    'keycard:frame',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.keycardPrimary,
        emissive: COLLECTIBLE_PALETTE.keycardPrimary,
        emissiveIntensity: 0.52,
        roughness: 0.22,
        metalness: 0.86,
      })
  );
  const frameMesh = new THREE.Mesh(frameGeo, frameMat);
  frameMesh.name = 'keycard-trim-frame';
  group.add(frameMesh);

  const coreGeo = getPooledGeometry(
    'keycard:core',
    () => new THREE.OctahedronGeometry(0.145, 0)
  );
  const coreMat = getPooledMaterial(
    'keycard:core',
    () =>
      createCollectibleMaterial({
        color: 0xe0f2fe,
        emissive: COLLECTIBLE_PALETTE.keycardCore,
        emissiveIntensity: 0.95,
        roughness: 0.12,
        metalness: 0.2,
      })
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.scale.set(0.9, 1.15, 0.7);
  coreMesh.position.y = 0.05;
  coreMesh.name = 'keycard-core-gem';
  group.add(coreMesh);

  const chipGeo = getPooledGeometry(
    'keycard:chip',
    () => new THREE.BoxGeometry(0.16, 0.11, 0.068)
  );
  const chipMat = getPooledMaterial(
    'keycard:chip',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.keycardChip,
        emissive: COLLECTIBLE_PALETTE.keycardChip,
        emissiveIntensity: 0.25,
        roughness: 0.25,
        metalness: 0.9,
      })
  );
  const chipMesh = new THREE.Mesh(chipGeo, chipMat);
  chipMesh.position.set(0, -0.17, 0);
  chipMesh.name = 'keycard-contact-chip';
  group.add(chipMesh);

  const haloGeo = getPooledGeometry(
    'keycard:halo',
    () => new THREE.TorusGeometry(0.42, 0.024, 8, 28)
  );
  const haloMat = getPooledMaterial(
    'keycard:halo',
    () =>
      createCollectibleMaterial({
        color: COLLECTIBLE_PALETTE.keycardCore,
        emissive: COLLECTIBLE_PALETTE.keycardPrimary,
        emissiveIntensity: 0.75,
        roughness: 0.2,
        metalness: 0.55,
      })
  );
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.set(Math.PI / 2.6, 0.25, 0);
  haloMesh.name = 'keycard-orbital-halo';
  group.add(haloMesh);

  const baseY = 1.02;
  group.position.y = baseY;

  group.userData = {
    collectibleKind: 'keycard',
    id,
    baseY,
    bobAmp: 0.15,
    bobFreq: 2.2,
    spinSpeed: 1.5,
    phaseOffset: computePhaseOffset(id, keycardData.row, keycardData.col),
    accentColor: COLLECTIBLE_PALETTE.keycardPrimary,
    orbitRings: [haloMesh],
    coreMesh,
    coreMat,
  };

  return group;
}

function resolveBurstColor(kind) {
  if (kind === COLLECTIBLE_TYPES.HEALTH_CAPSULE) {
    return COLLECTIBLE_PALETTE.healthPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.SOUL_SHARDS) {
    return COLLECTIBLE_PALETTE.soulPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.ENERGY_CELL) {
    return COLLECTIBLE_PALETTE.energyPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.SPECTRAL_COMPASS) {
    return COLLECTIBLE_PALETTE.compassPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.PHANTOM_VEIL) {
    return COLLECTIBLE_PALETTE.veilPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.WARDING_CHARM) {
    return COLLECTIBLE_PALETTE.wardingPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.TIME_FRAGMENT) {
    return COLLECTIBLE_PALETTE.timePrimary;
  }
  if (kind === COLLECTIBLE_TYPES.WATCHERS_EYE) {
    return COLLECTIBLE_PALETTE.watchersPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.SPIRIT_LANTERN) {
    return COLLECTIBLE_PALETTE.spiritLanternPrimary;
  }
  if (kind === COLLECTIBLE_TYPES.FLARE_AMMO) {
    return COLLECTIBLE_PALETTE.flareAmmoPrimary;
  }
  if (
    kind === COLLECTIBLE_TYPES.ECHO_REVEAL ||
    kind === COLLECTIBLE_TYPES.ECHO_PULSE
  ) {
    return COLLECTIBLE_PALETTE.echoPulsePrimary;
  }
  if (kind === 'keycard' || kind === 'resonance_keycard') {
    return COLLECTIBLE_PALETTE.keycardPrimary;
  }
  if (kind === 'gate_unlock') {
    return COLLECTIBLE_PALETTE.gateUnlock;
  }
  return COLLECTIBLE_PALETTE.soulPrimary;
}

export function buildCollectionBurst(
  kind = 'item',
  worldPos = { x: 0, y: 1, z: 0 }
) {
  const group = new THREE.Group();
  group.name = `collection-burst-${kind}`;

  const count = 10;
  const color = resolveBurstColor(kind);
  const particleGeo = getPooledGeometry(
    'burst:particle',
    () => new THREE.SphereGeometry(0.06, 8, 8)
  );
  const particleMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 1,
  });

  const particles = [];
  const velocities = [];

  for (let i = 0; i < count; i += 1) {
    const mesh = new THREE.Mesh(particleGeo, particleMat);
    const theta = (i / count) * Math.PI * 2;
    const phi = (Math.random() - 0.5) * Math.PI;
    const speed = 1.2 + Math.random() * 1.6;

    velocities.push(
      new THREE.Vector3(
        Math.cos(theta) * Math.cos(phi) * speed,
        Math.sin(phi) * speed + 1.5,
        Math.sin(theta) * Math.cos(phi) * speed
      )
    );

    mesh.position.set(0, 0.2, 0);
    group.add(mesh);
    particles.push(mesh);
  }

  group.position.set(worldPos.x, worldPos.y, worldPos.z);
  group.userData = {
    kind,
    elapsed: 0,
    duration: 0.46,
    particles,
    velocities,
    material: particleMat,
  };

  return group;
}

export function updateCollectionBurst(group, progress) {
  if (!group || !group.userData) return;
  const { particles, velocities } = group.userData;
  const dt = 0.016;

  for (let i = 0; i < particles.length; i += 1) {
    const p = particles[i];
    const v = velocities[i];
    p.position.addScaledVector(v, dt);
    v.y -= 3.5 * dt;
  }

  const mat = group.userData.material;
  if (mat) {
    mat.opacity = Math.max(0, 1 - Math.max(0, Math.min(1, progress)));
  }
}

export function resetCollectionBurst(
  group,
  kindOrWorldPos = 'item',
  maybeWorldPos = null
) {
  if (!group) return;
  const hasExplicitKind = typeof kindOrWorldPos === 'string';
  const resolvedKind = hasExplicitKind
    ? kindOrWorldPos
    : group.userData?.kind || 'item';
  const resolvedWorldPos = hasExplicitKind
    ? maybeWorldPos || { x: 0, y: 1, z: 0 }
    : kindOrWorldPos || { x: 0, y: 1, z: 0 };

  group.name = `collection-burst-${resolvedKind}`;
  group.position.set(resolvedWorldPos.x, resolvedWorldPos.y, resolvedWorldPos.z);
  group.userData.kind = resolvedKind;
  group.userData.elapsed = 0;
  const { particles, velocities, material } = group.userData;

  if (material) {
    material.color?.setHex?.(resolveBurstColor(resolvedKind));
    material.opacity = 1;
  }

  for (let i = 0; i < particles.length; i += 1) {
    particles[i].position.set(0, 0.2, 0);
    const theta = (i / particles.length) * Math.PI * 2;
    const phi = (Math.random() - 0.5) * Math.PI;
    const speed = 1.2 + Math.random() * 1.6;
    velocities[i].set(
      Math.cos(theta) * Math.cos(phi) * speed,
      Math.sin(phi) * speed + 1.5,
      Math.sin(theta) * Math.cos(phi) * speed
    );
  }
  group.visible = true;
}
