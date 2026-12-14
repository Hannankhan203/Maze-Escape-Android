/**
 * Canonical 3D world-space coordinate system for THE ABYSS Android.
 *
 * Ported directly from reference/web-initial-3d-scene/src/game/world/worldCoords.js.
 * Uses `maze.grid` (rows × cols) as the single source of truth in a right-handed
 * Three.js world centered around (0, 0) on the X/Z ground plane:
 *   - +X is east / increasing column (0 -> cols - 1)
 *   - -X is west
 *   - +Z is south / increasing row (0 -> rows - 1)
 *   - -Z is north
 *   - +Y is upward vertical elevation (floor at y = 0, walls rise to WALL_HEIGHT)
 *
 * For a Level 1 (13 × 13) maze:
 *   - World width = 52m, depth = 52m (X in [-26, 26], Z in [-26, 26])
 *   - Grid start (1, 1) -> world position (-20, 0, -20)
 */

export const CELL_SIZE = 4;
export const WALL_HEIGHT = 3;
export const PLAYER_RADIUS = 0.75;

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function getGridDimensions(maze) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) {
    return null;
  }

  const firstRow = grid[0];
  if (!Array.isArray(firstRow) || firstRow.length === 0) {
    return null;
  }

  const rows = grid.length;
  const cols = firstRow.length;

  for (let r = 0; r < rows; r += 1) {
    if (!Array.isArray(grid[r]) || grid[r].length !== cols) {
      return null;
    }
  }

  return { rows, cols };
}

/**
 * Validates whether (row, col) is an integer coordinate inside `maze.grid`.
 */
export function isValidGridPosition(row, col, maze) {
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return false;
  }

  const dims = getGridDimensions(maze);
  if (!dims) {
    return false;
  }

  return row >= 0 && row < dims.rows && col >= 0 && col < dims.cols;
}

/**
 * Converts grid coordinates (row, col) into centered world-space { x, z }
 * coordinates for the center of that cell, with the maze centered at (0, 0).
 * Returns null if the maze or grid coordinates are invalid.
 */
export function gridToWorld(row, col, maze) {
  if (!isValidGridPosition(row, col, maze)) {
    return null;
  }

  const { rows, cols } = getGridDimensions(maze);
  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  return {
    x: normalizeZero(originX + (col + 0.5) * CELL_SIZE),
    z: normalizeZero(originZ + (row + 0.5) * CELL_SIZE),
  };
}

/**
 * Converts grid coordinates (row, col) into centered 3D world-space { x, y, z }
 * coordinates (defaulting to floor elevation y = 0).
 * Returns null if the maze or grid coordinates are invalid.
 */
export function gridToWorld3D(row, col, maze, y = 0) {
  const xz = gridToWorld(row, col, maze);
  if (!xz) {
    return null;
  }
  return {
    x: xz.x,
    y: normalizeZero(Number.isFinite(y) ? y : 0),
    z: xz.z,
  };
}

/**
 * Converts world-space (x, z) coordinates back into grid { row, col }.
 * Returns null if inputs are non-finite, maze is malformed, or the point lies
 * outside the maze boundaries.
 * Optionally writes into a caller-owned `out` object to avoid hot-path allocations.
 */
export function worldToGrid(x, z, maze, out = null) {
  if (
    typeof x !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(z)
  ) {
    return null;
  }

  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) {
    return null;
  }

  const firstRow = grid[0];
  if (!Array.isArray(firstRow) || firstRow.length === 0) {
    return null;
  }

  const rows = grid.length;
  const cols = firstRow.length;
  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  const col = Math.floor((x - originX) / CELL_SIZE);
  const row = Math.floor((z - originZ) / CELL_SIZE);

  if (
    row < 0 ||
    row >= rows ||
    col < 0 ||
    col >= cols ||
    !Array.isArray(grid[row]) ||
    grid[row].length !== cols
  ) {
    return null;
  }

  if (out && typeof out === 'object') {
    out.row = row;
    out.col = col;
    return out;
  }

  return { row, col };
}

/**
 * Returns the world-space X/Z boundaries and center for grid cell (row, col).
 * Returns null if the maze or grid coordinates are invalid.
 */
export function getCellBounds(row, col, maze) {
  if (!isValidGridPosition(row, col, maze)) {
    return null;
  }

  const { rows, cols } = getGridDimensions(maze);
  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  const minX = normalizeZero(originX + col * CELL_SIZE);
  const maxX = normalizeZero(minX + CELL_SIZE);
  const minZ = normalizeZero(originZ + row * CELL_SIZE);
  const maxZ = normalizeZero(minZ + CELL_SIZE);
  const centerX = normalizeZero(minX + CELL_SIZE / 2);
  const centerZ = normalizeZero(minZ + CELL_SIZE / 2);

  return {
    minX,
    maxX,
    minZ,
    maxZ,
    centerX,
    centerZ,
  };
}

/**
 * Returns the canonical world-space bounding box and dimensions for the entire
 * centered maze grid. Returns null if the maze grid is missing or malformed.
 */
export function getMazeWorldBounds(maze) {
  const dims = getGridDimensions(maze);
  if (!dims) {
    return null;
  }

  const width = dims.cols * CELL_SIZE;
  const depth = dims.rows * CELL_SIZE;
  const minX = normalizeZero(-width / 2);
  const maxX = normalizeZero(width / 2);
  const minZ = normalizeZero(-depth / 2);
  const maxZ = normalizeZero(depth / 2);

  return {
    rows: dims.rows,
    cols: dims.cols,
    width,
    depth,
    height: WALL_HEIGHT,
    originX: minX,
    originZ: minZ,
    minX,
    maxX,
    minY: 0,
    maxY: WALL_HEIGHT,
    minZ,
    maxZ,
    centerX: 0,
    centerZ: 0,
  };
}
