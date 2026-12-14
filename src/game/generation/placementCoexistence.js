import { CELL_SIZE, PLAYER_RADIUS, gridToWorld } from '../world/worldCoords';
import { CELL_TYPES } from './mazeConfig';

/**
 * Shared geometric, collider, and corridor-connectivity coexistence helpers.
 * Adapted cleanly from `reference/web-collectibles/source/src/game/generation/placementCoexistence.js`
 * with self-contained hazard-type constants so collectible/flare-ammo placement works
 * seamlessly before/when hazard & hiding runtimes are present.
 */
export const HAZARD_TYPES = Object.freeze({
  CEILING_COLLAPSE: 'ceiling_collapse',
  ROTTEN_FURNITURE_COLLAPSE: 'rotten_furniture_collapse',
  FALLING_PIPES_FIXTURES: 'falling_pipes_fixtures',
  STEAM_PIPE_BURST: 'steam_pipe_burst',
  EXPOSED_ELECTRICAL_WIRING: 'exposed_electrical_wiring',
  COLLAPSING_FLOOR_GRATE: 'collapsing_floor_grate',
  WALL_COLLAPSE: 'wall_collapse',
  FALLING_WATER_TANK: 'falling_water_tank',
  FALLING_SUSPENDED_MACHINERY: 'falling_suspended_machinery',
  VENTILATION_DUCT_COLLAPSE: 'ventilation_duct_collapse',
});

export const CORRIDOR_SEALING_HAZARD_TYPES = Object.freeze(
  new Set([
    HAZARD_TYPES.CEILING_COLLAPSE,
    HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE,
    HAZARD_TYPES.STEAM_PIPE_BURST,
    HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING,
  ])
);

export function isCorridorSealingHazardType(type) {
  return CORRIDOR_SEALING_HAZARD_TYPES.has(type);
}

const HAZARD_DEFAULT_TRIGGER_RADIUS = Object.freeze({
  [HAZARD_TYPES.CEILING_COLLAPSE]: 2.2,
  [HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE]: 2.2,
  [HAZARD_TYPES.FALLING_PIPES_FIXTURES]: 2.15,
  [HAZARD_TYPES.STEAM_PIPE_BURST]: 2.15,
  [HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING]: 2.15,
  [HAZARD_TYPES.COLLAPSING_FLOOR_GRATE]: 0.98,
  [HAZARD_TYPES.WALL_COLLAPSE]: 2.15,
  [HAZARD_TYPES.FALLING_WATER_TANK]: 2.4,
  [HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY]: 2.5,
  [HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE]: 2.45,
});

const HAZARD_DEFAULT_DANGER_RADIUS = Object.freeze({
  [HAZARD_TYPES.CEILING_COLLAPSE]: 3.4,
  [HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE]: 3.15,
  [HAZARD_TYPES.FALLING_PIPES_FIXTURES]: 1.18,
  [HAZARD_TYPES.STEAM_PIPE_BURST]: 1.28,
  [HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING]: 0.98,
  [HAZARD_TYPES.COLLAPSING_FLOOR_GRATE]: 0.88,
  [HAZARD_TYPES.WALL_COLLAPSE]: 1.15,
  [HAZARD_TYPES.FALLING_WATER_TANK]: 1.15,
  [HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY]: 1.25,
  [HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE]: 1.2,
});

function localToWorld(baseX, baseZ, yaw, lx, lz) {
  const cos = Math.cos(yaw || 0);
  const sin = Math.sin(yaw || 0);
  return {
    x: baseX + lx * cos + lz * sin,
    z: baseZ - lx * sin + lz * cos,
  };
}

function makeWorldAabbFromObb(cx, cz, halfW, halfD, yaw = 0, label = 'box') {
  const cos = Math.abs(Math.cos(yaw || 0));
  const sin = Math.abs(Math.sin(yaw || 0));
  const hx = halfW * cos + halfD * sin;
  const hz = halfW * sin + halfD * cos;
  return {
    label,
    cx,
    cz,
    halfW: hx,
    halfD: hz,
    minX: cx - hx,
    maxX: cx + hx,
    minZ: cz - hz,
    maxZ: cz + hz,
  };
}

function makeWorldAabbFromLocalRect(
  baseX,
  baseZ,
  yaw,
  minLx,
  maxLx,
  minLz,
  maxLz,
  label = 'rect'
) {
  const centerLx = (minLx + maxLx) * 0.5;
  const centerLz = (minLz + maxLz) * 0.5;
  const halfW = Math.abs(maxLx - minLx) * 0.5;
  const halfD = Math.abs(maxLz - minLz) * 0.5;
  const center = localToWorld(baseX, baseZ, yaw, centerLx, centerLz);
  return makeWorldAabbFromObb(center.x, center.z, halfW, halfD, yaw, label);
}

/**
 * Checks whether two cells have a direct open corridor connection without an
 * intervening solid maze wall.
 */
export function areCellsDirectlyOpen(grid, r1, c1, r2, c2) {
  if (!Array.isArray(grid) || grid.length === 0) return true;
  const dr = r2 - r1;
  const dc = c2 - c1;
  const absR = Math.abs(dr);
  const absC = Math.abs(dc);
  if (absR === 0 && absC === 0) return true;
  if (absR + absC === 1) {
    return (
      grid[r1]?.[c1] === CELL_TYPES.PATH && grid[r2]?.[c2] === CELL_TYPES.PATH
    );
  }
  if (absR === 1 && absC === 1) {
    return (
      grid[r1 + dr]?.[c1] === CELL_TYPES.PATH ||
      grid[r1]?.[c1 + dc] === CELL_TYPES.PATH
    );
  }
  if ((absR === 2 && absC === 0) || (absR === 0 && absC === 2)) {
    const midR = r1 + dr / 2;
    const midC = c1 + dc / 2;
    return grid[midR]?.[midC] === CELL_TYPES.PATH;
  }
  return false;
}

/**
 * Resolves fallback world-space footprint bounds for a hiding spot spec when provided.
 */
export function getHidingSpotFootprint(spot, maze) {
  if (!spot || !spot.type) return null;
  let x = spot.x;
  let z = spot.z;
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    const cellWorld =
      maze && Number.isInteger(spot.row) && Number.isInteger(spot.col)
        ? gridToWorld(spot.row, spot.col, maze)
        : null;
    if (!cellWorld) return null;
    x = cellWorld.x;
    z = cellWorld.z;
  }

  const yaw = Number.isFinite(spot.wallYaw) ? spot.wallYaw : 0;
  const halfW = Number.isFinite(spot.halfWidth) ? spot.halfWidth : 0.7;
  const halfD = Number.isFinite(spot.halfDepth) ? spot.halfDepth : 0.45;
  const bodyBox = makeWorldAabbFromObb(x, z, halfW, halfD, yaw, 'hiding_body');
  const fallbackEntry = localToWorld(x, z, yaw, 0, 0.9);
  return {
    id: spot.id || `hiding-${spot.type}-${spot.row}-${spot.col}`,
    type: spot.type,
    row: spot.row,
    col: spot.col,
    x,
    z,
    bodyBox,
    colliderBox: spot.blocksWhenEmpty ? bodyBox : null,
    entryAnchor: {
      x: Number.isFinite(spot.entryAnchor?.x)
        ? spot.entryAnchor.x
        : fallbackEntry.x,
      z: Number.isFinite(spot.entryAnchor?.z)
        ? spot.entryAnchor.z
        : fallbackEntry.z,
    },
  };
}

/**
 * Resolves exact world-space colliders, danger zones, trigger radius, and
 * interaction anchors for any hazard spec when present.
 */
export function getHazardFootprint(hazard, maze) {
  if (
    !hazard ||
    !hazard.type ||
    !Number.isInteger(hazard.row) ||
    !Number.isInteger(hazard.col)
  ) {
    return null;
  }
  const cellCenter = gridToWorld(hazard.row, hazard.col, maze);
  if (!cellCenter) return null;

  const baseX = cellCenter.x;
  const baseZ = cellCenter.z;
  const type = hazard.type;

  const colliders = [];
  const dangerBoxes = [];
  const dangerCircles = [];
  const floorCutoutBox = null;
  const triggerCenter = { x: baseX, z: baseZ };
  const triggerRadius = HAZARD_DEFAULT_TRIGGER_RADIUS[type] ?? 2.15;
  const interactionAnchor = { x: baseX, z: baseZ };
  const waterSurge = null;

  if (type === HAZARD_TYPES.CEILING_COLLAPSE) {
    const yaw = Number.isFinite(hazard.collapseYaw) ? hazard.collapseYaw : 0;
    colliders.push(
      makeWorldAabbFromObb(baseX, baseZ, 1.84, 3.0, yaw, 'ceiling_rubble')
    );
    dangerBoxes.push(
      makeWorldAabbFromObb(baseX, baseZ, 2.0, 3.4, yaw, 'ceiling_drop')
    );
  } else if (type === HAZARD_TYPES.FALLING_WATER_TANK) {
    dangerCircles.push({
      x: baseX,
      z: baseZ,
      radius: HAZARD_DEFAULT_DANGER_RADIUS[type],
      label: 'water_tank_drop',
    });
  } else if (type === HAZARD_TYPES.STEAM_PIPE_BURST) {
    const yaw = Number.isFinite(hazard.steamYaw) ? hazard.steamYaw : 0;
    dangerBoxes.push(
      makeWorldAabbFromLocalRect(
        baseX,
        baseZ,
        yaw,
        -1.16,
        1.4,
        -2.0,
        2.0,
        'steam_plume'
      )
    );
  } else {
    dangerBoxes.push(
      makeWorldAabbFromObb(
        baseX,
        baseZ,
        Math.min(CELL_SIZE * 0.45, 1.8),
        Math.min(CELL_SIZE * 0.45, 1.8),
        0,
        'hazard_zone'
      )
    );
  }

  return {
    id: hazard.id || `hazard-${type}-${hazard.row}-${hazard.col}`,
    type,
    row: hazard.row,
    col: hazard.col,
    cellCenter,
    colliders,
    dangerBoxes,
    dangerCircles,
    floorCutoutBox,
    triggerCenter,
    triggerRadius,
    interactionAnchor,
    waterSurge,
    minPassableHalfWidth: PLAYER_RADIUS,
  };
}
