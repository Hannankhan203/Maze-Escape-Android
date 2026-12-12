/**
 * Grid boundary validation helper for THE ABYSS Android.
 *
 * Ported directly from reference/web-initial-3d-scene/src/game/mechanics/gridBounds.js.
 */

export function isWithinBounds(grid, row, col) {
  return (
    Array.isArray(grid) &&
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < grid.length &&
    Array.isArray(grid[row]) &&
    col >= 0 &&
    col < grid[row].length
  );
}
