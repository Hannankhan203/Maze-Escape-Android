/**
 * Pure grid walkability and movement helpers for THE ABYSS (Android / Expo).
 */

import { CELL_TYPES } from '../generation/mazeConfig';
import { isWithinBounds } from './gridBounds';

const DIRECTION_DELTAS = Object.freeze({
  up: Object.freeze({ dRow: -1, dCol: 0 }),
  down: Object.freeze({ dRow: 1, dCol: 0 }),
  left: Object.freeze({ dRow: 0, dCol: -1 }),
  right: Object.freeze({ dRow: 0, dCol: 1 }),
  north: Object.freeze({ dRow: -1, dCol: 0 }),
  south: Object.freeze({ dRow: 1, dCol: 0 }),
  west: Object.freeze({ dRow: 0, dCol: -1 }),
  east: Object.freeze({ dRow: 0, dCol: 1 }),
});

export function canMoveTo(grid, row, col) {
  if (!Array.isArray(grid) || !Number.isInteger(row) || !Number.isInteger(col)) {
    return { allowed: false, reason: 'out_of_bounds' };
  }
  if (!isWithinBounds(grid, row, col)) {
    return { allowed: false, reason: 'out_of_bounds' };
  }
  if (grid[row][col] !== CELL_TYPES.PATH) {
    return { allowed: false, reason: 'wall' };
  }
  return { allowed: true, reason: null };
}

export function isAtExit(maze, position) {
  if (!maze?.exit || !position) return false;
  return position.row === maze.exit.row && position.col === maze.exit.col;
}

export function attemptMove(maze, position, direction) {
  const delta = DIRECTION_DELTAS[direction];
  if (!delta || !position || !maze?.grid) {
    return { moved: false, position, reason: 'invalid_input' };
  }
  const targetRow = position.row + delta.dRow;
  const targetCol = position.col + delta.dCol;
  const check = canMoveTo(maze.grid, targetRow, targetCol);
  if (!check.allowed) {
    return { moved: false, position, reason: check.reason };
  }
  return {
    moved: true,
    position: { row: targetRow, col: targetCol },
    reason: null,
  };
}
