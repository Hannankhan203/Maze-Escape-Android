import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import {
  FACE_BOT,
  FACE_TOP,
  buildMergedBoxesWithCulling,
} from './geometryOptimization';
import {
  getMazeSurfaceTextureSet,
  resolveTextureQualityPreset,
  shouldUseSurfaceDetailMaps,
} from './mazeSurfaceTextures';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  disposeTextureSafely,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  isSharedResource,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  registerTextureAnisotropySyncer,
  runChunkedRowsAsync,
} from './sharedResources';
import { syncExitGateOutlineColor } from './highContrastOutlines';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  SANDBOX_CATEGORY_IDS,
  isSandboxItemEnabled,
} from '../sandbox/sandboxConfig';

/**
 * Articulated architectural elevator rigs, movable cabins, walkable threshold
 * ramps, shaft assemblies, floor-height solver, and prop collider descriptors
 * for THE ABYSS Android.
 *
 * Implements:
 * - Parameterized `startElevatorGroup` and `exitElevatorGroup` containing
 *   fixed portal/shaft architecture, corner H-columns, guide rails, sheaves,
 *   hoist cables, extraction counterweight, movable `cabinGroup`s (floor deck
 *   at `0.06m`), and open-side threshold ramps (`1.44m..1.84m`, `0.06m->0.0m`)
 * - Starting Lift permanently open thresholds (no 3D start doors)
 * - Extraction Lift 4 telescoping door leaves (`syncExtractionDoorPositions`),
 *   `lockBarGroup`, and exterior control console
 * - Shared zero-allocation `getElevatorFloorHeightAtWorld(x, z, sceneryState)`
 * - Shared `getElevatorColliderDescriptors(sceneryState)`
 * - CPU-driven cabin material attenuation for shaft elevation (zero onBeforeCompile)
 * - Optional preallocated landing dust-pool infrastructure (zero runtime geo alloc)
 */

export const ELEVATOR_DECK_TOP_Y = 0.06;
export const ELEVATOR_DECK_HALF_SPAN = 1.44;
export const ELEVATOR_RAMP_WIDTH = 0.4;
export const ELEVATOR_OUTER_BOUND =
  ELEVATOR_DECK_HALF_SPAN + ELEVATOR_RAMP_WIDTH; // 1.84m

export const ELEVATOR_SHAFT_CONFIG = Object.freeze({
  cutoutHalfSpan: 1.54,
  soffitY: 3.6,
  startShaftTopY: 22.8,
  exitShaftTopY: 25.4,
  fadeStartY: 5.0,
  fadeEndY: 18.4,
  minVisibility: 0.04,
  verticalBands: 7,
});

export const ELEVATOR_SCENERY_PALETTE = Object.freeze({
  startSteel: 0x4b423d,
  startRustAccent: 0x61473b,
  exitSteel: 0x42546a,
  exitTrim: 0x5c7694,
  exitStatusGlow: 0x76d6ff,
  exitLockedGlow: 0xf43f5e,
  exitUnlockedGlow: 0x34d399,
  startDeadLamp: 0x261d1c,
  shaftConcrete: 0x223044,
  shaftCrownVoid: 0x030508,
  guideRailSteel: 0x3b495e,
  hoistCable: 0x222a36,
  sheaveSteel: 0x4e5f73,
  counterweightSteel: 0x364354,
  consoleBody: 0x2b3544,
  dustParticle: 0x9aa4b2,
});

const ELEVATOR_TEX_SIZES = Object.freeze({
  performance: 64,
  balanced: 128,
  high: 256,
});

const elevatorTexPool = new Map();
const elevatorPresetLastUsed = new Map();
const inFlightElevatorWarmers = new Map();
let elevatorLruSeq = 0;

function touchElevatorPresetLru(presetId) {
  elevatorLruSeq += 1;
  elevatorPresetLastUsed.set(presetId, elevatorLruSeq);
}

function isElevatorBundleUsable(bundle) {
  return Boolean(
    bundle &&
      !bundle.disposed &&
      bundle.panelMap &&
      !isTextureDisposed(bundle.panelMap) &&
      (!bundle.panelBump || !isTextureDisposed(bundle.panelBump)) &&
      (!bundle.hazardMap || !isTextureDisposed(bundle.hazardMap))
  );
}

function disposeElevatorBundle(bundle) {
  if (!bundle || bundle.disposed) return;
  bundle.disposed = true;
  disposeTextureSafely(bundle.panelMap);
  disposeTextureSafely(bundle.panelBump);
  disposeTextureSafely(bundle.hazardMap);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hash2i(ix, iy, seed = 1801) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/**
 * Matches reference shaftDepthShader.js vertical attenuation curve so shaft
 * walls, rails, and hoist cables dissolve smoothly into abyssal darkness
 * without relying on custom WebGL `onBeforeCompile` shader patches.
 */
export function computeShaftDepthVisibility(
  y,
  fadeStartY = ELEVATOR_SHAFT_CONFIG.fadeStartY,
  fadeEndY = ELEVATOR_SHAFT_CONFIG.fadeEndY,
  minVisibility = ELEVATOR_SHAFT_CONFIG.minVisibility
) {
  if (y <= fadeStartY) return 1.0;
  if (y >= fadeEndY) return minVisibility;
  const t = clamp((y - fadeStartY) / Math.max(0.001, fadeEndY - fadeStartY), 0, 1);
  const smooth = t * t * (3 - 2 * t);
  return minVisibility + (1 - minVisibility) * (1 - smooth);
}

export function isElevatorShaftsEnabled(maze) {
  const sandboxConfig = maze?.sandboxConfig || null;
  return (
    !sandboxConfig ||
    isSandboxItemEnabled(
      sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.ELEVATOR_SHAFTS
    )
  );
}

export function isElevatorPortalEnabled(maze, kind) {
  const sandboxConfig = maze?.sandboxConfig || null;
  if (!sandboxConfig) return true;
  const itemType =
    kind === 'start'
      ? ENVIRONMENTAL_OBJECT_TYPES.BROKEN_START_ELEVATOR
      : kind === 'exit'
        ? ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR
        : null;
  if (!itemType) return true;
  return isSandboxItemEnabled(
    sandboxConfig,
    SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
    itemType
  );
}

/**
 * Computes world-space XZ ceiling shaft cutout rectangles centered above
 * `maze.start` and `maze.exit`.
 * Returns `[]` when `ELEVATOR_SHAFTS` is disabled in `maze.sandboxConfig`
 * (unless `respectSandbox: false` is passed).
 */
export function resolveElevatorShaftCutouts(
  maze,
  halfSpan = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan,
  { respectSandbox = true } = {}
) {
  const cutouts = [];
  if (!maze || !Array.isArray(maze.grid)) return cutouts;
  if (respectSandbox && !isElevatorShaftsEnabled(maze)) return cutouts;

  const entries = [
    { kind: 'start', cell: maze.start },
    { kind: 'exit', cell: maze.exit },
  ];

  for (let i = 0; i < entries.length; i += 1) {
    const { kind, cell } = entries[i];
    if (!cell || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) {
      continue;
    }
    const wp = gridToWorld(cell.row, cell.col, maze);
    if (!wp) continue;
    cutouts.push({
      kind,
      row: cell.row,
      col: cell.col,
      centerX: wp.x,
      centerZ: wp.z,
      minX: wp.x - halfSpan,
      maxX: wp.x + halfSpan,
      minZ: wp.z - halfSpan,
      maxZ: wp.z + halfSpan,
    });
  }

  return cutouts;
}

/**
 * Subtracts XZ rectangular shaft cutouts from axis-aligned ceiling deck boxes
 * so vertical elevator shafts pierce cleanly through the concrete slab.
 */
export function subtractCutoutRectsFromBoxes(boxes, cutouts, margin = 0.01) {
  if (!Array.isArray(boxes) || boxes.length === 0) return [];
  if (!Array.isArray(cutouts) || cutouts.length === 0) return boxes;

  let current = boxes;
  for (let c = 0; c < cutouts.length; c += 1) {
    const cut = cutouts[c];
    if (!cut) continue;
    const cMinX = cut.minX - margin;
    const cMaxX = cut.maxX + margin;
    const cMinZ = cut.minZ - margin;
    const cMaxZ = cut.maxZ + margin;

    const next = [];
    for (let i = 0; i < current.length; i += 1) {
      const b = current[i];
      const bMinX = b.cx - b.sx * 0.5;
      const bMaxX = b.cx + b.sx * 0.5;
      const bMinZ = b.cz - b.sz * 0.5;
      const bMaxZ = b.cz + b.sz * 0.5;

      const overlaps =
        bMinX < cMaxX && bMaxX > cMinX && bMinZ < cMaxZ && bMaxZ > cMinZ;
      if (!overlaps) {
        next.push(b);
        continue;
      }

      const ix0 = Math.max(bMinX, cMinX);
      const ix1 = Math.min(bMaxX, cMaxX);
      const iz0 = Math.max(bMinZ, cMinZ);
      const iz1 = Math.min(bMaxZ, cMaxZ);

      if (ix0 - bMinX > 0.04) {
        next.push({
          ...b,
          cx: (bMinX + ix0) * 0.5,
          sx: ix0 - bMinX,
        });
      }
      if (bMaxX - ix1 > 0.04) {
        next.push({
          ...b,
          cx: (ix1 + bMaxX) * 0.5,
          sx: bMaxX - ix1,
        });
      }
      if (iz0 - bMinZ > 0.04 && ix1 - ix0 > 0.04) {
        next.push({
          ...b,
          cx: (ix0 + ix1) * 0.5,
          cz: (bMinZ + iz0) * 0.5,
          sx: ix1 - ix0,
          sz: iz0 - bMinZ,
        });
      }
      if (bMaxZ - iz1 > 0.04 && ix1 - ix0 > 0.04) {
        next.push({
          ...b,
          cx: (ix0 + ix1) * 0.5,
          cz: (iz1 + bMaxZ) * 0.5,
          sx: ix1 - ix0,
          sz: bMaxZ - iz1,
        });
      }
    }
    current = next;
  }

  return current;
}

/**
 * Resolves open corridor sides around an elevator cell and selects a primary
 * doorway orientation (`yaw`) aligned with an unobstructed corridor arm.
 * Local `-Z` is front doorway; `yaw` rotates local frame into world XZ.
 */
export function resolveElevatorLayout(maze, cell, preferredForward = null) {
  const grid = maze?.grid;
  const rows = grid?.length || 0;
  const cols = grid?.[0]?.length || 0;
  const isOpen = (r, c) =>
    r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] === CELL_TYPES.PATH;

  const openWorld = {
    east: isOpen(cell.row, cell.col + 1), // +X
    south: isOpen(cell.row + 1, cell.col), // +Z
    north: isOpen(cell.row - 1, cell.col), // -Z
    west: isOpen(cell.row, cell.col - 1), // -X
  };

  // Match Three.js Y-rotation where local (0, 0, -1) rotates to:
  // yaw = -PI/2 -> (+1, 0, 0) East
  // yaw = PI    -> (0, 0, +1) South
  // yaw = 0     -> (0, 0, -1) North
  // yaw = PI/2  -> (-1, 0, 0) West
  let primaryDir = 'east';
  if (preferredForward) {
    if (preferredForward.x > 0.5 && openWorld.east) primaryDir = 'east';
    else if (preferredForward.z > 0.5 && openWorld.south) primaryDir = 'south';
    else if (preferredForward.z < -0.5 && openWorld.north) primaryDir = 'north';
    else if (preferredForward.x < -0.5 && openWorld.west) primaryDir = 'west';
    else if (openWorld.east) primaryDir = 'east';
    else if (openWorld.south) primaryDir = 'south';
    else if (openWorld.north) primaryDir = 'north';
    else if (openWorld.west) primaryDir = 'west';
  } else if (openWorld.east) primaryDir = 'east';
  else if (openWorld.south) primaryDir = 'south';
  else if (openWorld.north) primaryDir = 'north';
  else if (openWorld.west) primaryDir = 'west';

  let yaw = 0;
  let localOpen;
  if (primaryDir === 'east') {
    yaw = -Math.PI * 0.5;
    localOpen = {
      front: openWorld.east,
      back: openWorld.west,
      left: openWorld.north,
      right: openWorld.south,
    };
  } else if (primaryDir === 'south') {
    yaw = Math.PI;
    localOpen = {
      front: openWorld.south,
      back: openWorld.north,
      left: openWorld.east,
      right: openWorld.west,
    };
  } else if (primaryDir === 'west') {
    yaw = Math.PI * 0.5;
    localOpen = {
      front: openWorld.west,
      back: openWorld.east,
      left: openWorld.south,
      right: openWorld.north,
    };
  } else {
    yaw = 0;
    localOpen = {
      front: openWorld.north,
      back: openWorld.south,
      left: openWorld.west,
      right: openWorld.east,
    };
  }

  const openDirs = {
    front: localOpen.front,
    back: localOpen.back,
    left: localOpen.left,
    right: localOpen.right,
  };

  return {
    primaryDir,
    yaw,
    openWorld,
    localOpen,
    openDirs,
  };
}

function createElevatorDataTexture(data, size, { srgb, anisotropy, qualityPreset }) {
  const tex = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  tex.flipY = false;
  tex.userData = { qualityPreset, isDisposed: false };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function createElevatorTextureBuildState(presetId) {
  const size = ELEVATOR_TEX_SIZES[presetId] || 64;
  const invSize = 1 / size;
  const anisotropy = RENDER_QUALITY_PRESETS[presetId]?.textures?.anisotropyCap ?? 1;
  const generateDetailMaps = shouldUseSurfaceDetailMaps(presetId);

  // 1. Weathered industrial riveted steel panel texture (used for start & exit bulkheads)
  const panelBytes = new Uint8Array(size * size * 4);
  const panelBump = generateDetailMaps ? new Uint8Array(size * size * 4) : null;
  // 2. Industrial hazard stripe trim texture (subtle amber/charcoal chevrons)
  const hazardBytes = new Uint8Array(size * size * 4);

  const processRows = (startY, endY) => {
    for (let y = startY; y < endY; y += 1) {
      const v = y * invSize;
      const seamV = Math.min(v % 0.5, 0.5 - (v % 0.5)) * size;
      const patchY = Math.floor(v * 8);
      const dvRivet = Math.abs(((v * 2) % 1) - 0.08) * size;
      const rivetCheckY = dvRivet < 1.8;
      const dvRivetSq = dvRivet * dvRivet;
      const rowBase = y * size;

      for (let x = 0; x < size; x += 1) {
        const u = x * invSize;
        const seamU = Math.min(u % 0.5, 0.5 - (u % 0.5)) * size;

        const brush = (hash2i(x >> 1, y, 2111) - 0.5) * 0.08;
        const patch = (hash2i(Math.floor(u * 8), patchY, 2143) - 0.5) * 0.14;
        const seam = Math.min(seamU, seamV) < 1.5 ? 0.24 : 0;

        // Subtle corner rivets near panel seams
        let rivet = 0;
        if (rivetCheckY) {
          const duRivet = Math.abs(((u * 2) % 1) - 0.08) * size;
          if (duRivet < 1.8 && duRivet * duRivet + dvRivetSq < 3.24) {
            rivet = 0.16;
          }
        }

        const lum = clamp(0.76 + brush + patch - seam + rivet, 0.34, 0.96);

        const p = (rowBase + x) * 4;
        const cv = Math.round(lum * 255);
        panelBytes[p] = cv;
        panelBytes[p + 1] = cv;
        panelBytes[p + 2] = cv;
        panelBytes[p + 3] = 255;

        if (generateDetailMaps) {
          const bVal = clamp(0.55 + brush + rivet * 1.4 - seam * 1.6, 0.1, 0.98);
          const bv = Math.round(bVal * 255);
          panelBump[p] = bv;
          panelBump[p + 1] = bv;
          panelBump[p + 2] = bv;
          panelBump[p + 3] = 255;
        }

        // Diagonal muted industrial hazard stripe
        const stripe = Math.floor((u + v) * 8) % 2 === 0;
        const grime = 0.78 + patch * 0.65 + brush * 0.6;
        if (stripe) {
          hazardBytes[p] = clamp(Math.round(186 * grime), 0, 255);
          hazardBytes[p + 1] = clamp(Math.round(138 * grime), 0, 255);
          hazardBytes[p + 2] = clamp(Math.round(44 * grime), 0, 255);
        } else {
          hazardBytes[p] = clamp(Math.round(34 * grime), 0, 255);
          hazardBytes[p + 1] = clamp(Math.round(40 * grime), 0, 255);
          hazardBytes[p + 2] = clamp(Math.round(48 * grime), 0, 255);
        }
        hazardBytes[p + 3] = 255;
      }
    }
  };

  const finalize = () => ({
    panelMap: createElevatorDataTexture(panelBytes, size, {
      srgb: true,
      anisotropy,
      qualityPreset: presetId,
    }),
    panelBump: generateDetailMaps
      ? createElevatorDataTexture(panelBump, size, {
          srgb: false,
          anisotropy,
          qualityPreset: presetId,
        })
      : null,
    hazardMap: createElevatorDataTexture(hazardBytes, size, {
      srgb: true,
      anisotropy,
      qualityPreset: presetId,
    }),
    size,
    qualityPreset: presetId,
    disposed: false,
  });

  return { size, processRows, finalize };
}

export function isElevatorSceneryPresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `elevator-tex:${presetId}`;
  return isElevatorBundleUsable(elevatorTexPool.get(key));
}

export function getElevatorTextureSet(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `elevator-tex:${presetId}`;
  const cached = elevatorTexPool.get(key);
  if (isElevatorBundleUsable(cached)) {
    touchElevatorPresetLru(presetId);
    return cached;
  }
  if (cached) {
    disposeElevatorBundle(cached);
    elevatorTexPool.delete(key);
  }

  const state = createElevatorTextureBuildState(presetId);
  state.processRows(0, state.size);
  const bundle = state.finalize();

  elevatorTexPool.set(key, bundle);
  touchElevatorPresetLru(presetId);
  return bundle;
}

export const warmElevatorTextureSet = getElevatorTextureSet;

/**
 * Non-blocking, row-sliced procedural elevator texture builder for smooth
 * preset switching and scene startup.
 */
export async function warmElevatorTextureSetAsync(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  { shouldCancel = null, budgetMs = 8 } = {}
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `elevator-tex:${presetId}`;

  while (true) {
    if (shouldCancel?.()) return null;
    const cached = elevatorTexPool.get(key);
    if (isElevatorBundleUsable(cached)) {
      touchElevatorPresetLru(presetId);
      return cached;
    }

    const existingPromise = inFlightElevatorWarmers.get(key);
    if (!existingPromise) break;
    const resolved = await existingPromise;
    if (shouldCancel?.()) return null;
    if (isElevatorBundleUsable(resolved)) {
      touchElevatorPresetLru(presetId);
      return resolved;
    }
  }

  const workPromise = (async () => {
    const state = createElevatorTextureBuildState(presetId);
    const completed = await runChunkedRowsAsync(state.size, state.processRows, {
      shouldCancel,
      budgetMs,
      maxRowsPerSlice: 128,
      stepRows: 8,
    });
    if (!completed || shouldCancel?.()) return null;

    const alreadyCached = elevatorTexPool.get(key);
    if (isElevatorBundleUsable(alreadyCached)) {
      touchElevatorPresetLru(presetId);
      return alreadyCached;
    }
    if (alreadyCached) {
      disposeElevatorBundle(alreadyCached);
      elevatorTexPool.delete(key);
    }

    const bundle = state.finalize();
    elevatorTexPool.set(key, bundle);
    touchElevatorPresetLru(presetId);
    return bundle;
  })();

  inFlightElevatorWarmers.set(key, workPromise);
  try {
    return await workPromise;
  } finally {
    if (inFlightElevatorWarmers.get(key) === workPromise) {
      inFlightElevatorWarmers.delete(key);
    }
  }
}

export function disposeElevatorSceneryPools() {
  for (const bundle of elevatorTexPool.values()) {
    disposeElevatorBundle(bundle);
  }
  elevatorTexPool.clear();
  elevatorPresetLastUsed.clear();
  inFlightElevatorWarmers.clear();
}

export function pruneUnusedElevatorSceneryPools(
  keepPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const keepPresetId = normalizeQualityPreset(keepPreset);
  touchElevatorPresetLru(keepPresetId);
  const safeCap = Math.max(1, Math.floor(maxPresets || MAX_CACHED_QUALITY_PRESETS));
  if (elevatorTexPool.size <= safeCap) return 0;

  const evictCandidates = [];
  for (const [key, bundle] of elevatorTexPool.entries()) {
    const presetId = bundle?.qualityPreset || key.replace('elevator-tex:', '');
    if (presetId === keepPresetId) continue;
    evictCandidates.push({
      key,
      presetId,
      bundle,
      lastUsed: elevatorPresetLastUsed.get(presetId) || 0,
    });
  }
  evictCandidates.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let remaining = elevatorTexPool.size;
  for (let i = 0; i < evictCandidates.length && remaining > safeCap; i += 1) {
    const item = evictCandidates[i];
    disposeElevatorBundle(item.bundle);
    elevatorTexPool.delete(item.key);
    elevatorPresetLastUsed.delete(item.presetId);
    remaining -= 1;
    pruned += 1;
  }
  return pruned;
}

export function getElevatorSceneryPoolStats() {
  return {
    entries: elevatorTexPool.size,
  };
}

registerSharedPoolClearer(disposeElevatorSceneryPools);
registerTextureAnisotropySyncer((updateTex) => {
  for (const bundle of elevatorTexPool.values()) {
    if (!isElevatorBundleUsable(bundle)) continue;
    updateTex(bundle.panelMap);
    updateTex(bundle.panelBump);
    updateTex(bundle.hazardMap);
  }
});

const ELEVATOR_CABIN_WALL_HALF_X = 1.4;
const ELEVATOR_CABIN_CEILING_Y = 2.5;
const ELEVATOR_CABIN_HITCH_Y = 2.66;
const ELEVATOR_DOOR_Z = -1.26;
const ELEVATOR_DOOR_OPEN_CLEAR_THRESHOLD = 0.85;
const ELEVATOR_COUNTERWEIGHT_REST_Y = 12.6;
const ELEVATOR_COUNTERWEIGHT_TRAVEL_RATIO = 0.72;
const ELEVATOR_DUST_MAX_POOL = 36;

// Weak/active tracking of the latest non-disposed scenery group so 1-arg
// `syncExtractionDoorPositions(doorProgress)` works seamlessly.
const activeElevatorSceneryGroups = new Set();

function resolveSceneryUserData(sceneryState) {
  if (!sceneryState || typeof sceneryState !== 'object') return null;
  if (sceneryState.isElevatorScenery && Array.isArray(sceneryState.elevators)) {
    return sceneryState;
  }
  if (
    sceneryState.userData &&
    sceneryState.userData.isElevatorScenery &&
    Array.isArray(sceneryState.userData.elevators)
  ) {
    return sceneryState.userData;
  }
  if (sceneryState.elevatorSceneryGroup?.userData?.isElevatorScenery) {
    return sceneryState.elevatorSceneryGroup.userData;
  }
  if (sceneryState.sceneryState?.elevators) {
    return sceneryState.sceneryState;
  }
  return null;
}

/**
 * Builds a precision threshold ramp wedge spanning `halfSpan` along the edge
 * (`[-halfSpan, +halfSpan]`) and tapering linearly from `rise` (`0.06m`) at
 * `z = 0` (cabin deck perimeter `1.44m`) down to `0.0m` at `z = -run` (`1.84m`).
 * Includes vertex colors so it renders seamlessly with `steelMat` / `hazardMat`.
 */
function buildThresholdRampGeometry(
  edgeSpan = ELEVATOR_DECK_HALF_SPAN * 2,
  run = ELEVATOR_RAMP_WIDTH,
  rise = ELEVATOR_DECK_TOP_Y,
  shade = 0.9
) {
  const hx = edgeSpan * 0.5;
  const slopeLen = Math.hypot(run, rise) || 1;
  const ny = run / slopeLen;
  const nz = -rise / slopeLen;

  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];

  const pushTri = (ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, nx, ny0, nz0) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny0, nz0, nx, ny0, nz0, nx, ny0, nz0);
    uvs.push(au, av, bu, bv, cu, cv);
    colors.push(shade, shade, shade, shade, shade, shade, shade, shade, shade);
  };

  // Top sloped tread (CCW from +Y so geometric normal aligns with (0, +ny, nz))
  pushTri(
    -hx, rise, 0, 0, 0,
    hx, 0, -run, edgeSpan, 1,
    -hx, 0, -run, 0, 1,
    0, ny, nz
  );
  pushTri(
    -hx, rise, 0, 0, 0,
    hx, rise, 0, edgeSpan, 0,
    hx, 0, -run, edgeSpan, 1,
    0, ny, nz
  );

  // Inner vertical riser at z = 0 (faces +Z toward cabin deck)
  pushTri(
    -hx, 0, 0, 0, 0,
    hx, 0, 0, edgeSpan, 0,
    hx, rise, 0, edgeSpan, rise,
    0, 0, 1
  );
  pushTri(
    -hx, 0, 0, 0, 0,
    hx, rise, 0, edgeSpan, rise,
    -hx, rise, 0, 0, rise,
    0, 0, 1
  );

  // Left triangular side cap (x = -hx, faces -X)
  pushTri(
    -hx, 0, 0, 0, 0,
    -hx, rise, 0, 0, rise,
    -hx, 0, -run, run, 0,
    -1, 0, 0
  );

  // Right triangular side cap (x = +hx, faces +X)
  pushTri(
    hx, 0, 0, 0, 0,
    hx, 0, -run, run, 0,
    hx, rise, 0, 0, rise,
    1, 0, 0
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds walkable threshold ramps ONLY on applicable `layout.openDirs`.
 * Closed sides receive zero ramp meshes so visual geometry matches the
 * floor-height solver 1:1.
 */
function buildOpenSideRampsNode({ kind, layout, steelMat, hazardMat }) {
  const isStart = kind === 'start';
  const openDirs = layout.openDirs || layout.localOpen;
  const rampsGroup = new THREE.Group();
  rampsGroup.name = `${kind}-elevator-ramps`;

  const sideSpecs = [
    { key: 'front', x: 0, z: -ELEVATOR_DECK_HALF_SPAN, rotY: 0 },
    { key: 'back', x: 0, z: ELEVATOR_DECK_HALF_SPAN, rotY: Math.PI },
    { key: 'left', x: -ELEVATOR_DECK_HALF_SPAN, z: 0, rotY: Math.PI * 0.5 },
    { key: 'right', x: ELEVATOR_DECK_HALF_SPAN, z: 0, rotY: -Math.PI * 0.5 },
  ];

  // Clear corner H-columns (±1.66, ±1.66 -> inner face ±1.56) cleanly
  const rampWidth = ELEVATOR_DECK_HALF_SPAN * 2;
  const rampGeo = buildThresholdRampGeometry(
    rampWidth,
    ELEVATOR_RAMP_WIDTH,
    ELEVATOR_DECK_TOP_Y,
    isStart ? 0.84 : 0.94
  );

  let builtCount = 0;
  const sillHazardBoxes = [];
  for (let i = 0; i < sideSpecs.length; i += 1) {
    const spec = sideSpecs[i];
    if (!openDirs[spec.key]) continue;

    const rampMesh = new THREE.Mesh(rampGeo, steelMat);
    rampMesh.name = `${kind}-threshold-ramp-${spec.key}`;
    rampMesh.position.set(spec.x, 0, spec.z);
    rampMesh.rotation.y = spec.rotY;
    rampMesh.castShadow = false;
    rampMesh.receiveShadow = true;
    rampsGroup.add(rampMesh);
    builtCount += 1;

    // Low-profile outer lip caution strip along the 1.84m corridor transition
    const lipDist = ELEVATOR_OUTER_BOUND + 0.05;
    if (spec.key === 'front') {
      sillHazardBoxes.push({
        cx: 0,
        cy: 0.002,
        cz: -lipDist,
        sx: 2.68,
        sy: 0.004,
        sz: 0.1,
        shade: isStart ? 0.74 : 0.94,
        cullFaces: FACE_BOT,
      });
    } else if (spec.key === 'back') {
      sillHazardBoxes.push({
        cx: 0,
        cy: 0.002,
        cz: lipDist,
        sx: 2.68,
        sy: 0.004,
        sz: 0.1,
        shade: isStart ? 0.74 : 0.94,
        cullFaces: FACE_BOT,
      });
    } else if (spec.key === 'left') {
      sillHazardBoxes.push({
        cx: -lipDist,
        cy: 0.002,
        cz: 0,
        sx: 0.1,
        sy: 0.004,
        sz: 2.68,
        shade: isStart ? 0.74 : 0.94,
        cullFaces: FACE_BOT,
      });
    } else if (spec.key === 'right') {
      sillHazardBoxes.push({
        cx: lipDist,
        cy: 0.002,
        cz: 0,
        sx: 0.1,
        sy: 0.004,
        sz: 2.68,
        shade: isStart ? 0.74 : 0.94,
        cullFaces: FACE_BOT,
      });
    }
  }

  if (builtCount === 0) {
    rampGeo.dispose();
  }

  // Add seamless mitered corner wedges wherever two adjacent sides are open
  // so rendered ramp surfaces match Chebyshev distance `max(tx, tz)` 1:1.
  const openCorners = [
    { open: Boolean(openDirs.front && openDirs.left), sx: -1, sz: -1 },
    { open: Boolean(openDirs.front && openDirs.right), sx: 1, sz: -1 },
    { open: Boolean(openDirs.back && openDirs.left), sx: -1, sz: 1 },
    { open: Boolean(openDirs.back && openDirs.right), sx: 1, sz: 1 },
  ];
  const cornerPositions = [];
  const cornerNormals = [];
  const cornerUvs = [];
  const cornerColors = [];
  const cornerShade = isStart ? 0.84 : 0.94;
  const h = ELEVATOR_DECK_HALF_SPAN;
  const outer = ELEVATOR_OUTER_BOUND;
  const rise = ELEVATOR_DECK_TOP_Y;

  const pushCornerTri = (ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv) => {
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const flip = ny < 0;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    if (flip) {
      cornerPositions.push(ax, ay, az, cx, cy, cz, bx, by, bz);
      cornerUvs.push(au, av, cu, cv, bu, bv);
    } else {
      cornerPositions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      cornerUvs.push(au, av, bu, bv, cu, cv);
    }
    cornerNormals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    cornerColors.push(
      cornerShade, cornerShade, cornerShade,
      cornerShade, cornerShade, cornerShade,
      cornerShade, cornerShade, cornerShade
    );
  };

  for (let i = 0; i < openCorners.length; i += 1) {
    const c = openCorners[i];
    if (!c.open) continue;
    const p0x = c.sx * h;
    const p0z = c.sz * h;
    const pxx = c.sx * outer;
    const pxz = c.sz * h;
    const pcx = c.sx * outer;
    const pcz = c.sz * outer;
    const pzx = c.sx * h;
    const pzz = c.sz * outer;
    pushCornerTri(p0x, rise, p0z, 0, 0, pxx, 0, pxz, 0, 1, pcx, 0, pcz, 1, 1);
    pushCornerTri(p0x, rise, p0z, 0, 0, pcx, 0, pcz, 1, 1, pzx, 0, pzz, 1, 0);
  }

  if (cornerPositions.length > 0) {
    const cornerGeo = new THREE.BufferGeometry();
    cornerGeo.setAttribute('position', new THREE.Float32BufferAttribute(cornerPositions, 3));
    cornerGeo.setAttribute('normal', new THREE.Float32BufferAttribute(cornerNormals, 3));
    cornerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cornerUvs, 2));
    cornerGeo.setAttribute('color', new THREE.Float32BufferAttribute(cornerColors, 3));
    cornerGeo.computeBoundingBox();
    cornerGeo.computeBoundingSphere();
    const cornerMesh = new THREE.Mesh(cornerGeo, steelMat);
    cornerMesh.name = `${kind}-threshold-ramp-corners`;
    cornerMesh.castShadow = false;
    cornerMesh.receiveShadow = true;
    rampsGroup.add(cornerMesh);
  }

  if (sillHazardBoxes.length > 0) {
    const sillGeo = buildMergedBoxesWithCulling(sillHazardBoxes, {
      tileUnits: 1.0,
      worldTileUVs: false,
      includeVertexColors: true,
    });
    if (sillGeo) {
      const sillMesh = new THREE.Mesh(sillGeo, hazardMat);
      sillMesh.name = `${kind}-ramp-hazard-sills`;
      sillMesh.castShadow = false;
      sillMesh.receiveShadow = true;
      rampsGroup.add(sillMesh);
    }
  }

  return rampsGroup;
}

/**
 * Builds the fixed outer portal frame, corner H-columns, closed-side portal
 * bulkheads, doorway jambs, overhead header/collar, and (for exit) the
 * exterior control console.
 */
function buildElevatorPortalNode({
  kind,
  layout,
  steelMat,
  hazardMat,
  accentMat,
  consoleMat,
}) {
  const isStart = kind === 'start';
  const openDirs = layout.openDirs || layout.localOpen;
  const steelBoxes = [];
  const hazardBoxes = [];
  const accentBoxes = [];

  // 1. Sub-floor base apron plate under cabin footprint (y = 0..0.002m)
  steelBoxes.push({
    cx: 0,
    cy: 0.001,
    cz: 0,
    sx: 3.16,
    sy: 0.002,
    sz: 3.16,
    shade: isStart ? 0.72 : 0.84,
    cullFaces: FACE_BOT,
  });

  // 2. Four corner H-beam columns at (±1.66m, ±1.66m) plus lower guide rails
  // tucked inside column flanges so open corridors keep >= 2.64m clear passage.
  const colOff = 1.66;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      steelBoxes.push({
        cx: sx * colOff,
        cy: 1.8,
        cz: sz * colOff,
        sx: 0.2,
        sy: 3.6,
        sz: 0.2,
        shade: isStart ? 0.86 : 0.96,
        cullFaces: FACE_BOT | FACE_TOP,
      });
    }
  }

  // 3. Closed-side steel portal bulkheads ONLY on non-open wall sides
  const wallSides = [
    { key: 'back', cx: 0, cz: 1.74, sx: 3.16, sz: 0.12 },
    { key: 'left', cx: -1.74, cz: 0, sx: 0.12, sz: 3.16 },
    { key: 'right', cx: 1.74, cz: 0, sx: 0.12, sz: 3.16 },
  ];
  for (let i = 0; i < wallSides.length; i += 1) {
    const s = wallSides[i];
    if (openDirs[s.key]) continue;
    steelBoxes.push({
      cx: s.cx,
      cy: 1.48,
      cz: s.cz,
      sx: s.sx,
      sy: 2.96,
      sz: s.sz,
      shade: isStart ? 0.78 : 0.9,
      cullFaces: FACE_BOT,
    });
  }

  // 4. Overhead doorway transom & upper soffit collar (y >= 2.53m)
  const headerY = 2.66;
  steelBoxes.push({
    cx: 0,
    cy: headerY,
    cz: -1.56,
    sx: 3.24,
    sy: 0.26,
    sz: 0.22,
    rz: isStart ? 0.032 : 0,
    shade: isStart ? 0.84 : 0.96,
  });

  const collarY = 3.32;
  const collarH = 0.56;
  steelBoxes.push(
    { cx: 0, cy: collarY, cz: -1.58, sx: 3.28, sy: collarH, sz: 0.14, shade: 0.88, cullFaces: FACE_TOP },
    { cx: 0, cy: collarY, cz: 1.58, sx: 3.28, sy: collarH, sz: 0.14, shade: 0.88, cullFaces: FACE_TOP },
    { cx: -1.58, cy: collarY, cz: 0, sx: 0.14, sy: collarH, sz: 3.04, shade: 0.86, cullFaces: FACE_TOP },
    { cx: 1.58, cy: collarY, cz: 0, sx: 0.14, sy: collarH, sz: 3.04, shade: 0.86, cullFaces: FACE_TOP }
  );

  // Overhead fixed shaft header beam spanning above cabin roof (y = 2.94m)
  steelBoxes.push({
    cx: 0,
    cy: 2.94,
    cz: -1.48,
    sx: 3.12,
    sy: 0.16,
    sz: 0.16,
    rz: isStart ? -0.02 : 0,
    shade: 0.84,
  });

  // 5. Doorway jamb leaves & threshold accents
  if (isStart) {
    // Broken pried-open jammed steel portal stubs at outer jambs (±1.42m)
    // Starting Lift retains permanently open cabin thresholds (no 3D doors).
    steelBoxes.push(
      {
        cx: -1.42,
        cy: 1.24,
        cz: -1.52,
        sx: 0.3,
        sy: 2.42,
        sz: 0.1,
        rz: 0.045,
        shade: 0.74,
        cullFaces: FACE_BOT,
      },
      {
        cx: 1.42,
        cy: 1.22,
        cz: -1.52,
        sx: 0.3,
        sy: 2.38,
        sz: 0.1,
        rz: -0.06,
        shade: 0.72,
        cullFaces: FACE_BOT,
      }
    );
    accentBoxes.push({
      cx: 0,
      cy: headerY - 0.02,
      cz: -1.69,
      sx: 0.42,
      sy: 0.1,
      sz: 0.06,
      shade: 1.0,
    });
  } else {
    // Recessed extraction doorway jamb frames + upper status strip
    steelBoxes.push(
      {
        cx: -1.44,
        cy: 1.26,
        cz: -1.54,
        sx: 0.24,
        sy: 2.52,
        sz: 0.14,
        shade: 0.94,
        cullFaces: FACE_BOT,
      },
      {
        cx: 1.44,
        cy: 1.26,
        cz: -1.54,
        sx: 0.24,
        sy: 2.52,
        sz: 0.14,
        shade: 0.94,
        cullFaces: FACE_BOT,
      }
    );
    accentBoxes.push({
      cx: 0,
      cy: headerY + 0.02,
      cz: -1.69,
      sx: 0.78,
      sy: 0.08,
      sz: 0.04,
      shade: 1.0,
    });
  }

  // Front doorway sill trim inside jambs (underneath cabin threshold edge)
  hazardBoxes.push({
    cx: 0,
    cy: 0.004,
    cz: -1.49,
    sx: 2.6,
    sy: 0.006,
    sz: 0.1,
    shade: isStart ? 0.76 : 0.96,
    cullFaces: FACE_BOT,
  });

  const portalGroup = new THREE.Group();
  portalGroup.name = isStart ? 'elevator-start-portal' : 'elevator-exit-portal';

  const steelGeo = buildMergedBoxesWithCulling(steelBoxes, {
    tileUnits: 1.6,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (steelGeo) {
    const mesh = new THREE.Mesh(steelGeo, steelMat);
    mesh.name = `${portalGroup.name}-frame`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    portalGroup.add(mesh);
  }

  const hazardGeo = buildMergedBoxesWithCulling(hazardBoxes, {
    tileUnits: 1.0,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (hazardGeo) {
    const mesh = new THREE.Mesh(hazardGeo, hazardMat);
    mesh.name = `${portalGroup.name}-threshold`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    portalGroup.add(mesh);
  }

  const accentGeo = buildMergedBoxesWithCulling(accentBoxes, {
    tileUnits: 1.0,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (accentGeo) {
    const mesh = new THREE.Mesh(accentGeo, accentMat);
    mesh.name = `${portalGroup.name}-indicator`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    portalGroup.add(mesh);
  }

  // Extraction exterior control console tucked cleanly between front-left column & jamb
  if (!isStart && consoleMat) {
    const consoleGroup = new THREE.Group();
    consoleGroup.name = 'elevator-exit-control-console';
    const consoleBoxes = [
      { cx: -1.44, cy: 0.56, cz: -1.66, sx: 0.24, sy: 1.12, sz: 0.2, shade: 0.94, cullFaces: FACE_BOT },
      { cx: -1.44, cy: 1.16, cz: -1.67, sx: 0.26, sy: 0.12, sz: 0.22, rx: -0.22, shade: 1.0 },
    ];
    const consoleGeo = buildMergedBoxesWithCulling(consoleBoxes, {
      tileUnits: 1.0,
      worldTileUVs: false,
      includeVertexColors: true,
    });
    if (consoleGeo) {
      const consoleMesh = new THREE.Mesh(consoleGeo, consoleMat);
      consoleMesh.name = 'elevator-exit-control-console-body';
      consoleMesh.castShadow = true;
      consoleMesh.receiveShadow = true;
      consoleGroup.add(consoleMesh);
    }
    const screenGeo = buildMergedBoxesWithCulling(
      [{ cx: -1.44, cy: 1.21, cz: -1.73, sx: 0.16, sy: 0.08, sz: 0.04, shade: 1.0 }],
      { tileUnits: 1.0, worldTileUVs: false, includeVertexColors: true }
    );
    if (screenGeo) {
      const screenMesh = new THREE.Mesh(screenGeo, accentMat);
      screenMesh.name = 'elevator-exit-control-console-status';
      consoleGroup.add(screenMesh);
    }
    portalGroup.add(consoleGroup);
  }

  return portalGroup;
}

/**
 * Builds the movable elevator cabin (`cabinGroup`) with floor deck top at `0.06m`,
 * solid walls ONLY on closed sides (`!layout.openDirs`), canopy roof, crosshead
 * beam, rope hitch, and (for Extraction) 4 telescoping door leaves + lock bar.
 */
function buildElevatorCabinNode({
  kind,
  layout,
  cabinSteelMat,
  hazardMat,
  accentMat,
  cableMat,
  lockBarMat,
}) {
  const isStart = kind === 'start';
  const openDirs = layout.openDirs || layout.localOpen;

  const cabinGroup = new THREE.Group();
  cabinGroup.name = isStart ? 'start-elevator-cabin' : 'exit-elevator-cabin';

  const cabinBoxes = [];
  const hazardTrimBoxes = [];

  // 1. Walkable cabin steel floor deck (`y = 0.00..0.06m`, half-span 1.44m)
  cabinBoxes.push({
    cx: 0,
    cy: ELEVATOR_DECK_TOP_Y * 0.5,
    cz: 0,
    sx: ELEVATOR_DECK_HALF_SPAN * 2,
    sy: ELEVATOR_DECK_TOP_Y,
    sz: ELEVATOR_DECK_HALF_SPAN * 2,
    shade: isStart ? 0.84 : 0.94,
    cullFaces: FACE_BOT,
  });

  // Flush perimeter kickplate strips on open sides
  if (openDirs.front) {
    hazardTrimBoxes.push({
      cx: 0,
      cy: ELEVATOR_DECK_TOP_Y + 0.002,
      cz: -ELEVATOR_DECK_HALF_SPAN + 0.06,
      sx: 2.52,
      sy: 0.004,
      sz: 0.1,
      shade: isStart ? 0.78 : 0.98,
      cullFaces: FACE_BOT,
    });
  }

  // 2. Four corner interior stanchions (`±1.38, ±1.38`)
  const postOff = 1.38;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      cabinBoxes.push({
        cx: sx * postOff,
        cy: 1.28,
        cz: sz * postOff,
        sx: 0.1,
        sy: 2.44,
        sz: 0.1,
        shade: isStart ? 0.82 : 0.92,
        cullFaces: FACE_BOT | FACE_TOP,
      });
    }
  }

  // 3. Solid cabin walls ONLY on closed sides (Starting Lift thresholds remain open)
  const closedCabinWallSpecs = [
    {
      key: 'back',
      cx: 0,
      cz: ELEVATOR_CABIN_WALL_HALF_X,
      sx: ELEVATOR_DECK_HALF_SPAN * 2 - 0.12,
      sz: 0.08,
    },
    {
      key: 'left',
      cx: -ELEVATOR_CABIN_WALL_HALF_X,
      cz: 0,
      sx: 0.08,
      sz: ELEVATOR_DECK_HALF_SPAN * 2 - 0.12,
    },
    {
      key: 'right',
      cx: ELEVATOR_CABIN_WALL_HALF_X,
      cz: 0,
      sx: 0.08,
      sz: ELEVATOR_DECK_HALF_SPAN * 2 - 0.12,
    },
  ];

  for (let i = 0; i < closedCabinWallSpecs.length; i += 1) {
    const w = closedCabinWallSpecs[i];
    if (openDirs[w.key]) continue;
    cabinBoxes.push({
      cx: w.cx,
      cy: 1.28,
      cz: w.cz,
      sx: w.sx,
      sy: 2.44,
      sz: w.sz,
      shade: isStart ? 0.78 : 0.9,
      cullFaces: FACE_BOT | FACE_TOP,
    });
    // Interior handrail / structural wainscoting rib
    const isZWall = w.key === 'back';
    cabinBoxes.push({
      cx: isZWall ? 0 : w.cx + (w.cx < 0 ? 0.06 : -0.06),
      cy: 1.02,
      cz: isZWall ? w.cz - 0.06 : 0,
      sx: isZWall ? w.sx - 0.24 : 0.04,
      sy: 0.08,
      sz: isZWall ? 0.04 : w.sz - 0.24,
      shade: isStart ? 0.88 : 0.98,
    });
  }

  // 4. Cabin canopy roof, crosshead beam, and cable rope hitch
  cabinBoxes.push(
    {
      cx: 0,
      cy: ELEVATOR_CABIN_CEILING_Y,
      cz: 0,
      sx: ELEVATOR_DECK_HALF_SPAN * 2,
      sy: 0.08,
      sz: ELEVATOR_DECK_HALF_SPAN * 2,
      shade: isStart ? 0.76 : 0.88,
    },
    {
      cx: 0,
      cy: ELEVATOR_CABIN_CEILING_Y + 0.1,
      cz: 0,
      sx: 2.78,
      sy: 0.12,
      sz: 0.22,
      rz: isStart ? -0.018 : 0,
      shade: isStart ? 0.82 : 0.94,
    }
  );

  // Roof status bezel (static emissive strip, zero PointLight)
  const canopyAccentGeo = buildMergedBoxesWithCulling(
    [
      {
        cx: 0,
        cy: ELEVATOR_CABIN_CEILING_Y - 0.045,
        cz: 0,
        sx: 0.86,
        sy: 0.015,
        sz: 0.18,
        shade: 1.0,
      },
    ],
    { tileUnits: 1.0, worldTileUVs: false, includeVertexColors: true }
  );
  if (canopyAccentGeo) {
    const canopyAccentMesh = new THREE.Mesh(canopyAccentGeo, accentMat);
    canopyAccentMesh.name = `${kind}-cabin-ceiling-fixture`;
    cabinGroup.add(canopyAccentMesh);
  }

  const cabinGeo = buildMergedBoxesWithCulling(cabinBoxes, {
    tileUnits: 1.6,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (cabinGeo) {
    const cabinMesh = new THREE.Mesh(cabinGeo, cabinSteelMat);
    cabinMesh.name = `${kind}-cabin-structure`;
    cabinMesh.castShadow = true;
    cabinMesh.receiveShadow = true;
    cabinGroup.add(cabinMesh);
  }

  if (hazardTrimBoxes.length > 0) {
    const trimGeo = buildMergedBoxesWithCulling(hazardTrimBoxes, {
      tileUnits: 1.0,
      worldTileUVs: false,
      includeVertexColors: true,
    });
    if (trimGeo) {
      const trimMesh = new THREE.Mesh(trimGeo, hazardMat);
      trimMesh.name = `${kind}-cabin-deck-trim`;
      trimMesh.receiveShadow = true;
      cabinGroup.add(trimMesh);
    }
  }

  // Twin roof cable hitch clevises
  const hitchGeo = new THREE.BoxGeometry(0.14, 0.12, 0.14);
  for (const hx of [-0.18, 0.18]) {
    const hitch = new THREE.Mesh(hitchGeo, cableMat);
    hitch.name = `${kind}-cabin-rope-hitch`;
    hitch.position.set(hx, ELEVATOR_CABIN_HITCH_Y, 0);
    cabinGroup.add(hitch);
  }

  // 5. Extraction Lift telescoping doors (4 independent leaves) + lockBarGroup
  let doorsGroup = null;
  let doorLeaves = null;
  let lockBarGroup = null;

  if (!isStart) {
    doorsGroup = new THREE.Group();
    doorsGroup.name = 'exit-elevator-doors';
    const leafW = 0.66;
    const leafH = 2.4;
    const leafT = 0.04;
    const leafY = ELEVATOR_DECK_TOP_Y + leafH * 0.5;

    const leafGeo = buildMergedBoxesWithCulling(
      [
        {
          cx: 0,
          cy: 0,
          cz: 0,
          sx: leafW,
          sy: leafH,
          sz: leafT,
          shade: 0.94,
          cullFaces: FACE_BOT,
        },
        {
          cx: 0,
          cy: 0.22,
          cz: -0.022,
          sx: leafW - 0.1,
          sy: 0.64,
          sz: 0.012,
          shade: 1.0,
        },
      ],
      { tileUnits: 1.2, worldTileUVs: false, includeVertexColors: true }
    );

    const makeLeaf = (name, x, z) => {
      const mesh = new THREE.Mesh(leafGeo, cabinSteelMat);
      mesh.name = name;
      mesh.position.set(x, leafY, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      doorsGroup.add(mesh);
      return mesh;
    };

    const leftInner = makeLeaf('exit-door-left-inner', -0.33, ELEVATOR_DOOR_Z + 0.025);
    const rightInner = makeLeaf('exit-door-right-inner', 0.33, ELEVATOR_DOOR_Z + 0.025);
    const leftOuter = makeLeaf('exit-door-left-outer', -0.97, ELEVATOR_DOOR_Z - 0.025);
    const rightOuter = makeLeaf('exit-door-right-outer', 0.97, ELEVATOR_DOOR_Z - 0.025);

    doorLeaves = {
      leftInner,
      rightInner,
      leftOuter,
      rightOuter,
    };

    // Extraction security lock bar spanning across closed doors
    lockBarGroup = new THREE.Group();
    lockBarGroup.name = 'exit-lock-bar-group';
    lockBarGroup.position.set(0, 1.24, ELEVATOR_DOOR_Z + 0.09);

    const barGeo = buildMergedBoxesWithCulling(
      [
        { cx: 0, cy: 0, cz: 0, sx: 2.52, sy: 0.12, sz: 0.07, shade: 0.96 },
        { cx: -1.24, cy: 0, cz: -0.02, sx: 0.16, sy: 0.22, sz: 0.1, shade: 0.88 },
        { cx: 1.24, cy: 0, cz: -0.02, sx: 0.16, sy: 0.22, sz: 0.1, shade: 0.88 },
        { cx: 0, cy: 0, cz: 0.01, sx: 0.36, sy: 0.2, sz: 0.09, shade: 1.0 },
      ],
      { tileUnits: 1.0, worldTileUVs: false, includeVertexColors: true }
    );
    if (barGeo) {
      const barMesh = new THREE.Mesh(barGeo, lockBarMat);
      barMesh.name = 'exit-lock-bar-beam';
      barMesh.castShadow = true;
      lockBarGroup.add(barMesh);
    }

    const barLedGeo = buildMergedBoxesWithCulling(
      [{ cx: 0, cy: 0, cz: -0.04, sx: 0.24, sy: 0.08, sz: 0.02, shade: 1.0 }],
      { tileUnits: 1.0, worldTileUVs: false, includeVertexColors: true }
    );
    if (barLedGeo) {
      const barLed = new THREE.Mesh(barLedGeo, accentMat);
      barLed.name = 'exit-lock-bar-led';
      lockBarGroup.add(barLed);
    }

    cabinGroup.add(doorsGroup);
    cabinGroup.add(lockBarGroup);
  }

  return {
    cabinGroup,
    doorsGroup,
    doorLeaves,
    lockBarGroup,
  };
}

/**
 * Builds the vertical concrete & steel shaft enclosure rising above the ceiling
 * soffit (`y = 3.60m .. shaftTopY`) with guide rails, upper guide sheaves,
 * dynamic hoist cables, and (for extraction) counterweight + counterweight cables.
 */
function buildVerticalShaftNode({
  kind,
  shaftConcreteMat,
  guideRailMat,
  crownMat,
  sheaveMat,
  cableMat,
  counterweightMat,
}) {
  const isStart = kind === 'start';
  const baseY = ELEVATOR_SHAFT_CONFIG.soffitY;
  const topY = isStart
    ? ELEVATOR_SHAFT_CONFIG.startShaftTopY
    : ELEVATOR_SHAFT_CONFIG.exitShaftTopY;
  const bands = ELEVATOR_SHAFT_CONFIG.verticalBands;
  const bandH = (topY - baseY) / bands;
  const halfInner = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan;
  const wallT = 0.24;
  const wallOffset = halfInner + wallT * 0.5;
  const outerSpan = (halfInner + wallT) * 2;
  const sheaveY = topY - 0.85;

  const wallBoxes = [];
  const railCoreBoxes = [];
  const railDetailBoxes = [];

  for (let b = 0; b < bands; b += 1) {
    const y0 = baseY + b * bandH;
    const cy = y0 + bandH * 0.5;
    const vis = computeShaftDepthVisibility(cy);

    // 4 concrete shaft enclosure walls around cutout opening
    wallBoxes.push(
      { cx: 0, cy, cz: -wallOffset, sx: outerSpan, sy: bandH, sz: wallT, shade: vis, cullFaces: FACE_TOP | FACE_BOT },
      { cx: 0, cy, cz: wallOffset, sx: outerSpan, sy: bandH, sz: wallT, shade: vis, cullFaces: FACE_TOP | FACE_BOT },
      { cx: -wallOffset, cy, cz: 0, sx: wallT, sy: bandH, sz: halfInner * 2, shade: vis * 0.96, cullFaces: FACE_TOP | FACE_BOT },
      { cx: wallOffset, cy, cz: 0, sx: wallT, sy: bandH, sz: halfInner * 2, shade: vis * 0.96, cullFaces: FACE_TOP | FACE_BOT }
    );

    // Side steel guide rails
    railCoreBoxes.push(
      { cx: -halfInner + 0.08, cy, cz: 0, sx: 0.1, sy: bandH, sz: 0.14, shade: vis, cullFaces: FACE_TOP | FACE_BOT },
      { cx: halfInner - 0.08, cy, cz: 0, sx: 0.1, sy: bandH, sz: 0.14, shade: vis, cullFaces: FACE_TOP | FACE_BOT }
    );

    if (b < bands - 1) {
      const braceY = y0 + bandH;
      const braceVis = computeShaftDepthVisibility(braceY);
      railDetailBoxes.push(
        { cx: 0, cy: braceY, cz: -halfInner + 0.07, sx: halfInner * 1.9, sy: 0.12, sz: 0.1, shade: braceVis },
        { cx: 0, cy: braceY, cz: halfInner - 0.07, sx: halfInner * 1.9, sy: 0.12, sz: 0.1, shade: braceVis }
      );
    }
  }

  const shaftGroup = new THREE.Group();
  shaftGroup.name = isStart ? 'elevator-start-shaft' : 'elevator-exit-shaft';

  const wallGeo = buildMergedBoxesWithCulling(wallBoxes, {
    tileUnits: CELL_SIZE,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (wallGeo) {
    const mesh = new THREE.Mesh(wallGeo, shaftConcreteMat);
    mesh.name = `${shaftGroup.name}-concrete-walls`;
    shaftGroup.add(mesh);
  }

  const railGeo = buildMergedBoxesWithCulling(railCoreBoxes, {
    tileUnits: 2.0,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (railGeo) {
    const mesh = new THREE.Mesh(railGeo, guideRailMat);
    mesh.name = `${shaftGroup.name}-guide-rails`;
    shaftGroup.add(mesh);
  }

  let detailMesh = null;
  const detailGeo = buildMergedBoxesWithCulling(railDetailBoxes, {
    tileUnits: 2.0,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (detailGeo) {
    detailMesh = new THREE.Mesh(detailGeo, guideRailMat);
    detailMesh.name = `${shaftGroup.name}-bracing-detail`;
    shaftGroup.add(detailMesh);
  }

  // Guide sheaves (lower portal-soffit deflection sheaves + upper shaft drive sheaves)
  const sheaveGroup = new THREE.Group();
  sheaveGroup.name = `${shaftGroup.name}-sheaves`;
  const sheaveGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.09, 12);
  sheaveGeo.rotateZ(Math.PI * 0.5);
  const hubGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.14, 8);
  hubGeo.rotateZ(Math.PI * 0.5);

  const sheaveOffsets = [-0.18, 0.18];
  const sheaveWheels = [];
  for (let i = 0; i < sheaveOffsets.length; i += 1) {
    const sx = sheaveOffsets[i];
    const upperWheel = new THREE.Mesh(sheaveGeo, sheaveMat);
    upperWheel.name = `${shaftGroup.name}-upper-sheave-${i}`;
    upperWheel.position.set(sx, sheaveY, 0);
    sheaveGroup.add(upperWheel);
    sheaveWheels.push(upperWheel);

    const upperHub = new THREE.Mesh(hubGeo, cableMat);
    upperHub.position.set(sx, sheaveY, 0);
    sheaveGroup.add(upperHub);
  }

  // Upper drive beam carrying sheaves
  const driveBeamGeo = new THREE.BoxGeometry(halfInner * 1.94, 0.16, 0.34);
  const driveBeam = new THREE.Mesh(driveBeamGeo, sheaveMat);
  driveBeam.position.set(0, sheaveY + 0.24, 0);
  sheaveGroup.add(driveBeam);
  shaftGroup.add(sheaveGroup);

  // Dynamic hoist cables anchored between cabin roof hitches & upper sheaves
  const unitCableGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6);
  const hoistCables = [];
  for (let i = 0; i < sheaveOffsets.length; i += 1) {
    const cable = new THREE.Mesh(unitCableGeo, cableMat);
    cable.name = `${shaftGroup.name}-hoist-cable-${i}`;
    const span = Math.max(0.2, sheaveY - ELEVATOR_CABIN_HITCH_Y);
    cable.position.set(sheaveOffsets[i], ELEVATOR_CABIN_HITCH_Y + span * 0.5, 0);
    cable.scale.set(1, span, 1);
    shaftGroup.add(cable);
    hoistCables.push(cable);
  }

  // Extraction counterweight + counterweight cables inside rear shaft zone
  let counterweightGroup = null;
  const counterweightCables = [];
  if (!isStart) {
    counterweightGroup = new THREE.Group();
    counterweightGroup.name = 'exit-shaft-counterweight';
    counterweightGroup.position.set(0, ELEVATOR_COUNTERWEIGHT_REST_Y, 1.32);

    const cwGeo = new THREE.BoxGeometry(0.96, 1.32, 0.14);
    const cwMesh = new THREE.Mesh(cwGeo, counterweightMat);
    cwMesh.name = 'exit-shaft-counterweight-block';
    counterweightGroup.add(cwMesh);

    const cwFrameGeo = new THREE.BoxGeometry(1.06, 1.44, 0.08);
    const cwFrame = new THREE.Mesh(cwFrameGeo, sheaveMat);
    cwFrame.name = 'exit-shaft-counterweight-frame';
    counterweightGroup.add(cwFrame);

    // Rear counterweight deflector sheave
    const cwSheave = new THREE.Mesh(sheaveGeo, sheaveMat);
    cwSheave.name = 'exit-shaft-counterweight-sheave';
    cwSheave.position.set(0, sheaveY, 1.32);
    sheaveGroup.add(cwSheave);

    for (const cxOff of [-0.22, 0.22]) {
      const cwCable = new THREE.Mesh(unitCableGeo, cableMat);
      cwCable.name = `exit-shaft-counterweight-cable-${cxOff < 0 ? 'l' : 'r'}`;
      const cwTop = ELEVATOR_COUNTERWEIGHT_REST_Y + 0.72;
      const cwSpan = Math.max(0.2, sheaveY - cwTop);
      cwCable.position.set(cxOff, cwTop + cwSpan * 0.5, 1.32);
      cwCable.scale.set(1, cwSpan, 1);
      shaftGroup.add(cwCable);
      counterweightCables.push(cwCable);
    }

    shaftGroup.add(counterweightGroup);
  }

  // Abyssal dark crown cap sealing top of shaft
  const crownGeo = new THREE.BoxGeometry(outerSpan, 0.28, outerSpan);
  const crownMesh = new THREE.Mesh(crownGeo, crownMat);
  crownMesh.name = `${shaftGroup.name}-crown-cap`;
  crownMesh.position.y = topY + 0.14;
  shaftGroup.add(crownMesh);

  let cwSheaveWheel = null;
  if (counterweightGroup) {
    cwSheaveWheel = sheaveGroup.getObjectByName('exit-shaft-counterweight-sheave') || null;
  }

  shaftGroup.userData = {
    detailMesh,
    sheaveY,
    sheaveWheels,
    cwSheaveWheel,
    hoistCables,
    counterweightGroup,
    counterweightCables,
  };

  return shaftGroup;
}

/**
 * Builds preallocated, zero-runtime-allocation landing dust pool (`THREE.Points`)
 * gated strictly on `particlesEnabled && !reducedMotion` and quality preset budget.
 */
function createElevatorLandingDustPool({
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  particlesEnabled = true,
  reducedMotion = false,
} = {}) {
  const preset = resolveTextureQualityPreset(qualityPreset);
  const presetCap = RENDER_QUALITY_PRESETS[preset]?.environment?.maxParticles ?? 0;
  const capacity = ELEVATOR_DUST_MAX_POOL;

  const positions = new Float32Array(capacity * 3);
  const velocities = new Float32Array(capacity * 3);
  const ages = new Float32Array(capacity);
  const lifetimes = new Float32Array(capacity);

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setDrawRange(0, 0);

  // Pure Uint8Array radial dust sprite (zero CanvasTexture)
  const texSize = 16;
  const spriteBytes = new Uint8Array(texSize * texSize * 4);
  const half = (texSize - 1) * 0.5;
  for (let y = 0; y < texSize; y += 1) {
    for (let x = 0; x < texSize; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.hypot(dx, dy);
      const alpha = clamp(1 - dist, 0, 1);
      const p = (y * texSize + x) * 4;
      spriteBytes[p] = 225;
      spriteBytes[p + 1] = 220;
      spriteBytes[p + 2] = 212;
      spriteBytes[p + 3] = Math.round(alpha * alpha * 190);
    }
  }
  const spriteTex = new THREE.DataTexture(
    spriteBytes,
    texSize,
    texSize,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  spriteTex.magFilter = THREE.LinearFilter;
  spriteTex.minFilter = THREE.LinearFilter;
  spriteTex.needsUpdate = true;

  const material = new THREE.PointsMaterial({
    color: ELEVATOR_SCENERY_PALETTE.dustParticle,
    map: spriteTex,
    size: 0.24,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    fog: true,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'elevator-landing-dust-pool';
  points.visible = false;
  points.frustumCulled = false;

  const state = {
    points,
    geometry,
    material,
    spriteTex,
    posAttr,
    positions,
    velocities,
    ages,
    lifetimes,
    capacity,
    activeCount: 0,
    allowedCount:
      particlesEnabled && !reducedMotion && presetCap > 0
        ? Math.min(capacity, presetCap)
        : 0,
    disposed: false,
    syncConfig({
      qualityPreset: nextPreset = preset,
      particlesEnabled: nextParticles = true,
      reducedMotion: nextReduced = false,
    } = {}) {
      if (state.disposed) return;
      const resolved = resolveTextureQualityPreset(nextPreset);
      const cap = RENDER_QUALITY_PRESETS[resolved]?.environment?.maxParticles ?? 0;
      state.allowedCount =
        nextParticles && !nextReduced && cap > 0
          ? Math.min(state.capacity, cap)
          : 0;
      if (state.allowedCount <= 0) {
        state.activeCount = 0;
        geometry.setDrawRange(0, 0);
        points.visible = false;
      }
    },
    trigger(originX = 0, originY = ELEVATOR_DECK_TOP_Y, originZ = 0) {
      if (state.disposed || state.allowedCount <= 0) return 0;
      const count = state.allowedCount;
      for (let i = 0; i < count; i += 1) {
        const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.25;
        const r = 0.45 + ((i * 7) % 11) * 0.08;
        const idx3 = i * 3;
        positions[idx3] = originX + Math.cos(angle) * r;
        positions[idx3 + 1] = originY + 0.04 + (i % 4) * 0.03;
        positions[idx3 + 2] = originZ + Math.sin(angle) * r;
        const speed = 0.65 + (i % 5) * 0.16;
        velocities[idx3] = Math.cos(angle) * speed;
        velocities[idx3 + 1] = 0.28 + (i % 3) * 0.12;
        velocities[idx3 + 2] = Math.sin(angle) * speed;
        ages[i] = 0;
        lifetimes[i] = 0.55 + (i % 4) * 0.14;
      }
      state.activeCount = count;
      posAttr.needsUpdate = true;
      geometry.setDrawRange(0, count);
      points.visible = true;
      return count;
    },
    step(dt) {
      if (state.disposed || state.activeCount <= 0) return false;
      if (!Number.isFinite(dt) || dt <= 0) return state.activeCount > 0;
      let alive = 0;
      for (let i = 0; i < state.activeCount; i += 1) {
        const nextAge = ages[i] + dt;
        if (nextAge >= lifetimes[i]) continue;
        const src3 = i * 3;
        const dst3 = alive * 3;
        positions[dst3] = positions[src3] + velocities[src3] * dt;
        positions[dst3 + 1] = positions[src3 + 1] + velocities[src3 + 1] * dt;
        positions[dst3 + 2] = positions[src3 + 2] + velocities[src3 + 2] * dt;
        velocities[dst3] = velocities[src3] * 0.94;
        velocities[dst3 + 1] = Math.max(-0.08, velocities[src3 + 1] - 0.5 * dt);
        velocities[dst3 + 2] = velocities[src3 + 2] * 0.94;
        ages[alive] = nextAge;
        lifetimes[alive] = lifetimes[i];
        alive += 1;
      }
      state.activeCount = alive;
      if (alive <= 0) {
        geometry.setDrawRange(0, 0);
        points.visible = false;
        return false;
      }
      posAttr.needsUpdate = true;
      geometry.setDrawRange(0, alive);
      return true;
    },
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      state.activeCount = 0;
      points.visible = false;
      geometry.setDrawRange(0, 0);
      if (points.parent) {
        points.parent.remove(points);
      }
      geometry.dispose();
      material.dispose();
      spriteTex.dispose();
    },
  };

  return state;
}

function makeWorldBoxDescriptor({
  id,
  kind,
  elevatorKind,
  entry,
  localX,
  localZ,
  halfW,
  halfD,
  yMin = 0,
  yMax = 2.6,
  enabled = true,
  isDoor = false,
}) {
  const cos = entry.cosYaw;
  const sin = entry.sinYaw;
  // R_y(yaw) * (localX, 0, localZ) = (localX*cos + localZ*sin, 0, -localX*sin + localZ*cos)
  const worldX = entry.centerX + localX * cos + localZ * sin;
  const worldZ = entry.centerZ - localX * sin + localZ * cos;

  // World half-extents for cardinal/arbitrary rotation
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);
  const worldHalfW = halfW * absCos + halfD * absSin;
  const worldHalfD = halfW * absSin + halfD * absCos;

  return {
    id,
    kind,
    elevatorKind,
    shape: 'box',
    localX,
    localZ,
    localHalfW: halfW,
    localHalfD: halfD,
    cx: worldX,
    cz: worldZ,
    halfW: worldHalfW,
    halfD: worldHalfD,
    minX: worldX - worldHalfW,
    maxX: worldX + worldHalfW,
    minZ: worldZ - worldHalfD,
    maxZ: worldZ + worldHalfD,
    rotationYaw: entry.yaw,
    ux: cos,
    uz: -sin,
    vx: sin,
    vz: cos,
    yMin,
    yMax,
    enabled,
    isDoor,
    entry,
  };
}

function updateDescriptorLocalSpan(desc, nextLocalX, nextLocalZ, nextHalfW, nextHalfD) {
  const entry = desc.entry;
  if (!entry) return;
  const cos = entry.cosYaw;
  const sin = entry.sinYaw;
  desc.localX = nextLocalX;
  desc.localZ = nextLocalZ;
  desc.localHalfW = nextHalfW;
  desc.localHalfD = nextHalfD;
  desc.cx = entry.centerX + nextLocalX * cos + nextLocalZ * sin;
  desc.cz = entry.centerZ - nextLocalX * sin + nextLocalZ * cos;
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);
  desc.halfW = nextHalfW * absCos + nextHalfD * absSin;
  desc.halfD = nextHalfW * absSin + nextHalfD * absCos;
  desc.minX = desc.cx - desc.halfW;
  desc.maxX = desc.cx + desc.halfW;
  desc.minZ = desc.cz - desc.halfD;
  desc.maxZ = desc.cz + desc.halfD;
}

function buildElevatorCollidersForEntry(entry, isExitLocked) {
  const descriptors = [];
  const k = entry.kind;
  const openDirs = entry.openDirs;

  // 1. Four corner H-columns at (±1.66, ±1.66)
  const corners = [
    ['nw', -1.66, -1.66],
    ['ne', 1.66, -1.66],
    ['sw', -1.66, 1.66],
    ['se', 1.66, 1.66],
  ];
  for (let i = 0; i < corners.length; i += 1) {
    const [tag, lx, lz] = corners[i];
    descriptors.push(
      makeWorldBoxDescriptor({
        id: `${k}-h-column-${tag}`,
        kind: 'h_column',
        elevatorKind: k,
        entry,
        localX: lx,
        localZ: lz,
        halfW: 0.1,
        halfD: 0.1,
        yMin: 0,
        yMax: 3.6,
      })
    );
  }

  // 2. Solid cabin walls & outer bulkheads ONLY on closed sides
  if (!openDirs.back) {
    descriptors.push(
      makeWorldBoxDescriptor({
        id: `${k}-cabin-wall-back`,
        kind: 'cabin_wall',
        elevatorKind: k,
        entry,
        localX: 0,
        localZ: ELEVATOR_CABIN_WALL_HALF_X,
        halfW: ELEVATOR_DECK_HALF_SPAN - 0.06,
        halfD: 0.04,
        yMin: 0,
        yMax: 2.5,
      }),
      makeWorldBoxDescriptor({
        id: `${k}-portal-bulkhead-back`,
        kind: 'portal_bulkhead',
        elevatorKind: k,
        entry,
        localX: 0,
        localZ: 1.74,
        halfW: 1.58,
        halfD: 0.06,
        yMin: 0,
        yMax: 2.96,
      })
    );
  }
  if (!openDirs.left) {
    descriptors.push(
      makeWorldBoxDescriptor({
        id: `${k}-cabin-wall-left`,
        kind: 'cabin_wall',
        elevatorKind: k,
        entry,
        localX: -ELEVATOR_CABIN_WALL_HALF_X,
        localZ: 0,
        halfW: 0.04,
        halfD: ELEVATOR_DECK_HALF_SPAN - 0.06,
        yMin: 0,
        yMax: 2.5,
      }),
      makeWorldBoxDescriptor({
        id: `${k}-portal-bulkhead-left`,
        kind: 'portal_bulkhead',
        elevatorKind: k,
        entry,
        localX: -1.74,
        localZ: 0,
        halfW: 0.06,
        halfD: 1.58,
        yMin: 0,
        yMax: 2.96,
      })
    );
  }
  if (!openDirs.right) {
    descriptors.push(
      makeWorldBoxDescriptor({
        id: `${k}-cabin-wall-right`,
        kind: 'cabin_wall',
        elevatorKind: k,
        entry,
        localX: ELEVATOR_CABIN_WALL_HALF_X,
        localZ: 0,
        halfW: 0.04,
        halfD: ELEVATOR_DECK_HALF_SPAN - 0.06,
        yMin: 0,
        yMax: 2.5,
      }),
      makeWorldBoxDescriptor({
        id: `${k}-portal-bulkhead-right`,
        kind: 'portal_bulkhead',
        elevatorKind: k,
        entry,
        localX: 1.74,
        localZ: 0,
        halfW: 0.06,
        halfD: 1.58,
        yMin: 0,
        yMax: 2.96,
      })
    );
  }

  // 3. Structural doorway jamb leaves / frame obstacles (preserving >= 2.54m center gap)
  if (k === 'start') {
    descriptors.push(
      makeWorldBoxDescriptor({
        id: 'start-jamb-left',
        kind: 'structural_obstacle',
        elevatorKind: k,
        entry,
        localX: -1.42,
        localZ: -1.52,
        halfW: 0.15,
        halfD: 0.05,
        yMin: 0,
        yMax: 2.45,
      }),
      makeWorldBoxDescriptor({
        id: 'start-jamb-right',
        kind: 'structural_obstacle',
        elevatorKind: k,
        entry,
        localX: 1.42,
        localZ: -1.52,
        halfW: 0.15,
        halfD: 0.05,
        yMin: 0,
        yMax: 2.45,
      })
    );
  } else {
    descriptors.push(
      makeWorldBoxDescriptor({
        id: 'exit-jamb-left',
        kind: 'structural_obstacle',
        elevatorKind: k,
        entry,
        localX: -1.44,
        localZ: -1.54,
        halfW: 0.12,
        halfD: 0.07,
        yMin: 0,
        yMax: 2.52,
      }),
      makeWorldBoxDescriptor({
        id: 'exit-jamb-right',
        kind: 'structural_obstacle',
        elevatorKind: k,
        entry,
        localX: 1.44,
        localZ: -1.54,
        halfW: 0.12,
        halfD: 0.07,
        yMin: 0,
        yMax: 2.52,
      }),
      // 4. Extraction exterior control console (does not block front or left ramps)
      makeWorldBoxDescriptor({
        id: 'exit-control-console',
        kind: 'control_console',
        elevatorKind: k,
        entry,
        localX: -1.44,
        localZ: -1.66,
        halfW: 0.12,
        halfD: 0.1,
        yMin: 0,
        yMax: 1.24,
      }),
      // 5. Extraction telescoping doors (updated dynamically via syncExtractionDoorPositions)
      makeWorldBoxDescriptor({
        id: 'exit-door-left',
        kind: 'extraction_door',
        elevatorKind: k,
        entry,
        localX: -0.66,
        localZ: ELEVATOR_DOOR_Z,
        halfW: 0.66,
        halfD: 0.06,
        yMin: ELEVATOR_DECK_TOP_Y,
        yMax: 2.48,
        enabled: Boolean(isExitLocked),
        isDoor: true,
      }),
      makeWorldBoxDescriptor({
        id: 'exit-door-right',
        kind: 'extraction_door',
        elevatorKind: k,
        entry,
        localX: 0.66,
        localZ: ELEVATOR_DOOR_Z,
        halfW: 0.66,
        halfD: 0.06,
        yMin: ELEVATOR_DECK_TOP_Y,
        yMax: 2.48,
        enabled: Boolean(isExitLocked),
        isDoor: true,
      })
    );
  }

  return descriptors;
}

/**
 * Resolves the walkable floor height at world `(x, z)` from elevator scenery state.
 * - Cabin interior (`|lx| <= 1.44 && |lz| <= 1.44`): `0.06m + cabinY` when grounded
 *   (`|cabinY| <= 0.25m`), or `0.0m` when cabin is elevated/absent.
 * - Open-side ramps: smooth linear Chebyshev interpolation `0.06m -> 0.0m` over
 *   `1.44m..1.84m` strictly along directions enabled by `layout.openDirs`.
 * - Closed sides and exterior maze floor: `0.0m`
 * Strictly zero heap allocations per call.
 */
export function getElevatorFloorHeightAtWorld(x, z, sceneryState) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  const ud = resolveSceneryUserData(sceneryState);
  const elevators = ud?.elevators;
  if (!Array.isArray(elevators) || elevators.length === 0) return 0;

  // Allow rotated bounding quick-reject (1.84 * sqrt(2) ~= 2.602) without trig overhead
  const worldQuickBound = ELEVATOR_OUTER_BOUND * 1.42;

  for (let i = 0; i < elevators.length; i += 1) {
    const elev = elevators[i];
    if (!elev) continue;
    const dx = x - elev.centerX;
    const dz = z - elev.centerZ;
    if (
      dx <= -worldQuickBound ||
      dx >= worldQuickBound ||
      dz <= -worldQuickBound ||
      dz >= worldQuickBound
    ) {
      continue;
    }

    // Inverse Y-rotation from world delta into elevator local XZ frame
    const lx = dx * elev.cosYaw - dz * elev.sinYaw;
    const lz = dx * elev.sinYaw + dz * elev.cosYaw;
    const absX = lx < 0 ? -lx : lx;
    const absZ = lz < 0 ? -lz : lz;

    if (absX >= ELEVATOR_OUTER_BOUND || absZ >= ELEVATOR_OUTER_BOUND) {
      continue;
    }

    const cabinOffset = elev.cabinY || 0;
    if (absX <= ELEVATOR_DECK_HALF_SPAN && absZ <= ELEVATOR_DECK_HALF_SPAN) {
      return Math.abs(cabinOffset) <= 0.25
        ? ELEVATOR_DECK_TOP_Y + cabinOffset
        : 0;
    }

    const openDirs = elev.openDirs;
    if (!openDirs) continue;

    let tx = 0;
    if (lx < -ELEVATOR_DECK_HALF_SPAN) {
      if (!openDirs.left) continue;
      tx = (-ELEVATOR_DECK_HALF_SPAN - lx) / ELEVATOR_RAMP_WIDTH;
    } else if (lx > ELEVATOR_DECK_HALF_SPAN) {
      if (!openDirs.right) continue;
      tx = (lx - ELEVATOR_DECK_HALF_SPAN) / ELEVATOR_RAMP_WIDTH;
    }

    let tz = 0;
    if (lz < -ELEVATOR_DECK_HALF_SPAN) {
      if (!openDirs.front) continue;
      tz = (-ELEVATOR_DECK_HALF_SPAN - lz) / ELEVATOR_RAMP_WIDTH;
    } else if (lz > ELEVATOR_DECK_HALF_SPAN) {
      if (!openDirs.back) continue;
      tz = (lz - ELEVATOR_DECK_HALF_SPAN) / ELEVATOR_RAMP_WIDTH;
    }

    const t = tx > tz ? tx : tz;
    if (t >= 1) continue;
    const clampedT = t < 0 ? 0 : t;
    return ELEVATOR_DECK_TOP_Y * (1 - clampedT);
  }

  return 0;
}

/**
 * Returns reusable collider descriptors for corner H-columns, closed-side
 * cabin/portal walls, structural doorway jambs, extraction control console,
 * and dynamic extraction doors. Never blocks valid open-side ramp approaches.
 */
export function getElevatorColliderDescriptors(sceneryState, outArray = null) {
  const ud = resolveSceneryUserData(sceneryState);
  const source = ud?.colliders;
  if (!Array.isArray(source)) {
    if (Array.isArray(outArray)) {
      outArray.length = 0;
      return outArray;
    }
    return [];
  }
  if (Array.isArray(outArray)) {
    outArray.length = 0;
    for (let i = 0; i < source.length; i += 1) {
      outArray.push(source[i]);
    }
    return outArray;
  }
  return source.slice();
}

function applyDoorProgressToUserData(ud, doorProgress) {
  if (!ud) return false;
  const p = clamp(Number.isFinite(doorProgress) ? doorProgress : 0, 0, 1);
  ud.extractionDoorProgress = p;

  const leaves = ud.exitDoorLeaves;
  if (leaves) {
    // Bi-parting telescoping kinematics:
    // closed (0): inner at ±0.33, outer at ±0.97
    // open   (1): inner at ±1.20, outer at ±1.22 (1.74m clear central passage)
    if (leaves.leftInner) leaves.leftInner.position.x = -0.33 - p * 0.87;
    if (leaves.rightInner) leaves.rightInner.position.x = 0.33 + p * 0.87;
    if (leaves.leftOuter) leaves.leftOuter.position.x = -0.97 - p * 0.25;
    if (leaves.rightOuter) leaves.rightOuter.position.x = 0.97 + p * 0.25;
  }

  // Update dynamic door colliders so doorway opens/closes smoothly with leaves
  const doorLeft = ud.exitDoorColliders?.left;
  const doorRight = ud.exitDoorColliders?.right;
  const doorsOpen = p >= ELEVATOR_DOOR_OPEN_CLEAR_THRESHOLD;
  if (doorLeft) {
    // Inner edge retracts from 0.00 (p=0) toward -0.87 (p=1), outer anchored at -1.32
    const innerEdge = -0.87 * p;
    const span = Math.max(0.08, innerEdge - -1.32);
    updateDescriptorLocalSpan(
      doorLeft,
      -1.32 + span * 0.5,
      ELEVATOR_DOOR_Z,
      span * 0.5,
      0.06
    );
    doorLeft.enabled = !doorsOpen;
  }
  if (doorRight) {
    const innerEdge = 0.87 * p;
    const span = Math.max(0.08, 1.32 - innerEdge);
    updateDescriptorLocalSpan(
      doorRight,
      1.32 - span * 0.5,
      ELEVATOR_DOOR_Z,
      span * 0.5,
      0.06
    );
    doorRight.enabled = !doorsOpen;
  }

  return true;
}

/**
 * Reusable telescoping door-leaf synchronizer (`0` = closed, `1` = open).
 * Supports both `syncExtractionDoorPositions(doorProgress)` (updating active
 * scenery instance(s)) and `syncExtractionDoorPositions(targetGroup, doorProgress)`.
 */
export function syncExtractionDoorPositions(
  doorProgressOrTarget,
  maybeDoorProgress = undefined
) {
  if (typeof doorProgressOrTarget === 'number') {
    let updated = false;
    for (const root of activeElevatorSceneryGroups) {
      if (root?.userData?.isElevatorScenery && !root.userData.isDisposed) {
        if (applyDoorProgressToUserData(root.userData, doorProgressOrTarget)) {
          updated = true;
        }
      }
    }
    return updated;
  }

  const ud = resolveSceneryUserData(doorProgressOrTarget);
  if (ud) {
    return applyDoorProgressToUserData(ud, maybeDoorProgress);
  }
  return false;
}

function applyMaterialElevationAttenuation(mat, vis) {
  if (!mat || mat.userData?.baseColorHex === undefined) return;
  const baseHex = mat.userData.baseColorHex;
  const br = ((baseHex >> 16) & 255) / 255;
  const bg = ((baseHex >> 8) & 255) / 255;
  const bb = (baseHex & 255) / 255;
  mat.color?.setRGB(br * vis, bg * vis, bb * vis);
  const peer = mat.userData?.qualityTierPeer;
  if (peer?.color) {
    peer.color.setRGB(br * vis, bg * vis, bb * vis);
  }
}

/**
 * CPU-driven cabin material attenuation, hoist-cable span sync, and
 * counterweight inverse tracking for vertical shaft elevation (zero
 * onBeforeCompile GLSL and zero per-frame allocations).
 */
export function syncElevatorCabinElevation(
  sceneryState,
  kind = 'exit',
  cabinY = 0
) {
  const ud = resolveSceneryUserData(sceneryState);
  if (!ud || ud.isDisposed) return false;
  const entry = ud.elevatorsByKind?.[kind];
  if (!entry) return false;

  const y = Number.isFinite(cabinY) ? cabinY : 0;
  entry.cabinY = y;
  if (entry.cabinGroup) {
    entry.cabinGroup.position.y = y;
  }

  const vis = computeShaftDepthVisibility(y + 1.2);
  applyMaterialElevationAttenuation(entry.cabinMat, vis);

  const shaftUd = entry.shaftGroup?.userData;
  if (shaftUd) {
    const sheaveY = shaftUd.sheaveY || ELEVATOR_SHAFT_CONFIG.startShaftTopY - 0.85;
    const hitchWorldY = y + ELEVATOR_CABIN_HITCH_Y;
    const hoistSpan = Math.max(0.15, sheaveY - hitchWorldY);
    const cables = shaftUd.hoistCables;
    if (Array.isArray(cables)) {
      for (let i = 0; i < cables.length; i += 1) {
        const c = cables[i];
        c.position.y = hitchWorldY + hoistSpan * 0.5;
        c.scale.y = hoistSpan;
        c.visible = sheaveY > hitchWorldY + 0.05;
      }
    }

    if (shaftUd.counterweightGroup) {
      const cwY = Math.max(
        ELEVATOR_SHAFT_CONFIG.soffitY + 0.8,
        ELEVATOR_COUNTERWEIGHT_REST_Y - y * ELEVATOR_COUNTERWEIGHT_TRAVEL_RATIO
      );
      shaftUd.counterweightGroup.position.y = cwY;
      const cwTop = cwY + 0.72;
      const cwSpan = Math.max(0.15, sheaveY - cwTop);
      const cwCables = shaftUd.counterweightCables;
      if (Array.isArray(cwCables)) {
        for (let i = 0; i < cwCables.length; i += 1) {
          const c = cwCables[i];
          c.position.y = cwTop + cwSpan * 0.5;
          c.scale.y = cwSpan;
          c.visible = sheaveY > cwTop + 0.05;
        }
      }
    }
  }

  return true;
}

export function triggerElevatorLandingDust(
  sceneryState,
  worldX = 0,
  worldY = ELEVATOR_DECK_TOP_Y,
  worldZ = 0
) {
  const ud = resolveSceneryUserData(sceneryState);
  return ud?.landingDustPool?.trigger?.(worldX, worldY, worldZ) || 0;
}

export function stepElevatorLandingDustPool(sceneryState, dt) {
  const ud = resolveSceneryUserData(sceneryState);
  return Boolean(ud?.landingDustPool?.step?.(dt));
}

export function syncElevatorLandingDustConfig(sceneryState, config = {}) {
  const ud = resolveSceneryUserData(sceneryState);
  ud?.landingDustPool?.syncConfig?.(config);
}

/**
 * Synchronizes Starting Lift cabin vertical position and vibration from active
 * spawn-sequence output using CPU elevation attenuation (zero allocations).
 */
export function setStartElevatorSequenceState(sceneryState, state = {}) {
  const ud = resolveSceneryUserData(sceneryState);
  if (!ud || ud.isDisposed) return false;

  const seq = ud.startSequenceState;
  if (!seq) return false;

  const stage = typeof state?.stage === 'string' ? state.stage : 'idle';
  const elevatorY = Number.isFinite(state?.elevatorY) ? Math.max(0, state.elevatorY) : 0;
  const vibrationY =
    !state?.reducedMotion && Number.isFinite(state?.vibrationY) ? state.vibrationY : 0;

  seq.stage = stage;
  seq.elevatorY = stage === 'idle' || stage === 'completed' ? 0 : elevatorY;
  seq.vibrationY = stage === 'idle' || stage === 'completed' ? 0 : vibrationY;
  seq.reducedMotion = Boolean(state?.reducedMotion);

  const combinedY = seq.elevatorY + seq.vibrationY;
  return syncElevatorCabinElevation(ud, 'start', combinedY);
}

export function getStartElevatorOffsetY(sceneryState) {
  const ud = resolveSceneryUserData(sceneryState);
  const seq = ud?.startSequenceState;
  if (!seq) return 0;
  return (seq.elevatorY || 0) + (seq.vibrationY || 0);
}

export function updateStartElevatorScenery(sceneryState, dt = 0, _elapsedSec = 0) {
  const ud = resolveSceneryUserData(sceneryState);
  if (!ud || ud.isDisposed) return false;
  const seq = ud.startSequenceState;
  const startEntry = ud.elevatorsByKind?.start;
  if (!seq || !startEntry) return false;

  const currentY = startEntry.cabinY || 0;
  const deltaY = currentY - (seq.lastElevatorY || 0);
  seq.lastElevatorY = currentY;

  if (Math.abs(deltaY) > 1e-5) {
    const wheels = startEntry.shaftGroup?.userData?.sheaveWheels;
    if (Array.isArray(wheels)) {
      const rotDelta = -deltaY / 0.24;
      for (let i = 0; i < wheels.length; i += 1) {
        wheels[i].rotation.x += rotDelta;
      }
    }
  }
  return Boolean(dt >= 0);
}

/**
 * Synchronizes Extraction Lift cabin elevation, telescoping doors, security lock
 * bar engagement, and departure tremor from active extraction-sequence state.
 */
export function setExtractionElevatorSequenceState(sceneryState, state = {}) {
  const ud = resolveSceneryUserData(sceneryState);
  if (!ud || ud.isDisposed) return false;

  const seq = ud.extractionSequenceState;
  if (!seq) return false;

  const stage = typeof state?.stage === 'string' ? state.stage : 'idle';
  const doorCloseProgress = Number.isFinite(state?.doorCloseProgress)
    ? clamp(state.doorCloseProgress, 0, 1)
    : 0;
  const departureProgress = Number.isFinite(state?.departureProgress)
    ? clamp(state.departureProgress, 0, 1)
    : 0;
  const elevatorY = Number.isFinite(state?.elevatorY) ? Math.max(0, state.elevatorY) : 0;
  const reducedMotion = Boolean(state?.reducedMotion);
  const elapsedSec = Number.isFinite(state?.elapsedSec)
    ? state.elapsedSec
    : seq.elapsedSec || 0;

  seq.stage = stage;
  seq.doorCloseProgress = doorCloseProgress;
  seq.departureProgress = departureProgress;
  seq.elevatorY = stage === 'idle' ? 0 : elevatorY;
  seq.reducedMotion = reducedMotion;
  seq.elapsedSec = elapsedSec;

  if (stage === 'idle') {
    seq.deckOffsetY = 0;
    const isLocked = Boolean(ud.isExitLocked);
    if (ud.lockBarGroup) {
      ud.lockBarGroup.visible = isLocked;
      ud.lockBarGroup.scale.set(isLocked ? 1 : 0.001, 1, 1);
    }
    applyDoorProgressToUserData(ud, isLocked ? 0 : 1);
    return syncElevatorCabinElevation(ud, 'exit', 0);
  }

  let doorOpenProgress = 1;
  let showLockBar = Boolean(ud.isExitLocked);
  let lockBarScaleX = showLockBar ? 1 : 0.001;

  if (stage === 'doors_closing') {
    doorOpenProgress = 1 - doorCloseProgress;
    if (doorCloseProgress >= 0.82) {
      showLockBar = true;
      const barU = clamp((doorCloseProgress - 0.82) / 0.18, 0, 1);
      lockBarScaleX = Math.max(0.05, barU);
    }
  } else if (
    stage === 'departure_pause' ||
    stage === 'departing' ||
    stage === 'completed'
  ) {
    doorOpenProgress = 0;
    showLockBar = true;
    lockBarScaleX = 1;
  }

  applyDoorProgressToUserData(ud, doorOpenProgress);
  if (ud.lockBarGroup) {
    ud.lockBarGroup.visible = showLockBar;
    ud.lockBarGroup.scale.set(lockBarScaleX, 1, 1);
  }

  seq.deckOffsetY =
    stage === 'departing' && !reducedMotion
      ? Math.sin(elapsedSec * 38) * 0.003 * Math.sin(departureProgress * Math.PI)
      : 0;

  return syncElevatorCabinElevation(ud, 'exit', seq.elevatorY + seq.deckOffsetY);
}

export function getExtractionDeckOffsetY(sceneryState) {
  const ud = resolveSceneryUserData(sceneryState);
  return ud?.extractionSequenceState?.deckOffsetY || 0;
}

export function updateExtractionElevatorScenery(
  sceneryState,
  dt = 0,
  elapsedSec = 0
) {
  const ud = resolveSceneryUserData(sceneryState);
  if (!ud || ud.isDisposed) return false;
  const seq = ud.extractionSequenceState;
  const exitEntry = ud.elevatorsByKind?.exit;
  if (!seq || !exitEntry) return false;

  if (Number.isFinite(elapsedSec)) {
    seq.elapsedSec = elapsedSec;
  }

  if (seq.stage === 'departing') {
    seq.deckOffsetY = seq.reducedMotion
      ? 0
      : Math.sin((seq.elapsedSec || 0) * 38) *
        0.003 *
        Math.sin((seq.departureProgress || 0) * Math.PI);
    syncElevatorCabinElevation(ud, 'exit', (seq.elevatorY || 0) + seq.deckOffsetY);
  } else if (seq.deckOffsetY !== 0) {
    seq.deckOffsetY = 0;
  }

  const currentY = exitEntry.cabinY || 0;
  const deltaY = currentY - (seq.lastElevatorY || 0);
  seq.lastElevatorY = currentY;

  if (Math.abs(deltaY) > 1e-5) {
    const rotDelta = -deltaY / 0.24;
    const shaftUd = exitEntry.shaftGroup?.userData;
    const wheels = shaftUd?.sheaveWheels;
    if (Array.isArray(wheels)) {
      for (let i = 0; i < wheels.length; i += 1) {
        wheels[i].rotation.x += rotDelta;
      }
    }
    if (shaftUd?.cwSheaveWheel) {
      shaftUd.cwSheaveWheel.rotation.x -= rotDelta;
    }
  }

  if (
    ud.exitGlowAccentMat?.color &&
    !ud.isExitLocked &&
    !seq.reducedMotion &&
    (seq.stage === 'departure_pause' || seq.stage === 'departing')
  ) {
    const pulse = 0.72 + 0.28 * Math.sin((seq.elapsedSec || 0) * 9.0);
    // Emerald unlocked accent (0x34d399 -> ~0.20, 0.83, 0.60) gently pulsed without extra PointLights
    ud.exitGlowAccentMat.color.setRGB(
      0.204 * pulse,
      0.827 * pulse,
      0.6 * pulse
    );
  }

  return Boolean(dt >= 0);
}

/**
 * Builds articulated start/exit elevator groups, movable `0.06m` cabins,
 * open-side threshold ramps, telescoping extraction doors, lock bar, guide
 * sheaves, hoist cables, counterweight, and optional preallocated dust pool.
 */
export function buildElevatorScenery(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    shaftCutouts = null,
    startPreferredForward = null,
    surfaceSet = null,
    isExitLocked = undefined,
    particlesEnabled = true,
    reducedMotion = false,
  } = {}
) {
  if (!maze || !Array.isArray(maze.grid)) return null;

  const preset = resolveTextureQualityPreset(qualityPreset);
  const showShafts = isElevatorShaftsEnabled(maze);
  const keycardExitLockEnabled =
    !maze?.sandboxConfig ||
    isSandboxItemEnabled(
      maze.sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK
    );
  const rawCutouts =
    Array.isArray(shaftCutouts) && shaftCutouts.length > 0
      ? shaftCutouts
      : resolveElevatorShaftCutouts(
          maze,
          ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan,
          { respectSandbox: false }
        );
  const cutouts = rawCutouts.filter((cut) =>
    isElevatorPortalEnabled(maze, cut?.kind)
  );
  if (cutouts.length === 0) return null;

  const resolvedSurfaceSet =
    surfaceSet || getMazeSurfaceTextureSet({ qualityPreset: preset });
  const elevTex = getElevatorTextureSet(preset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(preset);
  const useRoughnessMaps = shouldUseRoughnessMaps(preset);
  const useHeroBumpMaps = shouldUseBumpMaps(preset);
  const useLambert = !useDetailMaps;

  const createSteelMat = (hex, roughness, metalness, bumpScale) => {
    const mat = createTieredMaterial(
      {
        color: hex,
        map: elevTex.panelMap,
        bumpMap: useHeroBumpMaps ? elevTex.panelBump : null,
        bumpScale,
        roughness,
        metalness,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      { useLambert }
    );
    mat.userData.baseColorHex = hex;
    if (mat.userData.qualityTierPeer) {
      mat.userData.qualityTierPeer.userData.baseColorHex = hex;
    }
    return mat;
  };

  const startSteelMat = createSteelMat(ELEVATOR_SCENERY_PALETTE.startSteel, 0.82, 0.42, 0.025);
  const exitSteelMat = createSteelMat(ELEVATOR_SCENERY_PALETTE.exitSteel, 0.64, 0.56, 0.02);
  const startCabinMat = createSteelMat(ELEVATOR_SCENERY_PALETTE.startSteel, 0.82, 0.42, 0.025);
  const exitCabinMat = createSteelMat(ELEVATOR_SCENERY_PALETTE.exitSteel, 0.64, 0.56, 0.02);

  const hazardMat = createTieredMaterial(
    {
      color: 0xffffff,
      map: elevTex.hazardMap,
      roughness: 0.78,
      metalness: 0.14,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    },
    { useLambert }
  );

  const consoleMat = createTieredMaterial(
    {
      color: ELEVATOR_SCENERY_PALETTE.consoleBody,
      roughness: 0.58,
      metalness: 0.65,
      vertexColors: true,
    },
    { useLambert }
  );

  const lockBarMat = createTieredMaterial(
    {
      color: ELEVATOR_SCENERY_PALETTE.exitTrim,
      roughness: 0.45,
      metalness: 0.72,
      vertexColors: true,
    },
    { useLambert }
  );

  const startDeadAccentMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.startDeadLamp,
    fog: true,
  });

  const exitGlowAccentMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.exitStatusGlow,
    fog: true,
  });

  const shaftConcreteMat = createTieredMaterial(
    {
      color: ELEVATOR_SCENERY_PALETTE.shaftConcrete,
      map: resolvedSurfaceSet.wall.map,
      roughnessMap: useRoughnessMaps ? resolvedSurfaceSet.wall.roughnessMap : null,
      bumpMap: null,
      roughness: 0.95,
      metalness: 0.02,
      vertexColors: true,
    },
    { useLambert }
  );

  const guideRailMat = createTieredMaterial(
    {
      color: ELEVATOR_SCENERY_PALETTE.guideRailSteel,
      roughness: 0.62,
      metalness: 0.62,
      vertexColors: true,
    },
    { useLambert }
  );

  const sheaveMat = createTieredMaterial(
    {
      color: ELEVATOR_SCENERY_PALETTE.sheaveSteel,
      roughness: 0.54,
      metalness: 0.68,
    },
    { useLambert }
  );

  const counterweightMat = createTieredMaterial(
    {
      color: ELEVATOR_SCENERY_PALETTE.counterweightSteel,
      roughness: 0.68,
      metalness: 0.54,
    },
    { useLambert }
  );

  const cableMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.hoistCable,
    fog: true,
  });

  const crownMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.shaftCrownVoid,
    fog: true,
  });

  const root = new THREE.Group();
  root.name = 'maze-elevator-scenery-group';

  const detailMeshes = [];
  const layouts = {};
  const elevators = [];
  const elevatorsByKind = {};
  const colliders = [];
  let startElevatorGroup = null;
  let exitElevatorGroup = null;
  let exitDoorLeaves = null;
  let exitDoorsGroup = null;
  let lockBarGroup = null;
  let exitDoorColliders = null;

  const effectiveLocked =
    typeof isExitLocked === 'boolean'
      ? Boolean(isExitLocked && keycardExitLockEnabled)
      : keycardExitLockEnabled;
  const initialLocked = effectiveLocked;

  for (let i = 0; i < cutouts.length; i += 1) {
    const cut = cutouts[i];
    const isStart = cut.kind === 'start';
    const layout = resolveElevatorLayout(
      maze,
      { row: cut.row, col: cut.col },
      isStart ? startPreferredForward : null
    );
    layouts[cut.kind] = layout;

    const elevatorGroup = new THREE.Group();
    elevatorGroup.name = isStart ? 'start-elevator-group' : 'exit-elevator-group';
    elevatorGroup.position.set(cut.centerX, 0, cut.centerZ);
    elevatorGroup.rotation.y = layout.yaw;

    const portal = buildElevatorPortalNode({
      kind: cut.kind,
      layout,
      steelMat: isStart ? startSteelMat : exitSteelMat,
      hazardMat,
      accentMat: isStart ? startDeadAccentMat : exitGlowAccentMat,
      consoleMat: isStart ? null : consoleMat,
    });
    elevatorGroup.add(portal);

    const rampsGroup = buildOpenSideRampsNode({
      kind: cut.kind,
      layout,
      steelMat: isStart ? startSteelMat : exitSteelMat,
      hazardMat,
    });
    elevatorGroup.add(rampsGroup);

    const cabinBuilt = buildElevatorCabinNode({
      kind: cut.kind,
      layout,
      cabinSteelMat: isStart ? startCabinMat : exitCabinMat,
      hazardMat,
      accentMat: isStart ? startDeadAccentMat : exitGlowAccentMat,
      cableMat,
      lockBarMat,
    });
    elevatorGroup.add(cabinBuilt.cabinGroup);

    let shaft = null;
    if (showShafts) {
      shaft = buildVerticalShaftNode({
        kind: cut.kind,
        shaftConcreteMat,
        guideRailMat,
        crownMat,
        sheaveMat,
        cableMat,
        counterweightMat,
      });
      elevatorGroup.add(shaft);
      if (shaft.userData?.detailMesh) {
        detailMeshes.push(shaft.userData.detailMesh);
      }
    }

    root.add(elevatorGroup);

    const entry = {
      kind: cut.kind,
      centerX: cut.centerX,
      centerZ: cut.centerZ,
      yaw: layout.yaw,
      cosYaw: Math.cos(layout.yaw),
      sinYaw: Math.sin(layout.yaw),
      openDirs: layout.openDirs,
      cabinY: 0,
      elevatorGroup,
      portalGroup: portal,
      rampsGroup,
      cabinGroup: cabinBuilt.cabinGroup,
      shaftGroup: shaft,
      cabinMat: isStart ? startCabinMat : exitCabinMat,
      layout,
    };

    elevators.push(entry);
    elevatorsByKind[cut.kind] = entry;

    const entryColliders = buildElevatorCollidersForEntry(entry, initialLocked);
    for (let c = 0; c < entryColliders.length; c += 1) {
      const desc = entryColliders[c];
      colliders.push(desc);
      if (desc.id === 'exit-door-left') {
        exitDoorColliders = exitDoorColliders || {};
        exitDoorColliders.left = desc;
      } else if (desc.id === 'exit-door-right') {
        exitDoorColliders = exitDoorColliders || {};
        exitDoorColliders.right = desc;
      }
    }

    if (isStart) {
      startElevatorGroup = elevatorGroup;
    } else {
      exitElevatorGroup = elevatorGroup;
      exitDoorsGroup = cabinBuilt.doorsGroup;
      exitDoorLeaves = cabinBuilt.doorLeaves;
      lockBarGroup = cabinBuilt.lockBarGroup;
    }
  }

  const landingDustPool = createElevatorLandingDustPool({
    qualityPreset: preset,
    particlesEnabled,
    reducedMotion,
  });
  root.add(landingDustPool.points);

  root.userData = {
    isElevatorScenery: true,
    isDisposed: false,
    isExitLocked: Boolean(initialLocked),
    extractionDoorProgress: initialLocked ? 0 : 1,
    cutouts,
    layouts,
    elevators,
    elevatorsByKind,
    colliders,
    exitDoorColliders,
    startElevatorGroup,
    exitElevatorGroup,
    exitDoorsGroup,
    exitDoorLeaves,
    lockBarGroup,
    landingDustPool,
    startSequenceState: {
      stage: 'idle',
      elevatorY: 0,
      vibrationY: 0,
      reducedMotion: Boolean(reducedMotion),
      lastElevatorY: 0,
    },
    extractionSequenceState: {
      stage: 'idle',
      doorCloseProgress: 0,
      departureProgress: 0,
      elevatorY: 0,
      deckOffsetY: 0,
      reducedMotion: Boolean(reducedMotion),
      elapsedSec: 0,
      lastElevatorY: 0,
    },
    detailMeshes,
    startSteelMat,
    exitSteelMat,
    startCabinMat,
    exitCabinMat,
    hazardMat,
    consoleMat,
    lockBarMat,
    startDeadAccentMat,
    exitGlowAccentMat,
    shaftConcreteMat,
    guideRailMat,
    sheaveMat,
    counterweightMat,
    cableMat,
    crownMat,
    syncExtractionDoorPositions(progress) {
      return syncExtractionDoorPositions(root, progress);
    },
    setStartElevatorSequenceState(state) {
      return setStartElevatorSequenceState(root, state);
    },
    setExtractionElevatorSequenceState(state) {
      return setExtractionElevatorSequenceState(root, state);
    },
  };

  activeElevatorSceneryGroups.add(root);

  syncElevatorSceneryQuality(root, preset);
  if (typeof isExitLocked === 'boolean' || maze?.sandboxConfig) {
    setElevatorExitLockedState(root, initialLocked);
  } else {
    applyDoorProgressToUserData(root.userData, 0);
  }
  return root;
}

/**
 * Updates the exit elevator status strip, telescoping doors, lockBarGroup,
 * dynamic door colliders, and optional high-contrast gate outline to reflect
 * Resonance Keycard lock state (rose/closed when locked, emerald/open when unlocked).
 */
export function setElevatorExitLockedState(
  sceneryGroup,
  isLocked,
  { highContrast = false, doorProgress = undefined } = {}
) {
  if (!sceneryGroup || !sceneryGroup.userData?.isElevatorScenery) return;
  const ud = sceneryGroup.userData;
  const resolvedLocked = typeof isLocked === 'boolean' ? isLocked : null;
  ud.isExitLocked = Boolean(resolvedLocked);

  if (ud.exitGlowAccentMat?.color) {
    if (resolvedLocked === true) {
      ud.exitGlowAccentMat.color.setHex(ELEVATOR_SCENERY_PALETTE.exitLockedGlow);
    } else if (resolvedLocked === false) {
      ud.exitGlowAccentMat.color.setHex(ELEVATOR_SCENERY_PALETTE.exitUnlockedGlow);
    } else {
      ud.exitGlowAccentMat.color.setHex(ELEVATOR_SCENERY_PALETTE.exitStatusGlow);
    }
  }

  if (ud.lockBarGroup) {
    const showBar = resolvedLocked === true;
    ud.lockBarGroup.visible = showBar;
    ud.lockBarGroup.scale.set(showBar ? 1 : 0.001, 1, 1);
  }

  const targetProgress =
    typeof doorProgress === 'number'
      ? doorProgress
      : resolvedLocked === false
        ? 1
        : 0;
  applyDoorProgressToUserData(ud, targetProgress);

  if (highContrast && resolvedLocked !== null) {
    syncExitGateOutlineColor(sceneryGroup, resolvedLocked);
  }
}

/**
 * Updates procedural steel/concrete textures and shaft bracing visibility live
 * when quality preset changes without rebuilding geometry.
 */
export function syncElevatorSceneryQuality(
  sceneryGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!sceneryGroup || !sceneryGroup.userData?.isElevatorScenery) return;
  const preset = resolveTextureQualityPreset(qualityPreset);
  const ud = sceneryGroup.userData;

  const useDetailMaps = shouldUseSurfaceDetailMaps(preset);
  const useRoughnessMaps = shouldUseRoughnessMaps(preset);
  const useHeroBumpMaps = shouldUseBumpMaps(preset);
  const useLambert = !useDetailMaps;

  if (Array.isArray(ud.detailMeshes)) {
    for (let i = 0; i < ud.detailMeshes.length; i += 1) {
      ud.detailMeshes[i].visible = useDetailMaps;
    }
  }

  applyMaterialTierToObject3D(sceneryGroup, useLambert);
  const tierMaterialKeys = [
    'startSteelMat',
    'exitSteelMat',
    'startCabinMat',
    'exitCabinMat',
    'hazardMat',
    'consoleMat',
    'lockBarMat',
    'shaftConcreteMat',
    'guideRailMat',
    'sheaveMat',
    'counterweightMat',
  ];
  for (let i = 0; i < tierMaterialKeys.length; i += 1) {
    const k = tierMaterialKeys[i];
    if (ud[k]) {
      ud[k] = getMaterialForQualityTier(ud[k], useLambert);
    }
  }
  if (ud.elevatorsByKind?.start && ud.startCabinMat) {
    ud.elevatorsByKind.start.cabinMat = ud.startCabinMat;
    syncElevatorCabinElevation(sceneryGroup, 'start', ud.elevatorsByKind.start.cabinY || 0);
  }
  if (ud.elevatorsByKind?.exit && ud.exitCabinMat) {
    ud.elevatorsByKind.exit.cabinMat = ud.exitCabinMat;
    syncElevatorCabinElevation(sceneryGroup, 'exit', ud.elevatorsByKind.exit.cabinY || 0);
  }

  const elevTex = getElevatorTextureSet(preset);
  const syncSteel = (mat) => {
    if (!mat) return;
    let shaderDefinesChanged = false;
    if (mat.map !== elevTex.panelMap) {
      if (Boolean(mat.map) !== Boolean(elevTex.panelMap)) shaderDefinesChanged = true;
      mat.map = elevTex.panelMap;
    }
    const targetBump =
      useHeroBumpMaps && !mat.isMeshLambertMaterial ? elevTex.panelBump || null : null;
    if ('bumpMap' in mat && mat.bumpMap !== targetBump) {
      if (Boolean(mat.bumpMap) !== Boolean(targetBump)) shaderDefinesChanged = true;
      mat.bumpMap = targetBump;
    }
    if (shaderDefinesChanged) mat.needsUpdate = true;
  };
  syncSteel(ud.startSteelMat);
  syncSteel(ud.exitSteelMat);
  syncSteel(ud.startCabinMat);
  syncSteel(ud.exitCabinMat);

  if (ud.hazardMat && ud.hazardMat.map !== elevTex.hazardMap) {
    const definesChanged = Boolean(ud.hazardMat.map) !== Boolean(elevTex.hazardMap);
    ud.hazardMat.map = elevTex.hazardMap;
    if (definesChanged) ud.hazardMat.needsUpdate = true;
  }

  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: preset });
  if (ud.shaftConcreteMat && surfaceSet?.wall) {
    let shaderDefinesChanged = false;
    if (ud.shaftConcreteMat.map !== surfaceSet.wall.map) {
      if (Boolean(ud.shaftConcreteMat.map) !== Boolean(surfaceSet.wall.map)) {
        shaderDefinesChanged = true;
      }
      ud.shaftConcreteMat.map = surfaceSet.wall.map;
    }
    const targetRoughness =
      useRoughnessMaps && !ud.shaftConcreteMat.isMeshLambertMaterial
        ? surfaceSet.wall.roughnessMap || null
        : null;
    if (
      'roughnessMap' in ud.shaftConcreteMat &&
      ud.shaftConcreteMat.roughnessMap !== targetRoughness
    ) {
      if (
        Boolean(ud.shaftConcreteMat.roughnessMap) !== Boolean(targetRoughness)
      ) {
        shaderDefinesChanged = true;
      }
      ud.shaftConcreteMat.roughnessMap = targetRoughness;
    }
    if ('bumpMap' in ud.shaftConcreteMat && ud.shaftConcreteMat.bumpMap !== null) {
      shaderDefinesChanged = true;
      ud.shaftConcreteMat.bumpMap = null;
    }
    if (shaderDefinesChanged) ud.shaftConcreteMat.needsUpdate = true;
  }
}

export function disposeElevatorScenery(sceneryGroup) {
  if (!sceneryGroup) return false;
  activeElevatorSceneryGroups.delete(sceneryGroup);

  const ud = sceneryGroup.userData;
  if (ud?.isDisposed) return false;
  if (ud?.landingDustPool) {
    try {
      ud.landingDustPool.dispose();
    } catch {
      // Ignore teardown errors.
    }
  }

  const disposedGeos = new Set();
  const disposedMats = new Set();

  sceneryGroup.traverse((node) => {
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
          disposeMaterialWithTierPeer(m);
        }
      }
    }
  });

  if (sceneryGroup.parent) {
    sceneryGroup.parent.remove(sceneryGroup);
  }
  sceneryGroup.clear();

  if (ud && typeof ud === 'object') {
    ud.isDisposed = true;
    ud.elevators = [];
    ud.colliders = [];
    ud.exitDoorColliders = null;
    ud.exitDoorLeaves = null;
    ud.lockBarGroup = null;
    ud.landingDustPool = null;
  }
  return true;
}
