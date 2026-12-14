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
} from './mazeSurfaceTextures';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
} from './renderConfig';
import {
  getActiveSharedPoolOwnerCount,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
  registerTextureAnisotropySyncer,
} from './sharedResources';
import { syncExitGateOutlineColor } from './highContrastOutlines';

/**
 * Static architectural elevator and vertical shaft scenery for THE ABYSS Android.
 *
 * Implements purely visual, non-interactive underground elevator portals and
 * vertical shafts at `maze.start` (broken/rusted arrival shaft) and `maze.exit`
 * (industrial extraction shaft):
 * - Ceiling cutout solver (`resolveElevatorShaftCutouts`, `subtractCutoutRectsFromBoxes`)
 * - Open-corridor alignment (`resolveElevatorLayout`) guaranteeing >= 2.4m clear
 *   passage on every open side so neither start nor exit corridors are blocked
 * - Pure Uint8Array procedural steel/hazard DataTextures (zero CanvasTexture)
 * - Baked vertex-color vertical shaft depth attenuation (zero onBeforeCompile GLSL)
 * - Zero gameplay logic, door movement, interaction triggers, collision descriptors,
 *   shadow maps, or dynamic PointLights.
 */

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
});

const ELEVATOR_TEX_SIZES = Object.freeze({
  performance: 64,
  balanced: 128,
  high: 256,
});

const elevatorTexPool = new Map();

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

/**
 * Computes world-space XZ ceiling shaft cutout rectangles centered above
 * `maze.start` and `maze.exit`.
 */
export function resolveElevatorShaftCutouts(
  maze,
  halfSpan = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan
) {
  const cutouts = [];
  if (!maze || !Array.isArray(maze.grid)) return cutouts;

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

  return {
    primaryDir,
    yaw,
    openWorld,
    localOpen,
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
  tex.userData = { qualityPreset };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function getElevatorTextureSet(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `elevator-tex:${presetId}`;
  const cached = elevatorTexPool.get(key);
  if (cached) return cached;

  const size = ELEVATOR_TEX_SIZES[presetId] || 64;
  const anisotropy = RENDER_QUALITY_PRESETS[presetId]?.textures?.anisotropyCap ?? 1;

  // 1. Weathered industrial riveted steel panel texture (used for start & exit bulkheads)
  const panelBytes = new Uint8Array(size * size * 4);
  const panelBump = new Uint8Array(size * size * 4);
  // 2. Industrial hazard stripe trim texture (subtle amber/charcoal chevrons)
  const hazardBytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const seamV = Math.min(v % 0.5, 0.5 - (v % 0.5)) * size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const seamU = Math.min(u % 0.5, 0.5 - (u % 0.5)) * size;

      const brush = (hash2i(x >> 1, y, 2111) - 0.5) * 0.08;
      const patch = (hash2i(Math.floor(u * 8), Math.floor(v * 8), 2143) - 0.5) * 0.14;
      const seam = Math.min(seamU, seamV) < 1.5 ? 0.24 : 0;

      // Subtle corner rivets near panel seams
      const duRivet = Math.abs(((u * 2) % 1) - 0.08) * size;
      const dvRivet = Math.abs(((v * 2) % 1) - 0.08) * size;
      const rivet = Math.hypot(duRivet, dvRivet) < 1.8 ? 0.16 : 0;

      const lum = clamp(0.76 + brush + patch - seam + rivet, 0.34, 0.96);
      const bVal = clamp(0.55 + brush + rivet * 1.4 - seam * 1.6, 0.1, 0.98);

      const p = (y * size + x) * 4;
      const cv = Math.round(lum * 255);
      const bv = Math.round(bVal * 255);
      panelBytes[p] = cv;
      panelBytes[p + 1] = cv;
      panelBytes[p + 2] = cv;
      panelBytes[p + 3] = 255;

      panelBump[p] = bv;
      panelBump[p + 1] = bv;
      panelBump[p + 2] = bv;
      panelBump[p + 3] = 255;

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

  const bundle = {
    panelMap: createElevatorDataTexture(panelBytes, size, {
      srgb: true,
      anisotropy,
      qualityPreset: presetId,
    }),
    panelBump: createElevatorDataTexture(panelBump, size, {
      srgb: false,
      anisotropy,
      qualityPreset: presetId,
    }),
    hazardMap: createElevatorDataTexture(hazardBytes, size, {
      srgb: true,
      anisotropy,
      qualityPreset: presetId,
    }),
    size,
    qualityPreset: presetId,
  };

  elevatorTexPool.set(key, bundle);
  return bundle;
}

export function disposeElevatorSceneryPools() {
  for (const bundle of elevatorTexPool.values()) {
    if (!bundle) continue;
    bundle.panelMap?.dispose?.();
    bundle.panelBump?.dispose?.();
    bundle.hazardMap?.dispose?.();
  }
  elevatorTexPool.clear();
}

export function pruneUnusedElevatorSceneryPools(keepPreset) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const keepKey = `elevator-tex:${normalizeQualityPreset(keepPreset)}`;
  let pruned = 0;
  for (const [key, bundle] of elevatorTexPool.entries()) {
    if (key === keepKey) continue;
    if (bundle) {
      bundle.panelMap?.dispose?.();
      bundle.panelBump?.dispose?.();
      bundle.hazardMap?.dispose?.();
    }
    elevatorTexPool.delete(key);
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
    if (!bundle) continue;
    updateTex(bundle.panelMap);
    updateTex(bundle.panelBump);
    updateTex(bundle.hazardMap);
  }
});

/**
 * Builds static portal frame boxes in local space for either the broken start
 * elevator or the clean industrial extraction exit elevator.
 */
function buildElevatorPortalNode({
  kind,
  worldPos,
  layout,
  steelMat,
  hazardMat,
  accentMat,
}) {
  const isStart = kind === 'start';
  const steelBoxes = [];
  const hazardBoxes = [];
  const accentBoxes = [];

  // 1. Flush grounded steel platform floor inlay (y = 0.0..0.002m) so player boot
  // soles at canonical y = 0.00m rest cleanly on floor level with zero penetration.
  steelBoxes.push({
    cx: 0,
    cy: 0.001,
    cz: 0,
    sx: 3.24,
    sy: 0.002,
    sz: 3.24,
    shade: isStart ? 0.82 : 0.92,
    cullFaces: FACE_BOT,
  });

  // 2. Four corner H-beam columns tucked tightly into cell corners (±1.66m)
  // Leaving full >= 2.8m clear width along all corridor directions.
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

  // 3. Closed-side steel bulkheads ONLY on non-open wall sides (never blocks open corridors)
  const wallSides = [
    { key: 'back', cx: 0, cz: 1.74, sx: 3.16, sz: 0.12 },
    { key: 'left', cx: -1.74, cz: 0, sx: 0.12, sz: 3.16 },
    { key: 'right', cx: 1.74, cz: 0, sx: 0.12, sz: 3.16 },
  ];
  for (let i = 0; i < wallSides.length; i += 1) {
    const s = wallSides[i];
    if (layout.localOpen[s.key]) continue;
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

  // 4. Overhead doorway transom & upper crosshead (y >= 2.52m, well above 1.65m eye height)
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

  // Upper portal-to-soffit perimeter framing ring around ceiling shaft cutout (y = 3.04..3.60m)
  const collarY = 3.32;
  const collarH = 0.56;
  steelBoxes.push(
    { cx: 0, cy: collarY, cz: -1.58, sx: 3.28, sy: collarH, sz: 0.14, shade: 0.88, cullFaces: FACE_TOP },
    { cx: 0, cy: collarY, cz: 1.58, sx: 3.28, sy: collarH, sz: 0.14, shade: 0.88, cullFaces: FACE_TOP },
    { cx: -1.58, cy: collarY, cz: 0, sx: 0.14, sy: collarH, sz: 3.04, shade: 0.86, cullFaces: FACE_TOP },
    { cx: 1.58, cy: collarY, cz: 0, sx: 0.14, sy: collarH, sz: 3.04, shade: 0.86, cullFaces: FACE_TOP }
  );

  // Overhead hoisting crosshead beam spanning above doorway (y = 2.94m)
  steelBoxes.push({
    cx: 0,
    cy: 2.94,
    cz: 0,
    sx: 3.12,
    sy: 0.18,
    sz: 0.24,
    rz: isStart ? -0.025 : 0,
    shade: 0.84,
  });

  // 5. Doorway jamb leaves & hazard threshold
  if (isStart) {
    // Broken pried-open jammed steel door leaves tucked tightly at outer jambs (±1.38m)
    // leaving 2.44m crystal-clear unobstructed sightline down the corridor!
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
    // Dead warning indicator housing on header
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
    // Clean recessed extraction doorway jamb frames + static status light strip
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
    // Static extraction indicator strip above doorway (no PointLight!)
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

  // Low-profile ground hazard threshold strip along front doorway sill
  hazardBoxes.push({
    cx: 0,
    cy: 0.005,
    cz: -1.56,
    sx: 2.62,
    sy: 0.006,
    sz: 0.22,
    shade: isStart ? 0.76 : 0.96,
    cullFaces: FACE_BOT,
  });

  const portalGroup = new THREE.Group();
  portalGroup.name = isStart ? 'elevator-start-portal' : 'elevator-exit-portal';
  portalGroup.position.set(worldPos.x, 0, worldPos.z);
  portalGroup.rotation.y = layout.yaw;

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
    mesh.receiveShadow = true;
    portalGroup.add(mesh);
  }

  return portalGroup;
}

/**
 * Builds the vertical concrete & steel elevator shaft enclosure rising above
 * the ceiling soffit (`y = 3.60m .. shaftTopY`) with baked vertex-color depth
 * fade (no custom GLSL shader patches) and dark abyssal crown cap.
 */
function buildVerticalShaftNode({
  kind,
  cutout,
  shaftConcreteMat,
  guideRailMat,
  crownMat,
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

  const wallBoxes = [];
  const railCoreBoxes = [];
  const railDetailBoxes = [];

  for (let b = 0; b < bands; b += 1) {
    const y0 = baseY + b * bandH;
    const cy = y0 + bandH * 0.5;
    const vis = computeShaftDepthVisibility(cy);

    // 4 concrete shaft enclosure walls around the cutout opening
    wallBoxes.push(
      {
        cx: 0,
        cy,
        cz: -wallOffset,
        sx: outerSpan,
        sy: bandH,
        sz: wallT,
        shade: vis,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: 0,
        cy,
        cz: wallOffset,
        sx: outerSpan,
        sy: bandH,
        sz: wallT,
        shade: vis,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: -wallOffset,
        cy,
        cz: 0,
        sx: wallT,
        sy: bandH,
        sz: halfInner * 2,
        shade: vis * 0.96,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: wallOffset,
        cy,
        cz: 0,
        sx: wallT,
        sy: bandH,
        sz: halfInner * 2,
        shade: vis * 0.96,
        cullFaces: FACE_TOP | FACE_BOT,
      }
    );

    // Pair of vertical steel guide rails + twin hoist cables rising up shaft
    railCoreBoxes.push(
      {
        cx: -halfInner + 0.08,
        cy,
        cz: 0,
        sx: 0.1,
        sy: bandH,
        sz: 0.14,
        shade: vis,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: halfInner - 0.08,
        cy,
        cz: 0,
        sx: 0.1,
        sy: bandH,
        sz: 0.14,
        shade: vis,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: -0.18,
        cy,
        cz: 0.12,
        sx: 0.036,
        sy: bandH,
        sz: 0.036,
        shade: vis * 0.85,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: 0.18,
        cy,
        cz: -0.12,
        sx: 0.036,
        sy: bandH,
        sz: 0.036,
        shade: vis * 0.85,
        cullFaces: FACE_TOP | FACE_BOT,
      }
    );

    // Periodic structural tie-ring cross-bracing (shown on balanced/high)
    if (b < bands - 1) {
      const braceY = y0 + bandH;
      const braceVis = computeShaftDepthVisibility(braceY);
      railDetailBoxes.push(
        {
          cx: 0,
          cy: braceY,
          cz: -halfInner + 0.07,
          sx: halfInner * 1.9,
          sy: 0.12,
          sz: 0.1,
          shade: braceVis,
        },
        {
          cx: 0,
          cy: braceY,
          cz: halfInner - 0.07,
          sx: halfInner * 1.9,
          sy: 0.12,
          sz: 0.1,
          shade: braceVis,
        }
      );
    }
  }

  const shaftGroup = new THREE.Group();
  shaftGroup.name = isStart ? 'elevator-start-shaft' : 'elevator-exit-shaft';
  shaftGroup.position.set(cutout.centerX, 0, cutout.centerZ);

  const wallGeo = buildMergedBoxesWithCulling(wallBoxes, {
    tileUnits: CELL_SIZE,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (wallGeo) {
    const mesh = new THREE.Mesh(wallGeo, shaftConcreteMat);
    mesh.name = `${shaftGroup.name}-concrete-walls`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    shaftGroup.add(mesh);
  }

  const railGeo = buildMergedBoxesWithCulling(railCoreBoxes, {
    tileUnits: 2.0,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  if (railGeo) {
    const mesh = new THREE.Mesh(railGeo, guideRailMat);
    mesh.name = `${shaftGroup.name}-rails-cables`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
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
    detailMesh.castShadow = false;
    detailMesh.receiveShadow = false;
    shaftGroup.add(detailMesh);
  }

  // Abyssal dark crown cap sealing top of shaft
  const crownGeo = new THREE.BoxGeometry(outerSpan, 0.28, outerSpan);
  const crownMesh = new THREE.Mesh(crownGeo, crownMat);
  crownMesh.name = `${shaftGroup.name}-crown-cap`;
  crownMesh.position.y = topY + 0.14;
  crownMesh.castShadow = false;
  crownMesh.receiveShadow = false;
  shaftGroup.add(crownMesh);

  shaftGroup.userData = {
    detailMesh,
  };

  return shaftGroup;
}

/**
 * Builds static architectural start/exit elevator portals and vertical concrete
 * shafts rising cleanly through the ceiling cutouts.
 */
export function buildElevatorScenery(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    shaftCutouts = null,
    startPreferredForward = null,
    surfaceSet = null,
    isExitLocked = undefined,
  } = {}
) {
  if (!maze || !Array.isArray(maze.grid)) return null;

  const preset = resolveTextureQualityPreset(qualityPreset);
  const cutouts = Array.isArray(shaftCutouts)
    ? shaftCutouts
    : resolveElevatorShaftCutouts(maze);
  if (cutouts.length === 0) return null;

  const resolvedSurfaceSet =
    surfaceSet || getMazeSurfaceTextureSet({ qualityPreset: preset });
  const elevTex = getElevatorTextureSet(preset);

  const startSteelMat = new THREE.MeshStandardMaterial({
    color: ELEVATOR_SCENERY_PALETTE.startSteel,
    map: elevTex.panelMap,
    bumpMap: elevTex.panelBump,
    bumpScale: 0.025,
    roughness: 0.82,
    metalness: 0.42,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const exitSteelMat = new THREE.MeshStandardMaterial({
    color: ELEVATOR_SCENERY_PALETTE.exitSteel,
    map: elevTex.panelMap,
    bumpMap: elevTex.panelBump,
    bumpScale: 0.02,
    roughness: 0.64,
    metalness: 0.56,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: elevTex.hazardMap,
    roughness: 0.78,
    metalness: 0.14,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const startDeadAccentMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.startDeadLamp,
    fog: true,
  });

  const exitGlowAccentMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.exitStatusGlow,
    fog: true,
  });

  const shaftConcreteMat = new THREE.MeshStandardMaterial({
    color: ELEVATOR_SCENERY_PALETTE.shaftConcrete,
    map: resolvedSurfaceSet.wall.map,
    roughnessMap: resolvedSurfaceSet.wall.roughnessMap,
    bumpMap: resolvedSurfaceSet.wall.bumpMap,
    bumpScale: 0.04,
    roughness: 0.95,
    metalness: 0.02,
    vertexColors: true,
  });

  const guideRailMat = new THREE.MeshStandardMaterial({
    color: ELEVATOR_SCENERY_PALETTE.guideRailSteel,
    roughness: 0.62,
    metalness: 0.62,
    vertexColors: true,
  });

  const crownMat = new THREE.MeshBasicMaterial({
    color: ELEVATOR_SCENERY_PALETTE.shaftCrownVoid,
    fog: true,
  });

  const root = new THREE.Group();
  root.name = 'maze-elevator-scenery-group';

  const detailMeshes = [];
  const layouts = {};

  for (let i = 0; i < cutouts.length; i += 1) {
    const cut = cutouts[i];
    const isStart = cut.kind === 'start';
    const layout = resolveElevatorLayout(
      maze,
      { row: cut.row, col: cut.col },
      isStart ? startPreferredForward : null
    );
    layouts[cut.kind] = layout;

    const portal = buildElevatorPortalNode({
      kind: cut.kind,
      worldPos: { x: cut.centerX, z: cut.centerZ },
      layout,
      steelMat: isStart ? startSteelMat : exitSteelMat,
      hazardMat,
      accentMat: isStart ? startDeadAccentMat : exitGlowAccentMat,
    });
    root.add(portal);

    const shaft = buildVerticalShaftNode({
      kind: cut.kind,
      cutout: cut,
      shaftConcreteMat,
      guideRailMat,
      crownMat,
    });
    root.add(shaft);
    if (shaft.userData?.detailMesh) {
      detailMeshes.push(shaft.userData.detailMesh);
    }
  }

  root.userData = {
    isElevatorScenery: true,
    isExitLocked: Boolean(isExitLocked),
    cutouts,
    layouts,
    detailMeshes,
    startSteelMat,
    exitSteelMat,
    hazardMat,
    startDeadAccentMat,
    exitGlowAccentMat,
    shaftConcreteMat,
    guideRailMat,
    crownMat,
  };

  syncElevatorSceneryQuality(root, preset);
  if (typeof isExitLocked === 'boolean') {
    setElevatorExitLockedState(root, isExitLocked);
  }
  return root;
}

/**
 * Updates the exit elevator status strip and optional high-contrast gate outline
 * to reflect Resonance Keycard lock state (rose when locked, emerald when unlocked).
 */
export function setElevatorExitLockedState(
  sceneryGroup,
  isLocked,
  { highContrast = false } = {}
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

  if (Array.isArray(ud.detailMeshes)) {
    const showDetail = preset !== 'performance';
    for (let i = 0; i < ud.detailMeshes.length; i += 1) {
      ud.detailMeshes[i].visible = showDetail;
    }
  }

  const elevTex = getElevatorTextureSet(preset);
  const syncSteel = (mat) => {
    if (!mat) return;
    let changed = false;
    if (mat.map !== elevTex.panelMap) {
      mat.map = elevTex.panelMap;
      changed = true;
    }
    if (mat.bumpMap !== elevTex.panelBump) {
      mat.bumpMap = elevTex.panelBump;
      changed = true;
    }
    if (changed) mat.needsUpdate = true;
  };
  syncSteel(ud.startSteelMat);
  syncSteel(ud.exitSteelMat);

  if (ud.hazardMat && ud.hazardMat.map !== elevTex.hazardMap) {
    ud.hazardMat.map = elevTex.hazardMap;
    ud.hazardMat.needsUpdate = true;
  }

  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: preset });
  if (ud.shaftConcreteMat && surfaceSet?.wall) {
    let changed = false;
    if (ud.shaftConcreteMat.map !== surfaceSet.wall.map) {
      ud.shaftConcreteMat.map = surfaceSet.wall.map;
      changed = true;
    }
    if (ud.shaftConcreteMat.roughnessMap !== surfaceSet.wall.roughnessMap) {
      ud.shaftConcreteMat.roughnessMap = surfaceSet.wall.roughnessMap;
      changed = true;
    }
    if (ud.shaftConcreteMat.bumpMap !== surfaceSet.wall.bumpMap) {
      ud.shaftConcreteMat.bumpMap = surfaceSet.wall.bumpMap;
      changed = true;
    }
    if (changed) ud.shaftConcreteMat.needsUpdate = true;
  }
}

export function disposeElevatorScenery(sceneryGroup) {
  if (!sceneryGroup) return false;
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
          try {
            m.dispose?.();
          } catch {
            // Ignore teardown errors.
          }
        }
      }
    }
  });

  if (sceneryGroup.parent) {
    sceneryGroup.parent.remove(sceneryGroup);
  }
  sceneryGroup.clear();
  return true;
}
