// Progressive fog-of-war minimap, visibility rules, and layout/terrain builders.
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, worldToGrid } from '../world/worldCoords';

export const MINIMAP_LOGICAL_SIZE = 156;
export const MINIMAP_DEFAULT_WIDTH = 154;
export const MINIMAP_DEFAULT_HEIGHT = 124;
export const MINIMAP_MAX_DPR = 2;
export const MINIMAP_PADDING = 4;

export const SPIRIT_LANTERN_REVEAL_RADIUS_TILES = 8;
export const SPECTRAL_COMPASS_REVEAL_RADIUS_TILES = 6;
export const WATCHERS_EYE_REVEAL_RADIUS_TILES = 10;
export const ENEMY_DIRECT_SIGHT_RADIUS_TILES = 5;

export const MINIMAP_COLORS = Object.freeze({
  frameBg: 'rgba(8, 12, 20, 0.88)',
  frameBorder: 'rgba(74, 98, 133, 0.62)',
  frameShadow: 'rgba(6, 9, 14, 0.55)',
  fogBg: '#060a11',
  wall: '#26354d',
  corridor: '#111a2b',
  echoDot: 'rgba(56, 189, 248, 0.72)',
  startBorder: 'rgba(129, 140, 248, 0.85)',
  exitLockedFill: '#ef4444',
  exitLockedBorder: '#fecaca',
  exitUnlockedFill: '#10b981',
  exitUnlockedBorder: '#a7f3d0',
  hazardActiveFill: 'rgba(249, 115, 22, 0.85)',
  hazardActiveBorder: '#fed7aa',
  hazardDisabledFill: 'rgba(100, 116, 139, 0.55)',
  hazardDisabledBorder: '#94a3b8',
  keycardFill: '#22d3ee',
  keycardBorder: '#cffafe',
  playerFill: '#f59e0b',
  playerBorder: '#fef3c7',
  playerCone: 'rgba(245, 158, 11, 0.24)',
  spectralCompassRing: 'rgba(59, 130, 246, 0.55)',
  spiritLanternStroke: 'rgba(251, 191, 36, 0.55)',
  spiritLanternFill: 'rgba(251, 191, 36, 0.12)',
  hintBannerBg: 'rgba(8, 15, 22, 0.94)',
  hintBannerBorder: 'rgba(52, 211, 153, 0.72)',
  hintBannerText: '#6ee7b7',
});

const CARDINAL_DIRS = [
  { row: -1, col: 0 },
  { row: 1, col: 0 },
  { row: 0, col: -1 },
  { row: 0, col: 1 },
];

export function getGridDims(maze) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0])) {
    return null;
  }
  return {
    rows: grid.length,
    cols: grid[0].length,
  };
}

function isInBounds(row, col, rows, cols) {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < rows &&
    col >= 0 &&
    col < cols
  );
}

/**
 * Creates a fresh fog-of-war exploration tracker for `maze`.
 * Reveals the starting cell neighborhood immediately when `maze.start` is valid.
 */
export function createExplorationState(maze, options = {}) {
  const dims = getGridDims(maze);
  const resolvedLevel =
    Number.isInteger(maze?.level) && maze.level >= 1
      ? maze.level
      : Number.isInteger(maze?.currentLevel) && maze.currentLevel >= 1
        ? maze.currentLevel
        : 1;

  if (!dims) {
    return {
      mazeId: maze?.id || '',
      level: resolvedLevel,
      seed: maze?.seed ?? null,
      rows: 0,
      cols: 0,
      discovered: new Uint8Array(0),
      discoveredCount: 0,
      minRow: 0,
      maxRow: -1,
      minCol: 0,
      maxCol: -1,
    };
  }

  const state = {
    mazeId: maze?.id || '',
    level: resolvedLevel,
    seed: maze?.seed ?? null,
    rows: dims.rows,
    cols: dims.cols,
    discovered: new Uint8Array(dims.rows * dims.cols),
    discoveredCount: 0,
    minRow: dims.rows,
    maxRow: -1,
    minCol: dims.cols,
    maxCol: -1,
  };

  if (options.revealStart !== false && maze?.start) {
    revealAroundCell(state, maze, maze.start, options);
  }

  return state;
}

export function isCellDiscovered(exploration, row, col) {
  if (!exploration || !exploration.discovered) return false;
  if (!isInBounds(row, col, exploration.rows, exploration.cols)) return false;
  return exploration.discovered[row * exploration.cols + col] === 1;
}

function markDiscovered(exploration, row, col) {
  if (!isInBounds(row, col, exploration.rows, exploration.cols)) return 0;
  const idx = row * exploration.cols + col;
  if (exploration.discovered[idx] === 1) return 0;
  exploration.discovered[idx] = 1;
  exploration.discoveredCount += 1;
  if (typeof exploration.minRow === 'number') {
    if (row < exploration.minRow) exploration.minRow = row;
    if (row > exploration.maxRow) exploration.maxRow = row;
    if (col < exploration.minCol) exploration.minCol = col;
    if (col > exploration.maxCol) exploration.maxCol = col;
  }
  return 1;
}

function revealAroundCellCount(exploration, grid, rows, cols, cell, corridorRange) {
  if (!isInBounds(cell.row, cell.col, rows, cols)) {
    return 0;
  }

  let newlyRevealed = 0;

  // 1. Reveal 3x3 immediate vicinity around player
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      newlyRevealed += markDiscovered(exploration, cell.row + dr, cell.col + dc);
    }
  }

  // 2. Cast short cardinal corridor sight rays through open cells, stopping at walls
  for (let d = 0; d < CARDINAL_DIRS.length; d += 1) {
    const dir = CARDINAL_DIRS[d];
    for (let step = 1; step <= corridorRange; step += 1) {
      const r = cell.row + dir.row * step;
      const c = cell.col + dir.col * step;
      if (!isInBounds(r, c, rows, cols)) break;

      newlyRevealed += markDiscovered(exploration, r, c);

      if (grid[r][c] !== CELL_TYPES.PATH) {
        // Reveal stopping wall cell, do not look behind walls
        break;
      }

      // Reveal side walls flanking the visible corridor cell
      if (dir.row === 0) {
        newlyRevealed += markDiscovered(exploration, r - 1, c);
        newlyRevealed += markDiscovered(exploration, r + 1, c);
      } else {
        newlyRevealed += markDiscovered(exploration, r, c - 1);
        newlyRevealed += markDiscovered(exploration, r, c + 1);
      }
    }
  }

  return newlyRevealed;
}

/**
 * Progressively reveals maze cells around `cell`:
 * - Immediate 3x3 neighborhood (player cell + surrounding walls/doors)
 * - Short corridor line-of-sight rays along cardinal directions (stopping at walls)
 *   plus adjacent corridor walls so explored hallways read cleanly on the minimap.
 */
export function revealAroundCell(exploration, maze, cell, options = {}) {
  const grid = maze?.grid;
  if (!exploration || !Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0]) || !cell) {
    return { changed: false, newlyRevealed: 0 };
  }
  const rows = grid.length;
  const cols = grid[0].length;
  if (exploration.rows !== rows || exploration.cols !== cols) {
    return { changed: false, newlyRevealed: 0 };
  }

  const corridorRange = Math.max(
    1,
    Math.min(8, Number.isFinite(options.corridorRange) ? options.corridorRange : 4)
  );
  const newlyRevealed = revealAroundCellCount(
    exploration,
    grid,
    rows,
    cols,
    cell,
    corridorRange
  );

  return {
    changed: newlyRevealed > 0,
    newlyRevealed,
  };
}

function revealPathsInRadiusCount(exploration, grid, rows, cols, cell, radiusTiles) {
  if (!isInBounds(cell.row, cell.col, rows, cols)) {
    return 0;
  }

  const radius = Math.max(
    1,
    Number(radiusTiles) || SPIRIT_LANTERN_REVEAL_RADIUS_TILES
  );
  const radiusSq = radius * radius;
  const ceilR = Math.ceil(radius);
  let newlyRevealed = 0;

  for (let dr = -ceilR; dr <= ceilR; dr += 1) {
    const drSq = dr * dr;
    for (let dc = -ceilR; dc <= ceilR; dc += 1) {
      if (drSq + dc * dc > radiusSq) continue;
      const r = cell.row + dr;
      const c = cell.col + dc;
      if (!isInBounds(r, c, rows, cols)) continue;
      if (grid[r][c] === CELL_TYPES.PATH) {
        newlyRevealed += markDiscovered(exploration, r, c);
        for (let d = 0; d < CARDINAL_DIRS.length; d += 1) {
          const dir = CARDINAL_DIRS[d];
          newlyRevealed += markDiscovered(exploration, r + dir.row, c + dir.col);
        }
      }
    }
  }

  return newlyRevealed;
}

/**
 * Reveals all maze corridors within `radiusTiles` of `cell` (and their bordering
 * wall cells) for Spirit Lantern exploration without exposing hidden enemies.
 */
export function revealPathsInRadius(
  exploration,
  maze,
  cell,
  radiusTiles = SPIRIT_LANTERN_REVEAL_RADIUS_TILES
) {
  const grid = maze?.grid;
  if (!exploration || !Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0]) || !cell) {
    return { changed: false, newlyRevealed: 0 };
  }
  const rows = grid.length;
  const cols = grid[0].length;
  if (exploration.rows !== rows || exploration.cols !== cols) {
    return { changed: false, newlyRevealed: 0 };
  }

  const newlyRevealed = revealPathsInRadiusCount(
    exploration,
    grid,
    rows,
    cols,
    cell,
    radiusTiles
  );

  return {
    changed: newlyRevealed > 0,
    newlyRevealed,
  };
}

function revealEchoPathCount(exploration, rows, cols, echoPath) {
  let newlyRevealed = 0;
  for (let i = 0; i < echoPath.length; i += 1) {
    const step = echoPath[i];
    if (!step || !isInBounds(step.row, step.col, rows, cols)) continue;
    newlyRevealed += markDiscovered(exploration, step.row, step.col);
    for (let d = 0; d < CARDINAL_DIRS.length; d += 1) {
      const dir = CARDINAL_DIRS[d];
      newlyRevealed += markDiscovered(
        exploration,
        step.row + dir.row,
        step.col + dir.col
      );
    }
  }
  return newlyRevealed;
}

/**
 * Reveals the shortest-path corridor cells along `echoPath` (and their flanking walls)
 * when Echo Reveal is active.
 */
export function revealEchoPath(exploration, maze, echoPath = []) {
  const grid = maze?.grid;
  if (
    !exploration ||
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0]) ||
    !Array.isArray(echoPath) ||
    echoPath.length === 0
  ) {
    return { changed: false, newlyRevealed: 0 };
  }
  const rows = grid.length;
  const cols = grid[0].length;
  if (exploration.rows !== rows || exploration.cols !== cols) {
    return { changed: false, newlyRevealed: 0 };
  }

  const newlyRevealed = revealEchoPathCount(exploration, rows, cols, echoPath);

  return {
    changed: newlyRevealed > 0,
    newlyRevealed,
  };
}

function revealTargetsInRadiusCount(exploration, rows, cols, cell, list, radiusSq) {
  if (!Array.isArray(list) || list.length === 0) return 0;
  let newlyRevealed = 0;
  for (let i = 0; i < list.length; i += 1) {
    const target = list[i];
    if (!target || !isInBounds(target.row, target.col, rows, cols)) {
      continue;
    }
    const dr = target.row - cell.row;
    const dc = target.col - cell.col;
    if (dr * dr + dc * dc <= radiusSq) {
      newlyRevealed += markDiscovered(exploration, target.row, target.col);
      for (let d = 0; d < CARDINAL_DIRS.length; d += 1) {
        const dir = CARDINAL_DIRS[d];
        newlyRevealed += markDiscovered(
          exploration,
          target.row + dir.row,
          target.col + dir.col
        );
      }
    }
  }
  return newlyRevealed;
}

/**
 * Reveals nearby collectible and keycard cells within `radiusTiles` when Spectral Compass
 * is active, without revealing distant unexplored maze corridors.
 */
export function revealNearbyObjectivesInRadius(
  exploration,
  maze,
  cell,
  {
    items = [],
    keycards = [],
    radiusTiles = SPECTRAL_COMPASS_REVEAL_RADIUS_TILES,
  } = {}
) {
  const grid = maze?.grid;
  if (!exploration || !Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0]) || !cell) {
    return { changed: false, newlyRevealed: 0 };
  }
  const rows = grid.length;
  const cols = grid[0].length;
  if (exploration.rows !== rows || exploration.cols !== cols) {
    return { changed: false, newlyRevealed: 0 };
  }

  const radius = Math.max(
    1,
    Number(radiusTiles) || SPECTRAL_COMPASS_REVEAL_RADIUS_TILES
  );
  const radiusSq = radius * radius;
  const newlyRevealed =
    revealTargetsInRadiusCount(exploration, rows, cols, cell, items, radiusSq) +
    revealTargetsInRadiusCount(exploration, rows, cols, cell, keycards, radiusSq);

  return {
    changed: newlyRevealed > 0,
    newlyRevealed,
  };
}

/**
 * Centralized helper applying player neighborhood discovery and all active map-reveal
 * collectible effects (Spirit Lantern, Echo Reveal, Spectral Compass).
 */
export function applyMinimapRevealEffects(
  exploration,
  maze,
  {
    playerCell = null,
    activeEffects = null,
    echoPath = [],
    items = [],
    keycards = [],
    spiritLanternActive = false,
    echoRevealActive = false,
    spectralCompassActive = false,
    out = null,
  } = {}
) {
  const result = out || { changed: false, newlyRevealed: 0 };
  const grid = maze?.grid;
  if (
    !exploration ||
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0])
  ) {
    result.changed = false;
    result.newlyRevealed = 0;
    return result;
  }

  const rows = grid.length;
  const cols = grid[0].length;
  if (exploration.rows !== rows || exploration.cols !== cols) {
    result.changed = false;
    result.newlyRevealed = 0;
    return result;
  }

  const activeCell = playerCell || maze.start;
  let totalNewlyRevealed = 0;

  if (activeCell) {
    totalNewlyRevealed += revealAroundCellCount(
      exploration,
      grid,
      rows,
      cols,
      activeCell,
      4
    );
  }

  const isSpiritLantern = Boolean(
    spiritLanternActive || (activeEffects?.spiritLanternRemainingMs || 0) > 0
  );
  if (isSpiritLantern && activeCell) {
    totalNewlyRevealed += revealPathsInRadiusCount(
      exploration,
      grid,
      rows,
      cols,
      activeCell,
      SPIRIT_LANTERN_REVEAL_RADIUS_TILES
    );
  }

  const isEchoReveal = Boolean(
    echoRevealActive || (activeEffects?.echoRevealRemainingMs || 0) > 0
  );
  if (isEchoReveal && Array.isArray(echoPath) && echoPath.length > 0) {
    totalNewlyRevealed += revealEchoPathCount(exploration, rows, cols, echoPath);
  }

  const isSpectralCompass = Boolean(
    spectralCompassActive ||
      (activeEffects?.spectralCompassRemainingMs || 0) > 0
  );
  if (isSpectralCompass && activeCell) {
    const radiusSq =
      SPECTRAL_COMPASS_REVEAL_RADIUS_TILES * SPECTRAL_COMPASS_REVEAL_RADIUS_TILES;
    totalNewlyRevealed +=
      revealTargetsInRadiusCount(exploration, rows, cols, activeCell, items, radiusSq) +
      revealTargetsInRadiusCount(exploration, rows, cols, activeCell, keycards, radiusSq);
  }

  result.changed = totalNewlyRevealed > 0;
  result.newlyRevealed = totalNewlyRevealed;
  return result;
}

/**
 * Checks whether two grid cells have an unobstructed walkable corridor line-of-sight
 * within `maxDistanceTiles`.
 */
export function hasCorridorLineOfSight(
  maze,
  fromCell,
  toCell,
  maxDistanceTiles = ENEMY_DIRECT_SIGHT_RADIUS_TILES
) {
  const grid = maze?.grid;
  if (
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0]) ||
    !fromCell ||
    !toCell
  ) {
    return false;
  }
  const rows = grid.length;
  const cols = grid[0].length;
  if (
    !isInBounds(fromCell.row, fromCell.col, rows, cols) ||
    !isInBounds(toCell.row, toCell.col, rows, cols)
  ) {
    return false;
  }
  if (
    grid[fromCell.row][fromCell.col] === CELL_TYPES.WALL ||
    grid[toCell.row][toCell.col] === CELL_TYPES.WALL
  ) {
    return false;
  }

  const dRow = toCell.row - fromCell.row;
  const dCol = toCell.col - fromCell.col;
  const distSq = dRow * dRow + dCol * dCol;
  if (distSq > maxDistanceTiles * maxDistanceTiles) return false;
  if (distSq < 1e-8) return true;

  const dist = Math.sqrt(distSq);
  const steps = Math.max(2, Math.ceil(dist * 4));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const sampleRow = Math.floor(fromCell.row + 0.5 + dRow * t);
    const sampleCol = Math.floor(fromCell.col + 0.5 + dCol * t);
    if (!isInBounds(sampleRow, sampleCol, rows, cols)) {
      return false;
    }
    if (grid[sampleRow][sampleCol] === CELL_TYPES.WALL) {
      return false;
    }
  }

  return true;
}

function normalizeCollectionToArray(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  if (typeof collection.values === 'function') {
    return Array.from(collection.values());
  }
  if (typeof collection[Symbol.iterator] === 'function') {
    return Array.from(collection);
  }
  return [];
}

/**
 * Centralizes enemy visibility on the minimap to prevent wallhacks:
 * - Enemies are visible when Watcher's Eye is active (within WATCHERS_EYE_REVEAL_RADIUS_TILES = 10 tiles,
 *   or if the enemy agent has `isWatchersEyeRevealed === true`).
 * - Otherwise, enemies are visible ONLY if their cell has been discovered AND they are within
 *   direct unobstructed corridor line-of-sight (`ENEMY_DIRECT_SIGHT_RADIUS_TILES = 5` tiles) of the player.
 * - Enemies in unexplored areas (when Watcher's Eye is inactive) or behind walls out of sight
 *   remain strictly concealed.
 */
export function resolveVisibleMinimapEnemies({
  maze,
  exploration,
  enemies = [],
  playerCell = null,
  playerWorldPos = null,
  watchersEyeActive = false,
  activeEffects = null,
} = {}) {
  const dims = getGridDims(maze);
  if (!dims || !exploration) return [];

  const enemyList = normalizeCollectionToArray(enemies);
  if (enemyList.length === 0) return [];

  const isWatchersEye = Boolean(
    watchersEyeActive || (activeEffects?.watchersEyeRemainingMs || 0) > 0
  );

  let playerRow = Number.isInteger(playerCell?.row)
    ? playerCell.row
    : (maze?.start?.row ?? 1);
  let playerCol = Number.isInteger(playerCell?.col)
    ? playerCell.col
    : (maze?.start?.col ?? 1);
  let playerRowFrac = playerRow + 0.5;
  let playerColFrac = playerCol + 0.5;

  if (
    playerWorldPos &&
    Number.isFinite(playerWorldPos.x) &&
    Number.isFinite(playerWorldPos.z)
  ) {
    const originX = -(dims.cols * CELL_SIZE) / 2;
    const originZ = -(dims.rows * CELL_SIZE) / 2;
    playerColFrac = (playerWorldPos.x - originX) / CELL_SIZE;
    playerRowFrac = (playerWorldPos.z - originZ) / CELL_SIZE;
    playerRow = Math.max(0, Math.min(dims.rows - 1, Math.floor(playerRowFrac)));
    playerCol = Math.max(0, Math.min(dims.cols - 1, Math.floor(playerColFrac)));
  }

  const originX = -(dims.cols * CELL_SIZE) / 2;
  const originZ = -(dims.rows * CELL_SIZE) / 2;
  const watchersEyeRadiusSq =
    WATCHERS_EYE_REVEAL_RADIUS_TILES * WATCHERS_EYE_REVEAL_RADIUS_TILES;
  const playerCellScratch = { row: playerRow, col: playerCol };
  const enemyCellScratch = { row: 0, col: 0 };
  const visible = [];

  for (let i = 0; i < enemyList.length; i += 1) {
    const enemy = enemyList[i];
    if (!enemy || enemy.isDisposed) continue;

    let row = null;
    let col = null;
    let rowFrac = null;
    let colFrac = null;

    const wPos = enemy.worldPos || enemy.position || null;
    if (wPos && Number.isFinite(wPos.x) && Number.isFinite(wPos.z)) {
      colFrac = (wPos.x - originX) / CELL_SIZE;
      rowFrac = (wPos.z - originZ) / CELL_SIZE;
      const gridCell = worldToGrid(wPos.x, wPos.z, maze, enemyCellScratch);
      if (gridCell) {
        row = gridCell.row;
        col = gridCell.col;
      } else {
        row = Math.floor(rowFrac);
        col = Math.floor(colFrac);
      }
    } else if (typeof enemy.getGridCell === 'function') {
      const cell = enemy.getGridCell();
      if (cell && Number.isInteger(cell.row) && Number.isInteger(cell.col)) {
        row = cell.row;
        col = cell.col;
        rowFrac = row + 0.5;
        colFrac = col + 0.5;
      }
    } else if (Number.isInteger(enemy.row) && Number.isInteger(enemy.col)) {
      row = enemy.row;
      col = enemy.col;
      rowFrac = row + 0.5;
      colFrac = col + 0.5;
    } else if (
      enemy.spawnCell &&
      Number.isInteger(enemy.spawnCell.row) &&
      Number.isInteger(enemy.spawnCell.col)
    ) {
      row = enemy.spawnCell.row;
      col = enemy.spawnCell.col;
      rowFrac = row + 0.5;
      colFrac = col + 0.5;
    }

    if (!isInBounds(row, col, dims.rows, dims.cols)) continue;

    const dRow = (rowFrac ?? row + 0.5) - playerRowFrac;
    const dCol = (colFrac ?? col + 0.5) - playerColFrac;
    const distSq = dRow * dRow + dCol * dCol;

    let visibilityReason = null;
    if (
      (isWatchersEye && distSq <= watchersEyeRadiusSq) ||
      enemy.isWatchersEyeRevealed === true
    ) {
      visibilityReason = 'watchers_eye';
    } else if (isCellDiscovered(exploration, row, col)) {
      enemyCellScratch.row = row;
      enemyCellScratch.col = col;
      if (
        hasCorridorLineOfSight(
          maze,
          playerCellScratch,
          enemyCellScratch,
          ENEMY_DIRECT_SIGHT_RADIUS_TILES
        )
      ) {
        visibilityReason = 'line_of_sight';
      }
    }

    if (!visibilityReason) continue;

    visible.push({
      id: enemy.id || `enemy-${i + 1}`,
      type: enemy.type || enemy.archetype || 'wraith',
      row,
      col,
      rowFrac: Math.max(0.5, Math.min(dims.rows - 0.5, rowFrac ?? row + 0.5)),
      colFrac: Math.max(0.5, Math.min(dims.cols - 0.5, colFrac ?? col + 0.5)),
      yaw: Number.isFinite(enemy.yaw) ? enemy.yaw : 0,
      state: enemy.state || 'patrol',
      visibilityReason,
    });
  }

  return visible;
}

function encodeHazardStateCode(state) {
  switch (state) {
    case 'disabled':
      return 4;
    case 'active':
      return 3;
    case 'warning':
      return 2;
    case 'dormant':
    case 'idle':
      return 1;
    default: {
      if (typeof state !== 'string' || state.length === 0) return 1;
      let code = 17 + state.length;
      for (let i = 0; i < state.length; i += 1) {
        code = (Math.imul(code, 31) + state.charCodeAt(i)) | 0;
      }
      return code;
    }
  }
}

/**
 * Computes an allocation-free count + 32-bit state/cell signature across active
 * (non-disposed) hazards so minimap caches detect in-place `Map` mutations and
 * `HazardAgent.state` transitions (`dormant` -> `warning` -> `active` -> `disabled`).
 */
export function computeMinimapHazardsStateMeta(hazards, out = null) {
  const target = out || { count: 0, signature: 0 };
  let count = 0;
  let signature = 0;

  if (hazards) {
    if (Array.isArray(hazards)) {
      for (let i = 0; i < hazards.length; i += 1) {
        const h = hazards[i];
        if (!h || h.isDisposed) continue;
        count += 1;
        const row = Number.isInteger(h.row) ? h.row : -1;
        const col = Number.isInteger(h.col) ? h.col : -1;
        const stateCode = encodeHazardStateCode(h.state);
        signature =
          (Math.imul(signature, 131) +
            ((row + 7) << 11) +
            ((col + 13) << 3) +
            stateCode) |
          0;
      }
    } else if (typeof hazards.values === 'function') {
      for (const h of hazards.values()) {
        if (!h || h.isDisposed) continue;
        count += 1;
        const row = Number.isInteger(h.row) ? h.row : -1;
        const col = Number.isInteger(h.col) ? h.col : -1;
        const stateCode = encodeHazardStateCode(h.state);
        signature =
          (Math.imul(signature, 131) +
            ((row + 7) << 11) +
            ((col + 13) << 3) +
            stateCode) |
          0;
      }
    }
  }

  target.count = count;
  target.signature = (Math.imul(signature, 31) + count) | 0;
  return target;
}

/**
 * Centralizes hazard discovery/visibility on the minimap:
 * - Only hazards located on explored cells (`isCellDiscovered`) are visible.
 * - Undiscovered hazards remain strictly concealed.
 */
export function resolveVisibleMinimapHazards({
  maze,
  exploration,
  hazards = null,
} = {}) {
  const dims = getGridDims(maze);
  if (!dims || !exploration) return [];

  const rawHazards =
    hazards !== null && hazards !== undefined
      ? normalizeCollectionToArray(hazards)
      : Array.isArray(maze?.hazards)
        ? maze.hazards
        : [];

  if (rawHazards.length === 0) return [];

  const visible = [];
  for (let i = 0; i < rawHazards.length; i += 1) {
    const hazard = rawHazards[i];
    if (!hazard || hazard.isDisposed) continue;
    const row = hazard.row;
    const col = hazard.col;
    if (!isInBounds(row, col, dims.rows, dims.cols)) continue;
    if (!isCellDiscovered(exploration, row, col)) continue;

    visible.push({
      id: hazard.id || `hazard-${row}-${col}`,
      type: hazard.type || 'hazard',
      row,
      col,
      state: hazard.state || 'dormant',
    });
  }

  return visible;
}

/**
 * Builds a privacy-safe fog-of-war minimap snapshot.
 * Strictly filters maze geometry, start/exit, keycards, collectibles, and hazards
 * to explored cells only, and never exposes hidden enemies (only revealing enemies
 * when Watcher's Eye is active or when explicitly requested and within direct line-of-sight).
 */
export function buildMinimapSnapshot({
  maze,
  exploration,
  playerCell = null,
  playerWorldPos = null,
  yaw = 0,
  items = [],
  keycards = [],
  hazards = undefined,
  enemies = undefined,
  watchersEyeActive = false,
  activeEffects = null,
  includeThreatVisibility = false,
  objectivesEnabled = false,
  isExitLocked = false,
  activeHint = null,
} = {}) {
  const dims = getGridDims(maze);
  if (!dims || !exploration) {
    return null;
  }

  const exploredCells = [];
  for (let r = 0; r < dims.rows; r += 1) {
    for (let c = 0; c < dims.cols; c += 1) {
      if (isCellDiscovered(exploration, r, c)) {
        exploredCells.push({
          row: r,
          col: c,
          type: maze.grid[r][c] === CELL_TYPES.WALL ? 'wall' : 'path',
        });
      }
    }
  }

  const startVisible =
    maze.start && isCellDiscovered(exploration, maze.start.row, maze.start.col)
      ? { row: maze.start.row, col: maze.start.col }
      : null;

  const exitVisible =
    maze.exit && isCellDiscovered(exploration, maze.exit.row, maze.exit.col)
      ? {
          row: maze.exit.row,
          col: maze.exit.col,
          locked: Boolean(objectivesEnabled && isExitLocked),
        }
      : null;

  const visibleKeycards =
    objectivesEnabled && Array.isArray(keycards)
      ? keycards
          .filter((k) => k && isCellDiscovered(exploration, k.row, k.col))
          .map((k) => ({ id: k.id, row: k.row, col: k.col }))
      : [];

  const visibleItems = Array.isArray(items)
    ? items
        .filter(
          (item) => item && isCellDiscovered(exploration, item.row, item.col)
        )
        .map((item) => ({
          id: item.id,
          type: item.type,
          row: item.row,
          col: item.col,
        }))
    : [];

  let colPos = Number.isInteger(playerCell?.col) ? playerCell.col + 0.5 : 1.5;
  let rowPos = Number.isInteger(playerCell?.row) ? playerCell.row + 0.5 : 1.5;

  if (
    playerWorldPos &&
    Number.isFinite(playerWorldPos.x) &&
    Number.isFinite(playerWorldPos.z)
  ) {
    const originX = -(dims.cols * CELL_SIZE) / 2;
    const originZ = -(dims.rows * CELL_SIZE) / 2;
    colPos = Math.max(
      0.5,
      Math.min(dims.cols - 0.5, (playerWorldPos.x - originX) / CELL_SIZE)
    );
    rowPos = Math.max(
      0.5,
      Math.min(dims.rows - 0.5, (playerWorldPos.z - originZ) / CELL_SIZE)
    );
  }

  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const resolvedPlayerCell = {
    row: Math.floor(rowPos),
    col: Math.floor(colPos),
  };

  const snapshot = {
    rows: dims.rows,
    cols: dims.cols,
    discoveredCount: exploration.discoveredCount,
    totalCells: dims.rows * dims.cols,
    exploredCells,
    player: {
      row: resolvedPlayerCell.row,
      col: resolvedPlayerCell.col,
      colFrac: colPos,
      rowFrac: rowPos,
      yaw: safeYaw,
      headingX: -Math.sin(safeYaw),
      headingY: -Math.cos(safeYaw),
    },
    start: startVisible,
    exit: exitVisible,
    keycards: visibleKeycards,
    items: visibleItems,
    wayfinder: activeHint
      ? {
          direction: activeHint.direction,
          targetType: activeHint.targetType,
          distanceSteps: activeHint.distanceSteps,
          relativeDirection: activeHint.relativeDirection || 'ahead',
          relativeBearingRad: Number.isFinite(activeHint.relativeBearingRad)
            ? activeHint.relativeBearingRad
            : 0,
          nextStep:
            activeHint.nextStep &&
            isCellDiscovered(
              exploration,
              activeHint.nextStep.row,
              activeHint.nextStep.col
            )
              ? { row: activeHint.nextStep.row, col: activeHint.nextStep.col }
              : null,
        }
      : null,
  };

  if (hazards !== undefined) {
    snapshot.hazards = resolveVisibleMinimapHazards({
      maze,
      exploration,
      hazards,
    });
  }

  const allowEnemyCheck = Boolean(
    includeThreatVisibility ||
      watchersEyeActive ||
      (activeEffects?.watchersEyeRemainingMs || 0) > 0
  );
  if (allowEnemyCheck && enemies !== undefined) {
    const visibleEnemies = resolveVisibleMinimapEnemies({
      maze,
      exploration,
      enemies,
      playerCell: resolvedPlayerCell,
      playerWorldPos,
      watchersEyeActive,
      activeEffects,
    });
    if (visibleEnemies.length > 0 || includeThreatVisibility) {
      snapshot.enemies = visibleEnemies;
    }
  }

  return snapshot;
}

/**
 * Resolves the backing pixel ratio for the minimap, clamped to [1, 2].
 */
export function resolveMinimapDpr(devicePixelRatio) {
  const raw =
    devicePixelRatio !== undefined
      ? devicePixelRatio
      : typeof window !== 'undefined'
        ? window.devicePixelRatio
        : 1;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 1;
  }
  return Math.min(MINIMAP_MAX_DPR, Math.max(1, numeric));
}

/**
 * Allocates a caller-owned scratch object for `computeMinimapProjection()`.
 */
export function createMinimapProjectionScratch() {
  return {
    rows: 0,
    cols: 0,
    width: MINIMAP_DEFAULT_WIDTH,
    height: MINIMAP_DEFAULT_HEIGHT,
    cellSize: 0,
    offsetX: 0,
    offsetY: 0,
  };
}

/**
 * Allocates a caller-owned scratch object for `computeMinimapPlayerCoords()`.
 */
export function createMinimapPlayerCoordsScratch() {
  return {
    row: 1,
    col: 1,
    rowFrac: 1.5,
    colFrac: 1.5,
    yaw: 0,
    fx: 0,
    fy: -1,
    rx: 1,
    ry: 0,
  };
}

/**
 * Computes exact whole-maze uniform auto-fit projection matching web `renderMinimapCanvas()`.
 * Pass a caller-owned `out` object to avoid per-tick allocations.
 */
export function computeMinimapProjection(
  maze,
  width = MINIMAP_DEFAULT_WIDTH,
  height = MINIMAP_DEFAULT_HEIGHT,
  padding = MINIMAP_PADDING,
  out = null
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0])) {
    return null;
  }
  const rows = grid.length;
  const cols = grid[0].length;

  const safeW = Number.isFinite(width) && width > 0 ? width : MINIMAP_DEFAULT_WIDTH;
  const safeH =
    Number.isFinite(height) && height > 0 ? height : MINIMAP_DEFAULT_HEIGHT;
  const safePad = Number.isFinite(padding) && padding >= 0 ? padding : MINIMAP_PADDING;

  const drawW = Math.max(1, safeW - safePad * 2);
  const drawH = Math.max(1, safeH - safePad * 2);
  const cellSize = Math.min(drawW / cols, drawH / rows);
  const offsetX = (safeW - cellSize * cols) / 2;
  const offsetY = (safeH - cellSize * rows) / 2;

  const target = out || {
    rows: 0,
    cols: 0,
    width: 0,
    height: 0,
    cellSize: 0,
    offsetX: 0,
    offsetY: 0,
  };
  target.rows = rows;
  target.cols = cols;
  target.width = safeW;
  target.height = safeH;
  target.cellSize = cellSize;
  target.offsetX = offsetX;
  target.offsetY = offsetY;
  return target;
}

/**
 * Resolves continuous fractional grid coordinates and heading basis from player world/grid pose.
 * Pass a caller-owned `out` object to avoid per-tick allocations.
 */
export function computeMinimapPlayerCoords(
  maze,
  playerCell = null,
  playerWorldPos = null,
  yaw = 0,
  out = null
) {
  const target = out || {
    row: 1,
    col: 1,
    rowFrac: 1.5,
    colFrac: 1.5,
    yaw: 0,
    fx: 0,
    fy: -1,
    rx: 1,
    ry: 0,
  };
  const grid = maze?.grid;
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0])) {
    target.row = 1;
    target.col = 1;
    target.rowFrac = 1.5;
    target.colFrac = 1.5;
    target.yaw = safeYaw;
    target.fx = 0;
    target.fy = -1;
    target.rx = 1;
    target.ry = 0;
    return target;
  }

  const rows = grid.length;
  const cols = grid[0].length;

  let colFrac = Number.isInteger(playerCell?.col)
    ? playerCell.col + 0.5
    : (maze?.start?.col ?? 1) + 0.5;
  let rowFrac = Number.isInteger(playerCell?.row)
    ? playerCell.row + 0.5
    : (maze?.start?.row ?? 1) + 0.5;

  if (
    playerWorldPos &&
    Number.isFinite(playerWorldPos.x) &&
    Number.isFinite(playerWorldPos.z)
  ) {
    const originX = -(cols * CELL_SIZE) / 2;
    const originZ = -(rows * CELL_SIZE) / 2;
    colFrac = Math.max(
      0.5,
      Math.min(cols - 0.5, (playerWorldPos.x - originX) / CELL_SIZE)
    );
    rowFrac = Math.max(
      0.5,
      Math.min(rows - 0.5, (playerWorldPos.z - originZ) / CELL_SIZE)
    );
  }

  const fx = -Math.sin(safeYaw);
  const fy = -Math.cos(safeYaw);
  const rx = -fy;
  const ry = fx;

  target.row = Math.max(0, Math.min(rows - 1, Math.floor(rowFrac)));
  target.col = Math.max(0, Math.min(cols - 1, Math.floor(colFrac)));
  target.rowFrac = rowFrac;
  target.colFrac = colFrac;
  target.yaw = safeYaw;
  target.fx = fx;
  target.fy = fy;
  target.rx = rx;
  target.ry = ry;
  return target;
}

/**
 * Merges discovered maze cells within `exploration.minRow..maxRow` into contiguous
 * horizontal row runs so large 51x51+ mazes render cleanly in minimal native View nodes.
 */
export function buildDiscoveredTerrainRuns(maze, exploration) {
  const grid = maze?.grid;
  if (
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0]) ||
    !exploration ||
    exploration.discoveredCount <= 0
  ) {
    return [];
  }
  const rows = grid.length;
  const cols = grid[0].length;

  const hasBounds =
    Number.isInteger(exploration.minRow) &&
    Number.isInteger(exploration.maxRow) &&
    Number.isInteger(exploration.minCol) &&
    Number.isInteger(exploration.maxCol);

  const startRow = hasBounds ? Math.max(0, exploration.minRow) : 0;
  const endRow = hasBounds
    ? Math.min(rows - 1, exploration.maxRow)
    : rows - 1;
  const startCol = hasBounds ? Math.max(0, exploration.minCol) : 0;
  const endCol = hasBounds
    ? Math.min(cols - 1, exploration.maxCol)
    : cols - 1;

  const runs = [];
  for (let r = startRow; r <= endRow; r += 1) {
    const rowArr = grid[r];
    let runStart = -1;
    let runIsWall = false;

    for (let c = startCol; c <= endCol; c += 1) {
      const discovered = isCellDiscovered(exploration, r, c);
      if (!discovered) {
        if (runStart !== -1) {
          runs.push({
            key: `${r}:${runStart}:${runIsWall ? 1 : 0}`,
            row: r,
            colStart: runStart,
            colSpan: c - runStart,
            isWall: runIsWall,
          });
          runStart = -1;
        }
        continue;
      }

      const isWall = rowArr[c] === CELL_TYPES.WALL;
      if (runStart === -1) {
        runStart = c;
        runIsWall = isWall;
      } else if (isWall !== runIsWall) {
        runs.push({
          key: `${r}:${runStart}:${runIsWall ? 1 : 0}`,
          row: r,
          colStart: runStart,
          colSpan: c - runStart,
          isWall: runIsWall,
        });
        runStart = c;
        runIsWall = isWall;
      }
    }

    if (runStart !== -1) {
      runs.push({
        key: `${r}:${runStart}:${runIsWall ? 1 : 0}`,
        row: r,
        colStart: runStart,
        colSpan: endCol + 1 - runStart,
        isWall: runIsWall,
      });
    }
  }

  return runs;
}
