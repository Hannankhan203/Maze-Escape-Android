import { findShortestPath } from '../generation/pathfinder';
import { CELL_SIZE } from '../world/worldCoords';

export const DEFAULT_MAX_WAYFINDER_HINTS = 3;
export const WAYFINDER_HINT_DURATION_MS = 5000;

const DIRECTION_LABELS = {
  north: 'North',
  south: 'South',
  east: 'East',
  west: 'West',
  here: 'Here',
};

const RELATIVE_DIRECTION_LABELS = {
  ahead: 'Ahead',
  right: 'Right',
  left: 'Left',
  behind: 'Behind',
  here: 'Here',
};

export function normalizeAngleRad(angleRad) {
  const num = Number(angleRad);
  if (!Number.isFinite(num)) return 0;
  let a = num % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function computeCardinalDirection(fromCell, toCell) {
  if (!fromCell || !toCell) return 'here';
  const dRow = toCell.row - fromCell.row;
  const dCol = toCell.col - fromCell.col;

  if (dRow === 0 && dCol === 0) return 'here';
  if (Math.abs(dRow) >= Math.abs(dCol)) {
    return dRow < 0 ? 'north' : 'south';
  }
  return dCol > 0 ? 'east' : 'west';
}

/**
 * Computes the direction and angular bearing of `toCell` relative to the player's
 * current facing orientation (`yaw`), where `yaw = 0` faces North (-row) and
 * `yaw = -Math.PI / 2` faces East (+col), matching CameraRig and Minimap conventions.
 * Pass a caller-owned `out` (or `options.out`) to avoid per-tick allocations.
 */
export function computeRelativeDirection(
  fromCell,
  toCell,
  yaw = 0,
  options = {},
  out = null
) {
  const target = out || options?.out || {
    relativeDirection: 'here',
    relativeLabel: 'Here',
    relativeBearingRad: 0,
  };

  if (!fromCell || !toCell) {
    target.relativeDirection = 'here';
    target.relativeLabel = 'Here';
    target.relativeBearingRad = 0;
    return target;
  }

  let fromCol = Number.isFinite(fromCell.col) ? fromCell.col + 0.5 : 0;
  let fromRow = Number.isFinite(fromCell.row) ? fromCell.row + 0.5 : 0;

  const playerWorldPos = options?.playerWorldPos || null;
  const maze = options?.maze || null;
  const grid = maze?.grid;
  if (
    playerWorldPos &&
    Number.isFinite(playerWorldPos.x) &&
    Number.isFinite(playerWorldPos.z) &&
    Array.isArray(grid) &&
    grid.length > 0 &&
    Array.isArray(grid[0])
  ) {
    const rows = grid.length;
    const cols = grid[0].length;
    const originX = -(cols * CELL_SIZE) / 2;
    const originZ = -(rows * CELL_SIZE) / 2;
    fromCol = (playerWorldPos.x - originX) / CELL_SIZE;
    fromRow = (playerWorldPos.z - originZ) / CELL_SIZE;
  }

  const toCol = Number.isFinite(toCell.col) ? toCell.col + 0.5 : fromCol;
  const toRow = Number.isFinite(toCell.row) ? toCell.row + 0.5 : fromRow;

  const dx = toCol - fromCol;
  const dy = toRow - fromRow;

  if (
    (fromCell.row === toCell.row && fromCell.col === toCell.col) ||
    dx * dx + dy * dy < 1e-8
  ) {
    target.relativeDirection = 'here';
    target.relativeLabel = 'Here';
    target.relativeBearingRad = 0;
    return target;
  }

  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const headingX = -Math.sin(safeYaw);
  const headingY = -Math.cos(safeYaw);
  const rightX = -headingY;
  const rightY = headingX;

  const forwardDot = dx * headingX + dy * headingY;
  const rightDot = dx * rightX + dy * rightY;
  const relativeBearingRad = normalizeAngleRad(Math.atan2(rightDot, forwardDot));

  let relativeDirection;
  const absAngle = Math.abs(relativeBearingRad);
  if (absAngle <= Math.PI / 4 + 1e-6) {
    relativeDirection = 'ahead';
  } else if (absAngle >= (3 * Math.PI) / 4 - 1e-6) {
    relativeDirection = 'behind';
  } else if (relativeBearingRad > 0) {
    relativeDirection = 'right';
  } else {
    relativeDirection = 'left';
  }

  target.relativeDirection = relativeDirection;
  target.relativeLabel = RELATIVE_DIRECTION_LABELS[relativeDirection] || 'Ahead';
  target.relativeBearingRad = relativeBearingRad;
  return target;
}

/**
 * Resolves the authoritative navigation objective target without exposing the full path.
 * - Prioritizes the nearest reachable uncollected keycard while objectives are active and the exit is locked.
 * - Switches automatically to the exit gate once all required keycards are collected or objectives are disabled.
 */
export function resolveWayfinderObjectiveTarget({
  maze,
  playerCell,
  keycards = [],
  objectivesEnabled = false,
  isExitLocked = false,
} = {}) {
  if (
    !maze?.grid ||
    !Array.isArray(maze.grid) ||
    maze.grid.length === 0 ||
    !playerCell ||
    !Number.isInteger(playerCell.row) ||
    !Number.isInteger(playerCell.col)
  ) {
    return {
      found: false,
      targetType: null,
      targetId: null,
      targetCell: null,
      nextStep: null,
      distanceSteps: 0,
      remainingObjectives: 0,
    };
  }

  const validKeycards = Array.isArray(keycards)
    ? keycards.filter(
        (k) => k && Number.isInteger(k.row) && Number.isInteger(k.col)
      )
    : [];

  const hasPendingKeycards =
    Boolean(objectivesEnabled) &&
    Boolean(isExitLocked) &&
    validKeycards.length > 0;

  let bestPathResult = null;
  let targetType = null;
  let targetId = null;
  let targetCell = null;

  if (hasPendingKeycards) {
    for (let i = 0; i < validKeycards.length; i += 1) {
      const candidate = validKeycards[i];
      const res = findShortestPath(maze.grid, playerCell, candidate);
      if (
        res.found &&
        (!bestPathResult || res.distance < bestPathResult.distance)
      ) {
        bestPathResult = res;
        targetType = 'keycard';
        targetId = candidate.id || `keycard-${candidate.row}-${candidate.col}`;
        targetCell = { row: candidate.row, col: candidate.col };
      }
    }
  }

  if (
    !bestPathResult &&
    maze.exit &&
    Number.isInteger(maze.exit.row) &&
    Number.isInteger(maze.exit.col)
  ) {
    const exitRes = findShortestPath(maze.grid, playerCell, maze.exit);
    if (exitRes.found) {
      bestPathResult = exitRes;
      targetType = 'exit';
      targetId = 'exit';
      targetCell = { row: maze.exit.row, col: maze.exit.col };
    }
  }

  if (!bestPathResult || !bestPathResult.found || !targetCell) {
    return {
      found: false,
      targetType: null,
      targetId: null,
      targetCell: null,
      nextStep: null,
      distanceSteps: 0,
      remainingObjectives: hasPendingKeycards ? validKeycards.length : 0,
    };
  }

  const nextStep =
    bestPathResult.path.length > 1
      ? {
          row: bestPathResult.path[1].row,
          col: bestPathResult.path[1].col,
        }
      : {
          row: playerCell.row,
          col: playerCell.col,
        };

  return {
    found: true,
    targetType,
    targetId,
    targetCell,
    nextStep,
    distanceSteps: Math.max(0, bestPathResult.distance),
    remainingObjectives: hasPendingKeycards ? validKeycards.length : 0,
  };
}

const UNAVAILABLE_WAYFINDER_HINT = Object.freeze({
  found: false,
  targetType: null,
  targetId: null,
  direction: 'here',
  cardinalLabel: 'Here',
  targetDirection: 'here',
  targetCardinalLabel: 'Here',
  relativeDirection: 'here',
  relativeLabel: 'Here',
  relativeBearingRad: 0,
  targetRelativeBearingRad: 0,
  nextStep: null,
  distanceSteps: 0,
  remainingObjectives: 0,
  label: 'Wayfinder unavailable',
});

/**
 * Allocates a caller-owned scratch bundle for `formatWayfinderHintFromResolved()`.
 */
export function createWayfinderFormatScratch() {
  return {
    stepRel: {
      relativeDirection: 'here',
      relativeLabel: 'Here',
      relativeBearingRad: 0,
    },
    targetRel: {
      relativeDirection: 'here',
      relativeLabel: 'Here',
      relativeBearingRad: 0,
    },
    relOptions: {
      playerWorldPos: null,
      maze: null,
    },
    result: { ...UNAVAILABLE_WAYFINDER_HINT },
  };
}

function writeUnavailableHint(target, remainingObjectives, label) {
  target.found = false;
  target.targetType = null;
  target.targetId = null;
  target.direction = 'here';
  target.cardinalLabel = 'Here';
  target.targetDirection = 'here';
  target.targetCardinalLabel = 'Here';
  target.relativeDirection = 'here';
  target.relativeLabel = 'Here';
  target.relativeBearingRad = 0;
  target.targetRelativeBearingRad = 0;
  target.nextStep = null;
  target.distanceSteps = 0;
  target.remainingObjectives = remainingObjectives;
  target.label = label;
  return target;
}

/**
 * Formats a resolved objective route into directional & bearing hint metadata in O(1) time.
 * Allows callers (e.g. UI/minimap frames) to cache BFS route resolution across yaw/sub-cell updates
 * and reuse caller-owned scratch buffers with zero per-tick allocations.
 */
export function formatWayfinderHintFromResolved(
  resolved,
  {
    maze = null,
    playerCell = null,
    playerWorldPos = null,
    yaw = 0,
    objectivesEnabled = false,
    isExitLocked = false,
    includeRelative = true,
    out = null,
    scratch = null,
  } = {}
) {
  const target = out || scratch?.result || { ...UNAVAILABLE_WAYFINDER_HINT };

  if (!maze?.grid || !playerCell) {
    return writeUnavailableHint(target, 0, 'Wayfinder unavailable');
  }

  if (!resolved || !resolved.found || !resolved.nextStep) {
    return writeUnavailableHint(
      target,
      resolved?.remainingObjectives || 0,
      'No route signal detected'
    );
  }

  const {
    targetType,
    targetId,
    targetCell,
    nextStep,
    distanceSteps,
    remainingObjectives,
  } = resolved;

  const direction = computeCardinalDirection(playerCell, nextStep);
  const cardinalLabel = DIRECTION_LABELS[direction] || 'Ahead';
  const targetDirection = computeCardinalDirection(playerCell, targetCell);
  const targetCardinalLabel = DIRECTION_LABELS[targetDirection] || cardinalLabel;

  let relativeDirection = 'ahead';
  let relativeLabel = 'Ahead';
  let relativeBearingRad = 0;
  let targetRelativeBearingRad = 0;

  if (includeRelative) {
    const relOptions = scratch?.relOptions || {
      playerWorldPos: null,
      maze: null,
    };
    relOptions.playerWorldPos = playerWorldPos;
    relOptions.maze = maze;

    const stepRel = computeRelativeDirection(
      playerCell,
      nextStep,
      yaw,
      relOptions,
      scratch?.stepRel || null
    );
    const targetRel = computeRelativeDirection(
      playerCell,
      targetCell,
      yaw,
      relOptions,
      scratch?.targetRel || null
    );
    relOptions.playerWorldPos = null;
    relOptions.maze = null;

    relativeDirection = stepRel.relativeDirection;
    relativeLabel = stepRel.relativeLabel;
    relativeBearingRad = stepRel.relativeBearingRad;
    targetRelativeBearingRad = targetRel.relativeBearingRad;
  }

  const targetNoun =
    targetType === 'keycard'
      ? 'Nearest Keycard'
      : objectivesEnabled && isExitLocked
        ? 'Locked Exit Gate'
        : 'Exit Gate';

  const label =
    distanceSteps === 0
      ? `Arrived at ${targetNoun}`
      : `Head ${cardinalLabel} · ${targetNoun} (~${distanceSteps} step${distanceSteps === 1 ? '' : 's'})`;

  target.found = true;
  target.targetType = targetType;
  target.targetId = targetId;
  target.direction = direction;
  target.cardinalLabel = cardinalLabel;
  target.targetDirection = targetDirection;
  target.targetCardinalLabel = targetCardinalLabel;
  target.relativeDirection = relativeDirection;
  target.relativeLabel = relativeLabel;
  target.relativeBearingRad = relativeBearingRad;
  target.targetRelativeBearingRad = targetRelativeBearingRad;
  target.nextStep = nextStep;
  target.distanceSteps = distanceSteps;
  target.remainingObjectives = remainingObjectives;
  target.label = label;
  return target;
}

/**
 * Computes a limited, privacy-safe guidance hint using BFS pathfinding without
 * leaking unexplored maze corridors or enemy positions.
 *
 * - If objectives are enabled and the exit gate is locked with remaining keycards,
 *   guides toward the nearest uncollected Resonance Keycard.
 * - Otherwise guides toward the unlocked exit gate.
 */
export function computeWayfinderHint({
  maze,
  playerCell,
  playerWorldPos = null,
  yaw = 0,
  keycards = [],
  objectivesEnabled = false,
  isExitLocked = false,
} = {}) {
  if (!maze?.grid || !playerCell) {
    return { ...UNAVAILABLE_WAYFINDER_HINT };
  }

  const resolved = resolveWayfinderObjectiveTarget({
    maze,
    playerCell,
    keycards,
    objectivesEnabled,
    isExitLocked,
  });

  return formatWayfinderHintFromResolved(resolved, {
    maze,
    playerCell,
    playerWorldPos,
    yaw,
    objectivesEnabled,
    isExitLocked,
  });
}
