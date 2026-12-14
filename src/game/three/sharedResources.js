/**
 * Shared Three.js resource ownership and reference-counted pool lifecycle
 * registry for THE ABYSS Android.
 *
 * Prevents scene-level disposal from freeing shared procedural textures that
 * are still in use, while ensuring all pooled GL resources are deterministically
 * disposed when the last active NativeSceneSession tears down (including across
 * GL context loss and recovery).
 */

import * as THREE from 'three';

const sharedResources = new WeakSet();
const activeOwners = new Set();
const poolClearers = new Set();
const textureAnisotropySyncers = new Set();

export function markSharedResource(resource) {
  if (resource && (typeof resource === 'object' || typeof resource === 'function')) {
    sharedResources.add(resource);
    if (resource.userData && typeof resource.userData === 'object') {
      resource.userData.isShared = true;
    }
  }
  return resource;
}

export function isSharedResource(resource) {
  if (!resource) return false;
  return sharedResources.has(resource) || Boolean(resource.userData?.isShared);
}

export function registerSharedPoolClearer(clearFn) {
  if (typeof clearFn === 'function') {
    poolClearers.add(clearFn);
  }
}

export function registerTextureAnisotropySyncer(syncFn) {
  if (typeof syncFn === 'function') {
    textureAnisotropySyncers.add(syncFn);
  }
}

export function getTextureAnisotropySyncers() {
  return textureAnisotropySyncers;
}

export function acquireSharedPools(ownerToken) {
  if (ownerToken !== undefined && ownerToken !== null) {
    activeOwners.add(ownerToken);
  }
  return activeOwners.size;
}

export function disposeAllSharedPools() {
  for (const clearFn of poolClearers) {
    try {
      clearFn();
    } catch {
      // Guard pool teardown against already-lost GL contexts.
    }
  }
}

export function releaseSharedPools(ownerToken) {
  if (ownerToken !== undefined && ownerToken !== null) {
    activeOwners.delete(ownerToken);
  }
  if (activeOwners.size === 0) {
    disposeAllSharedPools();
  }
  return activeOwners.size;
}

export function getActiveSharedPoolOwnerCount() {
  return activeOwners.size;
}

/**
 * Bounded LRU retention cap for procedural quality-tier texture pools.
 * Retains the active quality preset plus the most recently used prior preset
 * so toggling between two presets is an instant cache hit without retaining
 * all presets indefinitely in GPU/CPU memory.
 */
export const MAX_CACHED_QUALITY_PRESETS = 2;

export function nowMs() {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.performance &&
    typeof globalThis.performance.now === 'function'
  ) {
    return globalThis.performance.now();
  }
  return Date.now();
}

export function yieldToEventLoop() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function isTextureDisposed(tex) {
  return Boolean(tex && tex.userData?.isDisposed);
}

export function disposeTextureSafely(tex) {
  if (!tex || typeof tex !== 'object') return;
  if (tex.userData && typeof tex.userData === 'object') {
    tex.userData.isDisposed = true;
  } else {
    tex.userData = { isDisposed: true };
  }
  try {
    tex.dispose?.();
  } catch {
    // Guard texture disposal against already-lost GL contexts.
  }
}

/**
 * Executes row-indexed CPU work cooperatively in genuinely bounded slices
 * (capped by both wall-clock budget and row count) so Hermes never blocks
 * the React Native UI thread during procedural DataTexture generation.
 *
 * Returns `true` when all rows finish or `false` if cancelled mid-flight.
 */
export async function runChunkedRowsAsync(
  totalRows,
  processRowRange,
  { shouldCancel = null, budgetMs = 8, maxRowsPerSlice = Infinity, stepRows = 8 } = {}
) {
  const safeTotal = Math.max(0, Math.floor(Number(totalRows) || 0));
  if (safeTotal === 0) {
    return !(typeof shouldCancel === 'function' && shouldCancel());
  }

  const safeBudget = Math.max(2, Number(budgetMs) || 8);
  // Enforce wall-clock budgeting as the primary cooperative yield bound so fast
  // low-res row passes do not waste ~40-80ms per Android timer tick, while
  // still guaranteeing a hard upper bound if a platform clock does not advance.
  const requestedCap = Number(maxRowsPerSlice);
  const safeMaxRows =
    Number.isFinite(requestedCap) && requestedCap > 0
      ? Math.max(safeTotal, Math.floor(requestedCap))
      : safeTotal;
  const safeStep = Math.max(1, Math.min(safeMaxRows, Math.floor(Number(stepRows) || 8)));

  let row = 0;
  while (row < safeTotal) {
    if (typeof shouldCancel === 'function' && shouldCancel()) {
      return false;
    }

    const sliceStart = nowMs();
    let rowsDoneInSlice = 0;

    while (row < safeTotal && rowsDoneInSlice < safeMaxRows) {
      const remainingInSlice = safeMaxRows - rowsDoneInSlice;
      const chunkCount = Math.min(safeStep, remainingInSlice, safeTotal - row);
      const nextRow = row + chunkCount;
      processRowRange(row, nextRow);
      row = nextRow;
      rowsDoneInSlice += chunkCount;

      if (row < safeTotal && nowMs() - sliceStart >= safeBudget) {
        break;
      }
    }

    if (row < safeTotal) {
      await yieldToEventLoop();
    }
  }

  return !(typeof shouldCancel === 'function' && shouldCancel());
}

/**
 * Dual-tier material helpers for Low (`performance` -> MeshLambertMaterial) vs.
 * Balanced/High (`MeshStandardMaterial`).
 *
 * Each logical material lazily creates at most one cached peer in the opposite
 * tier (linked via `userData.tierPeer`) so shared materials remain shared across
 * all referencing meshes, switching presets is O(1), and both peers are
 * deterministically disposed together on teardown.
 */
function buildLambertParamsFromSource(source, lambertColorLift = 0) {
  const params = {};
  if (source.name) params.name = source.name;
  if (source.color !== undefined) {
    const color =
      source.color && typeof source.color.clone === 'function'
        ? source.color.clone()
        : new THREE.Color(source.color);
    if (lambertColorLift > 0) {
      color.offsetHSL(0, 0, lambertColorLift);
    }
    params.color = color;
  }
  if (source.map !== undefined) params.map = source.map || null;
  if (source.emissive !== undefined) {
    params.emissive =
      source.emissive && typeof source.emissive.clone === 'function'
        ? source.emissive.clone()
        : new THREE.Color(source.emissive);
  }
  if (source.emissiveIntensity !== undefined) {
    params.emissiveIntensity = source.emissiveIntensity;
  }
  if (source.transparent !== undefined) params.transparent = Boolean(source.transparent);
  if (source.opacity !== undefined) params.opacity = source.opacity;
  if (source.side !== undefined) params.side = source.side;
  if (source.fog !== undefined) params.fog = Boolean(source.fog);
  if (source.depthWrite !== undefined) params.depthWrite = Boolean(source.depthWrite);
  if (source.depthTest !== undefined) params.depthTest = Boolean(source.depthTest);
  if (source.polygonOffset !== undefined) {
    params.polygonOffset = Boolean(source.polygonOffset);
  }
  if (source.polygonOffsetFactor !== undefined) {
    params.polygonOffsetFactor = source.polygonOffsetFactor;
  }
  if (source.polygonOffsetUnits !== undefined) {
    params.polygonOffsetUnits = source.polygonOffsetUnits;
  }
  if (source.vertexColors !== undefined) {
    params.vertexColors = Boolean(source.vertexColors);
  }
  if (source.alphaTest !== undefined) params.alphaTest = source.alphaTest;
  if (source.toneMapped !== undefined) params.toneMapped = Boolean(source.toneMapped);
  if (source.dithering !== undefined) params.dithering = Boolean(source.dithering);
  if (source.blending !== undefined) params.blending = source.blending;
  return params;
}

export function createTieredMaterial(
  standardParams = {},
  { useLambert = false, lambertColorLift = 0 } = {}
) {
  const baseColorHex =
    standardParams.color !== undefined
      ? standardParams.color && typeof standardParams.color.getHex === 'function'
        ? standardParams.color.getHex()
        : standardParams.color
      : 0xffffff;
  const spec = {
    roughness:
      Number.isFinite(standardParams.roughness) ? standardParams.roughness : 0.5,
    metalness:
      Number.isFinite(standardParams.metalness) ? standardParams.metalness : 0,
    bumpScale:
      Number.isFinite(standardParams.bumpScale) ? standardParams.bumpScale : 0,
    envMapIntensity: Number.isFinite(standardParams.envMapIntensity)
      ? standardParams.envMapIntensity
      : 1,
    baseColorHex,
    lambertColorLift,
  };

  if (useLambert) {
    const lambert = new THREE.MeshLambertMaterial(
      buildLambertParamsFromSource(standardParams, lambertColorLift)
    );
    lambert.userData = {
      ...(lambert.userData || {}),
      standardMaterialSpec: spec,
    };
    return lambert;
  }

  const standard = new THREE.MeshStandardMaterial(standardParams);
  standard.userData = {
    ...(standard.userData || {}),
    standardMaterialSpec: spec,
  };
  return standard;
}

export function getMaterialForQualityTier(mat, useLambert) {
  if (!mat || typeof mat !== 'object') return mat;
  const wantLambert = Boolean(useLambert);
  if (!mat.isMeshStandardMaterial && !mat.isMeshLambertMaterial) {
    return mat;
  }
  if (
    (wantLambert && mat.isMeshLambertMaterial) ||
    (!wantLambert && mat.isMeshStandardMaterial)
  ) {
    return mat;
  }

  const existingPeer = mat.userData?.tierPeer || null;
  if (existingPeer) {
    if (existingPeer.map !== (mat.map || null)) {
      const hadMap = Boolean(existingPeer.map);
      const hasMap = Boolean(mat.map);
      existingPeer.map = mat.map || null;
      if (hadMap !== hasMap) existingPeer.needsUpdate = true;
    }
    if (existingPeer.opacity !== mat.opacity) {
      existingPeer.opacity = mat.opacity;
    }
    if (existingPeer.transparent !== mat.transparent) {
      existingPeer.transparent = mat.transparent;
      existingPeer.needsUpdate = true;
    }
    if (existingPeer.emissive && mat.emissive) {
      existingPeer.emissive.copy(mat.emissive);
    }
    if (existingPeer.emissiveIntensity !== mat.emissiveIntensity) {
      existingPeer.emissiveIntensity = mat.emissiveIntensity;
    }
    return existingPeer;
  }

  const spec = mat.userData?.standardMaterialSpec || null;
  const lambertColorLift = Number(spec?.lambertColorLift) || 0;
  let peer;

  if (wantLambert) {
    peer = new THREE.MeshLambertMaterial(
      buildLambertParamsFromSource(mat, lambertColorLift)
    );
  } else {
    const baseParams = buildLambertParamsFromSource(mat, 0);
    if (spec && spec.baseColorHex !== undefined) {
      baseParams.color = new THREE.Color(spec.baseColorHex);
    }
    peer = new THREE.MeshStandardMaterial({
      ...baseParams,
      roughness: Number.isFinite(spec?.roughness) ? spec.roughness : 0.65,
      metalness: Number.isFinite(spec?.metalness) ? spec.metalness : 0.1,
      bumpScale: Number.isFinite(spec?.bumpScale) ? spec.bumpScale : 0,
      envMapIntensity: Number.isFinite(spec?.envMapIntensity)
        ? spec.envMapIntensity
        : 1,
    });
  }

  peer.userData = {
    ...(mat.userData || {}),
    ...(peer.userData || {}),
    standardMaterialSpec: spec,
    tierPeer: mat,
  };
  mat.userData = {
    ...(mat.userData || {}),
    tierPeer: peer,
  };

  if (isSharedResource(mat)) {
    markSharedResource(peer);
  }
  return peer;
}

export function applyMaterialTierToObject3D(root, useLambert) {
  if (!root || typeof root.traverse !== 'function') return false;
  let changed = false;
  root.traverse((obj) => {
    if (!obj || !obj.material) return;
    if (Array.isArray(obj.material)) {
      let arrayChanged = false;
      const nextArray = obj.material.map((m) => {
        const nextM = getMaterialForQualityTier(m, useLambert);
        if (nextM !== m) arrayChanged = true;
        return nextM;
      });
      if (arrayChanged) {
        obj.material = nextArray;
        changed = true;
      }
    } else {
      const nextMat = getMaterialForQualityTier(obj.material, useLambert);
      if (nextMat !== obj.material) {
        obj.material = nextMat;
        changed = true;
      }
    }
  });
  return changed;
}

export function disposeMaterialWithTierPeer(mat, { allowShared = false } = {}) {
  if (!mat || typeof mat !== 'object') return;
  if (Array.isArray(mat)) {
    for (let i = 0; i < mat.length; i += 1) {
      disposeMaterialWithTierPeer(mat[i], { allowShared });
    }
    return;
  }
  if (!allowShared && isSharedResource(mat)) {
    return;
  }
  const peer = mat.userData?.tierPeer || null;
  if (mat.userData) {
    mat.userData.tierPeer = null;
  }
  if (peer?.userData && peer.userData.tierPeer === mat) {
    peer.userData.tierPeer = null;
  }
  try {
    mat.dispose?.();
  } catch {
    // Guard against teardown on an already-lost GL context.
  }
  if (peer && (allowShared || !isSharedResource(peer))) {
    try {
      peer.dispose?.();
    } catch {
      // Guard against teardown on an already-lost GL context.
    }
  }
}


