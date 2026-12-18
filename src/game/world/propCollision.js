import { CELL_TYPES } from '../generation/mazeConfig';
import {
  CELL_SIZE,
  PLAYER_RADIUS,
  getMazeWorldBounds,
  gridToWorld,
} from './worldCoords';
import { buildPropCollisionIndex } from './gridCollision';

/**
 * Unified environmental prop & dynamic furniture collision manager for
 * THE ABYSS Android.
 *
 * Extends the native `gridCollision.js` spatial index (`buildPropCollisionIndex`)
 * without creating a parallel collision solver:
 * - Converts placed environmental props (#1–10) into exact rotated OBB or circle
 *   collider descriptors compatible with `gridCollision.js` (`ux, uz, vx, vz,
 *   localHalfW, localHalfD, minX, maxX, minZ, maxZ`).
 * - Strictly excludes non-blocking props (`electrical_panel`, `debris_pile`).
 * - Merges elevator scenery colliders and environmental prop colliders into a
 *   single grid-bucketed `propCollisionIndex`.
 * - Supports zero-allocation runtime toggling (`setStaticPropCollidersEnabledByOwner`)
 *   and dynamic OBB lifecycle (`registerDynamicCollider`, `updateDynamicCollider`,
 *   `unregisterDynamicCollider`) for tipping/settling furniture.
 * - Provides 2D SAT OBB overlap checks and corridor clearance validation
 *   (`>= 1.90m` navigable passage width).
 */

export const COLLIDER_KIND_OBB = 'obb';
export const COLLIDER_KIND_CIRCLE = 'circle';
export const MIN_HAZARD_NAVIGABLE_CLEARANCE = 1.6;

export const NON_BLOCKING_PROP_TYPES = Object.freeze(
  new Set(['electrical_panel', 'debris_pile'])
);

export const VISION_OCCLUSION_MIN_HEIGHT = 1.25;

export const TALL_VISION_BLOCKING_PROP_TYPES = Object.freeze(
  new Set([
    'filing_cabinet',
    'storage_locker',
    'storage_shelf',
    'wooden_crate',
    'hiding_metal_cupboard',
    'hiding_machinery_hiding',
    'hiding_heavy_industrial_curtains',
    'hiding_storage_shelves',
  ])
);

export const OPEN_OR_LOW_VISION_PROP_TYPES = Object.freeze(
  new Set([
    'desk_broken',
    'chair_broken',
    'chair_overturned',
    'filing_cabinet_overturned',
    'industrial_barrel',
    'toolbox',
    'electrical_panel',
    'debris_pile',
    'hiding_pipe_crawlspace',
    'hiding_elevated_platform',
    'hiding_wall_alcove',
    'hiding_floor_hatch',
  ])
);

// Keep legacy alias exported for callers expecting VISION_BLOCKING_PROP_TYPES.
export const VISION_BLOCKING_PROP_TYPES = TALL_VISION_BLOCKING_PROP_TYPES;

const DEFAULT_PROP_HEIGHTS = Object.freeze({
  desk_broken: 0.76,
  chair_broken: 0.85,
  chair_overturned: 0.56,
  filing_cabinet: 1.38,
  filing_cabinet_overturned: 0.54,
  storage_locker: 1.92,
  storage_shelf: 2.0,
  industrial_barrel: 0.92,
  wooden_crate: 1.26,
  toolbox: 0.28,
  hiding_metal_cupboard: 2.05,
  hiding_machinery_hiding: 1.85,
  hiding_storage_shelves: 1.9,
  hiding_pipe_crawlspace: 0.95,
  hiding_elevated_platform: 1.88,
  hiding_heavy_industrial_curtains: 2.24,
});

export function resolveColliderHeight(propType, rawHeight = null, scale = 1) {
  if (Number.isFinite(rawHeight) && rawHeight > 0) {
    return rawHeight;
  }
  const base = propType ? DEFAULT_PROP_HEIGHTS[propType] : undefined;
  if (Number.isFinite(base) && base > 0) {
    return base * (Number.isFinite(scale) && scale > 0 ? scale : 1);
  }
  return null;
}

export function resolveColliderBlocksVision(
  propType,
  rawHeight,
  rawBlocksVision,
  scale = 1
) {
  if (typeof rawBlocksVision === 'boolean') {
    return rawBlocksVision;
  }
  if (Number.isFinite(rawHeight) && rawHeight > 0) {
    return rawHeight >= VISION_OCCLUSION_MIN_HEIGHT;
  }
  if (propType && TALL_VISION_BLOCKING_PROP_TYPES.has(propType)) {
    return true;
  }
  if (propType && OPEN_OR_LOW_VISION_PROP_TYPES.has(propType)) {
    return false;
  }
  const inferredHeight = resolveColliderHeight(propType, null, scale);
  return inferredHeight !== null && inferredHeight >= VISION_OCCLUSION_MIN_HEIGHT;
}

export function doesColliderBlockVision(
  col,
  minVisionHeight = VISION_OCCLUSION_MIN_HEIGHT
) {
  if (!col || col.enabled === false || col.traversable) return false;
  if (typeof col.blocksVision === 'boolean') {
    if (!col.blocksVision) return false;
    if (Number.isFinite(col.height) && col.height < minVisionHeight) {
      return false;
    }
    return true;
  }
  if (Number.isFinite(col.height)) {
    return col.height >= minVisionHeight;
  }
  return Boolean(
    col.propType && TALL_VISION_BLOCKING_PROP_TYPES.has(col.propType)
  );
}

const DEFAULT_FALLBACK_HALF_EXTENTS = Object.freeze({
  desk_broken: Object.freeze({ halfW: 0.68, halfD: 0.36 }),
  chair_broken: Object.freeze({ halfW: 0.24, halfD: 0.25 }),
  chair_overturned: Object.freeze({ halfW: 0.36, halfD: 0.25 }),
  filing_cabinet: Object.freeze({ halfW: 0.26, halfD: 0.32 }),
  filing_cabinet_overturned: Object.freeze({ halfW: 0.64, halfD: 0.28 }),
  storage_locker: Object.freeze({ halfW: 0.44, halfD: 0.26 }),
  storage_shelf: Object.freeze({ halfW: 0.62, halfD: 0.26 }),
  industrial_barrel: Object.freeze({ halfW: 0.31, halfD: 0.31 }),
  wooden_crate: Object.freeze({ halfW: 0.36, halfD: 0.34 }),
  toolbox: Object.freeze({ halfW: 0.26, halfD: 0.14 }),
});

const PILASTER_HALF = 0.27;
const PILASTER_CORNER_OFF = CELL_SIZE * 0.5 - 0.25 + 0.04 * 1.5; // 1.81m matching buildMazeCeiling.js
const DEFAULT_MIN_CORRIDOR_CLEARANCE = 1.9;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Recomputes world basis vectors and world AABB bounds on an OBB or circle
 * descriptor in-place so `gridCollision.js` resolves exact rotated OBBs with
 * zero per-frame allocations.
 */
export function syncColliderWorldBounds(desc) {
  if (!desc) return desc;
  const cx = Number.isFinite(desc.cx) ? desc.cx : 0;
  const cz = Number.isFinite(desc.cz) ? desc.cz : 0;
  desc.cx = cx;
  desc.cz = cz;

  if (desc.shape === COLLIDER_KIND_CIRCLE || desc.kind === COLLIDER_KIND_CIRCLE) {
    const r = Math.max(0.05, Number(desc.radius) || 0.25);
    desc.shape = COLLIDER_KIND_CIRCLE;
    desc.kind = COLLIDER_KIND_CIRCLE;
    desc.radius = r;
    desc.halfW = r;
    desc.halfD = r;
    desc.minX = cx - r;
    desc.maxX = cx + r;
    desc.minZ = cz - r;
    desc.maxZ = cz + r;
    return desc;
  }

  const yaw = Number.isFinite(desc.yaw) ? desc.yaw : 0;
  const localHalfW = Math.max(
    0.04,
    Number.isFinite(desc.localHalfW)
      ? desc.localHalfW
      : Number.isFinite(desc.halfW)
        ? desc.halfW
        : 0.25
  );
  const localHalfD = Math.max(
    0.04,
    Number.isFinite(desc.localHalfD)
      ? desc.localHalfD
      : Number.isFinite(desc.halfD)
        ? desc.halfD
        : 0.25
  );

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const ux = cosY;
  const uz = -sinY;
  const vx = sinY;
  const vz = cosY;

  const worldHalfW = Math.abs(ux) * localHalfW + Math.abs(vx) * localHalfD;
  const worldHalfD = Math.abs(uz) * localHalfW + Math.abs(vz) * localHalfD;

  desc.shape = COLLIDER_KIND_OBB;
  desc.kind = COLLIDER_KIND_OBB;
  desc.yaw = yaw;
  desc.ux = ux;
  desc.uz = uz;
  desc.vx = vx;
  desc.vz = vz;
  desc.localHalfW = localHalfW;
  desc.localHalfD = localHalfD;
  desc.halfW = worldHalfW;
  desc.halfD = worldHalfD;
  desc.minX = cx - worldHalfW;
  desc.maxX = cx + worldHalfW;
  desc.minZ = cz - worldHalfD;
  desc.maxZ = cz + worldHalfD;
  return desc;
}

/**
 * Generates normalized static collider descriptors for all blocking
 * environmental props (`maze.environmentalProps`, props #1–10).
 * Non-blocking props (`electrical_panel`, `debris_pile`) emit zero colliders.
 */
export function buildEnvironmentalPropColliderDescriptors(maze) {
  const props = Array.isArray(maze?.environmentalProps)
    ? maze.environmentalProps
    : [];
  if (props.length === 0 || !maze?.grid) return [];

  const descriptors = [];

  for (let i = 0; i < props.length; i += 1) {
    const prop = props[i];
    if (!prop || !prop.type) continue;
    if (NON_BLOCKING_PROP_TYPES.has(prop.type) || prop.blocking === false) {
      continue;
    }

    const cellWorld = gridToWorld(prop.row, prop.col, maze);
    if (!cellWorld) continue;

    const ownerId = prop.id || `prop-${prop.type}-${prop.row}-${prop.col}-${i}`;
    const px = cellWorld.x + (Number(prop.offsetX) || 0);
    const pz = cellWorld.z + (Number(prop.offsetZ) || 0);
    const propYaw = Number(prop.rotationYaw) || 0;
    const scale = Number(prop.scale) > 0 ? Number(prop.scale) : 1;
    const cosY = Math.cos(propYaw);
    const sinY = Math.sin(propYaw);
    const defaultHeight = resolveColliderHeight(prop.type, prop.height, scale);

    const shapes =
      Array.isArray(prop.shapes) && prop.shapes.length > 0
        ? prop.shapes
        : [
            {
              x: 0,
              z: 0,
              halfW: DEFAULT_FALLBACK_HALF_EXTENTS[prop.type]?.halfW ?? 0.3,
              halfD: DEFAULT_FALLBACK_HALF_EXTENTS[prop.type]?.halfD ?? 0.25,
              yaw: 0,
            },
          ];

    for (let s = 0; s < shapes.length; s += 1) {
      const sh = shapes[s];
      if (!sh) continue;
      const lx = Number(sh.x) || 0;
      const lz = Number(sh.z) || 0;
      const cx = px + (lx * cosY + lz * sinY) * scale;
      const cz = pz + (-lx * sinY + lz * cosY) * scale;
      const shapeHeight = resolveColliderHeight(
        prop.type,
        Number.isFinite(sh.height) ? sh.height * scale : defaultHeight,
        1
      );
      const shapeBlocksVision = resolveColliderBlocksVision(
        prop.type,
        shapeHeight,
        sh.blocksVision ?? prop.blocksVision,
        scale
      );

      if (sh.shape === COLLIDER_KIND_CIRCLE && Number.isFinite(sh.radius)) {
        const desc = syncColliderWorldBounds({
          id: `${ownerId}:s${s}`,
          ownerId,
          propId: ownerId,
          propType: prop.type,
          category: 'furniture',
          shape: COLLIDER_KIND_CIRCLE,
          kind: COLLIDER_KIND_CIRCLE,
          row: prop.row,
          col: prop.col,
          cx,
          cz,
          radius: Math.max(0.06, sh.radius * scale),
          height: shapeHeight,
          enabled: true,
          blocksVision: shapeBlocksVision,
          isDynamic: false,
          _visitStamp: 0,
          _bucketCells: null,
        });
        descriptors.push(desc);
      } else {
        const localHalfW = Math.max(0.05, (Number(sh.halfW) || 0.24) * scale);
        const localHalfD = Math.max(0.05, (Number(sh.halfD) || 0.24) * scale);
        const yaw = propYaw + (Number(sh.yaw) || 0);
        const desc = syncColliderWorldBounds({
          id: `${ownerId}:s${s}`,
          ownerId,
          propId: ownerId,
          propType: prop.type,
          category: 'furniture',
          shape: COLLIDER_KIND_OBB,
          kind: COLLIDER_KIND_OBB,
          row: prop.row,
          col: prop.col,
          cx,
          cz,
          yaw,
          localHalfW,
          localHalfD,
          height: shapeHeight,
          enabled: true,
          blocksVision: shapeBlocksVision,
          isDynamic: false,
          _visitStamp: 0,
          _bucketCells: null,
        });
        descriptors.push(desc);
      }
    }
  }

  return descriptors;
}

function attachIndexMetadata(index) {
  if (!index) return null;
  const byOwner = new Map();
  const dynamicById = new Map();
  const list = Array.isArray(index.descriptors) ? index.descriptors : [];

  for (let i = 0; i < list.length; i += 1) {
    const desc = list[i];
    if (!desc) continue;
    const ownerKey = desc.ownerId || desc.propId || null;
    if (ownerKey) {
      let arr = byOwner.get(ownerKey);
      if (!arr) {
        arr = [];
        byOwner.set(ownerKey, arr);
      }
      arr.push(desc);
    }
  }

  index.byOwner = byOwner;
  index.dynamicById = dynamicById;
  return index;
}

/**
 * Merges elevator scenery colliders and environmental prop colliders into a
 * single unified spatial collision index consumed directly by `gridCollision.js`.
 */
export function mergeAndBuildPropCollisionIndex(
  maze,
  extraDescriptors = [],
  options = {}
) {
  const envDescriptors = buildEnvironmentalPropColliderDescriptors(maze);
  const extra = Array.isArray(extraDescriptors) ? extraDescriptors : [];
  const allowEmpty = Boolean(
    options?.allowEmpty ||
      (Array.isArray(maze?.hidingSpots) && maze.hidingSpots.length > 0)
  );
  if (envDescriptors.length === 0 && extra.length === 0 && !allowEmpty) {
    return null;
  }
  const combined =
    extra.length > 0 ? [...extra, ...envDescriptors] : envDescriptors;
  const index = buildPropCollisionIndex(combined, maze);
  return attachIndexMetadata(index);
}

function insertDescriptorIntoBuckets(index, desc) {
  if (!index || !desc) return;
  if (!index.buckets || index.rows <= 0 || index.cols <= 0) {
    if (index.overflow.indexOf(desc) === -1) {
      index.overflow.push(desc);
    }
    desc._bucketCells = null;
    return;
  }

  const pad = desc.isDoor ? 0.75 : 0.15;
  const c0 = clamp(
    Math.floor((desc.minX - pad - index.originX) / CELL_SIZE),
    0,
    index.cols - 1
  );
  const c1 = clamp(
    Math.floor((desc.maxX + pad - index.originX) / CELL_SIZE),
    0,
    index.cols - 1
  );
  const r0 = clamp(
    Math.floor((desc.minZ - pad - index.originZ) / CELL_SIZE),
    0,
    index.rows - 1
  );
  const r1 = clamp(
    Math.floor((desc.maxZ + pad - index.originZ) / CELL_SIZE),
    0,
    index.rows - 1
  );

  const cells = [];
  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      const idx = r * index.cols + c;
      let bucket = index.buckets[idx];
      if (!bucket) {
        bucket = [];
        index.buckets[idx] = bucket;
      }
      bucket.push(desc);
      cells.push(idx);
    }
  }
  desc._bucketCells = cells;
  desc._bC0 = c0;
  desc._bC1 = c1;
  desc._bR0 = r0;
  desc._bR1 = r1;
}

function removeDescriptorFromBuckets(index, desc) {
  if (!index || !desc) return;
  const cells = desc._bucketCells;
  if (Array.isArray(cells) && index.buckets) {
    for (let i = 0; i < cells.length; i += 1) {
      const bucket = index.buckets[cells[i]];
      if (!bucket) continue;
      const pos = bucket.indexOf(desc);
      if (pos !== -1) {
        bucket.splice(pos, 1);
      }
    }
    desc._bucketCells = null;
  } else if (Array.isArray(index.overflow)) {
    const pos = index.overflow.indexOf(desc);
    if (pos !== -1) {
      index.overflow.splice(pos, 1);
    }
  }
}

/**
 * Enables or disables all static colliders belonging to `ownerId` (e.g. when a
 * broken chair tips over and swaps its static OBB for a dynamic swept OBB).
 */
export function setStaticPropCollidersEnabledByOwner(index, ownerId, enabled) {
  if (!index || !ownerId) return 0;
  let updated = 0;
  const owned = index.byOwner?.get(ownerId);
  if (owned) {
    for (let i = 0; i < owned.length; i += 1) {
      const d = owned[i];
      if (!d || d.isDynamic) continue;
      d.enabled = Boolean(enabled);
      updated += 1;
    }
    return updated;
  }

  const list = index.descriptors || [];
  for (let i = 0; i < list.length; i += 1) {
    const d = list[i];
    if (!d || d.isDynamic) continue;
    if (d.ownerId === ownerId || d.propId === ownerId) {
      d.enabled = Boolean(enabled);
      updated += 1;
    }
  }
  return updated;
}

export function getDynamicCollider(index, id) {
  if (!index || !id || !index.dynamicById) return null;
  return index.dynamicById.get(id) || null;
}

/**
 * Registers a dynamic OBB or circle collider into the unified spatial index.
 */
export function registerDynamicCollider(index, spec) {
  if (!index || !spec || !spec.id) return null;
  if (!index.dynamicById) {
    index.dynamicById = new Map();
  }

  const existing = index.dynamicById.get(spec.id);
  if (existing) {
    return updateDynamicCollider(index, spec.id, spec);
  }

  const isCircle =
    spec.shape === COLLIDER_KIND_CIRCLE || spec.kind === COLLIDER_KIND_CIRCLE;
  const height = resolveColliderHeight(spec.propType, spec.height, 1);
  const blocksVision = resolveColliderBlocksVision(
    spec.propType,
    height,
    spec.blocksVision,
    1
  );
  const desc = syncColliderWorldBounds({
    id: spec.id,
    ownerId: spec.ownerId || spec.propId || spec.id,
    propId: spec.propId || spec.ownerId || spec.id,
    spotId: spec.spotId || null,
    spotType: spec.spotType || null,
    propType: spec.propType || 'furniture_dynamic',
    category: spec.category || 'furniture',
    shape: isCircle ? COLLIDER_KIND_CIRCLE : COLLIDER_KIND_OBB,
    kind: isCircle ? COLLIDER_KIND_CIRCLE : COLLIDER_KIND_OBB,
    row: Number.isInteger(spec.row) ? spec.row : 0,
    col: Number.isInteger(spec.col) ? spec.col : 0,
    cx: Number(spec.cx) || 0,
    cz: Number(spec.cz) || 0,
    yaw: Number(spec.yaw) || 0,
    localHalfW: Number.isFinite(spec.localHalfW)
      ? spec.localHalfW
      : Number(spec.halfW) || 0.25,
    localHalfD: Number.isFinite(spec.localHalfD)
      ? spec.localHalfD
      : Number(spec.halfD) || 0.25,
    radius: Number.isFinite(spec.radius) ? spec.radius : undefined,
    height,
    enabled: spec.enabled !== false,
    enemyOnly: Boolean(spec.enemyOnly),
    blocksVision,
    allowCorridorBlock: Boolean(spec.allowCorridorBlock),
    traversable: Boolean(spec.traversable),
    stepHeight: Number.isFinite(spec.stepHeight) ? spec.stepHeight : 0,
    isDynamic: true,
    _visitStamp: 0,
    _bucketCells: null,
  });

  index.dynamicById.set(desc.id, desc);
  if (Array.isArray(index.descriptors)) {
    index.descriptors.push(desc);
  }
  insertDescriptorIntoBuckets(index, desc);
  return desc;
}

/**
 * Updates an active dynamic collider's world transform and half-extents in
 * place. Only touches spatial buckets when the covered cell range changes.
 */
export function updateDynamicCollider(index, id, patch) {
  if (!index || !id || !patch || !index.dynamicById) return null;
  const desc = index.dynamicById.get(id);
  if (!desc) return null;

  if (Number.isFinite(patch.cx)) desc.cx = patch.cx;
  if (Number.isFinite(patch.cz)) desc.cz = patch.cz;
  if (Number.isFinite(patch.yaw)) desc.yaw = patch.yaw;
  if (Number.isFinite(patch.localHalfW)) {
    desc.localHalfW = patch.localHalfW;
  } else if (Number.isFinite(patch.halfW)) {
    desc.localHalfW = patch.halfW;
  }
  if (Number.isFinite(patch.localHalfD)) {
    desc.localHalfD = patch.localHalfD;
  } else if (Number.isFinite(patch.halfD)) {
    desc.localHalfD = patch.halfD;
  }
  if (Number.isFinite(patch.radius)) desc.radius = patch.radius;
  if (Number.isFinite(patch.height)) {
    desc.height = patch.height > 0 ? patch.height : null;
  }
  if (Number.isInteger(patch.row)) desc.row = patch.row;
  if (Number.isInteger(patch.col)) desc.col = patch.col;
  if (patch.kind === COLLIDER_KIND_CIRCLE || patch.kind === COLLIDER_KIND_OBB) {
    desc.kind = patch.kind;
    desc.shape = patch.kind;
  }
  if (typeof patch.propType === 'string') desc.propType = patch.propType;
  if (typeof patch.category === 'string') desc.category = patch.category;
  if (typeof patch.enabled === 'boolean') desc.enabled = patch.enabled;
  if (typeof patch.enemyOnly === 'boolean') desc.enemyOnly = patch.enemyOnly;
  if (typeof patch.blocksVision === 'boolean') desc.blocksVision = patch.blocksVision;
  if (typeof patch.allowCorridorBlock === 'boolean') {
    desc.allowCorridorBlock = patch.allowCorridorBlock;
  }
  if (typeof patch.traversable === 'boolean') desc.traversable = patch.traversable;
  if (Number.isFinite(patch.stepHeight)) desc.stepHeight = patch.stepHeight;

  syncColliderWorldBounds(desc);

  if (index.buckets && index.rows > 0 && index.cols > 0) {
    const pad = 0.15;
    const c0 = clamp(
      Math.floor((desc.minX - pad - index.originX) / CELL_SIZE),
      0,
      index.cols - 1
    );
    const c1 = clamp(
      Math.floor((desc.maxX + pad - index.originX) / CELL_SIZE),
      0,
      index.cols - 1
    );
    const r0 = clamp(
      Math.floor((desc.minZ - pad - index.originZ) / CELL_SIZE),
      0,
      index.rows - 1
    );
    const r1 = clamp(
      Math.floor((desc.maxZ + pad - index.originZ) / CELL_SIZE),
      0,
      index.rows - 1
    );
    if (
      c0 !== desc._bC0 ||
      c1 !== desc._bC1 ||
      r0 !== desc._bR0 ||
      r1 !== desc._bR1
    ) {
      removeDescriptorFromBuckets(index, desc);
      insertDescriptorIntoBuckets(index, desc);
    }
  }

  return desc;
}

/**
 * Unregisters and disables a dynamic collider from the spatial index.
 */
export function unregisterDynamicCollider(index, id) {
  if (!index || !id || !index.dynamicById) return false;
  const desc = index.dynamicById.get(id);
  if (!desc) return false;
  desc.enabled = false;
  removeDescriptorFromBuckets(index, desc);
  index.dynamicById.delete(id);
  if (Array.isArray(index.descriptors)) {
    const pos = index.descriptors.indexOf(desc);
    if (pos !== -1) {
      index.descriptors.splice(pos, 1);
    }
  }
  return true;
}

/**
 * Unregisters all dynamic colliders belonging to `ownerId`.
 */
export function unregisterDynamicCollidersByOwner(index, ownerId) {
  if (!index || !ownerId || !index.dynamicById) return 0;
  const ids = [];
  for (const [id, desc] of index.dynamicById.entries()) {
    if (desc && (desc.ownerId === ownerId || desc.propId === ownerId)) {
      ids.push(id);
    }
  }
  let removed = 0;
  for (let i = 0; i < ids.length; i += 1) {
    if (unregisterDynamicCollider(index, ids[i])) {
      removed += 1;
    }
  }
  return removed;
}

/**
 * Exact 2D OBB vs circle overlap test on the XZ plane.
 */
export function obbOverlapsCircleXZ(
  cx,
  cz,
  ux,
  uz,
  vx,
  vz,
  halfW,
  halfD,
  px,
  pz,
  radius
) {
  const dx = px - cx;
  const dz = pz - cz;
  const lx = dx * ux + dz * uz;
  const lz = dx * vx + dz * vz;
  const clx = clamp(lx, -halfW, halfW);
  const clz = clamp(lz, -halfD, halfD);
  const rx = lx - clx;
  const rz = lz - clz;
  return rx * rx + rz * rz < radius * radius;
}

/**
 * Exact 2D Separating Axis Theorem (SAT) overlap test between two XZ OBBs.
 */
export function obbsOverlapXZ(
  ax,
  az,
  aux,
  auz,
  avx,
  avz,
  ahw,
  ahd,
  bx,
  bz,
  bux,
  buz,
  bvx,
  bvz,
  bhw,
  bhd,
  margin = 0
) {
  const m = Number.isFinite(margin) ? margin : 0;
  const eaW = ahw + m;
  const eaD = ahd + m;
  const ebW = bhw;
  const ebD = bhd;
  const tx = bx - ax;
  const tz = bz - az;

  // Test 4 separating axes: A.u, A.v, B.u, B.v
  let projT = Math.abs(tx * aux + tz * auz);
  let projR =
    eaW +
    ebW * Math.abs(aux * bux + auz * buz) +
    ebD * Math.abs(aux * bvx + auz * bvz);
  if (projT >= projR) return false;

  projT = Math.abs(tx * avx + tz * avz);
  projR =
    eaD +
    ebW * Math.abs(avx * bux + avz * buz) +
    ebD * Math.abs(avx * bvx + avz * bvz);
  if (projT >= projR) return false;

  projT = Math.abs(tx * bux + tz * buz);
  projR =
    ebW +
    eaW * Math.abs(bux * aux + buz * auz) +
    eaD * Math.abs(bux * avx + buz * avz);
  if (projT >= projR) return false;

  projT = Math.abs(tx * bvx + tz * bvz);
  projR =
    ebD +
    eaW * Math.abs(bvx * aux + bvz * auz) +
    eaD * Math.abs(bvx * avx + bvz * avz);
  if (projT >= projR) return false;

  return true;
}

/**
 * Checks whether a candidate OBB overlaps any enabled prop collider in `index`
 * (excluding colliders owned by `options.ignoreOwnerId`).
 */
export function overlapsAnyOtherPropColliderOBB(
  cx,
  cz,
  ux,
  uz,
  vx,
  vz,
  halfW,
  halfD,
  index,
  options = {}
) {
  if (!index) return false;
  const ignoreOwnerId = options.ignoreOwnerId || null;
  const margin = Number.isFinite(options.margin) ? options.margin : 0;
  const worldHalfW = Math.abs(ux) * halfW + Math.abs(vx) * halfD + margin;
  const worldHalfD = Math.abs(uz) * halfW + Math.abs(vz) * halfD + margin;
  const minX = cx - worldHalfW;
  const maxX = cx + worldHalfW;
  const minZ = cz - worldHalfD;
  const maxZ = cz + worldHalfD;

  const testCollider = (other) => {
    if (!other || other.enabled === false) return false;
    if (ignoreOwnerId && (other.ownerId === ignoreOwnerId || other.propId === ignoreOwnerId)) {
      return false;
    }
    if (
      other.maxX < minX ||
      other.minX > maxX ||
      other.maxZ < minZ ||
      other.minZ > maxZ
    ) {
      return false;
    }
    if (other.shape === COLLIDER_KIND_CIRCLE && Number.isFinite(other.radius)) {
      return obbOverlapsCircleXZ(
        cx,
        cz,
        ux,
        uz,
        vx,
        vz,
        halfW,
        halfD,
        other.cx,
        other.cz,
        other.radius + margin
      );
    }
    const oux = Number.isFinite(other.ux) ? other.ux : 1;
    const ouz = Number.isFinite(other.uz) ? other.uz : 0;
    const ovx = Number.isFinite(other.vx) ? other.vx : 0;
    const ovz = Number.isFinite(other.vz) ? other.vz : 1;
    const ohw = Number.isFinite(other.localHalfW) ? other.localHalfW : other.halfW || 0.25;
    const ohd = Number.isFinite(other.localHalfD) ? other.localHalfD : other.halfD || 0.25;
    return obbsOverlapXZ(
      cx,
      cz,
      ux,
      uz,
      vx,
      vz,
      halfW,
      halfD,
      other.cx,
      other.cz,
      oux,
      ouz,
      ovx,
      ovz,
      ohw,
      ohd,
      margin
    );
  };

  if (index.buckets && index.rows > 0 && index.cols > 0) {
    const c0 = clamp(Math.floor((minX - index.originX) / CELL_SIZE), 0, index.cols - 1);
    const c1 = clamp(Math.floor((maxX - index.originX) / CELL_SIZE), 0, index.cols - 1);
    const r0 = clamp(Math.floor((minZ - index.originZ) / CELL_SIZE), 0, index.rows - 1);
    const r1 = clamp(Math.floor((maxZ - index.originZ) / CELL_SIZE), 0, index.rows - 1);
    const stamp = (index.visitSeq = (index.visitSeq || 0) + 1);

    for (let r = r0; r <= r1; r += 1) {
      const rowOff = r * index.cols;
      for (let c = c0; c <= c1; c += 1) {
        const bucket = index.buckets[rowOff + c];
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const other = bucket[i];
          if (!other || other._visitStamp === stamp) continue;
          other._visitStamp = stamp;
          if (testCollider(other)) return true;
        }
      }
    }
  }

  const overflow = index.overflow || [];
  for (let i = 0; i < overflow.length; i += 1) {
    if (testCollider(overflow[i])) return true;
  }

  return false;
}

/**
 * Checks whether an OBB overlaps any nearby structural concrete pilaster plinth
 * generated by `buildMazeCeiling.js`.
 */
export function overlapsNearbyPilasterOBB(
  maze,
  cx,
  cz,
  ux,
  uz,
  vx,
  vz,
  halfW,
  halfD,
  margin = 0.02
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) return false;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const bounds = getMazeWorldBounds(maze);
  if (!bounds) return false;

  const estCol = Math.floor((cx - bounds.originX) / CELL_SIZE);
  const estRow = Math.floor((cz - bounds.originZ) / CELL_SIZE);
  const rMin = Math.max(0, (estRow - 2) & ~1);
  const rMax = Math.min(rows - 1, estRow + 2);
  const cMin = Math.max(0, (estCol - 2) & ~1);
  const cMax = Math.min(cols - 1, estCol + 2);

  for (let r = rMin; r <= rMax; r += 2) {
    for (let c = cMin; c <= cMax; c += 2) {
      if (grid[r][c] !== CELL_TYPES.WALL) continue;
      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;
      for (let sx = -1; sx <= 1; sx += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          const px = wp.x + sx * PILASTER_CORNER_OFF;
          const pz = wp.z + sz * PILASTER_CORNER_OFF;
          if (
            obbsOverlapXZ(
              cx,
              cz,
              ux,
              uz,
              vx,
              vz,
              halfW,
              halfD,
              px,
              pz,
              1,
              0,
              0,
              1,
              PILASTER_HALF,
              PILASTER_HALF,
              margin
            )
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Validates that a candidate dynamic or static OBB collider does not clip into
 * walls, pilasters, or other props and preserves at least `minClearance` (1.90m)
 * of navigable corridor width across the cell.
 */
export function validatePropColliderPlacement(maze, spec, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !spec) {
    return { valid: false, reason: 'invalid_input' };
  }
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const bounds = getMazeWorldBounds(maze);
  if (!bounds) {
    return { valid: false, reason: 'invalid_bounds' };
  }

  const cx = Number(spec.cx) || 0;
  const cz = Number(spec.cz) || 0;
  const yaw = Number(spec.yaw) || 0;
  const halfW = Math.max(
    0.04,
    Number.isFinite(spec.localHalfW) ? spec.localHalfW : Number(spec.halfW) || 0.25
  );
  const halfD = Math.max(
    0.04,
    Number.isFinite(spec.localHalfD) ? spec.localHalfD : Number(spec.halfD) || 0.25
  );
  const ux = Math.cos(yaw);
  const uz = -Math.sin(yaw);
  const vx = Math.sin(yaw);
  const vz = Math.cos(yaw);
  const worldHalfW = Math.abs(ux) * halfW + Math.abs(vx) * halfD;
  const worldHalfD = Math.abs(uz) * halfW + Math.abs(vz) * halfD;
  const minX = cx - worldHalfW;
  const maxX = cx + worldHalfW;
  const minZ = cz - worldHalfD;
  const maxZ = cz + worldHalfD;

  const wallMargin = Number.isFinite(options.wallMargin) ? options.wallMargin : 0.02;
  const c0 = Math.floor((minX - wallMargin - bounds.originX) / CELL_SIZE);
  const c1 = Math.floor((maxX + wallMargin - bounds.originX) / CELL_SIZE);
  const r0 = Math.floor((minZ - wallMargin - bounds.originZ) / CELL_SIZE);
  const r1 = Math.floor((maxZ + wallMargin - bounds.originZ) / CELL_SIZE);

  if (r0 < 0 || r1 >= rows || c0 < 0 || c1 >= cols) {
    return { valid: false, reason: 'out_of_bounds' };
  }

  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.WALL) continue;
      const cellMinX = bounds.originX + c * CELL_SIZE;
      const cellMaxX = cellMinX + CELL_SIZE;
      const cellMinZ = bounds.originZ + r * CELL_SIZE;
      const cellMaxZ = cellMinZ + CELL_SIZE;
      const wCx = (cellMinX + cellMaxX) * 0.5;
      const wCz = (cellMinZ + cellMaxZ) * 0.5;
      if (
        obbsOverlapXZ(
          cx,
          cz,
          ux,
          uz,
          vx,
          vz,
          halfW,
          halfD,
          wCx,
          wCz,
          1,
          0,
          0,
          1,
          CELL_SIZE * 0.5,
          CELL_SIZE * 0.5,
          wallMargin
        )
      ) {
        return { valid: false, reason: 'wall_overlap' };
      }
    }
  }

  if (overlapsNearbyPilasterOBB(maze, cx, cz, ux, uz, vx, vz, halfW, halfD, 0.015)) {
    return { valid: false, reason: 'pilaster_overlap' };
  }

  const index = options.index || null;
  if (
    index &&
    overlapsAnyOtherPropColliderOBB(cx, cz, ux, uz, vx, vz, halfW, halfD, index, {
      ignoreOwnerId: options.ignoreOwnerId || spec.ownerId || spec.propId || null,
      margin: 0.03,
    })
  ) {
    return { valid: false, reason: 'prop_overlap' };
  }

  // Enforce >= minClearance (1.90m) corridor passage width in the host cell
  const minClearance = Number.isFinite(options.minClearance)
    ? options.minClearance
    : Math.max(DEFAULT_MIN_CORRIDOR_CLEARANCE, PLAYER_RADIUS * 2 + 0.4);
  const hostCol = clamp(Math.floor((cx - bounds.originX) / CELL_SIZE), 0, cols - 1);
  const hostRow = clamp(Math.floor((cz - bounds.originZ) / CELL_SIZE), 0, rows - 1);
  const cellLeft = bounds.originX + hostCol * CELL_SIZE;
  const cellRight = cellLeft + CELL_SIZE;
  const cellTop = bounds.originZ + hostRow * CELL_SIZE;
  const cellBottom = cellTop + CELL_SIZE;

  const northWall = hostRow > 0 && grid[hostRow - 1][hostCol] === CELL_TYPES.WALL;
  const southWall = hostRow < rows - 1 && grid[hostRow + 1][hostCol] === CELL_TYPES.WALL;
  const westWall = hostCol > 0 && grid[hostRow][hostCol - 1] === CELL_TYPES.WALL;
  const eastWall = hostCol < cols - 1 && grid[hostRow][hostCol + 1] === CELL_TYPES.WALL;

  // East-West corridor (walls N and S): check vertical passage gap
  if (northWall && southWall) {
    const gapNorth = minZ - cellTop;
    const gapSouth = cellBottom - maxZ;
    if (Math.max(gapNorth, gapSouth) < minClearance) {
      return { valid: false, reason: 'corridor_clearance_ns' };
    }
  }
  // North-South corridor (walls W and E): check horizontal passage gap
  if (westWall && eastWall) {
    const gapWest = minX - cellLeft;
    const gapEast = cellRight - maxX;
    if (Math.max(gapWest, gapEast) < minClearance) {
      return { valid: false, reason: 'corridor_clearance_ew' };
    }
  }

  return { valid: true, reason: null };
}

function isWalkableCell(grid, row, col) {
  return (
    row >= 0 &&
    col >= 0 &&
    row < grid.length &&
    Array.isArray(grid[row]) &&
    col < grid[row].length &&
    grid[row][col] === CELL_TYPES.PATH
  );
}

function computeHazardColliderAabb(spec) {
  if (!spec || typeof spec !== 'object') return null;
  const cx = Number(spec.cx);
  const cz = Number(spec.cz);
  if (!Number.isFinite(cx) || !Number.isFinite(cz)) return null;
  const isCircle =
    spec.kind === COLLIDER_KIND_CIRCLE || spec.shape === COLLIDER_KIND_CIRCLE;
  if (isCircle) {
    const r = Math.max(0.02, Number(spec.radius) || 0.25);
    return {
      cx,
      cz,
      minX: cx - r,
      maxX: cx + r,
      minZ: cz - r,
      maxZ: cz + r,
    };
  }
  const halfW = Math.max(
    0.02,
    Number.isFinite(spec.localHalfW) ? spec.localHalfW : Number(spec.halfW) || 0.25
  );
  const halfD = Math.max(
    0.02,
    Number.isFinite(spec.localHalfD) ? spec.localHalfD : Number(spec.halfD) || 0.25
  );
  const yaw = Number(spec.yaw) || 0;
  const ux = Math.cos(yaw);
  const uz = -Math.sin(yaw);
  const vx = Math.sin(yaw);
  const vz = Math.cos(yaw);
  const envX = Math.abs(ux) * halfW + Math.abs(vx) * halfD;
  const envZ = Math.abs(uz) * halfW + Math.abs(vz) * halfD;
  return {
    cx,
    cz,
    minX: cx - envX,
    maxX: cx + envX,
    minZ: cz - envZ,
    maxZ: cz + envZ,
  };
}

function computeLargestFreeInterval(spanMin, spanMax, intervals) {
  if (spanMax <= spanMin) return 0;
  if (!Array.isArray(intervals) || intervals.length === 0) {
    return spanMax - spanMin;
  }

  intervals.sort((a, b) => a[0] - b[0]);
  let cursor = spanMin;
  let maxGap = 0;
  for (let i = 0; i < intervals.length; i += 1) {
    const start = clamp(intervals[i][0], spanMin, spanMax);
    const end = clamp(intervals[i][1], spanMin, spanMax);
    if (start > cursor) {
      const gap = start - cursor;
      if (gap > maxGap) maxGap = gap;
    }
    if (end > cursor) {
      cursor = end;
    }
  }
  if (spanMax > cursor) {
    const gap = spanMax - cursor;
    if (gap > maxGap) maxGap = gap;
  }
  return maxGap;
}

/**
 * Validates that a candidate hazard collider sits inside a walkable corridor
 * cell without adjacent wall violations and preserves at least `minClearance`
 * (default 1.6m) of navigable passage unless `colliderSpec.allowCorridorBlock`
 * is explicitly set (e.g. traversable step-over falling pipes or clearable rubble).
 */
export function validateHazardColliderPlacement(maze, colliderSpec, options = {}) {
  const archetypeMinClearance =
    Number.isFinite(options?.enemyNavigationRadius) && options.enemyNavigationRadius > 0
      ? options.enemyNavigationRadius * 2 + 0.1
      : 0;
  const minClearance = Math.max(
    PLAYER_RADIUS * 2 + 0.1,
    MIN_HAZARD_NAVIGABLE_CLEARANCE,
    archetypeMinClearance,
    Number.isFinite(options?.minClearance)
      ? options.minClearance
      : MIN_HAZARD_NAVIGABLE_CLEARANCE
  );

  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0]) || !colliderSpec) {
    return { valid: false, clearance: 0, minClearance, reason: 'invalid_maze_or_spec', cell: null };
  }

  const bounds = getMazeWorldBounds(maze);
  if (!bounds) {
    return { valid: false, clearance: 0, minClearance, reason: 'invalid_bounds', cell: null };
  }

  const geom = computeHazardColliderAabb(colliderSpec);
  if (!geom) {
    return { valid: false, clearance: 0, minClearance, reason: 'invalid_geometry', cell: null };
  }

  const { cols, originX, originZ, maxX: mazeMaxX, maxZ: mazeMaxZ } = bounds;
  const { cx, cz, minX, maxX, minZ, maxZ } = geom;
  if (cx < originX || cx > mazeMaxX || cz < originZ || cz > mazeMaxZ) {
    return { valid: false, clearance: 0, minClearance, reason: 'out_of_bounds', cell: null };
  }

  const col = Number.isInteger(colliderSpec.col)
    ? colliderSpec.col
    : Math.floor((cx - originX) / CELL_SIZE);
  const row = Number.isInteger(colliderSpec.row)
    ? colliderSpec.row
    : Math.floor((cz - originZ) / CELL_SIZE);

  if (!isWalkableCell(grid, row, col)) {
    return { valid: false, clearance: 0, minClearance, reason: 'non_walkable_cell', cell: { row, col } };
  }

  const cellMinX = originX + col * CELL_SIZE;
  const cellMaxX = cellMinX + CELL_SIZE;
  const cellMinZ = originZ + row * CELL_SIZE;
  const cellMaxZ = cellMinZ + CELL_SIZE;

  const openN = isWalkableCell(grid, row - 1, col);
  const openS = isWalkableCell(grid, row + 1, col);
  const openW = isWalkableCell(grid, row, col - 1);
  const openE = isWalkableCell(grid, row, col + 1);

  const wallPenetrationTolerance = 0.08;
  if (!openW && minX < cellMinX - wallPenetrationTolerance) {
    return { valid: false, clearance: 0, minClearance, reason: 'wall_overlap_west', cell: { row, col } };
  }
  if (!openE && maxX > cellMaxX + wallPenetrationTolerance) {
    return { valid: false, clearance: 0, minClearance, reason: 'wall_overlap_east', cell: { row, col } };
  }
  if (!openN && minZ < cellMinZ - wallPenetrationTolerance) {
    return { valid: false, clearance: 0, minClearance, reason: 'wall_overlap_north', cell: { row, col } };
  }
  if (!openS && maxZ > cellMaxZ + wallPenetrationTolerance) {
    return { valid: false, clearance: 0, minClearance, reason: 'wall_overlap_south', cell: { row, col } };
  }

  const xIntervals = [[minX, maxX]];
  const zIntervals = [[minZ, maxZ]];
  const index = options?.index || null;
  const ignoreId = colliderSpec.id ?? null;
  const ignoreOwnerId = options?.ignoreOwnerId ?? colliderSpec.ownerId ?? null;

  const appendOther = (other) => {
    if (!other || other.enabled === false) return;
    if (ignoreId && other.id === ignoreId) return;
    if (ignoreOwnerId && (other.ownerId === ignoreOwnerId || other.propId === ignoreOwnerId)) return;
    if (other.maxZ > minZ && other.minZ < maxZ) {
      xIntervals.push([other.minX, other.maxX]);
    }
    if (other.maxX > minX && other.minX < maxX) {
      zIntervals.push([other.minZ, other.maxZ]);
    }
  };

  if (index && Array.isArray(index.buckets)) {
    const bucket = index.buckets[row * cols + col];
    if (Array.isArray(bucket)) {
      for (let i = 0; i < bucket.length; i += 1) {
        appendOther(bucket[i]);
      }
    }
    if (Array.isArray(index.overflow)) {
      for (let i = 0; i < index.overflow.length; i += 1) {
        appendOther(index.overflow[i]);
      }
    }
  }

  const clearanceX = computeLargestFreeInterval(cellMinX, cellMaxX, xIntervals);
  const clearanceZ = computeLargestFreeInterval(cellMinZ, cellMaxZ, zIntervals);

  let minBlockX = cellMaxX;
  let maxBlockX = cellMinX;
  for (let i = 0; i < xIntervals.length; i += 1) {
    const s = clamp(xIntervals[i][0], cellMinX, cellMaxX);
    const e = clamp(xIntervals[i][1], cellMinX, cellMaxX);
    if (s < minBlockX) minBlockX = s;
    if (e > maxBlockX) maxBlockX = e;
  }
  let minBlockZ = cellMaxZ;
  let maxBlockZ = cellMinZ;
  for (let i = 0; i < zIntervals.length; i += 1) {
    const s = clamp(zIntervals[i][0], cellMinZ, cellMaxZ);
    const e = clamp(zIntervals[i][1], cellMinZ, cellMaxZ);
    if (s < minBlockZ) minBlockZ = s;
    if (e > maxBlockZ) maxBlockZ = e;
  }
  const gapNorth = Math.max(0, minBlockZ - cellMinZ);
  const gapSouth = Math.max(0, cellMaxZ - maxBlockZ);
  const gapWest = Math.max(0, minBlockX - cellMinX);
  const gapEast = Math.max(0, cellMaxX - maxBlockX);

  const openCount = (openN ? 1 : 0) + (openS ? 1 : 0) + (openW ? 1 : 0) + (openE ? 1 : 0);
  let effectiveClearance = Math.max(clearanceX, clearanceZ);

  if (openCount === 1) {
    const openExitGap = openN
      ? gapNorth
      : openS
        ? gapSouth
        : openW
          ? gapWest
          : gapEast;
    const sideAxisClearance = openN || openS ? clearanceX : clearanceZ;
    effectiveClearance = Math.max(openExitGap, sideAxisClearance);
  } else if ((openN || openS) && !openE && !openW) {
    effectiveClearance = clearanceX;
  } else if ((openE || openW) && !openN && !openS) {
    effectiveClearance = clearanceZ;
  } else if (openCount === 2) {
    const openZGap = openN ? gapNorth : gapSouth;
    const openXGap = openW ? gapWest : gapEast;
    effectiveClearance = Math.max(openZGap, openXGap, Math.min(clearanceX, clearanceZ));
  } else if (openCount === 3) {
    let closedWallOppositeGap = 0;
    if (!openN) closedWallOppositeGap = gapSouth;
    else if (!openS) closedWallOppositeGap = gapNorth;
    else if (!openW) closedWallOppositeGap = gapEast;
    else if (!openE) closedWallOppositeGap = gapWest;
    effectiveClearance = Math.max(closedWallOppositeGap, Math.min(clearanceX, clearanceZ));
  } else if (openCount === 4) {
    effectiveClearance = Math.min(clearanceX, clearanceZ);
  }

  if (!colliderSpec.allowCorridorBlock && effectiveClearance + 1e-4 < minClearance) {
    return {
      valid: false,
      clearance: effectiveClearance,
      minClearance,
      reason: 'insufficient_corridor_clearance',
      cell: { row, col },
    };
  }

  return {
    valid: true,
    clearance: effectiveClearance,
    minClearance,
    reason: null,
    cell: { row, col },
  };
}

function segmentIntersectsOBB(x0, z0, x1, z1, col) {
  const ux = Number.isFinite(col.ux) ? col.ux : 1;
  const uz = Number.isFinite(col.uz) ? col.uz : 0;
  const vx = Number.isFinite(col.vx) ? col.vx : 0;
  const vz = Number.isFinite(col.vz) ? col.vz : 1;

  const dx0 = x0 - col.cx;
  const dz0 = z0 - col.cz;
  const dx1 = x1 - col.cx;
  const dz1 = z1 - col.cz;

  const lx0 = dx0 * ux + dz0 * uz;
  const lz0 = dx0 * vx + dz0 * vz;
  const lx1 = dx1 * ux + dz1 * uz;
  const lz1 = dx1 * vx + dz1 * vz;

  const rawHw = Number.isFinite(col.localHalfW)
    ? col.localHalfW
    : Number.isFinite(col.halfW)
      ? col.halfW
      : 0.25;
  const rawHd = Number.isFinite(col.localHalfD)
    ? col.localHalfD
    : Number.isFinite(col.halfD)
      ? col.halfD
      : 0.25;
  const hw = Math.max(0.01, rawHw - 0.01);
  const hd = Math.max(0.01, rawHd - 0.01);
  const dx = lx1 - lx0;
  const dz = lz1 - lz0;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (lx0 < -hw || lx0 > hw) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (-hw - lx0) * invD;
    let t2 = (hw - lx0) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (lz0 < -hd || lz0 > hd) return false;
  } else {
    const invD = 1 / dz;
    let t1 = (-hd - lz0) * invD;
    let t2 = (hd - lz0) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  // Only block when the obstacle lies strictly between origin (t=0) and
  // target (t=1), avoiding false positives from adjacent props overlapping the anchor.
  return tMin > 0.02 && tMax < 0.95 && tMax - tMin > 0.02;
}

function segmentIntersectsCircle(x0, z0, x1, z1, col) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-10) return false;
  const fx = x0 - col.cx;
  const fz = z0 - col.cz;
  const r = Math.max(0.01, (Number(col.radius) || 0.25) - 0.01);
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * lenSq * c;
  if (disc <= 0) return false;
  const sqrtDisc = Math.sqrt(disc);
  const inv2a = 0.5 / lenSq;
  const tMin = (-b - sqrtDisc) * inv2a;
  const tMax = (-b + sqrtDisc) * inv2a;
  return tMin > 0.02 && tMax < 0.95 && tMax - tMin > 0.02;
}

/**
 * Checks whether the straight 2D line segment from `(x0, z0)` to `(x1, z1)` is
 * free of unrelated enabled solid prop/hazard colliders in `propColliders`.
 * Skips colliders owned by `ignoreOwnerId` and low step-over `traversable` obstacles.
 */
export function hasUnobstructedPropLineOfSight(
  x0,
  z0,
  x1,
  z1,
  propColliders,
  options = null
) {
  if (!propColliders) {
    return true;
  }
  const hasBuckets =
    Array.isArray(propColliders.buckets) &&
    propColliders.rows > 0 &&
    propColliders.cols > 0;
  const overflow = Array.isArray(propColliders.overflow)
    ? propColliders.overflow
    : [];
  if (!hasBuckets && overflow.length === 0) {
    return true;
  }
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(z0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(z1)
  ) {
    return false;
  }

  const dx = x1 - x0;
  const dz = z1 - z0;
  if (dx * dx + dz * dz < 1e-10) {
    return true;
  }

  const ignoreOwnerId = options?.ignoreOwnerId ?? null;
  const includeEnemyOnly = Boolean(options?.includeEnemyOnly);
  const visionOnly = Boolean(options?.visionOnly);
  const minVisionHeight = Number.isFinite(options?.minVisionHeight)
    ? options.minVisionHeight
    : VISION_OCCLUSION_MIN_HEIGHT;
  const minX = x0 < x1 ? x0 : x1;
  const maxX = x0 > x1 ? x0 : x1;
  const minZ = z0 < z1 ? z0 : z1;
  const maxZ = z0 > z1 ? z0 : z1;
  const stamp = (propColliders.visitSeq = (propColliders.visitSeq || 0) + 1);

  const blocksSegment = (col) => {
    if (!col || col.enabled === false || col.traversable) return false;
    if (col.enemyOnly && !includeEnemyOnly) return false;
    if (visionOnly && !doesColliderBlockVision(col, minVisionHeight)) {
      return false;
    }
    if (
      ignoreOwnerId &&
      (col.ownerId === ignoreOwnerId ||
        col.propId === ignoreOwnerId ||
        col.spotId === ignoreOwnerId)
    ) {
      return false;
    }
    if (
      maxX < col.minX ||
      minX > col.maxX ||
      maxZ < col.minZ ||
      minZ > col.maxZ
    ) {
      return false;
    }
    const isCircle =
      col.shape === COLLIDER_KIND_CIRCLE || col.kind === COLLIDER_KIND_CIRCLE;
    if (isCircle) {
      return segmentIntersectsCircle(x0, z0, x1, z1, col);
    }
    return segmentIntersectsOBB(x0, z0, x1, z1, col);
  };

  if (hasBuckets) {
    const minCol = clamp(
      Math.floor((minX - propColliders.originX) / CELL_SIZE),
      0,
      propColliders.cols - 1
    );
    const maxCol = clamp(
      Math.floor((maxX - propColliders.originX) / CELL_SIZE),
      0,
      propColliders.cols - 1
    );
    const minRow = clamp(
      Math.floor((minZ - propColliders.originZ) / CELL_SIZE),
      0,
      propColliders.rows - 1
    );
    const maxRow = clamp(
      Math.floor((maxZ - propColliders.originZ) / CELL_SIZE),
      0,
      propColliders.rows - 1
    );

    const { cols, buckets } = propColliders;
    for (let r = minRow; r <= maxRow; r += 1) {
      const rowOffset = r * cols;
      for (let c = minCol; c <= maxCol; c += 1) {
        const bucket = buckets[rowOffset + c];
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const col = bucket[i];
          if (!col || col._visitStamp === stamp) continue;
          col._visitStamp = stamp;
          if (blocksSegment(col)) {
            return false;
          }
        }
      }
    }
  }

  for (let i = 0; i < overflow.length; i += 1) {
    const col = overflow[i];
    if (!col || col._visitStamp === stamp) continue;
    col._visitStamp = stamp;
    if (blocksSegment(col)) {
      return false;
    }
  }

  return true;
}

/**
 * Checks whether eye-level visual line-of-sight from `(x0, z0)` to `(x1, z1)` is
 * unobstructed by solid tall props/enclosures in `propColliders`.
 * Low props (crates, desks, chairs, barrels, toolboxes, traversable debris) and
 * open-frame racks do not block vision, keeping melee and vision rules separate.
 */
export function hasUnobstructedPropVisionLineOfSight(
  x0,
  z0,
  x1,
  z1,
  propColliders,
  options = null
) {
  if (!propColliders) return true;
  return hasUnobstructedPropLineOfSight(x0, z0, x1, z1, propColliders, {
    ...(options || {}),
    visionOnly: true,
  });
}
