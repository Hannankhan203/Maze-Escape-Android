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

const QUANTITY_INELIGIBLE_ENVIRONMENTAL_IDS = new Set([
  'broken_start_elevator',
  'extraction_elevator',
  'keycard_exit_lock',
  'ceiling_lights',
  'ceiling_vents',
  'ceiling_electrical',
  'structural_deterioration',
  'elevator_shafts',
  'surface_imperfections_graffiti',
]);

function extractDecoyList(hazardDecoys) {
  if (!hazardDecoys) return [];
  if (Array.isArray(hazardDecoys)) return hazardDecoys;
  if (Array.isArray(hazardDecoys.decoys)) return hazardDecoys.decoys;
  const source =
    hazardDecoys.byLayer && typeof hazardDecoys.byLayer === 'object'
      ? hazardDecoys.byLayer
      : hazardDecoys;
  if (!source || typeof source !== 'object') return [];
  const flat = [];
  for (const [layerKey, arr] of Object.entries(source)) {
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i += 1) {
      const entry = arr[i];
      if (!entry) continue;
      flat.push(
        entry.decoyLayer ? entry : { ...entry, decoyLayer: layerKey }
      );
    }
  }
  return flat;
}

/**
 * Builds a comprehensive generation validation report for a Sandbox session.
 * Compares requested vs placed quantities from actual generator reports, tracks
 * placement preference fulfillment vs fallbacks, and records failure diagnostics.
 */
export function buildSandboxGenerationValidationReport({
  sandboxConfig = null,
  seed = null,
  dimensions = null,
  generationMode = 'sandbox',
  hazardsReport = null,
  collectiblesReport = null,
  hidingSpotsReport = null,
  enemiesReport = null,
  propsReport = null,
  decoysReport = null,
  hazards = [],
  collectibles = null,
  hidingSpots = [],
  enemies = [],
  props = [],
  hazardDecoys = null,
} = {}) {
  const itemsReport = {};
  const architectureAndSingletons = {};
  const selectedEntities = [];
  const excludedEntities = [];
  const omittedByConstraints = [];
  const warnings = [];
  const blockingErrors = [];
  const failures = [];

  const categorySummaries = {
    hazards: {
      requested: 0,
      manual: 0,
      automatic: 0,
      actual: 0,
      failed: 0,
      selectedCount: 0,
      excludedCount: 0,
      supportedOnAndroid: false,
    },
    collectibles: {
      requested: 0,
      manual: 0,
      automatic: 0,
      actual: 0,
      failed: 0,
      selectedCount: 0,
      excludedCount: 0,
      supportedOnAndroid: true,
    },
    keycards: {
      requested: 0,
      manual: 0,
      automatic: 0,
      actual: 0,
      failed: 0,
      selectedCount: 0,
      excludedCount: 0,
      supportedOnAndroid: true,
    },
    hidingSpots: {
      requested: 0,
      manual: 0,
      automatic: 0,
      actual: 0,
      failed: 0,
      selectedCount: 0,
      excludedCount: 0,
      supportedOnAndroid: true,
    },
    enemies: {
      requested: 0,
      manual: 0,
      automatic: 0,
      actual: 0,
      failed: 0,
      selectedCount: 0,
      excludedCount: 0,
      supportedOnAndroid: true,
    },
    environmentalProps: {
      requested: 0,
      manual: 0,
      automatic: 0,
      actual: 0,
      failed: 0,
      selectedCount: 0,
      excludedCount: 0,
      supportedOnAndroid: true,
    },
  };

  let totalRequested = 0;
  let totalPlaced = 0;
  let totalFailed = 0;
  let allPreferencesAchieved = true;
  let anyFallbackUsed = false;

  const flatDecoys = extractDecoyList(hazardDecoys);
  const categories = sandboxConfig?.categories || {};

  for (const [catId, catObj] of Object.entries(categories)) {
    const catItems = catObj?.items || {};
    itemsReport[catId] = {};

    for (const [itemId, itemEntry] of Object.entries(catItems)) {
      if (
        catId === 'environmentalObjects' &&
        QUANTITY_INELIGIBLE_ENVIRONMENTAL_IDS.has(itemId)
      ) {
        const isEnabled = Boolean(itemEntry?.enabled);
        architectureAndSingletons[itemId] = {
          itemId,
          enabled: isEnabled,
          type: 'architecture_or_singleton',
        };
        if (isEnabled) {
          selectedEntities.push({
            categoryId: catId,
            itemId,
            kind: 'architecture_or_singleton',
          });
        } else {
          excludedEntities.push({
            categoryId: catId,
            itemId,
            reason: 'disabled_by_config',
          });
        }
        continue;
      }

      const summaryBucketKey =
        catId === 'collectibles' && itemId === 'resonance_keycard'
          ? 'keycards'
          : catId === 'environmentalObjects'
            ? 'environmentalProps'
            : catId;

      if (!itemEntry?.enabled) {
        excludedEntities.push({
          categoryId: catId,
          itemId,
          reason: 'disabled_by_config',
        });
        if (categorySummaries[summaryBucketKey]) {
          categorySummaries[summaryBucketKey].excludedCount += 1;
        }
        continue;
      }

      // Dynamic lethal hazards are not supported in the Android runtime yet.
      if (catId === 'hazards' && hazardsReport?.supportedOnAndroid !== true) {
        excludedEntities.push({
          categoryId: catId,
          itemId,
          reason: 'unsupported_on_android',
        });
        if (categorySummaries.hazards) {
          categorySummaries.hazards.excludedCount += 1;
        }
        continue;
      }

      selectedEntities.push({ categoryId: catId, itemId, kind: 'spawnable' });
      if (categorySummaries[summaryBucketKey]) {
        categorySummaries[summaryBucketKey].selectedCount += 1;
      }

      const hasExplicitQty =
        itemEntry.quantity !== null && itemEntry.quantity !== undefined;
      const explicitQty = hasExplicitQty
        ? Math.max(0, Math.floor(Number(itemEntry.quantity) || 0))
        : null;
      if (explicitQty === 0) {
        excludedEntities.push({
          categoryId: catId,
          itemId,
          reason: 'quantity_zero',
        });
        if (categorySummaries[summaryBucketKey]) {
          categorySummaries[summaryBucketKey].excludedCount += 1;
        }
      }
      const prefRequested = itemEntry.placementPreference || 'auto';

      let requestedQty = explicitQty;
      let placedCount = 0;
      let actualLocations = [];
      let matchedEntities;
      let genPrefMeta = null;
      let genFailureReasons = [];
      let itemFailures = [];

      if (catId === 'hazards') {
        matchedEntities = (Array.isArray(hazards) ? hazards : []).filter(
          (h) => h.type === itemId
        );
        placedCount = matchedEntities.length;
        actualLocations = matchedEntities.map((h) => ({
          row: h.row,
          col: h.col,
          isManual: Boolean(h.isManual || h.placementOrigin === 'manual'),
          manualId: h.manualId || null,
        }));
        if (requestedQty === null) {
          requestedQty = hazardsReport?.requestedByType?.[itemId] ?? placedCount;
        }
        genPrefMeta = hazardsReport?.preferencesByType?.[itemId] || null;
        if (Array.isArray(hazardsReport?.failures)) {
          itemFailures = hazardsReport.failures.filter((f) => f.type === itemId);
          genFailureReasons = itemFailures.map((f) => f.reason);
        }
      } else if (catId === 'collectibles') {
        if (itemId === 'resonance_keycard') {
          matchedEntities = collectibles?.keycards || [];
          placedCount = matchedEntities.length;
          actualLocations = matchedEntities.map((k) => ({
            row: k.row,
            col: k.col,
            isManual: Boolean(k.isManual || k.placementOrigin === 'manual'),
            manualId: k.manualId || null,
          }));
          if (requestedQty === null) {
            requestedQty =
              collectiblesReport?.keycardTarget ??
              collectiblesReport?.keycardReport?.keycardTarget ??
              collectiblesReport?.requestedByCategory?.resonance_keycard ??
              placedCount;
          }
          genPrefMeta =
            collectiblesReport?.preferencesByCategory?.resonance_keycard ||
            collectiblesReport?.keycardReport?.preferencesByCategory
              ?.resonance_keycard ||
            null;
          if (Array.isArray(collectiblesReport?.keycardReport?.failures)) {
            itemFailures = collectiblesReport.keycardReport.failures.filter(
              (f) =>
                f.category === 'resonance_keycard' ||
                f.type === 'resonance_keycard'
            );
            genFailureReasons = itemFailures.map((f) => f.reason);
          }
          const kcFailReason =
            collectiblesReport?.keycardFailureReason ||
            collectiblesReport?.keycardReport?.keycardFailureReason;
          if (kcFailReason && !genFailureReasons.includes(kcFailReason)) {
            genFailureReasons.push(kcFailReason);
          }
        } else {
          matchedEntities = (collectibles?.items || []).filter(
            (it) => it.type === itemId || it.category === itemId
          );
          placedCount = matchedEntities.length;
          actualLocations = matchedEntities.map((it) => ({
            row: it.row,
            col: it.col,
            isManual: Boolean(it.isManual || it.placementOrigin === 'manual'),
            manualId: it.manualId || null,
          }));
          if (requestedQty === null) {
            requestedQty =
              collectiblesReport?.allocatedByCategory?.[itemId] ??
              collectiblesReport?.itemReport?.allocatedByCategory?.[itemId] ??
              collectiblesReport?.requestedByCategory?.[itemId] ??
              placedCount;
          }
          genPrefMeta =
            collectiblesReport?.preferencesByCategory?.[itemId] ||
            collectiblesReport?.itemReport?.preferencesByCategory?.[itemId] ||
            null;
          if (Array.isArray(collectiblesReport?.failures)) {
            itemFailures = collectiblesReport.failures.filter(
              (f) => f.category === itemId || f.type === itemId
            );
            genFailureReasons = itemFailures.map((f) => f.reason);
          }
        }
      } else if (catId === 'hidingSpots') {
        matchedEntities = (Array.isArray(hidingSpots) ? hidingSpots : []).filter(
          (s) => s.type === itemId
        );
        placedCount = matchedEntities.length;
        actualLocations = matchedEntities.map((s) => ({
          row: s.row,
          col: s.col,
          isManual: Boolean(s.isManual || s.placementOrigin === 'manual'),
          manualId: s.manualId || null,
        }));
        if (requestedQty === null) {
          requestedQty =
            hidingSpotsReport?.requestedByType?.[itemId] ?? placedCount;
        }
        genPrefMeta = hidingSpotsReport?.preferencesByType?.[itemId] || null;
        if (Array.isArray(hidingSpotsReport?.failures)) {
          itemFailures = hidingSpotsReport.failures.filter(
            (f) => f.type === itemId
          );
          genFailureReasons = itemFailures.map((f) => f.reason);
        }
      } else if (catId === 'enemies') {
        matchedEntities = (Array.isArray(enemies) ? enemies : []).filter(
          (e) => e.type === itemId
        );
        placedCount = matchedEntities.length;
        actualLocations = matchedEntities.map((e) => ({
          row: e.spawnCell?.row ?? e.row,
          col: e.spawnCell?.col ?? e.col,
          isManual: Boolean(e.isManual || e.placementOrigin === 'manual'),
          manualId: e.manualId || null,
        }));
        if (requestedQty === null) {
          requestedQty = enemiesReport?.requestedByType?.[itemId] ?? placedCount;
        }
        genPrefMeta = enemiesReport?.preferences?.[itemId] || null;
        if (Array.isArray(enemiesReport?.failures)) {
          itemFailures = enemiesReport.failures.filter(
            (f) => f.type === itemId || f.archetype === itemId
          );
          genFailureReasons = itemFailures.map((f) => f.reason);
        }
      } else if (catId === 'environmentalObjects') {
        if (itemId === 'hazard_decoys') {
          matchedEntities = flatDecoys;
          placedCount = matchedEntities.length;
          actualLocations = matchedEntities.map((d) => ({
            row: d.row,
            col: d.col,
            isManual: false,
            manualId: null,
          }));
          if (requestedQty === null) {
            requestedQty = decoysReport?.requestedCount ?? placedCount;
          }
          genPrefMeta = decoysReport?.preferenceReport || null;
          if (Array.isArray(decoysReport?.failures)) {
            genFailureReasons = decoysReport.failures.map((f) =>
              typeof f === 'string' ? f : f.reason
            );
            itemFailures = decoysReport.failures.map((f) =>
              typeof f === 'string'
                ? { type: itemId, reason: f }
                : { type: itemId, ...f }
            );
          }
        } else {
          matchedEntities = (Array.isArray(props) ? props : []).filter(
            (p) => p.type === itemId
          );
          placedCount = matchedEntities.length;
          actualLocations = matchedEntities.map((p) => ({
            row: p.row,
            col: p.col,
            isManual: Boolean(p.isManual || p.placementOrigin === 'manual'),
            manualId: p.manualId || null,
          }));
          if (requestedQty === null) {
            requestedQty =
              propsReport?.requestedByType?.[itemId] ?? placedCount;
          }
          genPrefMeta = propsReport?.preferencesByType?.[itemId] || null;
          if (Array.isArray(propsReport?.failures)) {
            itemFailures = propsReport.failures.filter(
              (f) => f.type === itemId
            );
            genFailureReasons = itemFailures.map((f) => f.reason);
          }
        }
      }

      if (requestedQty === null) requestedQty = placedCount;

      const manualPlacements = Array.isArray(itemEntry?.manualPlacements)
        ? itemEntry.manualPlacements
        : [];
      const manualRequested = manualPlacements.length;
      let manualPlaced = 0;
      const coordVerifications = [];
      const seenManualKeys = new Set();
      let duplicateManualCount = 0;

      for (let mIdx = 0; mIdx < manualPlacements.length; mIdx += 1) {
        const mp = manualPlacements[mIdx];
        if (mp && Number.isInteger(mp.row) && Number.isInteger(mp.col)) {
          const coordKey = `${mp.row},${mp.col}`;
          if (seenManualKeys.has(coordKey)) {
            duplicateManualCount += 1;
          } else {
            seenManualKeys.add(coordKey);
          }
          const matchedLocs = actualLocations.filter(
            (loc) => loc.row === mp.row && loc.col === mp.col
          );
          const matched = matchedLocs.length > 0;
          const hasManualOrigin = matchedLocs.some((loc) => loc.isManual);
          const identityMatch =
            !mp.id || matchedLocs.some((loc) => loc.manualId === mp.id);
          if (matched) {
            manualPlaced += 1;
          }
          coordVerifications.push({
            categoryId: catId,
            itemId,
            row: mp.row,
            col: mp.col,
            manualId: mp.id || null,
            verified: matched,
            manualOriginVerified: matched && hasManualOrigin,
            identityVerified: matched && identityMatch,
            duplicateOnCell: matchedLocs.length > 1,
          });
        }
      }

      if (
        explicitQty === 0 &&
        manualRequested > 0 &&
        !genFailureReasons.includes('quantity_zero_conflict')
      ) {
        genFailureReasons.push('quantity_zero_conflict');
      }

      const failedCount = Math.max(0, requestedQty - placedCount);
      const fallbackUsed = Boolean(
        genPrefMeta?.fallbackUsed || (genPrefMeta?.fallbackCount || 0) > 0
      );
      if (fallbackUsed) anyFallbackUsed = true;

      const prefAchieved =
        requestedQty === 0
          ? true
          : prefRequested === 'auto'
            ? placedCount > 0
            : genPrefMeta
              ? typeof genPrefMeta.achieved === 'boolean'
                ? genPrefMeta.achieved
                : failedCount === 0 && !fallbackUsed
              : placedCount === requestedQty;

      if (requestedQty > 0 && !prefAchieved) {
        allPreferencesAchieved = false;
      }

      const manualFailed = Math.max(0, manualRequested - manualPlaced);
      const effectiveRequested = Math.max(
        requestedQty,
        explicitQty === 0 ? 0 : manualRequested
      );
      const autoRequested = Math.max(0, effectiveRequested - manualRequested);
      const autoPlaced = Math.max(0, placedCount - manualPlaced);
      const autoFailed = Math.max(0, autoRequested - autoPlaced);

      if (manualFailed > 0) {
        genFailureReasons.push(
          `manual_placement_unmet (${manualFailed}/${manualRequested} missed)`
        );
      }
      if (duplicateManualCount > 0) {
        warnings.push(
          `${itemId} contains ${duplicateManualCount} duplicate manual coordinate request(s).`
        );
      }

      for (let fIdx = 0; fIdx < itemFailures.length; fIdx += 1) {
        const f = itemFailures[fIdx];
        const reasonValue = f.reason || f.reasonCode || 'placement_failed';
        failures.push({
          categoryId: catId,
          itemId,
          type: f.type || f.category || itemId,
          row: f.row ?? null,
          col: f.col ?? null,
          isManual: Boolean(f.isManual || f.placementOrigin === 'manual'),
          placementOrigin:
            f.placementOrigin || (f.isManual ? 'manual' : 'automatic'),
          stage: f.stage || 'placement',
          reason: reasonValue,
          reasonCode: reasonValue,
        });
      }

      if (failedCount > 0 && requestedQty > 0) {
        omittedByConstraints.push({
          categoryId: catId,
          itemId,
          requested: requestedQty,
          actual: placedCount,
          omitted: failedCount,
          reasons: Array.from(new Set(genFailureReasons)),
        });
      }

      if (fallbackUsed) {
        warnings.push(
          `${itemId}: placement preference '${prefRequested}' used fallback placement on ${genPrefMeta?.fallbackCount || 1} instance(s).`
        );
      }

      const uniqueReasons = Array.from(
        new Set(
          genFailureReasons.length > 0
            ? genFailureReasons
            : failedCount > 0
              ? [
                  prefRequested !== 'auto'
                    ? `preference_${prefRequested}_or_capacity_unmet`
                    : 'insufficient_valid_capacity',
                ]
              : []
        )
      );

      totalRequested += requestedQty;
      totalPlaced += placedCount;
      totalFailed += failedCount;

      const bucket = categorySummaries[summaryBucketKey];
      if (bucket) {
        bucket.requested += requestedQty;
        bucket.manual += manualRequested;
        bucket.automatic += autoRequested;
        bucket.actual += placedCount;
        bucket.failed += failedCount;
      }

      itemsReport[catId][itemId] = {
        itemId,
        categoryId: catId,
        requestedQuantity: requestedQty,
        placedQuantity: placedCount,
        failedQuantity: failedCount,
        manualRequested,
        manualPlaced,
        manualFailed,
        automaticRequested: autoRequested,
        automaticPlaced: autoPlaced,
        automaticFailed: autoFailed,
        manualCoordinateVerifications: coordVerifications,
        placementPreferenceRequested: prefRequested,
        placementPreferenceAchieved: prefAchieved,
        fallbackPlacementUsed: fallbackUsed,
        achievedCount:
          genPrefMeta?.achievedCount ?? (prefAchieved ? placedCount : 0),
        fallbackCount:
          genPrefMeta?.fallbackCount ?? (fallbackUsed ? placedCount : 0),
        failureReasons: uniqueReasons,
        locations: actualLocations.map(({ row, col }) => ({ row, col })),
      };
    }
  }

  const allManualVerifications = [];
  let totalManualReq = 0;
  let totalManualPlc = 0;
  let totalAutoReq = 0;
  let totalAutoPlc = 0;
  for (const catObj of Object.values(itemsReport)) {
    for (const itemObj of Object.values(catObj)) {
      if (Array.isArray(itemObj.manualCoordinateVerifications)) {
        allManualVerifications.push(...itemObj.manualCoordinateVerifications);
      }
      totalManualReq += itemObj.manualRequested || 0;
      totalManualPlc += itemObj.manualPlaced || 0;
      totalAutoReq += itemObj.automaticRequested || 0;
      totalAutoPlc += itemObj.automaticPlaced || 0;
    }
  }
  const allManualCoordinatesVerified =
    allManualVerifications.length === 0 ||
    allManualVerifications.every((v) => v.verified);

  if (
    architectureAndSingletons.extraction_elevator &&
    !architectureAndSingletons.extraction_elevator.enabled
  ) {
    warnings.push(
      'Emergency Extraction Elevator is disabled in this sandbox configuration.'
    );
  }
  if (
    architectureAndSingletons.keycard_exit_lock?.enabled &&
    (!collectibles?.keycards || collectibles.keycards.length === 0)
  ) {
    blockingErrors.push(
      'Keycard Exit Gate Lock is enabled but 0 Resonance Keycards were spawned.'
    );
  }
  if (totalFailed > 0) {
    warnings.push(
      `${totalFailed} requested entity instance(s) could not be placed due to constraints or density limits.`
    );
  }

  const validationStatus =
    blockingErrors.length > 0 || totalFailed > 0 || !allManualCoordinatesVerified
      ? 'FAIL'
      : anyFallbackUsed || warnings.length > 0
        ? 'WARNING'
        : 'PASS';

  return {
    status: validationStatus,
    validationStatus,
    seed,
    dimensions: dimensions || null,
    generationMode,
    fullySatisfied:
      totalFailed === 0 &&
      allManualCoordinatesVerified &&
      blockingErrors.length === 0,
    allPreferencesAchieved,
    anyFallbackUsed,
    allManualCoordinatesVerified,
    allowPreferenceFallback: Boolean(sandboxConfig?.allowPreferenceFallback),
    selectedEntities,
    excludedEntities,
    omittedByConstraints,
    warnings: Array.from(new Set(warnings)),
    blockingErrors: Array.from(new Set(blockingErrors)),
    categorySummaries,
    failures,
    totalRequested,
    totalPlaced,
    totalFailed,
    totalManualRequested: totalManualReq,
    totalManualPlaced: totalManualPlc,
    totalManualFailed: Math.max(0, totalManualReq - totalManualPlc),
    totalAutomaticRequested: totalAutoReq,
    totalAutomaticPlaced: totalAutoPlc,
    totalAutomaticFailed: Math.max(0, totalAutoReq - totalAutoPlc),
    manualCoordinateVerifications: allManualVerifications,
    itemsReport,
    architectureAndSingletons,
    hazardsReport,
    collectiblesReport,
    hidingSpotsReport,
    enemiesReport,
    propsReport,
    decoysReport,
  };
}

