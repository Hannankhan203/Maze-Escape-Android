import { CELL_SIZE, PLAYER_RADIUS, gridToWorld } from '../world/worldCoords';
import { CELL_TYPES } from './mazeConfig';
import {
  DEFAULT_HIDING_INTERACT_RANGE,
  HIDING_SPOT_CONFIG,
  HIDING_SPOT_TYPES,
  localToWorldSpotOffset,
} from '../mechanics/hidingConfig';

/**
 * Shared geometric, collider, danger-zone, and interaction-clearance
 * coexistence rules between environmental props, hazards, and hiding spots.
 * Adapted from `reference/hiding-spots-reference/source/src/game/generation/placementCoexistence.js`.
 */
const GEOMETRY_OVERLAP_PAD = 0.18;
const ENTRANCE_COLLIDER_CLEARANCE = PLAYER_RADIUS + 0.08;
const ENTRANCE_DANGER_CLEARANCE = 0.45;
const INTERACTION_COLLIDER_CLEARANCE = PLAYER_RADIUS + 0.06;
const INTERACTION_PROMPT_MIN_SEPARATION = 1.95;
const ADJACENT_PASSAGE_MIN_CLEARANCE = PLAYER_RADIUS * 2 + 0.1;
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

function aabbsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  return !(
    a.maxX + pad < b.minX ||
    a.minX - pad > b.maxX ||
    a.maxZ + pad < b.minZ ||
    a.minZ - pad > b.maxZ
  );
}

function pointToAabbDistance(px, pz, box) {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dz = Math.max(box.minZ - pz, 0, pz - box.maxZ);
  return Math.hypot(dx, dz);
}

function aabbToAabbDistance(a, b) {
  const dx = Math.max(a.minX - b.maxX, 0, b.minX - a.maxX);
  const dz = Math.max(a.minZ - b.maxZ, 0, b.minZ - a.maxZ);
  return Math.hypot(dx, dz);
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
 * Resolves exact world-space geometry, collider, floor cutout, and entrance
 * approach bounds for a hiding spot spec.
 */
export function getHidingSpotFootprint(spot, maze) {
  if (!spot || !spot.type) return null;
  const cfg = HIDING_SPOT_CONFIG[spot.type];
  const p = cfg?.placement;
  if (!p) return null;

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
  const halfDepth = Math.max(p.halfDepthBack || 0.4, p.halfDepthFront || 0.4);
  const halfWidth = p.halfWidth || 0.7;
  const bodyBox = makeWorldAabbFromObb(x, z, halfWidth, halfDepth, yaw, 'hiding_body');

  let colliderBox = null;
  if (p.colliderSpec) {
    const cCenter = localToWorldSpotOffset(
      x,
      z,
      yaw,
      p.colliderSpec.localX || 0,
      p.colliderSpec.localZ || 0
    );
    colliderBox = makeWorldAabbFromObb(
      cCenter.x,
      cCenter.z,
      p.colliderSpec.halfW || halfWidth,
      p.colliderSpec.halfD || halfDepth,
      yaw,
      'hiding_collider'
    );
  }

  let floorCutoutBox = null;
  if (spot.type === HIDING_SPOT_TYPES.FLOOR_HATCH) {
    floorCutoutBox = makeWorldAabbFromObb(
      x,
      z,
      p.pitHalfW || 0.56,
      p.pitHalfD || 0.56,
      yaw,
      'floor_hatch_cutout'
    );
  }

  const fallbackEntry = localToWorldSpotOffset(
    x,
    z,
    yaw,
    p.entryLocal?.x || 0,
    p.entryLocal?.z || 0.9
  );
  const entryAnchor = {
    x: Number.isFinite(spot.entryAnchor?.x) ? spot.entryAnchor.x : fallbackEntry.x,
    z: Number.isFinite(spot.entryAnchor?.z) ? spot.entryAnchor.z : fallbackEntry.z,
  };

  const fallbackInterior = localToWorldSpotOffset(
    x,
    z,
    yaw,
    p.interiorLocal?.x || 0,
    p.interiorLocal?.z || 0
  );
  const interiorAnchor = {
    x: Number.isFinite(spot.interiorAnchor?.x)
      ? spot.interiorAnchor.x
      : fallbackInterior.x,
    z: Number.isFinite(spot.interiorAnchor?.z)
      ? spot.interiorAnchor.z
      : fallbackInterior.z,
  };

  return {
    id: spot.id || `hiding-${spot.type}-${spot.row}-${spot.col}`,
    type: spot.type,
    row: spot.row,
    col: spot.col,
    wallSide: spot.wallSide || null,
    wallYaw: yaw,
    x,
    z,
    bodyBox,
    colliderBox,
    blocksWhenEmpty: Boolean(p.colliderSpec?.blocksWhenEmpty),
    floorCutoutBox,
    entryAnchor,
    interiorAnchor,
    interactRange: cfg.triggerRadius || DEFAULT_HIDING_INTERACT_RANGE,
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

/**
 * Evaluates spatial, collider, floor-cutout, danger-zone, and interaction
 * conflicts between a hazard and a hiding spot.
 */
export function checkHazardHidingConflict(hazard, hidingSpot, maze) {
  if (!hazard || !hidingSpot) {
    return { conflict: false, reason: null, category: null };
  }

  const hRow = hazard.row;
  const hCol = hazard.col;
  const sRow = hidingSpot.row;
  const sCol = hidingSpot.col;

  if (
    Number.isInteger(hRow) &&
    Number.isInteger(hCol) &&
    Number.isInteger(sRow) &&
    Number.isInteger(sCol) &&
    hRow === sRow &&
    hCol === sCol
  ) {
    return {
      conflict: true,
      reason: 'same_cell_overlap',
      category: 'same_cell',
      detail: `Hazard ${hazard.type} and hiding spot ${hidingSpot.type} share cell (${hRow},${hCol})`,
    };
  }

  if (
    Number.isInteger(hRow) &&
    Number.isInteger(hCol) &&
    Number.isInteger(sRow) &&
    Number.isInteger(sCol)
  ) {
    const manhattan = Math.abs(hRow - sRow) + Math.abs(hCol - sCol);
    if (manhattan > 2) {
      return { conflict: false, reason: null, category: null };
    }
    if (maze?.grid && !areCellsDirectlyOpen(maze.grid, hRow, hCol, sRow, sCol)) {
      return { conflict: false, reason: null, category: null };
    }
  }

  const hFoot = getHazardFootprint(hazard, maze);
  const sFoot = getHidingSpotFootprint(hidingSpot, maze);
  if (!hFoot || !sFoot) {
    return { conflict: false, reason: null, category: null };
  }

  if (hFoot.floorCutoutBox && sFoot.floorCutoutBox) {
    if (aabbsOverlap(hFoot.floorCutoutBox, sFoot.floorCutoutBox, 0.35)) {
      return {
        conflict: true,
        reason: 'floor_cutout_overlap',
        category: 'geometry',
        detail: 'Floor grate cutout overlaps floor hatch cutout',
      };
    }
  }

  for (let i = 0; i < hFoot.colliders.length; i += 1) {
    const hColBox = hFoot.colliders[i];
    if (aabbsOverlap(hColBox, sFoot.bodyBox, GEOMETRY_OVERLAP_PAD)) {
      return {
        conflict: true,
        reason: 'hazard_collider_overlaps_hiding_body',
        category: 'geometry',
        detail: `Hazard collider ${hColBox.label} overlaps hiding spot ${sFoot.type}`,
      };
    }
    if (
      sFoot.colliderBox &&
      aabbsOverlap(hColBox, sFoot.colliderBox, GEOMETRY_OVERLAP_PAD)
    ) {
      return {
        conflict: true,
        reason: 'hazard_collider_overlaps_hiding_collider',
        category: 'geometry',
        detail: `Hazard collider ${hColBox.label} overlaps hiding collider`,
      };
    }

    const entryDist = pointToAabbDistance(
      sFoot.entryAnchor.x,
      sFoot.entryAnchor.z,
      hColBox
    );
    if (entryDist < ENTRANCE_COLLIDER_CLEARANCE) {
      return {
        conflict: true,
        reason: 'hiding_entrance_obstructed_by_hazard_collider',
        category: 'entrance',
        detail: `Hiding entrance is ${entryDist.toFixed(2)}m from ${hColBox.label}`,
      };
    }

    if (sFoot.blocksWhenEmpty && sFoot.colliderBox) {
      const gap = aabbToAabbDistance(hColBox, sFoot.colliderBox);
      if (gap < ADJACENT_PASSAGE_MIN_CLEARANCE) {
        const alignedX =
          Math.abs(hColBox.cx - sFoot.colliderBox.cx) < CELL_SIZE * 0.75;
        const alignedZ =
          Math.abs(hColBox.cz - sFoot.colliderBox.cz) < CELL_SIZE * 0.75;
        if (alignedX && alignedZ) {
          return {
            conflict: true,
            reason: 'adjacent_passage_pinched',
            category: 'clearance',
            detail: `Gap ${gap.toFixed(2)}m between ${hColBox.label} and ${sFoot.type} < ${ADJACENT_PASSAGE_MIN_CLEARANCE.toFixed(2)}m`,
          };
        }
      }
    }
  }

  for (let i = 0; i < hFoot.dangerBoxes.length; i += 1) {
    const dBox = hFoot.dangerBoxes[i];
    if (aabbsOverlap(dBox, sFoot.bodyBox, 0.25)) {
      return {
        conflict: true,
        reason: 'hazard_danger_zone_overlaps_hiding_body',
        category: 'danger_zone',
        detail: `Danger zone ${dBox.label} intrudes into ${sFoot.type} body`,
      };
    }
    const entryDist = pointToAabbDistance(
      sFoot.entryAnchor.x,
      sFoot.entryAnchor.z,
      dBox
    );
    if (entryDist < ENTRANCE_DANGER_CLEARANCE) {
      return {
        conflict: true,
        reason: 'hazard_danger_zone_overlaps_hiding_entrance',
        category: 'danger_zone',
        detail: `Danger zone ${dBox.label} is ${entryDist.toFixed(2)}m from hiding entrance`,
      };
    }
  }

  for (let i = 0; i < hFoot.dangerCircles.length; i += 1) {
    const dc = hFoot.dangerCircles[i];
    const bodyDist = pointToAabbDistance(dc.x, dc.z, sFoot.bodyBox);
    if (bodyDist < dc.radius + 0.15) {
      return {
        conflict: true,
        reason: 'hazard_danger_radius_overlaps_hiding_body',
        category: 'danger_zone',
        detail: `Danger radius ${dc.label} reaches ${sFoot.type} body`,
      };
    }
    const entryDist = Math.hypot(
      sFoot.entryAnchor.x - dc.x,
      sFoot.entryAnchor.z - dc.z
    );
    if (entryDist < dc.radius + ENTRANCE_DANGER_CLEARANCE) {
      return {
        conflict: true,
        reason: 'hazard_danger_radius_overlaps_hiding_entrance',
        category: 'danger_zone',
        detail: `Danger radius ${dc.label} intrudes into hiding entrance`,
      };
    }
  }

  if (hFoot.waterSurge) {
    const { originX, originZ, flowDirX, flowDirZ, surgeLength, surgeHalfWidth } =
      hFoot.waterSurge;
    const entryDx = sFoot.entryAnchor.x - originX;
    const entryDz = sFoot.entryAnchor.z - originZ;
    const along = entryDx * flowDirX + entryDz * flowDirZ;
    const perp = Math.abs(entryDx * -flowDirZ + entryDz * flowDirX);
    if (
      along >= -0.25 &&
      along <= surgeLength + PLAYER_RADIUS + 0.15 &&
      perp <= surgeHalfWidth + PLAYER_RADIUS * 0.5
    ) {
      return {
        conflict: true,
        reason: 'water_surge_reaches_hiding_entrance',
        category: 'danger_zone',
        detail: `Water surge (${surgeLength}m) reaches hiding entrance`,
      };
    }
  }

  const trigDist = Math.hypot(
    sFoot.entryAnchor.x - hFoot.triggerCenter.x,
    sFoot.entryAnchor.z - hFoot.triggerCenter.z
  );
  if (trigDist < hFoot.triggerRadius + 0.12) {
    return {
      conflict: true,
      reason: 'hiding_entrance_triggers_adjacent_hazard',
      category: 'entrance',
      detail: `Hiding entrance is ${trigDist.toFixed(2)}m from ${hFoot.type} trigger`,
    };
  }

  const hInter = hFoot.interactionAnchor;
  const interToBody = pointToAabbDistance(hInter.x, hInter.z, sFoot.bodyBox);
  if (interToBody < INTERACTION_COLLIDER_CLEARANCE) {
    return {
      conflict: true,
      reason: 'hazard_interaction_obstructed_by_hiding_spot',
      category: 'interaction',
      detail: `Hazard interaction anchor is ${interToBody.toFixed(2)}m from ${sFoot.type} body`,
    };
  }
  const interToEntry = Math.hypot(
    hInter.x - sFoot.entryAnchor.x,
    hInter.z - sFoot.entryAnchor.z
  );
  if (interToEntry < INTERACTION_PROMPT_MIN_SEPARATION) {
    return {
      conflict: true,
      reason: 'hazard_interaction_conflicts_with_hiding_entrance',
      category: 'interaction',
      detail: `Hazard interaction anchor and hiding entrance are only ${interToEntry.toFixed(2)}m apart`,
    };
  }

  return { conflict: false, reason: null, category: null };
}

/**
 * Checks one hiding spot candidate against an array of existing hazards.
 */
export function findHazardConflictForHidingSpot(hidingSpot, hazards, maze) {
  if (!hidingSpot || !Array.isArray(hazards) || hazards.length === 0) {
    return { conflict: false, reason: null, category: null, hazard: null };
  }
  for (let i = 0; i < hazards.length; i += 1) {
    const hazard = hazards[i];
    if (!hazard) continue;
    const res = checkHazardHidingConflict(hazard, hidingSpot, maze);
    if (res.conflict) {
      return { ...res, hazard };
    }
  }
  return { conflict: false, reason: null, category: null, hazard: null };
}

/**
 * Checks one hazard candidate against an array of existing hiding spots.
 */
export function findHidingSpotConflictForHazard(hazard, hidingSpots, maze) {
  if (!hazard || !Array.isArray(hidingSpots) || hidingSpots.length === 0) {
    return {
      conflict: false,
      reason: null,
      category: null,
      hidingSpot: null,
    };
  }
  for (let i = 0; i < hidingSpots.length; i += 1) {
    const spot = hidingSpots[i];
    if (!spot) continue;
    const res = checkHazardHidingConflict(hazard, spot, maze);
    if (res.conflict) {
      return { ...res, hidingSpot: spot };
    }
  }
  return { conflict: false, reason: null, category: null, hidingSpot: null };
}

/**
 * Full cross-system placement coexistence audit between hazards and hiding spots.
 */
export function auditHazardHidingCoexistence(maze, options = {}) {
  const hazards = Array.isArray(options.hazards)
    ? options.hazards
    : Array.isArray(maze?.hazards)
      ? maze.hazards
      : [];
  const hidingSpots = Array.isArray(options.hidingSpots)
    ? options.hidingSpots
    : Array.isArray(maze?.hidingSpots)
      ? maze.hidingSpots
      : [];

  const conflicts = [];
  let sameCellConflicts = 0;
  let geometryConflicts = 0;
  let entranceConflicts = 0;
  let dangerZoneConflicts = 0;
  let interactionConflicts = 0;
  let clearanceConflicts = 0;

  for (let i = 0; i < hazards.length; i += 1) {
    const h = hazards[i];
    if (!h) continue;
    for (let j = 0; j < hidingSpots.length; j += 1) {
      const s = hidingSpots[j];
      if (!s) continue;
      const res = checkHazardHidingConflict(h, s, maze);
      if (res.conflict) {
        conflicts.push({
          hazardId: h.id || null,
          hazardType: h.type,
          hazardCell: { row: h.row, col: h.col },
          hidingSpotId: s.id || null,
          hidingSpotType: s.type,
          hidingSpotCell: { row: s.row, col: s.col },
          reason: res.reason,
          category: res.category,
          detail: res.detail || null,
        });
        if (res.category === 'same_cell') sameCellConflicts += 1;
        else if (res.category === 'geometry') geometryConflicts += 1;
        else if (res.category === 'entrance') entranceConflicts += 1;
        else if (res.category === 'danger_zone') dangerZoneConflicts += 1;
        else if (res.category === 'interaction') interactionConflicts += 1;
        else if (res.category === 'clearance') clearanceConflicts += 1;
      }
    }
  }

  return {
    clean: conflicts.length === 0,
    valid: conflicts.length === 0,
    conflictCount: conflicts.length,
    sameCellConflicts,
    geometryConflicts,
    entranceConflicts,
    dangerZoneConflicts,
    interactionConflicts,
    clearanceConflicts,
    conflicts,
  };
}
