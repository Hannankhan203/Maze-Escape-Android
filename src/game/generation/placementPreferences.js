import { CELL_TYPES } from './mazeConfig';

/**
 * Authoritative registry of supported placement preferences.
 */
export const PLACEMENT_PREFERENCE_REGISTRY = Object.freeze({
  auto: Object.freeze({
    id: 'auto',
    label: 'Automatic / Balanced',
    description:
      'Default balanced procedural distribution based on production level progression and PRNG streams.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  near_start: Object.freeze({
    id: 'near_start',
    label: 'Near Player Start',
    description:
      'Prefers candidate cells in the vicinity of the starting elevator while strictly respecting minimum safety buffers.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  far_start: Object.freeze({
    id: 'far_start',
    label: 'Far From Player Start',
    description:
      'Prefers candidate cells deepest in the maze, distant from the starting elevator.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  corridors: Object.freeze({
    id: 'corridors',
    label: 'Near Corridors',
    description:
      'Prefers straight corridor passage cells with exactly two opposite open passages.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  dead_ends: Object.freeze({
    id: 'dead_ends',
    label: 'Dead Ends',
    description:
      'Prefers cul-de-sacs and terminal corridor cells with only one open neighbor.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  central: Object.freeze({
    id: 'central',
    label: 'Central Area',
    description:
      'Prefers locations closer to the geometric center of the maze grid.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  spread: Object.freeze({
    id: 'spread',
    label: 'Spread Out',
    description:
      'Distributes instances widely across the maze to maximize mutual separation and prevent clustering.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  clustered: Object.freeze({
    id: 'clustered',
    label: 'Clustered',
    description:
      'Groups multiple instances in proximate cells or neighboring corridors where safe.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
  isolated: Object.freeze({
    id: 'isolated',
    label: 'Isolated',
    description:
      'Prefers locations maximizing physical separation from all other gameplay entities.',
    supportedCategories: [
      'hazards',
      'collectibles',
      'hidingSpots',
      'enemies',
      'environmentalObjects',
    ],
  }),
});

export const SUPPORTED_PLACEMENT_PREFERENCES = Object.keys(
  PLACEMENT_PREFERENCE_REGISTRY
);

const BFS_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/**
 * Computes multi-source BFS path distance across walkable cells.
 */
export function computeBfsDistanceMap(grid, origins = []) {
  if (!grid || !Array.isArray(grid) || grid.length === 0) return null;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  if (cols === 0) return null;

  const originList = Array.isArray(origins)
    ? origins
    : origins
      ? [origins]
      : [];
  if (originList.length === 0) return null;

  const dists = new Int32Array(rows * cols);
  dists.fill(-1);

  const queueR = new Int32Array(rows * cols);
  const queueC = new Int32Array(rows * cols);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < originList.length; i += 1) {
    const origin = originList[i];
    const r = origin?.row ?? origin?.spawnCell?.row;
    const c = origin?.col ?? origin?.spawnCell?.col;
    if (
      Number.isInteger(r) &&
      Number.isInteger(c) &&
      r >= 0 &&
      r < rows &&
      c >= 0 &&
      c < cols &&
      grid[r][c] === CELL_TYPES.PATH
    ) {
      const idx = r * cols + c;
      if (dists[idx] === -1) {
        dists[idx] = 0;
        queueR[tail] = r;
        queueC[tail] = c;
        tail += 1;
      }
    }
  }

  if (tail === 0) return null;

  let maxDist = 0;
  while (head < tail) {
    const r = queueR[head];
    const c = queueC[head];
    head += 1;
    const baseDist = dists[r * cols + c];
    if (baseDist > maxDist) maxDist = baseDist;

    for (let d = 0; d < 4; d += 1) {
      const nr = r + BFS_DIRS[d][0];
      const nc = c + BFS_DIRS[d][1];
      if (
        nr >= 0 &&
        nr < rows &&
        nc >= 0 &&
        nc < cols &&
        grid[nr][nc] === CELL_TYPES.PATH
      ) {
        const nIdx = nr * cols + nc;
        if (dists[nIdx] === -1) {
          dists[nIdx] = baseDist + 1;
          queueR[tail] = nr;
          queueC[tail] = nc;
          tail += 1;
        }
      }
    }
  }

  return { dists, maxDist, rows, cols };
}

/**
 * Inspects a grid tile and identifies its topological character.
 */
export function getCellTopology(grid, row, col) {
  if (!grid || !Array.isArray(grid)) return 'unknown';
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  if (
    row < 0 ||
    row >= rows ||
    col < 0 ||
    col >= cols ||
    grid[row][col] !== CELL_TYPES.PATH
  ) {
    return 'wall';
  }

  const north = row > 0 && grid[row - 1][col] === CELL_TYPES.PATH;
  const south = row < rows - 1 && grid[row + 1][col] === CELL_TYPES.PATH;
  const west = col > 0 && grid[row][col - 1] === CELL_TYPES.PATH;
  const east = col < cols - 1 && grid[row][col + 1] === CELL_TYPES.PATH;

  const openCount =
    (north ? 1 : 0) + (south ? 1 : 0) + (west ? 1 : 0) + (east ? 1 : 0);

  if (openCount === 1) return 'dead_end';
  if (openCount === 2) {
    if ((north && south) || (west && east)) return 'corridor';
    return 'turn';
  }
  if (openCount === 3) return 'junction';
  if (openCount === 4) return 'cross';
  return 'isolated_cell';
}

/**
 * Sorts and filters candidate cells according to a placement preference.
 */
export function sortCandidatesByPreference(
  candidates = [],
  preference = 'auto',
  context = {}
) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return {
      sortedCandidates: [],
      preferredCount: 0,
      fallbackUsed: false,
      preferenceImpossible: preference !== 'auto',
      reason: 'no_candidates',
    };
  }

  const pref = PLACEMENT_PREFERENCE_REGISTRY[preference] ? preference : 'auto';
  if (pref === 'auto') {
    return {
      sortedCandidates: [...candidates],
      preferredCount: candidates.length,
      fallbackUsed: false,
      preferenceImpossible: false,
    };
  }

  const allowFallback = context?.allowFallback === true;
  const grid = context.grid || null;
  const rows = context.rows || grid?.length || 21;
  const cols = context.cols || grid?.[0]?.length || 21;
  const centerR = (rows - 1) / 2;
  const centerC = (cols - 1) / 2;
  const placed = Array.isArray(context.placedInstances)
    ? context.placedInstances
    : [];
  const allEntities = Array.isArray(context.allEntities)
    ? context.allEntities
    : [];

  const startBfs =
    grid && context.start ? computeBfsDistanceMap(grid, context.start) : null;
  const placedBfs =
    pref === 'spread' && grid && placed.length > 0
      ? computeBfsDistanceMap(grid, placed)
      : null;
  const anchorBfs =
    pref === 'clustered' && grid && placed.length > 0
      ? computeBfsDistanceMap(grid, placed[0])
      : null;

  const isolatedEntityPool =
    pref === 'isolated'
      ? [
          ...(context.start ? [context.start] : []),
          ...(context.exit ? [context.exit] : []),
          ...allEntities,
          ...placed,
        ]
      : [];
  const isolatedBfs =
    pref === 'isolated' && grid && isolatedEntityPool.length > 0
      ? computeBfsDistanceMap(grid, isolatedEntityPool)
      : null;

  const startDistances = candidates.map((cand) => {
    if (Number.isFinite(cand.dist)) return cand.dist;
    if (startBfs) {
      const d = startBfs.dists[cand.row * startBfs.cols + cand.col];
      if (d >= 0) return d;
    }
    return (
      Math.abs(cand.row - (context.start?.row ?? 1)) +
      Math.abs(cand.col - (context.start?.col ?? 1))
    );
  });

  let maxObservedDist = Number.isFinite(context.maxDistance)
    ? context.maxDistance
    : startBfs?.maxDist || 0;
  if (maxObservedDist <= 0) {
    for (let i = 0; i < startDistances.length; i += 1) {
      if (startDistances[i] > maxObservedDist) {
        maxObservedDist = startDistances[i];
      }
    }
  }

  const nearThreshold = Math.max(7, Math.ceil(maxObservedDist * 0.45));
  const farThreshold = Math.min(
    Math.max(4, Math.floor(maxObservedDist * 0.5)),
    Math.max(0, maxObservedDist - 2)
  );

  const scored = candidates.map((cand, index) => {
    const r = cand.row;
    const c = cand.col;
    const distFromStart = startDistances[index];

    let isStrictMatch = false;
    let score = 0;

    switch (pref) {
      case 'near_start': {
        score = -distFromStart;
        isStrictMatch = distFromStart <= nearThreshold;
        break;
      }
      case 'far_start': {
        score = distFromStart;
        isStrictMatch = distFromStart >= farThreshold;
        break;
      }
      case 'corridors': {
        const topo =
          cand.topology || (grid ? getCellTopology(grid, r, c) : 'unknown');
        if (topo === 'corridor') {
          score = 1000 - distFromStart * 0.01;
          isStrictMatch = true;
        } else if (topo === 'turn') {
          score = 500 - distFromStart * 0.01;
        } else {
          score = -distFromStart;
        }
        break;
      }
      case 'dead_ends': {
        const topo =
          cand.topology || (grid ? getCellTopology(grid, r, c) : 'unknown');
        if (topo === 'dead_end') {
          score = 1000 - distFromStart * 0.01;
          isStrictMatch = true;
        } else if (topo === 'turn') {
          score = 200 - distFromStart * 0.01;
        } else {
          score = -distFromStart;
        }
        break;
      }
      case 'central': {
        const distToCenter = Math.hypot(r - centerR, c - centerC);
        score = -distToCenter;
        isStrictMatch = distToCenter <= Math.max(4, Math.max(rows, cols) * 0.35);
        break;
      }
      case 'spread': {
        if (placed.length === 0) {
          score = distFromStart;
          isStrictMatch = true;
        } else {
          let minDistanceToPlaced = Infinity;
          if (placedBfs) {
            const d = placedBfs.dists[r * placedBfs.cols + c];
            if (d >= 0) minDistanceToPlaced = d;
          }
          if (!Number.isFinite(minDistanceToPlaced)) {
            for (let j = 0; j < placed.length; j += 1) {
              const p = placed[j];
              const pr = p.row ?? p.spawnCell?.row;
              const pc = p.col ?? p.spawnCell?.col;
              if (Number.isInteger(pr) && Number.isInteger(pc)) {
                const d = Math.abs(r - pr) + Math.abs(c - pc);
                if (d < minDistanceToPlaced) minDistanceToPlaced = d;
              }
            }
          }
          score = minDistanceToPlaced;
          isStrictMatch = minDistanceToPlaced >= 3;
        }
        break;
      }
      case 'clustered': {
        if (placed.length === 0) {
          let nearbyCount = 0;
          for (let k = 0; k < candidates.length; k += 1) {
            if (k === index) continue;
            const other = candidates[k];
            if (Math.abs(other.row - r) + Math.abs(other.col - c) <= 4) {
              nearbyCount += 1;
            }
          }
          score = nearbyCount * 10 - distFromStart * 0.01;
          isStrictMatch = true;
        } else {
          const anchor = placed[0];
          const ar = anchor.row ?? anchor.spawnCell?.row ?? 1;
          const ac = anchor.col ?? anchor.spawnCell?.col ?? 1;
          const distToAnchor =
            anchorBfs && anchorBfs.dists[r * anchorBfs.cols + c] >= 0
              ? anchorBfs.dists[r * anchorBfs.cols + c]
              : Math.abs(r - ar) + Math.abs(c - ac);
          score = -distToAnchor;
          isStrictMatch = distToAnchor >= 1 && distToAnchor <= 5;
        }
        break;
      }
      case 'isolated': {
        let minEntityDist = Infinity;
        if (isolatedBfs) {
          const d = isolatedBfs.dists[r * isolatedBfs.cols + c];
          if (d >= 0) minEntityDist = d;
        } else if (isolatedEntityPool.length > 0) {
          for (let j = 0; j < isolatedEntityPool.length; j += 1) {
            const ent = isolatedEntityPool[j];
            const er = ent.row ?? ent.spawnCell?.row;
            const ec = ent.col ?? ent.spawnCell?.col;
            if (Number.isInteger(er) && Number.isInteger(ec)) {
              const d = Math.abs(r - er) + Math.abs(c - ec);
              if (d < minEntityDist) minEntityDist = d;
            }
          }
        }
        score = minEntityDist;
        isStrictMatch = minEntityDist >= 4;
        break;
      }
      default: {
        score = 0;
        isStrictMatch = true;
      }
    }

    return {
      cand,
      score,
      isStrictMatch,
    };
  });

  const strictMatches = scored
    .filter((s) => s.isStrictMatch)
    .sort(
      (a, b) =>
        b.score - a.score || a.cand.row - b.cand.row || a.cand.col - b.cand.col
    );
  const fallbackMatches = scored
    .filter((s) => !s.isStrictMatch)
    .sort(
      (a, b) =>
        b.score - a.score || a.cand.row - b.cand.row || a.cand.col - b.cand.col
    );

  const preferredCount = strictMatches.length;

  if (!allowFallback) {
    if (preferredCount === 0) {
      return {
        sortedCandidates: [],
        preferredCount: 0,
        fallbackUsed: false,
        preferenceImpossible: true,
        reason: `strict_preference_${pref}_unavailable`,
      };
    }
    return {
      sortedCandidates: strictMatches.map((s) => s.cand),
      preferredCount,
      fallbackUsed: false,
      preferenceImpossible: false,
    };
  }

  const fallbackUsed = preferredCount === 0;
  return {
    sortedCandidates: [...strictMatches, ...fallbackMatches].map((s) => s.cand),
    preferredCount,
    fallbackUsed,
    preferenceImpossible: false,
    reason: fallbackUsed ? `preference_${pref}_unmet_falling_back` : undefined,
  };
}
