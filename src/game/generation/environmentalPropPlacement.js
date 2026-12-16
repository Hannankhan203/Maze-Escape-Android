import { createRng, shuffleWithRng } from '../../utils/rng';
import { CELL_TYPES } from './mazeConfig';
import { exploreReachableCells } from './pathfinder';
import { sortCandidatesByPreference } from './placementPreferences';
import { CELL_SIZE, PLAYER_RADIUS, WALL_HEIGHT, gridToWorld } from '../world/worldCoords';
import {
  NON_BLOCKING_PROP_TYPES,
  obbsOverlapXZ,
  overlapsNearbyPilasterOBB,
} from '../world/propCollision';

/**
 * Deterministic seed-driven environmental prop placement for THE ABYSS Android
 * (P01: Core Environmental Props #1–12).
 *
 * Preserves the original web placement constitution adapted to Android's maze
 * grid (`CELL_SIZE = 4`, `WALL_HEIGHT = 3`, `PLAYER_RADIUS = 0.75`) and
 * structural pilasters (`buildMazeCeiling.js`):
 * - Exact 12 prop types & weighted distribution (total weight 107).
 * - Light / medium / heavy density budgets scaled to reachable maze area.
 * - Wall-aligned orientation, flush backing, lateral pilaster/corner clamping.
 * - Hard corridor passage clearance (`>= 1.90m`) for every blocking prop.
 * - Start & exit area protection (cell + 1-cell buffer for elevator ramps).
 * - Coexistence avoidance against keycards, collectibles, hazards, and hiding spots.
 * - Contextual companion clustering and 3x3 overcrowding prevention.
 * - Reproducible deterministic layouts for identical maze seeds without
 *   perturbing the base maze or collectible PRNG streams.
 */

export const PROP_TYPES = Object.freeze({
  DESK_BROKEN: 'desk_broken',
  CHAIR_BROKEN: 'chair_broken',
  CHAIR_OVERTURNED: 'chair_overturned',
  FILING_CABINET: 'filing_cabinet',
  FILING_CABINET_OVERTURNED: 'filing_cabinet_overturned',
  STORAGE_LOCKER: 'storage_locker',
  STORAGE_SHELF: 'storage_shelf',
  INDUSTRIAL_BARREL: 'industrial_barrel',
  WOODEN_CRATE: 'wooden_crate',
  TOOLBOX: 'toolbox',
  ELECTRICAL_PANEL: 'electrical_panel',
  DEBRIS_PILE: 'debris_pile',
});

export const PROP_COUNTS_BY_DENSITY = Object.freeze({
  light: 24,
  medium: 55,
  heavy: 95,
});

const DENSITY_WALKABLE_RATIO = Object.freeze({
  light: 0.24,
  medium: 0.38,
  heavy: 0.54,
});

export const PROP_WEIGHTED_POOL = Object.freeze([
  Object.freeze({ type: PROP_TYPES.DESK_BROKEN, weight: 8 }),
  Object.freeze({ type: PROP_TYPES.CHAIR_BROKEN, weight: 9 }),
  Object.freeze({ type: PROP_TYPES.CHAIR_OVERTURNED, weight: 8 }),
  Object.freeze({ type: PROP_TYPES.FILING_CABINET, weight: 8 }),
  Object.freeze({ type: PROP_TYPES.FILING_CABINET_OVERTURNED, weight: 6 }),
  Object.freeze({ type: PROP_TYPES.STORAGE_LOCKER, weight: 7 }),
  Object.freeze({ type: PROP_TYPES.STORAGE_SHELF, weight: 7 }),
  Object.freeze({ type: PROP_TYPES.INDUSTRIAL_BARREL, weight: 10 }),
  Object.freeze({ type: PROP_TYPES.WOODEN_CRATE, weight: 11 }),
  Object.freeze({ type: PROP_TYPES.TOOLBOX, weight: 8 }),
  Object.freeze({ type: PROP_TYPES.ELECTRICAL_PANEL, weight: 10 }),
  Object.freeze({ type: PROP_TYPES.DEBRIS_PILE, weight: 15 }),
]);

/**
 * Per-prop geometric footprint, wall-flush gap, yaw jitter, blocking flag,
 * large-prop spacing classification, and companion affinities.
 */
export const PROP_PLACEMENT_SPECS = Object.freeze({
  [PROP_TYPES.DESK_BROKEN]: Object.freeze({
    halfW: 0.66,
    halfD: 0.35,
    wallGap: 0.05,
    yawJitter: 0.08,
    wallMounted: false,
    blocking: true,
    isLarge: true,
    scaleMin: 0.96,
    scaleMax: 1.04,
    companions: Object.freeze([
      PROP_TYPES.CHAIR_BROKEN,
      PROP_TYPES.CHAIR_OVERTURNED,
      PROP_TYPES.FILING_CABINET,
      PROP_TYPES.DEBRIS_PILE,
    ]),
  }),
  [PROP_TYPES.CHAIR_BROKEN]: Object.freeze({
    halfW: 0.23,
    halfD: 0.24,
    wallGap: 0.08,
    yawJitter: 0.42,
    wallMounted: false,
    blocking: true,
    isLarge: false,
    scaleMin: 0.96,
    scaleMax: 1.05,
    companions: Object.freeze([
      PROP_TYPES.DESK_BROKEN,
      PROP_TYPES.FILING_CABINET,
      PROP_TYPES.DEBRIS_PILE,
    ]),
  }),
  [PROP_TYPES.CHAIR_OVERTURNED]: Object.freeze({
    halfW: 0.36,
    halfD: 0.25,
    wallGap: 0.1,
    yawJitter: 0.52,
    wallMounted: false,
    blocking: true,
    isLarge: false,
    scaleMin: 0.95,
    scaleMax: 1.05,
    companions: Object.freeze([
      PROP_TYPES.DESK_BROKEN,
      PROP_TYPES.DEBRIS_PILE,
      PROP_TYPES.FILING_CABINET_OVERTURNED,
    ]),
  }),
  [PROP_TYPES.FILING_CABINET]: Object.freeze({
    halfW: 0.25,
    halfD: 0.31,
    wallGap: 0.04,
    yawJitter: 0.06,
    wallMounted: false,
    blocking: true,
    isLarge: true,
    scaleMin: 0.97,
    scaleMax: 1.04,
    companions: Object.freeze([
      PROP_TYPES.DESK_BROKEN,
      PROP_TYPES.CHAIR_BROKEN,
      PROP_TYPES.FILING_CABINET_OVERTURNED,
      PROP_TYPES.DEBRIS_PILE,
    ]),
  }),
  [PROP_TYPES.FILING_CABINET_OVERTURNED]: Object.freeze({
    halfW: 0.62,
    halfD: 0.27,
    wallGap: 0.09,
    yawJitter: 0.22,
    wallMounted: false,
    blocking: true,
    isLarge: true,
    scaleMin: 0.96,
    scaleMax: 1.04,
    companions: Object.freeze([
      PROP_TYPES.FILING_CABINET,
      PROP_TYPES.DESK_BROKEN,
      PROP_TYPES.CHAIR_OVERTURNED,
      PROP_TYPES.DEBRIS_PILE,
    ]),
  }),
  [PROP_TYPES.STORAGE_LOCKER]: Object.freeze({
    halfW: 0.43,
    halfD: 0.25,
    wallGap: 0.035,
    yawJitter: 0.04,
    wallMounted: false,
    blocking: true,
    isLarge: true,
    scaleMin: 0.97,
    scaleMax: 1.03,
    companions: Object.freeze([
      PROP_TYPES.STORAGE_SHELF,
      PROP_TYPES.WOODEN_CRATE,
      PROP_TYPES.TOOLBOX,
      PROP_TYPES.INDUSTRIAL_BARREL,
    ]),
  }),
  [PROP_TYPES.STORAGE_SHELF]: Object.freeze({
    halfW: 0.6,
    halfD: 0.25,
    wallGap: 0.04,
    yawJitter: 0.05,
    wallMounted: false,
    blocking: true,
    isLarge: true,
    scaleMin: 0.96,
    scaleMax: 1.04,
    companions: Object.freeze([
      PROP_TYPES.WOODEN_CRATE,
      PROP_TYPES.TOOLBOX,
      PROP_TYPES.STORAGE_LOCKER,
      PROP_TYPES.INDUSTRIAL_BARREL,
    ]),
  }),
  [PROP_TYPES.INDUSTRIAL_BARREL]: Object.freeze({
    halfW: 0.3,
    halfD: 0.3,
    wallGap: 0.06,
    yawJitter: Math.PI,
    wallMounted: false,
    blocking: true,
    isLarge: false,
    scaleMin: 0.95,
    scaleMax: 1.06,
    companions: Object.freeze([
      PROP_TYPES.INDUSTRIAL_BARREL,
      PROP_TYPES.WOODEN_CRATE,
      PROP_TYPES.TOOLBOX,
      PROP_TYPES.DEBRIS_PILE,
    ]),
  }),
  [PROP_TYPES.WOODEN_CRATE]: Object.freeze({
    halfW: 0.35,
    halfD: 0.32,
    wallGap: 0.05,
    yawJitter: 0.16,
    wallMounted: false,
    blocking: true,
    isLarge: false,
    scaleMin: 0.92,
    scaleMax: 1.08,
    companions: Object.freeze([
      PROP_TYPES.WOODEN_CRATE,
      PROP_TYPES.INDUSTRIAL_BARREL,
      PROP_TYPES.TOOLBOX,
      PROP_TYPES.STORAGE_SHELF,
    ]),
  }),
  [PROP_TYPES.TOOLBOX]: Object.freeze({
    halfW: 0.25,
    halfD: 0.13,
    wallGap: 0.07,
    yawJitter: 0.35,
    wallMounted: false,
    blocking: true,
    isLarge: false,
    scaleMin: 0.95,
    scaleMax: 1.06,
    companions: Object.freeze([
      PROP_TYPES.WOODEN_CRATE,
      PROP_TYPES.INDUSTRIAL_BARREL,
      PROP_TYPES.STORAGE_SHELF,
      PROP_TYPES.ELECTRICAL_PANEL,
    ]),
  }),
  [PROP_TYPES.ELECTRICAL_PANEL]: Object.freeze({
    halfW: 0.32,
    halfD: 0.09,
    wallGap: 0.005,
    yawJitter: 0,
    wallMounted: true,
    blocking: false,
    isLarge: false,
    scaleMin: 0.97,
    scaleMax: 1.04,
    companions: Object.freeze([
      PROP_TYPES.TOOLBOX,
      PROP_TYPES.DEBRIS_PILE,
      PROP_TYPES.INDUSTRIAL_BARREL,
    ]),
  }),
  [PROP_TYPES.DEBRIS_PILE]: Object.freeze({
    halfW: 0.56,
    halfD: 0.34,
    wallGap: 0.05,
    yawJitter: 0.25,
    wallMounted: false,
    blocking: false,
    isLarge: false,
    scaleMin: 0.9,
    scaleMax: 1.12,
    companions: Object.freeze([
      PROP_TYPES.CHAIR_OVERTURNED,
      PROP_TYPES.WOODEN_CRATE,
      PROP_TYPES.INDUSTRIAL_BARREL,
      PROP_TYPES.DESK_BROKEN,
    ]),
  }),
});

// Adjacent wall definitions:
// When a wall is at `(row + dRow, col + dCol)`, the wall's inner corridor face
// lies at `localWallCoord` along the cell's normal axis, and a prop placed
// flush against it faces into the corridor with local `+Z = (inwardX, inwardZ)`.
const WALL_DIRS = Object.freeze([
  Object.freeze({
    side: 'north',
    dRow: -1,
    dCol: 0,
    inwardX: 0,
    inwardZ: 1,
    tangentX: 1,
    tangentZ: 0,
    yaw: 0,
  }),
  Object.freeze({
    side: 'south',
    dRow: 1,
    dCol: 0,
    inwardX: 0,
    inwardZ: -1,
    tangentX: -1,
    tangentZ: 0,
    yaw: Math.PI,
  }),
  Object.freeze({
    side: 'west',
    dRow: 0,
    dCol: -1,
    inwardX: 1,
    inwardZ: 0,
    tangentX: 0,
    tangentZ: -1,
    yaw: Math.PI * 0.5,
  }),
  Object.freeze({
    side: 'east',
    dRow: 0,
    dCol: 1,
    inwardX: -1,
    inwardZ: 0,
    tangentX: 0,
    tangentZ: 1,
    yaw: -Math.PI * 0.5,
  }),
]);

const ORTHOGONAL_NEIGHBORS = Object.freeze([
  Object.freeze({ dRow: -1, dCol: 0 }),
  Object.freeze({ dRow: 1, dCol: 0 }),
  Object.freeze({ dRow: 0, dCol: -1 }),
  Object.freeze({ dRow: 0, dCol: 1 }),
]);

const MIN_CORRIDOR_PASSAGE_WIDTH = Math.max(1.9, PLAYER_RADIUS * 2 + 0.4);
const PILASTER_CORNER_MARGIN = 0.34;
const OPEN_CORNER_MARGIN = 0.28;
const SIDE_WALL_MARGIN = 0.14;
const LARGE_PROP_MIN_GAP_M = 1.65;
const PROP_PAIR_SEPARATION_MARGIN = 0.12;
const VALID_PROP_TYPE_SET = new Set(Object.values(PROP_TYPES));

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function pickFrom(list, rng) {
  if (!list || list.length === 0) return null;
  return list[Math.floor(rng() * list.length) % list.length];
}

function pickWeightedProp(rng, preferredTypes = null) {
  if (Array.isArray(preferredTypes) && preferredTypes.length > 0 && rng() < 0.65) {
    const filtered = PROP_WEIGHTED_POOL.filter((entry) =>
      preferredTypes.includes(entry.type)
    );
    if (filtered.length > 0) {
      let prefTotal = 0;
      for (let i = 0; i < filtered.length; i += 1) {
        prefTotal += filtered[i].weight;
      }
      let roll = rng() * prefTotal;
      for (let i = 0; i < filtered.length; i += 1) {
        roll -= filtered[i].weight;
        if (roll <= 0) return filtered[i].type;
      }
      return filtered[filtered.length - 1].type;
    }
  }

  let total = 0;
  for (let i = 0; i < PROP_WEIGHTED_POOL.length; i += 1) {
    total += PROP_WEIGHTED_POOL[i].weight;
  }
  let roll = rng() * total;
  for (let i = 0; i < PROP_WEIGHTED_POOL.length; i += 1) {
    roll -= PROP_WEIGHTED_POOL[i].weight;
    if (roll <= 0) return PROP_WEIGHTED_POOL[i].type;
  }
  return PROP_WEIGHTED_POOL[PROP_WEIGHTED_POOL.length - 1].type;
}

function parseKey(key) {
  const comma = key.indexOf(',');
  return {
    row: Number(key.slice(0, comma)),
    col: Number(key.slice(comma + 1)),
  };
}

function addExcludedCellList(set, list) {
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item) continue;
    if (Number.isInteger(item.row) && Number.isInteger(item.col)) {
      set.add(`${item.row},${item.col}`);
    }
  }
}

function isWallCell(grid, row, col) {
  if (row < 0 || row >= grid.length) return true;
  if (col < 0 || col >= (grid[0]?.length || 0)) return true;
  return grid[row][col] === CELL_TYPES.WALL;
}

function getValidWallNeighbors(grid, row, col) {
  const neighbors = [];
  for (let i = 0; i < WALL_DIRS.length; i += 1) {
    const dir = WALL_DIRS[i];
    const nr = row + dir.dRow;
    const nc = col + dir.dCol;
    if (
      nr >= 0 &&
      nr < grid.length &&
      nc >= 0 &&
      nc < (grid[0]?.length || 0) &&
      grid[nr][nc] === CELL_TYPES.WALL
    ) {
      neighbors.push(dir);
    }
  }
  return neighbors;
}

function countLocalClusterNeighbors(usedKeys, row, col) {
  let count = 0;
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      if (usedKeys.has(`${row + dr},${col + dc}`)) {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Builds local-space OBB shapes for a prop descriptor.
 */
export function getPropColliderShapes(type, meta = {}) {
  const spec = PROP_PLACEMENT_SPECS[type];
  if (!spec || !spec.blocking) return [];

  if (type === PROP_TYPES.INDUSTRIAL_BARREL) {
    if (meta.isOverturned) {
      return [{ x: 0, z: 0, halfW: 0.44, halfD: 0.29, yaw: 0 }];
    }
    return [{ shape: 'circle', x: 0, z: 0, radius: 0.3, halfW: 0.3, halfD: 0.3, yaw: 0 }];
  }

  if (type === PROP_TYPES.FILING_CABINET_OVERTURNED) {
    return [{ x: 0, z: 0, halfW: 0.62, halfD: 0.27, yaw: 0 }];
  }

  if (type === PROP_TYPES.CHAIR_OVERTURNED) {
    const pose = meta.fallenPose || 'side_left';
    if (pose === 'on_back' || pose === 'face_down') {
      return [{ x: 0, z: 0.02, halfW: 0.25, halfD: 0.38, yaw: 0 }];
    }
    return [{ x: 0, z: 0, halfW: 0.36, halfD: 0.25, yaw: 0 }];
  }

  return [
    {
      x: 0,
      z: 0,
      halfW: spec.halfW,
      halfD: spec.halfD,
      yaw: 0,
    },
  ];
}

/**
 * Converts a prop descriptor's local shapes into world-space OBBs for overlap
 * and corridor clearance verification.
 */
export function buildPropWorldShapes(maze, descriptor) {
  if (!maze?.grid || !descriptor) return [];
  const wp = gridToWorld(descriptor.row, descriptor.col, maze);
  if (!wp) return [];
  const px = wp.x + (descriptor.offsetX || 0);
  const pz = wp.z + (descriptor.offsetZ || 0);
  const propYaw = descriptor.rotationYaw || 0;
  const scale = descriptor.scale > 0 ? descriptor.scale : 1;
  const cosY = Math.cos(propYaw);
  const sinY = Math.sin(propYaw);

  const localShapes =
    Array.isArray(descriptor.shapes) && descriptor.shapes.length > 0
      ? descriptor.shapes
      : getPropColliderShapes(descriptor.type, descriptor);

  const worldShapes = [];
  for (let i = 0; i < localShapes.length; i += 1) {
    const sh = localShapes[i];
    const lx = Number(sh.x) || 0;
    const lz = Number(sh.z) || 0;
    const cx = px + (lx * cosY + lz * sinY) * scale;
    const cz = pz + (-lx * sinY + lz * cosY) * scale;
    const yaw = propYaw + (Number(sh.yaw) || 0);
    const halfW = Math.max(0.05, (Number(sh.halfW) || Number(sh.radius) || 0.24) * scale);
    const halfD = Math.max(0.05, (Number(sh.halfD) || Number(sh.radius) || 0.24) * scale);
    const ux = Math.cos(yaw);
    const uz = -Math.sin(yaw);
    const vx = Math.sin(yaw);
    const vz = Math.cos(yaw);
    const worldHalfW = Math.abs(ux) * halfW + Math.abs(vx) * halfD;
    const worldHalfD = Math.abs(uz) * halfW + Math.abs(vz) * halfD;
    worldShapes.push({
      cx,
      cz,
      yaw,
      ux,
      uz,
      vx,
      vz,
      halfW,
      halfD,
      worldHalfW,
      worldHalfD,
      minX: cx - worldHalfW,
      maxX: cx + worldHalfW,
      minZ: cz - worldHalfD,
      maxZ: cz + worldHalfD,
    });
  }
  return worldShapes;
}

/**
 * Deterministically rolls rich visual, structural, damage, cargo, and
 * animation metadata for each of the 12 prop types.
 */
function buildPropVariantMetadata(type, rng, wallDir, wallNeighbors) {
  const isCorner = wallNeighbors.length >= 2;

  switch (type) {
    case PROP_TYPES.DESK_BROKEN: {
      const variant = pickFrom(
        [
          'front_right_broken',
          'front_left_broken',
          'back_right_broken',
          'cracked_top_intact_legs',
          'heavy_sag_collapse',
        ],
        rng
      );
      const damagedCorner =
        variant === 'front_left_broken'
          ? 'FL'
          : variant === 'back_right_broken'
            ? 'BR'
            : 'FR';
      const drawerState = pickFrom(
        ['ajar', 'half_open', 'jammed_crooked', 'missing'],
        rng
      );
      const damageStyle = pickFrom(
        ['splintered_edge', 'warped_planks', 'chipped_waterstain'],
        rng
      );
      return {
        variant,
        damagedCorner,
        drawerState,
        damageStyle,
        paperLayout: Math.floor(rng() * 4),
        hasScatteredPaper: rng() < 0.72,
        woodTint: 0.88 + rng() * 0.22,
      };
    }

    case PROP_TYPES.CHAIR_BROKEN: {
      const variant = pickFrom(
        [
          'snapped_leg',
          'split_backrest',
          'missing_leg_lean',
          'loose_joint_wobble',
        ],
        rng
      );
      const damagedCorner = pickFrom(['FL', 'FR', 'BL', 'BR'], rng);
      const seatStyle = pickFrom(['worn_aged', 'split_seat', 'chipped_paint'], rng);
      const backrestStyle = pickFrom(
        ['two_slat_cracked', 'missing_slat', 'bent_frame'],
        rng
      );
      const rollStability = rng();
      const stabilityProfile =
        rollStability < 0.34
          ? 'wobble'
          : rollStability < 0.56
            ? 'tip_over'
            : 'static';
      const tipAxis = pickFrom(['front', 'left', 'right'], rng);
      const tipOffset =
        tipAxis === 'left'
          ? { x: -0.34, z: 0.04, halfW: 0.36, halfD: 0.22, yaw: 0.14 }
          : tipAxis === 'right'
            ? { x: 0.34, z: 0.04, halfW: 0.36, halfD: 0.22, yaw: -0.14 }
            : { x: 0.0, z: 0.36, halfW: 0.23, halfD: 0.38, yaw: 0.08 };
      return {
        variant,
        damagedCorner,
        seatStyle,
        backrestStyle,
        stabilityProfile,
        wobbleConfig: {
          axis: pickFrom(['x', 'z', 'diag', 'backrest'], rng),
          ampRad: 0.018 + rng() * 0.016,
          freqHz: 1.5 + rng() * 1.1,
        },
        tipOver: {
          eligible: stabilityProfile === 'tip_over',
          tipAxis,
          targetPose:
            tipAxis === 'left'
              ? 'side_left'
              : tipAxis === 'right'
                ? 'side_right'
                : 'face_down',
          initialShape: { x: 0, z: 0, halfW: 0.23, halfD: 0.24, yaw: 0 },
          finalShape: tipOffset,
        },
        woodTint: 0.86 + rng() * 0.24,
      };
    }

    case PROP_TYPES.CHAIR_OVERTURNED: {
      const fallenPose = pickFrom(
        ['side_left', 'side_right', 'on_back', 'face_down', 'angled_sprawl'],
        rng
      );
      const collapseLevel = pickFrom(['intact_frame', 'cracked_leg', 'detached_leg'], rng);
      const rollStability = rng();
      const stabilityProfile =
        rollStability < 0.34
          ? 'fallen_rocking'
          : rollStability < 0.56
            ? 'fallen_unstable_settle'
            : 'static';
      const slipSign = rng() < 0.5 ? -1 : 1;
      const localDx = slipSign * (0.07 + rng() * 0.05);
      const localDz = 0.04 + rng() * 0.04;
      const rotDelta = slipSign * (0.09 + rng() * 0.08);
      const initHalfW =
        fallenPose === 'on_back' || fallenPose === 'face_down' ? 0.25 : 0.36;
      const initHalfD =
        fallenPose === 'on_back' || fallenPose === 'face_down' ? 0.38 : 0.25;
      return {
        fallenPose,
        collapseLevel,
        supportType: 'floor',
        stabilityProfile,
        hasScatteredPaper: rng() < 0.35,
        slipConfig: {
          eligible: stabilityProfile === 'fallen_unstable_settle',
          localDx,
          localDz,
          rotDelta,
          initialShape: { x: 0, z: 0, halfW: initHalfW, halfD: initHalfD, yaw: 0 },
          finalShape: {
            x: localDx,
            z: localDz,
            halfW: initHalfW,
            halfD: initHalfD,
            yaw: rotDelta,
          },
        },
        woodTint: 0.85 + rng() * 0.24,
      };
    }

    case PROP_TYPES.FILING_CABINET: {
      const damagePreset = pickFrom(
        ['aged_scratched', 'dented_top', 'rusted_base', 'warped_frame'],
        rng
      );
      const drawerState = pickFrom(
        ['closed_ajar', 'top_open', 'mid_open', 'staggered_open', 'jammed_bottom'],
        rng
      );
      const layoutMode = isCorner && rng() < 0.4 ? 'corner_wedged' : 'wall_backed';
      return {
        damagePreset,
        drawerState,
        layoutMode,
        supportType: isCorner ? 'corner' : 'wall',
        hasSpilledPapers: drawerState !== 'closed_ajar' && rng() < 0.55,
        cabinetTint: 0.88 + rng() * 0.2,
      };
    }

    case PROP_TYPES.FILING_CABINET_OVERTURNED: {
      const fallenPose = pickFrom(
        ['fallen_front', 'fallen_side_left', 'fallen_side_right', 'angled_topple'],
        rng
      );
      const damagePreset = pickFrom(
        ['dented_crushed', 'rusted_base', 'warped_frame'],
        rng
      );
      return {
        fallenPose,
        damagePreset,
        hasDetachedDrawer: rng() < 0.78,
        detachedDrawerSign: rng() < 0.5 ? -1 : 1,
        hasSpilledPapers: rng() < 0.85,
        cabinetTint: 0.86 + rng() * 0.22,
      };
    }

    case PROP_TYPES.STORAGE_LOCKER: {
      const damagePreset = pickFrom(
        ['standard', 'dented_industrial', 'corroded_base', 'stripped'],
        rng
      );
      const doorState = pickFrom(
        [
          'left_ajar',
          'right_ajar',
          'both_ajar',
          'left_wide_open',
          'right_crooked_hanging',
          'both_closed',
          'one_detached',
        ],
        rng
      );
      let leftDoorPresent = true;
      let rightDoorPresent = true;
      let leftDoorAngle = 0.03;
      let rightDoorAngle = 0.03;
      let leftDoorCrooked = false;
      let rightDoorCrooked = false;
      if (doorState === 'left_ajar') {
        leftDoorAngle = 0.34 + rng() * 0.25;
      } else if (doorState === 'right_ajar') {
        rightDoorAngle = 0.34 + rng() * 0.25;
      } else if (doorState === 'both_ajar') {
        leftDoorAngle = 0.28 + rng() * 0.28;
        rightDoorAngle = 0.24 + rng() * 0.28;
      } else if (doorState === 'left_wide_open') {
        leftDoorAngle = 0.92 + rng() * 0.35;
      } else if (doorState === 'right_crooked_hanging') {
        rightDoorAngle = 0.42 + rng() * 0.28;
        rightDoorCrooked = true;
      } else if (doorState === 'one_detached') {
        if (rng() < 0.5) {
          leftDoorPresent = false;
          rightDoorAngle = 0.22 + rng() * 0.2;
        } else {
          rightDoorPresent = false;
          leftDoorAngle = 0.22 + rng() * 0.2;
        }
      }
      return {
        damagePreset,
        doorState,
        layoutMode: isCorner ? 'corner_supported' : 'wall_backed',
        isOverturned: false,
        poseFamily: 'upright',
        leftDoorPresent,
        rightDoorPresent,
        leftDoorAngle,
        rightDoorAngle,
        leftDoorCrooked,
        rightDoorCrooked,
        contentPreset: pickFrom(
          ['storage_boxes', 'work_gear', 'binder_stack', 'sparse_rags'],
          rng
        ),
        lockerTint: 0.88 + rng() * 0.2,
      };
    }

    case PROP_TYPES.STORAGE_SHELF: {
      const structuralPreset = pickFrom(
        ['intact_industrial', 'sagging_mid_tier', 'tilted_frame', 'partially_collapsed'],
        rng
      );
      const wearPreset = pickFrom(
        ['aged_galvanized', 'rusted_warehouse', 'painted_slate'],
        rng
      );
      const contentDensity = pickFrom(
        ['stocked', 'moderate', 'sparse', 'empty_stripped'],
        rng
      );
      const contentTheme = pickFrom(
        ['crate_parts', 'archive_boxes', 'maintenance_cans', 'mixed_industrial'],
        rng
      );
      const spillArrangement =
        contentDensity === 'empty_stripped'
          ? 'none'
          : pickFrom(['none', 'none', 'floor_boxes', 'scattered_cans'], rng);
      return {
        structuralPreset,
        wearPreset,
        contentDensity,
        contentTheme,
        spillArrangement,
        layoutMode: isCorner ? 'corner_supported' : 'wall_backed',
        isOverturned: false,
        poseFamily: 'upright',
        shelfTint: 0.88 + rng() * 0.2,
      };
    }

    case PROP_TYPES.INDUSTRIAL_BARREL: {
      const isOverturned = rng() < 0.2;
      const finishPreset = pickFrom(
        ['hazard_rust', 'slate_blue', 'oil_black', 'olive_drab', 'yellow_caution'],
        rng
      );
      const damagePreset = pickFrom(
        ['intact_weathered', 'dented_rim', 'creased_body', 'crushed_side_panel'],
        rng
      );
      const lidState = isOverturned
        ? pickFrom(['sealed', 'detached_lid', 'open_top'], rng)
        : pickFrom(['sealed', 'bung_open', 'cracked_lid', 'detached_lid', 'open_top'], rng);
      const leakagePreset = pickFrom(
        ['none', 'none', 'dark_oil_puddle', 'rust_sludge_seep', 'chemical_stain'],
        rng
      );
      return {
        finishPreset,
        damagePreset,
        lidState,
        leakagePreset,
        isOverturned,
        poseFamily: isOverturned ? 'overturned' : 'upright',
        layoutMode: isOverturned
          ? 'overturned_wall'
          : isCorner
            ? 'corner_supported'
            : 'upright_wall',
        barrelTint: 0.88 + rng() * 0.22,
      };
    }

    case PROP_TYPES.WOODEN_CRATE: {
      const variant = pickFrom(
        ['intact_banded', 'pried_lid', 'broken_slats', 'open_cargo', 'crushed_corner'],
        rng
      );
      const lidState =
        variant === 'open_cargo'
          ? 'missing'
          : variant === 'pried_lid'
            ? 'ajar_angled'
            : pickFrom(['nailed_shut', 'ajar_angled', 'detached_beside'], rng);
      const cargoPreset =
        lidState === 'nailed_shut'
          ? 'empty'
          : pickFrom(['metal_parts', 'wrapped_bundles', 'bottles_cans', 'straw_debris'], rng);
      return {
        variant,
        lidState,
        cargoPreset,
        crateTint: 0.88 + rng() * 0.22,
      };
    }

    case PROP_TYPES.TOOLBOX: {
      const finishPreset = pickFrom(
        ['oxidized_red', 'industrial_blue', 'weathered_steel', 'olive_metal'],
        rng
      );
      const lidState = pickFrom(
        ['closed_latched', 'ajar_cracked', 'open_hinged', 'broken_lid'],
        rng
      );
      const handleState = pickFrom(['folded', 'upright', 'bent'], rng);
      const latchState =
        lidState === 'closed_latched'
          ? 'intact'
          : pickFrom(['unlatched', 'broken'], rng);
      return {
        finishPreset,
        lidState,
        handleState,
        latchState,
        hasDividerTray: lidState === 'open_hinged' || rng() < 0.65,
        hasSpilledTools: lidState !== 'closed_latched' && rng() < 0.55,
        toolboxTint: 0.9 + rng() * 0.18,
      };
    }

    case PROP_TYPES.ELECTRICAL_PANEL: {
      const mountingState = pickFrom(
        ['flush_mounted', 'flush_mounted', 'slightly_crooked', 'loose_bottom_anchor'],
        rng
      );
      const doorState = pickFrom(
        ['closed_locked', 'ajar', 'wide_open', 'hanging_crooked', 'detached_missing'],
        rng
      );
      const doorPresent = doorState !== 'detached_missing';
      const doorAngle =
        doorState === 'closed_locked'
          ? 0.01
          : doorState === 'ajar'
            ? 0.36 + rng() * 0.25
            : doorState === 'wide_open'
              ? 1.15 + rng() * 0.45
              : doorState === 'hanging_crooked'
                ? 0.52 + rng() * 0.35
                : 0;
      // Keep well below Android's WALL_HEIGHT = 3.0m (panel height ~0.78m, top <= 2.15m)
      const maxMountY = Math.min(1.62, WALL_HEIGHT - 1.15);
      const mountHeight = 1.44 + rng() * Math.max(0.08, maxMountY - 1.44);
      return {
        mountingState,
        doorState,
        doorPresent,
        doorAngle,
        doorCrooked: doorState === 'hanging_crooked',
        interiorState: pickFrom(
          ['intact_breakers', 'scorched_busbar', 'stripped_module', 'tangled_leads'],
          rng
        ),
        wiringState: pickFrom(
          ['intact_conduit', 'dangling_wires', 'sheared_bottom_conduit'],
          rng
        ),
        mountHeight,
        panelTint: 0.9 + rng() * 0.18,
      };
    }

    case PROP_TYPES.DEBRIS_PILE: {
      const compositionTheme = pickFrom(
        [
          'broken_concrete_plaster',
          'rebar_reinforced_masonry',
          'mixed_structural_scree',
          'crushed_cinderblock',
        ],
        rng
      );
      const spreadPattern = isCorner
        ? 'corner_heap'
        : pickFrom(['wall_drift', 'lobe_scatter'], rng);
      const densityPreset = pickFrom(['light', 'medium', 'heavy'], rng);
      const turnSign = rng() < 0.5 ? -1 : 1;
      const clusterVariant = Math.floor(rng() * 6);
      return {
        compositionTheme,
        spreadPattern,
        densityPreset,
        turnSign,
        clusterVariant,
        debrisTint: 0.88 + rng() * 0.2,
      };
    }

    default:
      return {};
  }
}

/**
 * Computes valid lateral offset range along `wallDir` inside cell `(row, col)`
 * so the prop avoids perpendicular side walls, structural pilasters, and open
 * corridor corners.
 */
function computeWallLateralBounds(grid, row, col, wallDir, halfAlongWall) {
  const halfCell = CELL_SIZE * 0.5;
  // Positive tangent direction in grid coords:
  // north: tangentX = +1 => dCol +1 (east)
  // south: tangentX = -1 => dCol -1 (west)
  // west:  tangentZ = -1 => dRow -1 (north)
  // east:  tangentZ = +1 => dRow +1 (south)
  const posCol = col + wallDir.tangentX;
  const posRow = row + wallDir.tangentZ;
  const negCol = col - wallDir.tangentX;
  const negRow = row - wallDir.tangentZ;

  const posSideIsWall = isWallCell(grid, posRow, posCol);
  const negSideIsWall = isWallCell(grid, negRow, negCol);

  // Check diagonal corners behind the backing wall to detect pilasters / open edges
  const posCornerWall = isWallCell(grid, posRow + wallDir.dRow, posCol + wallDir.dCol);
  const negCornerWall = isWallCell(grid, negRow + wallDir.dRow, negCol + wallDir.dCol);

  const posMargin = posSideIsWall
    ? Math.max(SIDE_WALL_MARGIN, PILASTER_CORNER_MARGIN)
    : posCornerWall
      ? PILASTER_CORNER_MARGIN
      : OPEN_CORNER_MARGIN;
  const negMargin = negSideIsWall
    ? Math.max(SIDE_WALL_MARGIN, PILASTER_CORNER_MARGIN)
    : negCornerWall
      ? PILASTER_CORNER_MARGIN
      : OPEN_CORNER_MARGIN;

  const minT = -halfCell + negMargin + halfAlongWall;
  const maxT = halfCell - posMargin - halfAlongWall;
  return { minT, maxT, valid: minT <= maxT + 1e-4 };
}

/**
 * Checks whether a candidate placement's world OBBs clear walls, pilasters,
 * corridor passage width (`>= 1.90m`), and already-placed props.
 */
function validateCandidatePlacement(
  maze,
  descriptor,
  placedEntries,
  spec
) {
  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const cellWorld = gridToWorld(descriptor.row, descriptor.col, maze);
  if (!cellWorld) return null;

  const worldShapes = buildPropWorldShapes(maze, descriptor);
  const checkShapes =
    worldShapes.length > 0
      ? worldShapes
      : [
          {
            cx: cellWorld.x + (descriptor.offsetX || 0),
            cz: cellWorld.z + (descriptor.offsetZ || 0),
            yaw: descriptor.rotationYaw || 0,
            ux: Math.cos(descriptor.rotationYaw || 0),
            uz: -Math.sin(descriptor.rotationYaw || 0),
            vx: Math.sin(descriptor.rotationYaw || 0),
            vz: Math.cos(descriptor.rotationYaw || 0),
            halfW: spec.halfW * (descriptor.scale || 1),
            halfD: spec.halfD * (descriptor.scale || 1),
            minX:
              cellWorld.x +
              (descriptor.offsetX || 0) -
              spec.halfW * (descriptor.scale || 1),
            maxX:
              cellWorld.x +
              (descriptor.offsetX || 0) +
              spec.halfW * (descriptor.scale || 1),
            minZ:
              cellWorld.z +
              (descriptor.offsetZ || 0) -
              spec.halfD * (descriptor.scale || 1),
            maxZ:
              cellWorld.z +
              (descriptor.offsetZ || 0) +
              spec.halfD * (descriptor.scale || 1),
          },
        ];

  const cellLeft = cellWorld.x - CELL_SIZE * 0.5;
  const cellRight = cellWorld.x + CELL_SIZE * 0.5;
  const cellTop = cellWorld.z - CELL_SIZE * 0.5;
  const cellBottom = cellWorld.z + CELL_SIZE * 0.5;

  const northWall = isWallCell(grid, descriptor.row - 1, descriptor.col);
  const southWall = isWallCell(grid, descriptor.row + 1, descriptor.col);
  const westWall = isWallCell(grid, descriptor.row, descriptor.col - 1);
  const eastWall = isWallCell(grid, descriptor.row, descriptor.col + 1);

  for (let s = 0; s < checkShapes.length; s += 1) {
    const sh = checkShapes[s];
    // Stay inside walkable host cell bounds against adjacent walls
    const wallPad = spec.wallMounted ? 0.0 : 0.015;
    if (northWall && sh.minZ < cellTop + wallPad) return null;
    if (southWall && sh.maxZ > cellBottom - wallPad) return null;
    if (westWall && sh.minX < cellLeft + wallPad) return null;
    if (eastWall && sh.maxX > cellRight - wallPad) return null;

    // Never bleed out of outer maze bounds
    if (
      descriptor.row <= 0 ||
      descriptor.row >= rows - 1 ||
      descriptor.col <= 0 ||
      descriptor.col >= cols - 1
    ) {
      return null;
    }

    // Pilaster clearance
    if (
      overlapsNearbyPilasterOBB(
        maze,
        sh.cx,
        sh.cz,
        sh.ux,
        sh.uz,
        sh.vx,
        sh.vz,
        sh.halfW,
        sh.halfD,
        spec.wallMounted ? 0.02 : 0.03
      )
    ) {
      return null;
    }

    // Corridor passage width >= 1.90m for all blocking props
    if (spec.blocking) {
      if (northWall && southWall) {
        const gapNorth = sh.minZ - cellTop;
        const gapSouth = cellBottom - sh.maxZ;
        if (Math.max(gapNorth, gapSouth) < MIN_CORRIDOR_PASSAGE_WIDTH) {
          return null;
        }
      }
      if (westWall && eastWall) {
        const gapWest = sh.minX - cellLeft;
        const gapEast = cellRight - sh.maxX;
        if (Math.max(gapWest, gapEast) < MIN_CORRIDOR_PASSAGE_WIDTH) {
          return null;
        }
      }
    }

    // Check against previously placed props
    for (let i = 0; i < placedEntries.length; i += 1) {
      const other = placedEntries[i];
      if (!other) continue;
      // Large furniture spacing guard
      if (spec.isLarge && other.spec?.isLarge) {
        const dCenter = Math.hypot(sh.cx - other.worldX, sh.cz - other.worldZ);
        if (dCenter < LARGE_PROP_MIN_GAP_M) {
          return null;
        }
      }
      // Electrical panels can coexist above floor debris, but never overlap other electrical panels or tall lockers/cabinets/shelves
      if (
        descriptor.type === PROP_TYPES.ELECTRICAL_PANEL &&
        other.descriptor.type === PROP_TYPES.DEBRIS_PILE
      ) {
        continue;
      }
      if (
        descriptor.type === PROP_TYPES.DEBRIS_PILE &&
        other.descriptor.type === PROP_TYPES.ELECTRICAL_PANEL
      ) {
        continue;
      }

      const otherShapes = other.worldShapes || [];
      for (let o = 0; o < otherShapes.length; o += 1) {
        const osh = otherShapes[o];
        if (
          obbsOverlapXZ(
            sh.cx,
            sh.cz,
            sh.ux,
            sh.uz,
            sh.vx,
            sh.vz,
            sh.halfW,
            sh.halfD,
            osh.cx,
            osh.cz,
            osh.ux,
            osh.uz,
            osh.vx,
            osh.vz,
            osh.halfW,
            osh.halfD,
            PROP_PAIR_SEPARATION_MARGIN
          )
        ) {
          return null;
        }
      }
    }
  }

  return {
    descriptor,
    spec,
    worldShapes: checkShapes,
    worldX: cellWorld.x + (descriptor.offsetX || 0),
    worldZ: cellWorld.z + (descriptor.offsetZ || 0),
  };
}

/**
 * Attempts to construct a valid wall-aligned placement for `propType` in cell
 * `(row, col)` across its available wall neighbors.
 */
function tryBuildPropPlacement(
  maze,
  row,
  col,
  propType,
  wallNeighbors,
  rng,
  placedEntries,
  propId
) {
  const spec = PROP_PLACEMENT_SPECS[propType];
  if (!spec || !Array.isArray(wallNeighbors) || wallNeighbors.length === 0) {
    return null;
  }

  const orderedWalls = shuffleWithRng([...wallNeighbors], rng);
  const halfCell = CELL_SIZE * 0.5;

  for (let wIdx = 0; wIdx < orderedWalls.length; wIdx += 1) {
    const wallDir = orderedWalls[wIdx];
    const scale = spec.scaleMin + rng() * (spec.scaleMax - spec.scaleMin);
    const meta = buildPropVariantMetadata(propType, rng, wallDir, wallNeighbors);
    const shapes = getPropColliderShapes(propType, meta);

    // Derive effective half-extents along wall (W) and depth from wall (D)
    const primaryShape = shapes[0] || { halfW: spec.halfW, halfD: spec.halfD };
    const effHalfW = (primaryShape.halfW || spec.halfW) * scale;
    const effHalfD = (primaryShape.halfD || spec.halfD) * scale;

    const yawJitter =
      spec.yawJitter > 0 ? (rng() * 2 - 1) * spec.yawJitter : 0;
    const rotationYaw = wallDir.yaw + yawJitter;

    // Conservative rotated bounding footprint along tangent & normal axes
    const cosJ = Math.abs(Math.cos(yawJitter));
    const sinJ = Math.abs(Math.sin(yawJitter));
    const rotHalfAlongWall = cosJ * effHalfW + sinJ * effHalfD;
    const rotHalfFromWall = sinJ * effHalfW + cosJ * effHalfD;

    const latBounds = computeWallLateralBounds(
      maze.grid,
      row,
      col,
      wallDir,
      rotHalfAlongWall
    );
    if (!latBounds.valid) {
      continue;
    }

    // Try up to 3 lateral positions (deterministic roll, then center, then midpoint)
    const clampedMin = Math.min(latBounds.minT, latBounds.maxT);
    const clampedMax = Math.max(latBounds.minT, latBounds.maxT);
    const randomLat =
      clampedMin + rng() * Math.max(0, clampedMax - clampedMin);
    const centerLat = clamp(0, clampedMin, clampedMax);
    const altLat = (clampedMin + clampedMax) * 0.5;
    const lateralAttempts = [randomLat, centerLat, altLat];

    const distFromCellCenter =
      halfCell - spec.wallGap - rotHalfFromWall;
    if (distFromCellCenter < 0.05) {
      continue;
    }

    for (let a = 0; a < lateralAttempts.length; a += 1) {
      const lat = lateralAttempts[a];
      const offsetX =
        -wallDir.inwardX * distFromCellCenter + wallDir.tangentX * lat;
      const offsetZ =
        -wallDir.inwardZ * distFromCellCenter + wallDir.tangentZ * lat;

      const descriptor = {
        id: propId,
        type: propType,
        row,
        col,
        wallSide: wallDir.side,
        wallMounted: Boolean(spec.wallMounted),
        blocking: Boolean(spec.blocking && !NON_BLOCKING_PROP_TYPES.has(propType)),
        offsetX,
        offsetZ,
        rotationYaw,
        scale,
        shapes,
        ...meta,
      };

      const validated = validateCandidatePlacement(
        maze,
        descriptor,
        placedEntries,
        spec
      );
      if (validated) {
        return validated;
      }
    }
  }

  return null;
}

/**
 * Resolves the target prop count from density tier and reachable walkable cells.
 */
function resolveTargetPropCount(density, walkableCount) {
  const normalizedDensity =
    density === 'light' || density === 'heavy' ? density : 'medium';
  const budgetCap =
    PROP_COUNTS_BY_DENSITY[normalizedDensity] || PROP_COUNTS_BY_DENSITY.medium;
  const ratio =
    DENSITY_WALKABLE_RATIO[normalizedDensity] || DENSITY_WALKABLE_RATIO.medium;
  const areaScaled = Math.max(8, Math.floor(walkableCount * ratio));
  return Math.min(budgetCap, areaScaled);
}

/**
 * Deterministically places environmental props (#1–12) throughout `maze`.
 * Returns an array of serializable prop descriptors.
 */
export function placeEnvironmentalProps(maze, options = {}) {
  if (!maze?.grid || !maze?.start || !maze?.exit) {
    return [];
  }

  const reachInfo = exploreReachableCells(maze.grid, maze.start);
  if (!reachInfo.valid || reachInfo.distances.size <= 4) {
    return [];
  }

  const walkableCount = reachInfo.distances.size;
  const density = options?.density || maze?.propDensity || 'medium';
  const targetCount = Number.isFinite(options?.targetCount)
    ? Math.max(0, Math.floor(options.targetCount))
    : resolveTargetPropCount(density, walkableCount);

  if (targetCount <= 0) {
    return [];
  }

  const rng = createRng(`${maze.seed ?? 0}-props-v1`);

  // Hard exclude start, exit, and immediate 1-cell buffer around start & exit
  // so elevator ramps, telescoping doors, and arrival thresholds remain clear.
  const excludedKeys = new Set();
  const protectZone = (cell) => {
    if (!cell || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) return;
    excludedKeys.add(`${cell.row},${cell.col}`);
    for (let i = 0; i < ORTHOGONAL_NEIGHBORS.length; i += 1) {
      const nb = ORTHOGONAL_NEIGHBORS[i];
      excludedKeys.add(`${cell.row + nb.dRow},${cell.col + nb.dCol}`);
    }
  };
  protectZone(maze.start);
  protectZone(maze.exit);

  // Coexistence avoidance: avoid placing blocking props on collectible, keycard,
  // hazard, hiding spot, or explicitly excluded cells.
  const collectibleSource = options?.collectibles || maze.collectibles;
  const keycardList = Array.isArray(options?.keycards)
    ? options.keycards
    : maze.keycards;
  const hazardList = Array.isArray(options?.hazards)
    ? options.hazards
    : maze.hazards;
  const hidingList = Array.isArray(options?.hidingSpots)
    ? options.hidingSpots
    : maze.hidingSpots;

  addExcludedCellList(excludedKeys, keycardList);
  addExcludedCellList(excludedKeys, collectibleSource?.items);
  addExcludedCellList(excludedKeys, collectibleSource?.coins);
  addExcludedCellList(excludedKeys, collectibleSource?.powerUps);
  addExcludedCellList(excludedKeys, maze.flareAmmo);
  addExcludedCellList(excludedKeys, hazardList);
  addExcludedCellList(excludedKeys, hidingList);
  addExcludedCellList(excludedKeys, options?.excludedCells);

  // Soft-avoid cells immediately adjacent to keycards/collectibles in pass 0
  const softAvoidKeys = new Set();
  const markSoftAround = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!item || !Number.isInteger(item.row) || !Number.isInteger(item.col)) {
        continue;
      }
      for (let n = 0; n < ORTHOGONAL_NEIGHBORS.length; n += 1) {
        const nb = ORTHOGONAL_NEIGHBORS[n];
        softAvoidKeys.add(`${item.row + nb.dRow},${item.col + nb.dCol}`);
      }
    }
  };
  markSoftAround(keycardList);

  const primaryPool = [];
  const fallbackPool = [];
  const candidateMap = new Map();

  reachInfo.distances.forEach((dist, key) => {
    if (excludedKeys.has(key) || dist < 2) return;
    const { row, col } = parseKey(key);
    if (maze.grid[row]?.[col] !== CELL_TYPES.PATH) return;
    const wallNeighbors = getValidWallNeighbors(maze.grid, row, col);
    if (wallNeighbors.length === 0) return;

    const entry = { key, row, col, dist, wallNeighbors };
    candidateMap.set(key, entry);
    if (softAvoidKeys.has(key)) {
      fallbackPool.push(entry);
    } else {
      primaryPool.push(entry);
    }
  });

  primaryPool.sort((a, b) => a.dist - b.dist || a.row - b.row || a.col - b.col);
  fallbackPool.sort((a, b) => a.dist - b.dist || a.row - b.row || a.col - b.col);

  const orderedCandidates = [
    ...shuffleWithRng(primaryPool, rng),
    ...shuffleWithRng(fallbackPool, rng),
  ];

  const placedEntries = [];
  const usedKeys = new Set();

  // Pass 0: balanced spacing (<2 neighbors in 3x3 pocket) + contextual companion clustering
  // Pass 1: relax local cluster limit only if needed to meet density target
  for (let pass = 0; pass < 2 && placedEntries.length < targetCount; pass += 1) {
    for (
      let cursor = 0;
      cursor < orderedCandidates.length && placedEntries.length < targetCount;
      cursor += 1
    ) {
      const candidate = orderedCandidates[cursor];
      if (usedKeys.has(candidate.key)) continue;

      if (
        pass === 0 &&
        countLocalClusterNeighbors(usedKeys, candidate.row, candidate.col) >= 2
      ) {
        continue;
      }

      const propType = pickWeightedProp(rng);
      const built = tryBuildPropPlacement(
        maze,
        candidate.row,
        candidate.col,
        propType,
        candidate.wallNeighbors,
        rng,
        placedEntries,
        `prop-${propType}-${candidate.row}-${candidate.col}-${placedEntries.length}`
      );
      if (!built) continue;

      usedKeys.add(candidate.key);
      placedEntries.push(built);

      // Contextual companion clustering (~35% chance on isolated primary props)
      if (
        pass === 0 &&
        placedEntries.length < targetCount &&
        countLocalClusterNeighbors(usedKeys, candidate.row, candidate.col) === 0 &&
        rng() < 0.35
      ) {
        const shuffledNeighbors = shuffleWithRng([...ORTHOGONAL_NEIGHBORS], rng);
        const preferredCompanions = PROP_PLACEMENT_SPECS[propType]?.companions || null;

        for (let nIdx = 0; nIdx < shuffledNeighbors.length; nIdx += 1) {
          const nDir = shuffledNeighbors[nIdx];
          const nr = candidate.row + nDir.dRow;
          const nc = candidate.col + nDir.dCol;
          const nKey = `${nr},${nc}`;
          const nCandidate = candidateMap.get(nKey);
          if (!nCandidate || usedKeys.has(nKey) || softAvoidKeys.has(nKey)) {
            continue;
          }
          if (countLocalClusterNeighbors(usedKeys, nr, nc) >= 2) {
            continue;
          }

          const secondaryType = pickWeightedProp(rng, preferredCompanions);
          const companion = tryBuildPropPlacement(
            maze,
            nr,
            nc,
            secondaryType,
            nCandidate.wallNeighbors,
            rng,
            placedEntries,
            `prop-cluster-${secondaryType}-${nr}-${nc}-${placedEntries.length}`
          );
          if (companion) {
            usedKeys.add(nKey);
            placedEntries.push(companion);
            break;
          }
        }
      }
    }
  }

  return placedEntries.map((item) => item.descriptor);
}

/**
 * Places environmental props and returns `{ props, report }` with per-type
 * quantities, wave-interleaved Auto budgets, manual placement validation,
 * preference sorting with strict/fallback control, and `preferencesByType`.
 */
export function placeEnvironmentalPropsWithReport(maze, options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const explicitPlacements = Array.isArray(safeOptions.placements)
    ? safeOptions.placements
    : [];
  const hasOverrides = Boolean(
    safeOptions.perTypeQuantities ||
      Array.isArray(safeOptions.enabledTypes) ||
      safeOptions.placementPreferences ||
      explicitPlacements.length > 0 ||
      Number.isInteger(safeOptions.globalMax)
  );

  if (!hasOverrides) {
    const props = placeEnvironmentalProps(maze, safeOptions);
    const placedByType = {};
    for (let i = 0; i < props.length; i += 1) {
      const t = props[i].type;
      placedByType[t] = (placedByType[t] || 0) + 1;
    }
    return {
      props,
      report: {
        requestedTotal: props.length,
        placedTotal: props.length,
        missingTotal: 0,
        requestedByType: { ...placedByType },
        placedByType,
        missingByType: {},
        preferencesByType: {},
        failures: [],
        fullySatisfied: true,
      },
    };
  }

  const enabledTypes = Array.isArray(safeOptions.enabledTypes)
    ? Array.from(
        new Set(safeOptions.enabledTypes.filter((t) => VALID_PROP_TYPE_SET.has(t)))
      )
    : Object.values(PROP_TYPES);

  if (
    !maze?.grid ||
    !maze?.start ||
    !maze?.exit ||
    (enabledTypes.length === 0 && explicitPlacements.length === 0)
  ) {
    return {
      props: [],
      report: {
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        requestedByType: {},
        placedByType: {},
        missingByType: {},
        preferencesByType: {},
        failures: [],
        fullySatisfied: true,
      },
    };
  }

  const reachInfo = exploreReachableCells(maze.grid, maze.start);
  const rows = maze.grid.length;
  const cols = maze.grid[0]?.length || 0;
  const rng = createRng(`${maze.seed ?? 0}-props-custom-v1`);

  const excludedKeys = new Set();
  const protectZone = (cell) => {
    if (!cell || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) return;
    excludedKeys.add(`${cell.row},${cell.col}`);
    for (let i = 0; i < ORTHOGONAL_NEIGHBORS.length; i += 1) {
      const nb = ORTHOGONAL_NEIGHBORS[i];
      excludedKeys.add(`${cell.row + nb.dRow},${cell.col + nb.dCol}`);
    }
  };
  protectZone(maze.start);
  protectZone(maze.exit);

  const collectibleSource = safeOptions.collectibles || maze.collectibles;
  const keycardList = Array.isArray(safeOptions.keycards)
    ? safeOptions.keycards
    : maze.keycards;
  const hazardList = Array.isArray(safeOptions.hazards)
    ? safeOptions.hazards
    : maze.hazards;
  const hidingList = Array.isArray(safeOptions.hidingSpots)
    ? safeOptions.hidingSpots
    : maze.hidingSpots;

  addExcludedCellList(excludedKeys, keycardList);
  addExcludedCellList(excludedKeys, collectibleSource?.items);
  addExcludedCellList(excludedKeys, collectibleSource?.coins);
  addExcludedCellList(excludedKeys, collectibleSource?.powerUps);
  addExcludedCellList(excludedKeys, maze.flareAmmo);
  addExcludedCellList(excludedKeys, hazardList);
  addExcludedCellList(excludedKeys, hidingList);
  addExcludedCellList(excludedKeys, safeOptions.excludedCells);

  const staticEntities = [
    ...(Array.isArray(hazardList) ? hazardList : []),
    ...(Array.isArray(keycardList) ? keycardList : []),
    ...(Array.isArray(collectibleSource?.items) ? collectibleSource.items : []),
    ...(Array.isArray(hidingList) ? hidingList : []),
  ];

  const candidates = [];
  reachInfo.distances.forEach((dist, key) => {
    if (excludedKeys.has(key) || dist < 1) return;
    const { row, col } = parseKey(key);
    if (maze.grid[row]?.[col] !== CELL_TYPES.PATH) return;
    const wallNeighbors = getValidWallNeighbors(maze.grid, row, col);
    if (wallNeighbors.length === 0) return;
    candidates.push({ key, row, col, dist, wallNeighbors });
  });
  candidates.sort((a, b) => a.dist - b.dist || a.row - b.row || a.col - b.col);
  const shuffledCandidates = shuffleWithRng(candidates, rng);

  const density = safeOptions.density || maze?.propDensity || 'medium';
  const densityCap =
    PROP_COUNTS_BY_DENSITY[density] || PROP_COUNTS_BY_DENSITY.medium;
  const globalMax = Number.isInteger(safeOptions.globalMax)
    ? Math.max(0, safeOptions.globalMax)
    : 120;
  const autoBudget = Math.min(
    densityCap,
    globalMax,
    Math.max(
      enabledTypes.length,
      Math.floor(reachInfo.distances.size * 0.35)
    )
  );

  const perTypeQuantities = safeOptions.perTypeQuantities || {};
  const explicitZeroTypes = new Set();
  const requestedByType = {};

  for (let i = 0; i < enabledTypes.length; i += 1) {
    const t = enabledTypes[i];
    const hasExplicit =
      perTypeQuantities[t] !== undefined && perTypeQuantities[t] !== null;
    if (hasExplicit) {
      const q = Math.max(0, Math.floor(Number(perTypeQuantities[t]) || 0));
      requestedByType[t] = q;
      if (q === 0) explicitZeroTypes.add(t);
    }
  }

  const autoTypes = enabledTypes.filter(
    (t) => perTypeQuantities[t] === undefined || perTypeQuantities[t] === null
  );
  if (autoTypes.length > 0) {
    const explicitSum = Object.values(requestedByType).reduce((s, v) => s + v, 0);
    const remainingAuto = Math.max(
      autoTypes.length,
      Math.min(globalMax, autoBudget) - explicitSum
    );
    const perAutoBase = Math.max(1, Math.floor(remainingAuto / autoTypes.length));
    let remainder = Math.max(0, remainingAuto - perAutoBase * autoTypes.length);
    for (let i = 0; i < autoTypes.length; i += 1) {
      const t = autoTypes[i];
      requestedByType[t] = perAutoBase + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    }
  }

  // Clamp total targetSlots strictly at globalMax using wave interleaving
  const targetSlots = [];
  const maxPerType = Math.max(0, ...Object.values(requestedByType), 0);
  for (let wave = 0; wave < maxPerType && targetSlots.length < globalMax; wave += 1) {
    for (let i = 0; i < enabledTypes.length && targetSlots.length < globalMax; i += 1) {
      const t = enabledTypes[i];
      if (wave < (requestedByType[t] || 0)) {
        targetSlots.push(t);
      }
    }
  }
  // Synchronize requestedByType to capped slots
  const cappedRequestedByType = {};
  for (let i = 0; i < enabledTypes.length; i += 1) {
    cappedRequestedByType[enabledTypes[i]] = 0;
  }
  for (let i = 0; i < targetSlots.length; i += 1) {
    cappedRequestedByType[targetSlots[i]] =
      (cappedRequestedByType[targetSlots[i]] || 0) + 1;
  }

  const prefs = safeOptions.placementPreferences || {};
  const allowFallback = Boolean(safeOptions.allowFallback);
  const placedEntries = [];
  const usedKeys = new Set();
  const placedByType = Object.fromEntries(enabledTypes.map((t) => [t, 0]));
  const prefStats = {};
  for (let i = 0; i < enabledTypes.length; i += 1) {
    const t = enabledTypes[i];
    prefStats[t] = {
      preference: prefs[t] || safeOptions.placementPreference || 'auto',
      requested: cappedRequestedByType[t] || 0,
      achievedCount: 0,
      fallbackCount: 0,
      failedCount: 0,
    };
  }
  const failures = [];

  const startKey = `${maze.start.row},${maze.start.col}`;
  const exitKey = `${maze.exit.row},${maze.exit.col}`;

  // 1. Place explicit manual prop placements first
  for (let i = 0; i < explicitPlacements.length; i += 1) {
    const req = explicitPlacements[i];
    const propType = req?.type;
    if (
      !req ||
      !propType ||
      !VALID_PROP_TYPE_SET.has(propType) ||
      !Number.isInteger(req.row) ||
      !Number.isInteger(req.col)
    ) {
      failures.push({
        type: propType || null,
        row: req?.row,
        col: req?.col,
        manualId: req?.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: !propType || !VALID_PROP_TYPE_SET.has(propType)
          ? 'unsupported_prop_type'
          : 'invalid_manual_coordinates',
      });
      continue;
    }

    if (explicitZeroTypes.has(propType)) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'quantity_zero_conflict',
      });
      continue;
    }

    const key = `${req.row},${req.col}`;
    if (req.row <= 0 || req.row >= rows - 1 || req.col <= 0 || req.col >= cols - 1) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'out_of_bounds',
      });
      continue;
    }

    if (key === startKey || key === exitKey) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'start_or_exit_cell',
      });
      continue;
    }

    if (maze.grid[req.row]?.[req.col] !== CELL_TYPES.PATH) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'wall_cell',
      });
      continue;
    }

    if (usedKeys.has(key)) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'duplicate_manual_coordinate',
      });
      continue;
    }

    if (excludedKeys.has(key)) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'entity_collision',
      });
      continue;
    }

    const wallNeighbors = getValidWallNeighbors(maze.grid, req.row, req.col);
    if (wallNeighbors.length === 0) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'no_adjacent_wall',
      });
      continue;
    }

    const built = tryBuildPropPlacement(
      maze,
      req.row,
      req.col,
      propType,
      wallNeighbors,
      rng,
      placedEntries,
      `prop-${propType}-${req.row}-${req.col}-${placedEntries.length}`
    );
    if (!built) {
      failures.push({
        type: propType,
        row: req.row,
        col: req.col,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'no_valid_wall_clearance',
      });
      continue;
    }

    const manualPref =
      req.placementPreference || prefs[propType] || 'manual';
    built.descriptor.isManual = true;
    built.descriptor.placementOrigin = 'manual';
    built.descriptor.manualId = req.id || null;
    built.descriptor.placementPreference = manualPref;

    placedEntries.push(built);
    usedKeys.add(key);
    placedByType[propType] = (placedByType[propType] || 0) + 1;
    if (!enabledTypes.includes(propType)) {
      enabledTypes.push(propType);
    }
    const remIdx = targetSlots.indexOf(propType);
    if (remIdx !== -1) {
      targetSlots.splice(remIdx, 1);
    } else {
      cappedRequestedByType[propType] = (cappedRequestedByType[propType] || 0) + 1;
    }
    if (!prefStats[propType]) {
      prefStats[propType] = {
        preference: manualPref,
        requested: cappedRequestedByType[propType] || 0,
        achievedCount: 0,
        fallbackCount: 0,
        failedCount: 0,
      };
    } else {
      prefStats[propType].requested = cappedRequestedByType[propType] || 0;
    }
    prefStats[propType].achievedCount += 1;
  }

  // 2. Automatic placement for remaining slots
  for (let i = 0; i < targetSlots.length; i += 1) {
    const propType = targetSlots[i];
    const stat = prefStats[propType];
    const pref = stat?.preference || 'auto';
    const available = shuffledCandidates.filter((c) => !usedKeys.has(c.key));

    let orderedPool = available;
    let preferredCount = available.length;
    let fallbackUsedFromSort = false;
    let prefFailureReason = null;

    if (pref !== 'auto' && available.length > 0) {
      const sorted = sortCandidatesByPreference(available, pref, {
        grid: maze.grid,
        rows,
        cols,
        start: maze.start,
        exit: maze.exit,
        maxDistance: reachInfo.maxDistance,
        placedInstances: placedEntries
          .filter((p) => p.descriptor.type === propType)
          .map((p) => p.descriptor),
        allEntities: [
          ...staticEntities,
          ...placedEntries.map((p) => p.descriptor),
        ],
        allowFallback,
      });
      orderedPool = sorted.sortedCandidates;
      preferredCount = sorted.preferredCount;
      fallbackUsedFromSort = sorted.fallbackUsed;
      prefFailureReason = sorted.reason || null;
    }

    if (orderedPool.length === 0) {
      if (stat) stat.failedCount += 1;
      failures.push({
        type: propType,
        isManual: false,
        placementOrigin: 'automatic',
        stage: 'preference_placement',
        reason: prefFailureReason || 'insufficient_valid_walled_cells',
      });
      continue;
    }

    let placed = null;
    let builtIndex = 0;
    for (let cIdx = 0; cIdx < orderedPool.length; cIdx += 1) {
      const cand = orderedPool[cIdx];
      const built = tryBuildPropPlacement(
        maze,
        cand.row,
        cand.col,
        propType,
        cand.wallNeighbors,
        rng,
        placedEntries,
        `prop-${propType}-${cand.row}-${cand.col}-${placedEntries.length}`
      );
      if (built) {
        placed = { built, key: cand.key };
        builtIndex = cIdx;
        break;
      }
    }

    if (!placed) {
      if (stat) stat.failedCount += 1;
      failures.push({
        type: propType,
        isManual: false,
        placementOrigin: 'automatic',
        stage: 'wall_clearance',
        reason: 'no_valid_wall_clearance',
      });
      continue;
    }

    placed.built.descriptor.isManual = false;
    placed.built.descriptor.placementOrigin = 'automatic';
    placed.built.descriptor.manualId = null;
    placed.built.descriptor.placementPreference = pref;

    usedKeys.add(placed.key);
    placedEntries.push(placed.built);
    placedByType[propType] = (placedByType[propType] || 0) + 1;
    if (stat) {
      if (pref !== 'auto' && (fallbackUsedFromSort || builtIndex >= preferredCount)) {
        stat.fallbackCount += 1;
      } else {
        stat.achievedCount += 1;
      }
    }
  }

  const missingByType = {};
  const preferencesByType = {};
  let requestedTotal = 0;
  let placedTotal = 0;
  let missingTotal = 0;

  for (let i = 0; i < enabledTypes.length; i += 1) {
    const t = enabledTypes[i];
    const req = cappedRequestedByType[t] || 0;
    const plc = placedByType[t] || 0;
    const mis = Math.max(0, req - plc);
    requestedTotal += req;
    placedTotal += plc;
    missingByType[t] = mis;
    missingTotal += mis;

    const stat = prefStats[t] || {
      preference: prefs[t] || 'auto',
      requested: req,
      achievedCount: plc,
      fallbackCount: 0,
      failedCount: mis,
    };
    preferencesByType[t] = {
      ...stat,
      fallbackUsed: stat.fallbackCount > 0,
      achieved:
        req === 0
          ? true
          : stat.preference === 'auto'
            ? plc > 0
            : stat.failedCount === 0 && stat.fallbackCount === 0 && plc === req,
    };
  }

  return {
    props: placedEntries.map((item) => item.descriptor),
    report: {
      requestedTotal,
      placedTotal,
      missingTotal,
      requestedByType: cappedRequestedByType,
      placedByType,
      missingByType,
      preferencesByType,
      failures,
      fullySatisfied: missingTotal === 0 && failures.length === 0,
    },
  };
}

/**
 * Validates whether a single manual environmental prop placement at `(row, col)`
 * satisfies wall adjacency, pilaster avoidance, and >= 1.90m corridor clearance.
 */
export function validateEnvironmentalPropManualPlacement(
  maze,
  propType,
  row,
  col,
  options = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return { valid: false, reason: 'invalid_maze_structure' };
  }
  if (!VALID_PROP_TYPE_SET.has(propType)) {
    return { valid: false, reason: 'unsupported_prop_type' };
  }
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return { valid: false, reason: 'invalid_manual_coordinates' };
  }
  if (row <= 0 || row >= grid.length - 1 || col <= 0 || col >= (grid[0]?.length || 0) - 1) {
    return { valid: false, reason: 'out_of_bounds' };
  }
  if (
    (maze.start.row === row && maze.start.col === col) ||
    (maze.exit.row === row && maze.exit.col === col)
  ) {
    return { valid: false, reason: 'start_or_exit_cell' };
  }
  if (grid[row]?.[col] !== CELL_TYPES.PATH) {
    return { valid: false, reason: 'wall_cell' };
  }
  const wallNeighbors = getValidWallNeighbors(grid, row, col);
  if (wallNeighbors.length === 0) {
    return { valid: false, reason: 'no_adjacent_wall' };
  }
  const rng = createRng(`${maze.seed ?? 0}-validate-prop-${propType}-${row}-${col}`);
  const existingEntries = Array.isArray(options?.placedProps)
    ? options.placedProps.map((d) => {
        const wp = gridToWorld(d.row, d.col, maze) || { x: 0, z: 0 };
        return {
          descriptor: d,
          spec: PROP_PLACEMENT_SPECS[d.type],
          worldShapes: buildPropWorldShapes(maze, d),
          worldX: wp.x + (d.offsetX || 0),
          worldZ: wp.z + (d.offsetZ || 0),
        };
      })
    : [];

  const built = tryBuildPropPlacement(
    maze,
    row,
    col,
    propType,
    wallNeighbors,
    rng,
    existingEntries,
    `validate-prop-${propType}-${row}-${col}`
  );
  if (!built) {
    return { valid: false, reason: 'no_valid_wall_clearance' };
  }
  return { valid: true, reason: null, descriptor: built.descriptor };
}
