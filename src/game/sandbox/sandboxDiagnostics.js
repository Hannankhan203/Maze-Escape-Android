/**
 * Sandbox Live Runtime Diagnostics & Verification Engine (Android)
 *
 * Strictly read-only inspection layer that extracts live spawned entities
 * directly from the active Android `NativeSceneSession` (or its read-only
 * diagnostics source snapshot) and cross-checks them against the Sandbox
 * configuration and `maze.sandboxValidationReport`.
 *
 * Zero scene-graph traversal, zero per-frame allocations, and honest
 * unavailability reporting when a runtime manager or validation report is
 * not present.
 */

import {
  SANDBOX_CATEGORIES,
  SANDBOX_ITEMS_BY_CATEGORY,
  SANDBOX_CATEGORY_IDS,
  QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES,
  PLACEMENT_PREFERENCES,
  isItemQuantityEligible,
} from './sandboxConfig.js';
import { getEnemySafetyZonesForMaze } from './sandboxTopology.js';
import { CELL_TYPES } from '../generation/mazeConfig.js';
import { CELL_SIZE, gridToWorld, worldToGrid } from '../world/worldCoords.js';

const PREF_LABEL_MAP = new Map(
  PLACEMENT_PREFERENCES.map((entry) => [entry.id, entry.label])
);

const CATEGORY_LABEL_MAP = new Map(
  SANDBOX_CATEGORIES.map((entry) => [entry.id, entry.label])
);

const ITEM_CATALOG_LOOKUP = new Map();
for (const [catId, items] of Object.entries(SANDBOX_ITEMS_BY_CATEGORY)) {
  if (!Array.isArray(items)) continue;
  for (const item of items) {
    ITEM_CATALOG_LOOKUP.set(`${catId}:${item.id}`, item);
    if (!ITEM_CATALOG_LOOKUP.has(item.id)) {
      ITEM_CATALOG_LOOKUP.set(item.id, item);
    }
  }
}

const DECOY_TYPE_TO_SANDBOX_ID = Object.freeze({
  inert_ceiling_vent: 'inert_vent_grate',
  damaged_ceiling_vent: 'inert_vent_grate',
  inert_pressure_plate: 'inert_floor_plate',
  cracked_floor_plate: 'inert_floor_plate',
  inert_wire_spool: 'inert_wire_spool',
  severed_cable_coil: 'inert_wire_spool',
  inert_pipe_valve: 'inert_pipe_valve',
  corroded_pipe_valve: 'inert_pipe_valve',
});

const DESKTOP_KEY_HINT_REGEX = /\s*\[(?:Key|Press)[^\]]*\]/gi;

function sanitizeDisplayLabel(label) {
  if (typeof label !== 'string') return '';
  return label.replace(DESKTOP_KEY_HINT_REGEX, '').trim();
}

function getCatalogItemLabel(categoryId, itemId) {
  const entry =
    ITEM_CATALOG_LOOKUP.get(`${categoryId}:${itemId}`) ||
    ITEM_CATALOG_LOOKUP.get(itemId);
  if (entry?.label) {
    return sanitizeDisplayLabel(entry.label);
  }
  return formatIdToTitle(itemId);
}

function formatIdToTitle(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Unknown';
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

function getPreferenceLabel(prefId) {
  return PREF_LABEL_MAP.get(prefId) || prefId || 'Auto (Default)';
}

function roundNum(val, decimals = 2) {
  if (!Number.isFinite(val)) return null;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function computeDistance2D(ax, az, bx, bz) {
  if (
    !Number.isFinite(ax) ||
    !Number.isFinite(az) ||
    !Number.isFinite(bx) ||
    !Number.isFinite(bz)
  ) {
    return null;
  }
  return roundNum(Math.hypot(ax - bx, az - bz), 2);
}

function computeBfsDistancesFromStart(maze) {
  const grid = maze?.grid;
  const start = maze?.start;
  if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0])) {
    return null;
  }
  const rows = grid.length;
  const cols = grid[0].length;
  const startRow = start?.row;
  const startCol = start?.col;
  if (
    !Number.isInteger(startRow) ||
    !Number.isInteger(startCol) ||
    startRow < 0 ||
    startRow >= rows ||
    startCol < 0 ||
    startCol >= cols
  ) {
    return null;
  }

  const distances = Array.from({ length: rows }, () =>
    new Int32Array(cols).fill(-1)
  );
  distances[startRow][startCol] = 0;

  const queueRow = new Int32Array(rows * cols);
  const queueCol = new Int32Array(rows * cols);
  let head = 0;
  let tail = 0;
  queueRow[tail] = startRow;
  queueCol[tail] = startCol;
  tail += 1;

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  while (head < tail) {
    const r = queueRow[head];
    const c = queueCol[head];
    head += 1;
    const nextDist = distances[r][c] + 1;
    for (let i = 0; i < 4; i += 1) {
      const nr = r + dirs[i][0];
      const nc = c + dirs[i][1];
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      if (distances[nr][nc] !== -1) continue;
      if (grid[nr]?.[nc] !== CELL_TYPES.PATH) continue;
      distances[nr][nc] = nextDist;
      queueRow[tail] = nr;
      queueCol[tail] = nc;
      tail += 1;
    }
  }

  return distances;
}

function extractFlatDecoyList(hazardDecoys) {
  if (!hazardDecoys) return [];
  if (Array.isArray(hazardDecoys)) return hazardDecoys;
  if (Array.isArray(hazardDecoys.decoys)) return hazardDecoys.decoys;
  const result = [];
  const source =
    hazardDecoys.byLayer && typeof hazardDecoys.byLayer === 'object'
      ? hazardDecoys.byLayer
      : hazardDecoys;
  if (source && typeof source === 'object') {
    for (const val of Object.values(source)) {
      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i += 1) {
          if (val[i] && typeof val[i] === 'object') {
            result.push(val[i]);
          }
        }
      }
    }
  }
  return result;
}

function resolveSourceContext(sessionOrSource, mazeOverride = null) {
  if (!sessionOrSource || typeof sessionOrSource !== 'object') {
    return {
      hasSession: false,
      isDisposed: false,
      isInitialized: false,
      maze: mazeOverride || null,
      playerPosition: null,
      playerGridCell: null,
      hazardManager: null,
      enemyManager: null,
      hidingSpotManager: null,
      collectibleManager: null,
      hasEnvironmentalPropsGroup: false,
      hasHazardDecoysGroup: false,
      devBrightnessOverride: false,
      sandboxConfig: mazeOverride?.sandboxConfig || null,
    };
  }

  // If the caller passed a NativeSceneSession directly, prefer its read-only snapshot method.
  const src =
    typeof sessionOrSource.getDiagnosticsSource === 'function'
      ? sessionOrSource.getDiagnosticsSource() || sessionOrSource
      : sessionOrSource;

  const isDisposed = Boolean(src.isDisposed);
  const maze =
    mazeOverride ||
    src.maze ||
    src.mazeSceneData?.maze ||
    src._currentMaze ||
    null;

  let playerPosition = null;
  if (src.playerPosition && Number.isFinite(src.playerPosition.x)) {
    playerPosition = {
      x: roundNum(src.playerPosition.x, 2),
      y: roundNum(src.playerPosition.y ?? 0, 2),
      z: roundNum(src.playerPosition.z, 2),
    };
  } else if (typeof src.getPlayerSnapshot === 'function') {
    const snap = src.getPlayerSnapshot();
    if (snap?.position && Number.isFinite(snap.position.x)) {
      playerPosition = {
        x: roundNum(snap.position.x, 2),
        y: roundNum(snap.position.y ?? 0, 2),
        z: roundNum(snap.position.z, 2),
      };
    }
  } else if (src.playerController?.getPosition) {
    const pos = src.playerController.getPosition();
    if (pos && Number.isFinite(pos.x)) {
      playerPosition = {
        x: roundNum(pos.x, 2),
        y: roundNum(pos.y ?? 0, 2),
        z: roundNum(pos.z, 2),
      };
    }
  }

  let playerGridCell = null;
  if (
    src.playerGridCell &&
    Number.isInteger(src.playerGridCell.row) &&
    Number.isInteger(src.playerGridCell.col)
  ) {
    playerGridCell = {
      row: src.playerGridCell.row,
      col: src.playerGridCell.col,
    };
  } else if (typeof src.getPlayerGridCell === 'function') {
    const cell = src.getPlayerGridCell();
    if (cell && Number.isInteger(cell.row) && Number.isInteger(cell.col)) {
      playerGridCell = { row: cell.row, col: cell.col };
    }
  } else if (playerPosition && maze) {
    const computed = worldToGrid(playerPosition.x, playerPosition.z, maze);
    if (computed && Number.isInteger(computed.row) && Number.isInteger(computed.col)) {
      playerGridCell = { row: computed.row, col: computed.col };
    }
  }

  const hazardManager =
    src.hazardManager || src.mazeController?.hazardManager || null;
  const enemyManager =
    src.enemyManager || src.mazeController?.enemyManager || null;
  const hidingSpotManager =
    src.hidingSpotManager || src.mazeController?.hidingSpotManager || null;
  const collectibleManager =
    src.collectibleManager || src.mazeController?.collectibleManager || null;

  return {
    hasSession: !isDisposed,
    isDisposed,
    isInitialized: Boolean(src.isInitialized ?? src._initialized ?? !isDisposed),
    maze,
    playerPosition,
    playerGridCell,
    hazardManager: hazardManager && !hazardManager.isDisposed ? hazardManager : null,
    enemyManager: enemyManager && !enemyManager.isDisposed ? enemyManager : null,
    hidingSpotManager:
      hidingSpotManager && !hidingSpotManager.isDisposed ? hidingSpotManager : null,
    collectibleManager:
      collectibleManager && !collectibleManager.isDisposed
        ? collectibleManager
        : null,
    hasEnvironmentalPropsGroup: Boolean(
      src.hasEnvironmentalPropsGroup ??
        src.environmentalPropsGroup ??
        src.mazeController?.environmentalPropsGroup
    ),
    hasHazardDecoysGroup: Boolean(
      src.hasHazardDecoysGroup ??
        src.hazardDecoysGroup ??
        src.mazeController?.hazardDecoysGroup
    ),
    devBrightnessOverride: Boolean(
      src.devBrightnessOverride ??
        (typeof src.getDevBrightnessOverride === 'function'
          ? src.getDevBrightnessOverride()
          : false)
    ),
    sandboxConfig:
      src.sandboxConfig || src._sandboxConfig || maze?.sandboxConfig || null,
  };
}

function resolveWorldCoord(row, col, rawWorldPos, maze) {
  if (
    rawWorldPos &&
    Number.isFinite(rawWorldPos.x) &&
    Number.isFinite(rawWorldPos.z)
  ) {
    return {
      x: roundNum(rawWorldPos.x, 2),
      y: roundNum(rawWorldPos.y ?? 0, 2),
      z: roundNum(rawWorldPos.z, 2),
    };
  }
  if (Number.isInteger(row) && Number.isInteger(col) && maze) {
    const computed = gridToWorld(row, col, maze);
    if (computed) {
      return {
        x: roundNum(computed.x, 2),
        y: 0,
        z: roundNum(computed.z, 2),
      };
    }
  }
  return null;
}

function buildMazeLookupByKey(list) {
  const byId = new Map();
  const byCoord = new Map();
  if (!Array.isArray(list)) return { byId, byCoord };
  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.id !== undefined && entry.id !== null) {
      byId.set(String(entry.id), entry);
    }
    if (Number.isInteger(entry.row) && Number.isInteger(entry.col)) {
      const key = `${entry.type || 'entity'}:${entry.row},${entry.col}`;
      if (!byCoord.has(key)) {
        byCoord.set(key, entry);
      }
    }
  }
  return { byId, byCoord };
}

function formatWorldCoordLabel(worldCoord) {
  if (!worldCoord || !Number.isFinite(worldCoord.x)) return 'Unavailable';
  return `(${worldCoord.x}, ${worldCoord.y ?? 0}, ${worldCoord.z})`;
}

/**
 * Extracts all currently live entities from the active Android NativeSceneSession
 * (read-only; never mutates engine state or traverses scene graphs).
 */
export function extractLiveEntitiesFromEngine(
  sessionOrSource,
  mazeOverride = null,
  sandboxConfigOverride = null
) {
  const ctx = resolveSourceContext(sessionOrSource, mazeOverride);
  const maze = ctx.maze;
  const sandboxConfig = sandboxConfigOverride || ctx.sandboxConfig || maze?.sandboxConfig || null;
  const seed = maze?.seed ?? sandboxConfig?.seed ?? null;
  const playerPos = ctx.playerPosition;
  const entities = [];

  const availability = {
    hasMaze: Boolean(maze),
    hasSession: ctx.hasSession,
    isInitialized: ctx.isInitialized,
    hasPlayerPosition: Boolean(playerPos),
    hasValidationReport: Boolean(maze?.sandboxValidationReport),
    managers: {
      hazards: Boolean(ctx.hazardManager),
      enemies: Boolean(ctx.enemyManager),
      hidingSpots: Boolean(ctx.hidingSpotManager),
      collectibles: Boolean(ctx.collectibleManager),
    },
  };

  if (!maze && !ctx.hasSession) {
    return {
      entities: [],
      playerPosition: null,
      playerGridCell: null,
      seed: null,
      availability,
      countsByCategory: {
        hazards: 0,
        collectibles: 0,
        hidingSpots: 0,
        enemies: 0,
        environmentalObjects: 0,
      },
      devBrightnessOverride: false,
    };
  }

  // 1. Live Hazards from HazardManager
  const mazeHazardLookup = buildMazeLookupByKey(maze?.hazards);
  if (ctx.hazardManager?.hazards) {
    const hazardValues =
      typeof ctx.hazardManager.hazards.values === 'function'
        ? ctx.hazardManager.hazards.values()
        : Array.isArray(ctx.hazardManager.hazards)
          ? ctx.hazardManager.hazards
          : [];
    for (const agent of hazardValues) {
      if (!agent || agent.isDisposed) continue;
      const agentId = String(agent.id ?? '');
      const rawType = agent.type || agent.hazardType || 'unknown_hazard';
      const worldCoord = resolveWorldCoord(
        agent.row,
        agent.col,
        agent.position || agent.worldPos || agent.rootGroup?.position,
        maze
      );
      let row = Number.isInteger(agent.row) ? agent.row : null;
      let col = Number.isInteger(agent.col) ? agent.col : null;
      if ((row === null || col === null) && worldCoord && maze) {
        const g = worldToGrid(worldCoord.x, worldCoord.z, maze);
        if (g) {
          row = g.row;
          col = g.col;
        }
      }
      const mazeRec =
        mazeHazardLookup.byId.get(agentId) ||
        mazeHazardLookup.byCoord.get(`${rawType}:${row},${col}`) ||
        null;
      const isManual = Boolean(
        agent.isManual ||
          agent.placementOrigin === 'manual' ||
          mazeRec?.isManual ||
          mazeRec?.placementOrigin === 'manual'
      );
      const manualId = agent.manualId || mazeRec?.manualId || null;
      const placementPreference =
        agent.placementPreference || mazeRec?.placementPreference || 'auto';
      const active =
        typeof agent.active === 'boolean'
          ? agent.active
          : typeof agent.isActive === 'boolean'
            ? agent.isActive
            : !agent.isDisposed;
      const interactable = Boolean(
        agent.isInteractable ?? agent.interactable ?? false
      );
      const stateLabel =
        typeof agent.state === 'string' && agent.state
          ? agent.state
          : agent.isTriggered
            ? 'triggered'
            : active
              ? 'armed'
              : 'inactive';

      entities.push({
        id: agentId || `hazard_${rawType}_${row}_${col}`,
        categoryId: SANDBOX_CATEGORY_IDS.HAZARDS,
        categoryLabel: CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.HAZARDS) || 'Hazards',
        entityType: rawType,
        label: getCatalogItemLabel(SANDBOX_CATEGORY_IDS.HAZARDS, rawType),
        gridCoord:
          Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null,
        worldCoord,
        placementOrigin: isManual ? 'manual' : 'automatic',
        isManual,
        manualId,
        placementPreference,
        placementPreferenceLabel: getPreferenceLabel(placementPreference),
        seed,
        active,
        interactable,
        runtimeRegistered: true,
        validationStatus: active ? 'ACTIVE' : 'INACTIVE',
        status: stateLabel,
        distanceToPlayer: playerPos && worldCoord
          ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
          : null,
        entityState: {
          state: stateLabel,
          triggered: Boolean(agent.isTriggered),
          cooldownSec: Number.isFinite(agent.cooldownTimer)
            ? roundNum(agent.cooldownTimer, 2)
            : null,
          facing: agent.facing || mazeRec?.facing || null,
          worldPos: formatWorldCoordLabel(worldCoord),
        },
      });
    }
  }

  // 2. Live Collectibles & Keycards from CollectibleManager
  const flatMazeItems = [];
  if (maze?.collectibles && typeof maze.collectibles === 'object') {
    for (const [groupKey, list] of Object.entries(maze.collectibles)) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (entry && typeof entry === 'object') {
          flatMazeItems.push({ ...entry, _groupKey: groupKey });
        }
      }
    }
  }
  const mazeCollectibleLookup = buildMazeLookupByKey(flatMazeItems);
  const mazeKeycardLookup = buildMazeLookupByKey(maze?.keycards);

  if (ctx.collectibleManager?.items) {
    for (const entry of ctx.collectibleManager.items.values()) {
      if (!entry) continue;
      const rawType = entry.type || entry.category || 'collectible';
      const worldCoord = resolveWorldCoord(
        entry.row,
        entry.col,
        entry.worldPos || entry.mesh?.position,
        maze
      );
      const row = Number.isInteger(entry.row) ? entry.row : null;
      const col = Number.isInteger(entry.col) ? entry.col : null;
      const mazeRec =
        mazeCollectibleLookup.byId.get(String(entry.id)) ||
        mazeCollectibleLookup.byCoord.get(`${rawType}:${row},${col}`) ||
        null;
      const isManual = Boolean(
        entry.isManual ||
          entry.placementOrigin === 'manual' ||
          mazeRec?.isManual ||
          mazeRec?.placementOrigin === 'manual'
      );
      const manualId = entry.manualId || mazeRec?.manualId || null;
      const placementPreference =
        entry.placementPreference || mazeRec?.placementPreference || 'auto';
      const collected = Boolean(entry.pendingCollected);
      const visible = entry.mesh ? Boolean(entry.mesh.visible) : !collected;

      entities.push({
        id: String(entry.id || `item_${rawType}_${row}_${col}`),
        categoryId: SANDBOX_CATEGORY_IDS.COLLECTIBLES,
        categoryLabel:
          CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.COLLECTIBLES) || 'Collectibles',
        entityType: rawType,
        label:
          sanitizeDisplayLabel(entry.label) ||
          getCatalogItemLabel(SANDBOX_CATEGORY_IDS.COLLECTIBLES, rawType),
        gridCoord:
          Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null,
        worldCoord,
        placementOrigin: isManual ? 'manual' : 'automatic',
        isManual,
        manualId,
        placementPreference,
        placementPreferenceLabel: getPreferenceLabel(placementPreference),
        seed,
        active: !collected && visible,
        interactable: !collected,
        runtimeRegistered: true,
        validationStatus: collected ? 'COLLECTED' : 'ACTIVE',
        status: collected ? 'collected' : 'available',
        distanceToPlayer: playerPos && worldCoord
          ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
          : null,
        entityState: {
          collectibleKind: entry.collectibleKind || 'item',
          pendingCollected: collected,
          meshVisible: visible,
          ...(Number.isFinite(entry.ammoAmount) ? { ammoAmount: entry.ammoAmount } : {}),
          ...(Number.isFinite(entry.restorePercent)
            ? { restorePercent: entry.restorePercent }
            : {}),
        },
      });
    }
  }

  if (ctx.collectibleManager?.keycards) {
    for (const entry of ctx.collectibleManager.keycards.values()) {
      if (!entry) continue;
      const worldCoord = resolveWorldCoord(
        entry.row,
        entry.col,
        entry.worldPos || entry.mesh?.position,
        maze
      );
      const row = Number.isInteger(entry.row) ? entry.row : null;
      const col = Number.isInteger(entry.col) ? entry.col : null;
      const mazeRec =
        mazeKeycardLookup.byId.get(String(entry.id)) ||
        mazeKeycardLookup.byCoord.get(`resonance_keycard:${row},${col}`) ||
        null;
      const isManual = Boolean(
        entry.isManual ||
          entry.placementOrigin === 'manual' ||
          mazeRec?.isManual ||
          mazeRec?.placementOrigin === 'manual'
      );
      const manualId = entry.manualId || mazeRec?.manualId || null;
      const placementPreference =
        entry.placementPreference || mazeRec?.placementPreference || 'auto';
      const collected = Boolean(entry.pendingCollected);
      const visible = entry.mesh ? Boolean(entry.mesh.visible) : !collected;

      entities.push({
        id: String(entry.id || `keycard_${row}_${col}`),
        categoryId: SANDBOX_CATEGORY_IDS.COLLECTIBLES,
        categoryLabel:
          CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.COLLECTIBLES) || 'Collectibles',
        entityType: 'resonance_keycard',
        label: getCatalogItemLabel(
          SANDBOX_CATEGORY_IDS.COLLECTIBLES,
          'resonance_keycard'
        ),
        gridCoord:
          Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null,
        worldCoord,
        placementOrigin: isManual ? 'manual' : 'automatic',
        isManual,
        manualId,
        placementPreference,
        placementPreferenceLabel: getPreferenceLabel(placementPreference),
        seed,
        active: !collected && visible,
        interactable: !collected,
        runtimeRegistered: true,
        validationStatus: collected ? 'COLLECTED' : 'ACTIVE',
        status: collected ? 'collected' : 'available',
        distanceToPlayer: playerPos && worldCoord
          ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
          : null,
        entityState: {
          collectibleKind: 'keycard',
          pendingCollected: collected,
          meshVisible: visible,
        },
      });
    }
  }

  // 3. Live Hiding Spots from HidingSpotManager
  const mazeHidingLookup = buildMazeLookupByKey(maze?.hidingSpots);
  if (ctx.hidingSpotManager?.spots) {
    const spotValues =
      typeof ctx.hidingSpotManager.spots.values === 'function'
        ? ctx.hidingSpotManager.spots.values()
        : [];
    for (const spot of spotValues) {
      if (!spot || spot.isDisposed) continue;
      const rawType = spot.type || 'unknown_hiding_spot';
      const worldCoord = resolveWorldCoord(
        spot.row,
        spot.col,
        spot.position || spot.worldPos || spot.rootGroup?.position,
        maze
      );
      const row = Number.isInteger(spot.row) ? spot.row : null;
      const col = Number.isInteger(spot.col) ? spot.col : null;
      const mazeRec =
        mazeHidingLookup.byId.get(String(spot.id)) ||
        mazeHidingLookup.byCoord.get(`${rawType}:${row},${col}`) ||
        null;
      const isManual = Boolean(
        spot.isManual ||
          spot.placementOrigin === 'manual' ||
          mazeRec?.isManual ||
          mazeRec?.placementOrigin === 'manual'
      );
      const manualId = spot.manualId || mazeRec?.manualId || null;
      const placementPreference =
        spot.placementPreference || mazeRec?.placementPreference || 'auto';
      const occupied = Boolean(spot.isOccupied);
      const compromised = Boolean(spot.isCompromised);

      entities.push({
        id: String(spot.id || `hiding_${rawType}_${row}_${col}`),
        categoryId: SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        categoryLabel:
          CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.HIDING_SPOTS) ||
          'Hiding Spots',
        entityType: rawType,
        label: getCatalogItemLabel(SANDBOX_CATEGORY_IDS.HIDING_SPOTS, rawType),
        gridCoord:
          Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null,
        worldCoord,
        placementOrigin: isManual ? 'manual' : 'automatic',
        isManual,
        manualId,
        placementPreference,
        placementPreferenceLabel: getPreferenceLabel(placementPreference),
        seed,
        active: !spot.isDisposed,
        interactable: !compromised && !spot.isDisposed,
        runtimeRegistered: true,
        validationStatus: compromised
          ? 'COMPROMISED'
          : occupied
            ? 'OCCUPIED'
            : 'ACTIVE',
        status: compromised ? 'compromised' : occupied ? 'occupied' : 'available',
        distanceToPlayer: playerPos && worldCoord
          ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
          : null,
        entityState: {
          occupied,
          compromised,
          facing: spot.facing || mazeRec?.facing || null,
          maxDurationSec: Number.isFinite(spot.maxDurationSec)
            ? spot.maxDurationSec
            : null,
        },
      });
    }
  }

  // 4. Live Enemies from EnemyManager
  const mazeEnemyLookup = buildMazeLookupByKey(maze?.enemies);
  if (ctx.enemyManager) {
    const enemyList =
      typeof ctx.enemyManager.getEnemies === 'function'
        ? ctx.enemyManager.getEnemies()
        : ctx.enemyManager.enemies &&
            typeof ctx.enemyManager.enemies.values === 'function'
          ? Array.from(ctx.enemyManager.enemies.values())
          : [];
    for (let i = 0; i < enemyList.length; i += 1) {
      const enemy = enemyList[i];
      if (!enemy || enemy.isDisposed) continue;
      const rawType = enemy.type || enemy.enemyType || 'unknown_enemy';
      const rawPos =
        enemy.position ||
        enemy.worldPos ||
        enemy.rootGroup?.position ||
        enemy.mesh?.position ||
        null;
      const spawnRow = Number.isInteger(enemy.spawnRow)
        ? enemy.spawnRow
        : Number.isInteger(enemy.row)
          ? enemy.row
          : null;
      const spawnCol = Number.isInteger(enemy.spawnCol)
        ? enemy.spawnCol
        : Number.isInteger(enemy.col)
          ? enemy.col
          : null;
      const worldCoord = resolveWorldCoord(spawnRow, spawnCol, rawPos, maze);
      let liveRow = spawnRow;
      let liveCol = spawnCol;
      if (worldCoord && maze) {
        const g = worldToGrid(worldCoord.x, worldCoord.z, maze);
        if (g) {
          liveRow = g.row;
          liveCol = g.col;
        }
      }
      const mazeRec =
        mazeEnemyLookup.byId.get(String(enemy.id)) ||
        mazeEnemyLookup.byCoord.get(`${rawType}:${spawnRow},${spawnCol}`) ||
        null;
      const isManual = Boolean(
        enemy.isManual ||
          enemy.placementOrigin === 'manual' ||
          mazeRec?.isManual ||
          mazeRec?.placementOrigin === 'manual'
      );
      const manualId = enemy.manualId || mazeRec?.manualId || null;
      const placementPreference =
        enemy.placementPreference || mazeRec?.placementPreference || 'auto';
      const incapacitated = Boolean(enemy.isIncapacitated);
      const aiState =
        typeof enemy.state === 'string' && enemy.state
          ? enemy.state
          : incapacitated
            ? 'incapacitated'
            : 'active';

      entities.push({
        id: String(enemy.id || `enemy_${rawType}_${liveRow}_${liveCol}`),
        categoryId: SANDBOX_CATEGORY_IDS.ENEMIES,
        categoryLabel:
          CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.ENEMIES) || 'Enemies',
        entityType: rawType,
        label: getCatalogItemLabel(SANDBOX_CATEGORY_IDS.ENEMIES, rawType),
        gridCoord:
          Number.isInteger(liveRow) && Number.isInteger(liveCol)
            ? { row: liveRow, col: liveCol }
            : null,
        spawnGridCoord:
          Number.isInteger(spawnRow) && Number.isInteger(spawnCol)
            ? { row: spawnRow, col: spawnCol }
            : null,
        worldCoord,
        placementOrigin: isManual ? 'manual' : 'automatic',
        isManual,
        manualId,
        placementPreference,
        placementPreferenceLabel: getPreferenceLabel(placementPreference),
        seed,
        active: !enemy.isDisposed && !incapacitated,
        interactable: false,
        runtimeRegistered: true,
        validationStatus: incapacitated ? 'INCAPACITATED' : 'ACTIVE',
        status: aiState,
        distanceToPlayer: playerPos && worldCoord
          ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
          : null,
        entityState: {
          aiState,
          incapacitated,
          alertLevel: Number.isFinite(enemy.alertLevel)
            ? roundNum(enemy.alertLevel, 2)
            : null,
          stunTimerSec: Number.isFinite(enemy.stunTimer)
            ? roundNum(enemy.stunTimer, 2)
            : null,
          incapacitatedTimerSec: Number.isFinite(enemy.incapacitatedTimer)
            ? roundNum(enemy.incapacitatedTimer, 2)
            : null,
          spawnCell:
            Number.isInteger(spawnRow) && Number.isInteger(spawnCol)
              ? `(${spawnRow}, ${spawnCol})`
              : null,
        },
      });
    }
  }

  // 5. Environmental Props & Hazard Decoys (maze-backed scene objects)
  if (Array.isArray(maze?.environmentalProps)) {
    for (let i = 0; i < maze.environmentalProps.length; i += 1) {
      const prop = maze.environmentalProps[i];
      if (!prop || typeof prop !== 'object') continue;
      const rawType = prop.type || prop.propType || 'environmental_prop';
      const row = Number.isInteger(prop.row) ? prop.row : null;
      const col = Number.isInteger(prop.col) ? prop.col : null;
      const worldCoord = resolveWorldCoord(row, col, prop.worldPos || prop.position, maze);
      const isManual = Boolean(prop.isManual || prop.placementOrigin === 'manual');
      const placementPreference = prop.placementPreference || 'auto';

      entities.push({
        id: String(prop.id || `prop_${rawType}_${row}_${col}_${i}`),
        categoryId: SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
        categoryLabel:
          CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS) ||
          'Environment',
        entityType: rawType,
        label: getCatalogItemLabel(
          SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
          rawType
        ),
        gridCoord:
          Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null,
        worldCoord,
        placementOrigin: isManual ? 'manual' : 'automatic',
        isManual,
        manualId: prop.manualId || null,
        placementPreference,
        placementPreferenceLabel: getPreferenceLabel(placementPreference),
        seed,
        active: ctx.hasEnvironmentalPropsGroup,
        interactable: false,
        runtimeRegistered: ctx.hasEnvironmentalPropsGroup,
        validationStatus: ctx.hasEnvironmentalPropsGroup ? 'ACTIVE' : 'SCENE_UNLOADED',
        status: ctx.hasEnvironmentalPropsGroup ? 'mounted' : 'unmounted',
        distanceToPlayer: playerPos && worldCoord
          ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
          : null,
        entityState: {
          kind: 'environmental_prop',
          variant: prop.variant || null,
          facing: prop.facing || null,
          hasCollider: Boolean(prop.hasCollider ?? prop.collidable),
        },
      });
    }
  }

  const flatDecoys = extractFlatDecoyList(maze?.hazardDecoys);
  for (let i = 0; i < flatDecoys.length; i += 1) {
    const decoy = flatDecoys[i];
    if (!decoy || typeof decoy !== 'object') continue;
    const rawDecoyType = decoy.type || decoy.decoyType || 'inert_decoy';
    const sandboxType =
      decoy.sandboxItemId ||
      DECOY_TYPE_TO_SANDBOX_ID[rawDecoyType] ||
      rawDecoyType;
    const row = Number.isInteger(decoy.row) ? decoy.row : null;
    const col = Number.isInteger(decoy.col) ? decoy.col : null;
    const worldCoord = resolveWorldCoord(row, col, decoy.worldPos || decoy.position, maze);
    const isManual = Boolean(decoy.isManual || decoy.placementOrigin === 'manual');
    const placementPreference = decoy.placementPreference || 'auto';

    entities.push({
      id: String(decoy.id || `decoy_${sandboxType}_${row}_${col}_${i}`),
      categoryId: SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      categoryLabel:
        CATEGORY_LABEL_MAP.get(SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS) ||
        'Environment',
      entityType: sandboxType,
      label: getCatalogItemLabel(
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
        sandboxType
      ),
      gridCoord:
        Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null,
      worldCoord,
      placementOrigin: isManual ? 'manual' : 'automatic',
      isManual,
      manualId: decoy.manualId || null,
      placementPreference,
      placementPreferenceLabel: getPreferenceLabel(placementPreference),
      seed,
      active: ctx.hasHazardDecoysGroup,
      interactable: false,
      runtimeRegistered: ctx.hasHazardDecoysGroup,
      validationStatus: ctx.hasHazardDecoysGroup ? 'ACTIVE' : 'SCENE_UNLOADED',
      status: ctx.hasHazardDecoysGroup ? 'inert_decoy' : 'unmounted',
      distanceToPlayer: playerPos && worldCoord
        ? computeDistance2D(playerPos.x, playerPos.z, worldCoord.x, worldCoord.z)
        : null,
      entityState: {
        kind: 'hazard_decoy',
        decoyLayer: decoy.layer || null,
        rawType: rawDecoyType,
      },
    });
  }

  // Sort deterministically by distance when player position is known, otherwise by category & id.
  entities.sort((a, b) => {
    if (
      Number.isFinite(a.distanceToPlayer) &&
      Number.isFinite(b.distanceToPlayer) &&
      a.distanceToPlayer !== b.distanceToPlayer
    ) {
      return a.distanceToPlayer - b.distanceToPlayer;
    }
    if (a.categoryId !== b.categoryId) {
      return a.categoryId.localeCompare(b.categoryId);
    }
    return a.id.localeCompare(b.id);
  });

  const countsByCategory = {
    hazards: 0,
    collectibles: 0,
    hidingSpots: 0,
    enemies: 0,
    environmentalObjects: 0,
  };
  for (let i = 0; i < entities.length; i += 1) {
    const cid = entities[i].categoryId;
    if (cid in countsByCategory) {
      countsByCategory[cid] += 1;
    }
  }

  return {
    entities,
    playerPosition: playerPos,
    playerGridCell: ctx.playerGridCell,
    seed,
    availability,
    countsByCategory,
    devBrightnessOverride: ctx.devBrightnessOverride,
  };
}

/**
 * Generates a complete, read-only Live Verification Report matching the
 * 4-section Web Runtime Diagnostics architecture.
 */
export function generateLiveVerificationReport(
  sessionOrSource,
  mazeOverride = null,
  sandboxConfigOverride = null
) {
  const ctx = resolveSourceContext(sessionOrSource, mazeOverride);
  const maze = ctx.maze;
  const sandboxConfig =
    sandboxConfigOverride || ctx.sandboxConfig || maze?.sandboxConfig || null;
  const validationReport = maze?.sandboxValidationReport || null;
  const liveData = extractLiveEntitiesFromEngine(
    sessionOrSource,
    maze,
    sandboxConfig
  );
  const liveEntities = liveData.entities;
  const rows = maze?.rows ?? (Array.isArray(maze?.grid) ? maze.grid.length : null);
  const cols =
    maze?.cols ?? (Array.isArray(maze?.grid?.[0]) ? maze.grid[0].length : null);
  const grid = Array.isArray(maze?.grid) ? maze.grid : null;
  const startCell = maze?.start || null;

  // -------------------------------------------------------------------------
  // 1. Requested vs Actual Comparison Rows
  // -------------------------------------------------------------------------
  const comparisonRows = [];
  const categories = sandboxConfig?.categories || {};
  const liveCountByKey = new Map();
  for (let i = 0; i < liveEntities.length; i += 1) {
    const e = liveEntities[i];
    const key = `${e.categoryId}:${e.entityType}`;
    liveCountByKey.set(key, (liveCountByKey.get(key) || 0) + 1);
  }

  for (const catMeta of SANDBOX_CATEGORIES) {
    const catId = catMeta.id;
    const catItems = categories[catId]?.items || {};
    const reportCatItems =
      validationReport?.itemsReport?.[catId] ||
      validationReport?.items?.[catId] ||
      {};
    const catalogItems = SANDBOX_ITEMS_BY_CATEGORY[catId] || [];

    for (let i = 0; i < catalogItems.length; i += 1) {
      const catalogItem = catalogItems[i];
      const itemId = catalogItem.id;
      const itemCfg = catItems[itemId] || null;
      const repItem = reportCatItems[itemId] || null;
      const isArchitectureOrSingleton = Boolean(
        catId === SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS &&
          (QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES[itemId] ||
            !isItemQuantityEligible(catId, itemId))
      );

      const enabled = Boolean(itemCfg?.enabled);
      const manualList = Array.isArray(itemCfg?.manualPlacements)
        ? itemCfg.manualPlacements
        : [];
      const manualRequested =
        repItem?.manualRequested ?? (enabled ? manualList.length : 0);
      const requestedQty =
        repItem?.requestedQuantity ??
        repItem?.requested ??
        (enabled && !isArchitectureOrSingleton && itemCfg?.quantity != null
          ? Number(itemCfg.quantity)
          : null);
      const placedManual = repItem?.manualPlaced ?? repItem?.manual ?? 0;
      const placedAutomatic =
        repItem?.automaticPlaced ?? repItem?.automatic ?? 0;
      const placedActual =
        repItem?.placedQuantity ??
        repItem?.actual ??
        (isArchitectureOrSingleton
          ? enabled
            ? 1
            : 0
          : liveCountByKey.get(`${catId}:${itemId}`) || 0);
      const failedCount = repItem?.failedQuantity ?? repItem?.failed ?? 0;
      const liveRuntimeCount = liveCountByKey.get(`${catId}:${itemId}`) || 0;
      const preference =
        repItem?.placementPreferenceRequested ||
        itemCfg?.placementPreference ||
        'auto';
      const fallbackUsed = Boolean(
        repItem?.fallbackPlacementUsed ?? repItem?.fallbackUsed
      );
      const preferenceAchieved =
        repItem?.placementPreferenceAchieved !== undefined
          ? Boolean(repItem.placementPreferenceAchieved)
          : repItem?.preferenceAchieved !== undefined
            ? Boolean(repItem.preferenceAchieved)
            : null;
      const failureReasons = Array.isArray(repItem?.failureReasons)
        ? repItem.failureReasons
        : [];

      let rowStatus = 'DISABLED';
      if (enabled) {
        if (isArchitectureOrSingleton) {
          rowStatus = 'ENABLED';
        } else if (failedCount > 0) {
          rowStatus = placedActual > 0 ? 'PARTIAL' : 'FAILED';
        } else if (fallbackUsed) {
          rowStatus = 'FALLBACK';
        } else if (requestedQty === 0) {
          rowStatus = 'ZERO_QTY';
        } else {
          rowStatus = 'OK';
        }
      }

      comparisonRows.push({
        key: `${catId}:${itemId}`,
        categoryId: catId,
        categoryLabel: catMeta.label,
        itemId,
        label: sanitizeDisplayLabel(catalogItem.label),
        enabled,
        isArchitectureOrSingleton,
        requested: isArchitectureOrSingleton
          ? enabled
            ? 'ON'
            : 'OFF'
          : requestedQty === null
            ? 'Auto'
            : requestedQty,
        requestedNumeric:
          typeof requestedQty === 'number' ? requestedQty : null,
        manualRequested,
        manual: placedManual,
        automatic: placedAutomatic,
        actual: placedActual,
        liveCount: liveRuntimeCount,
        failed: failedCount,
        preference,
        preferenceLabel: getPreferenceLabel(preference),
        preferenceAchieved,
        fallbackUsed,
        status: rowStatus,
        failureReasons,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. Manual Placement Coordinate & Identity Fidelity Table
  // -------------------------------------------------------------------------
  const manualChecks = [];
  for (const catMeta of SANDBOX_CATEGORIES) {
    const catId = catMeta.id;
    const catItems = categories[catId]?.items || {};
    for (const [itemId, itemCfg] of Object.entries(catItems)) {
      if (!itemCfg?.enabled || itemCfg?.quantity === 0) continue;
      const manuals = Array.isArray(itemCfg.manualPlacements)
        ? itemCfg.manualPlacements
        : [];
      for (let i = 0; i < manuals.length; i += 1) {
        const mp = manuals[i];
        if (!mp) continue;
        const targetRow = mp.row;
        const targetCol = mp.col;
        const matchedLive = liveEntities.find((e) => {
          if (e.categoryId !== catId || e.entityType !== itemId) return false;
          if (mp.id && e.manualId && String(e.manualId) === String(mp.id)) {
            return true;
          }
          const checkCoord = e.spawnGridCoord || e.gridCoord;
          return (
            checkCoord &&
            checkCoord.row === targetRow &&
            checkCoord.col === targetCol
          );
        });

        const coordMatches = Boolean(
          matchedLive &&
            ((matchedLive.spawnGridCoord || matchedLive.gridCoord)?.row ===
              targetRow &&
              (matchedLive.spawnGridCoord || matchedLive.gridCoord)?.col ===
                targetCol)
        );
        const failureMatch = (validationReport?.failures || []).find(
          (f) =>
            f &&
            (f.itemId === itemId || f.type === itemId) &&
            (f.manualId === mp.id ||
              (f.row === targetRow && f.col === targetCol))
        );

        manualChecks.push({
          id: mp.id || `${catId}:${itemId}:${targetRow},${targetCol}:${i}`,
          categoryId: catId,
          categoryLabel: catMeta.label,
          itemId,
          label: getCatalogItemLabel(catId, itemId),
          requestedRow: targetRow,
          requestedCol: targetCol,
          actualCoord: matchedLive
            ? matchedLive.spawnGridCoord || matchedLive.gridCoord
            : null,
          matchedEntityId: matchedLive?.id || null,
          status: !ctx.hasSession
            ? 'UNAVAILABLE'
            : matchedLive
              ? coordMatches
                ? 'MATCHED'
                : 'OFFSET'
              : failureMatch
                ? 'FAILED'
                : 'MISSING',
          reason: failureMatch?.reason || null,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. Seven Live Verification Rules (Web Parity)
  // -------------------------------------------------------------------------
  const rules = [];
  const managersAvailability = liveData.availability.managers;
  const availableManagerCount =
    Object.values(managersAvailability).filter(Boolean).length;
  const hasRuntimeEntitiesSource = Boolean(
    ctx.hasSession && availableManagerCount > 0
  );

  // Rule 1: Bounds check
  const outOfBounds = [];
  const hasValidDims = Number.isInteger(rows) && Number.isInteger(cols);
  if (hasValidDims && hasRuntimeEntitiesSource) {
    for (let i = 0; i < liveEntities.length; i += 1) {
      const e = liveEntities[i];
      if (!e.gridCoord) continue;
      if (
        e.gridCoord.row < 0 ||
        e.gridCoord.row >= rows ||
        e.gridCoord.col < 0 ||
        e.gridCoord.col >= cols
      ) {
        outOfBounds.push(e);
      }
    }
  }
  rules.push({
    id: 'bounds_check',
    title: 'Maze Grid Bounds Compliance',
    status:
      !hasValidDims || !hasRuntimeEntitiesSource
        ? 'UNAVAILABLE'
        : outOfBounds.length === 0
          ? 'PASS'
          : 'FAIL',
    detail: !hasValidDims
      ? 'Maze grid dimensions unavailable.'
      : !hasRuntimeEntitiesSource
        ? 'Active 3D scene session or entity managers unavailable.'
        : outOfBounds.length === 0
          ? `All ${liveEntities.length} live entities reside within ${rows}x${cols} grid bounds.`
          : `${outOfBounds.length} live entity(s) outside ${rows}x${cols} bounds.`,
    violations: outOfBounds
      .slice(0, 8)
      .map((e) => `${e.label} (${e.gridCoord?.row},${e.gridCoord?.col})`),
  });

  // Rule 2: Path walkability
  const nonWalkable = [];
  if (grid && hasRuntimeEntitiesSource) {
    for (let i = 0; i < liveEntities.length; i += 1) {
      const e = liveEntities[i];
      if (!e.gridCoord) continue;
      if (e.categoryId === SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS) continue;
      const cellVal = grid[e.gridCoord.row]?.[e.gridCoord.col];
      if (cellVal !== CELL_TYPES.PATH) {
        nonWalkable.push(e);
      }
    }
  }
  rules.push({
    id: 'path_walkability',
    title: 'Walkable Cell Placement Compliance',
    status:
      !grid || !hasRuntimeEntitiesSource
        ? 'UNAVAILABLE'
        : nonWalkable.length === 0
          ? 'PASS'
          : 'FAIL',
    detail: !grid
      ? 'Maze grid data unavailable.'
      : !hasRuntimeEntitiesSource
        ? 'Active 3D scene session or entity managers unavailable.'
        : nonWalkable.length === 0
          ? 'All gameplay entities occupy valid walkable corridor cells.'
          : `${nonWalkable.length} gameplay entity(s) found on non-walkable cells.`,
    violations: nonWalkable
      .slice(0, 8)
      .map((e) => `${e.label} (${e.gridCoord?.row},${e.gridCoord?.col})`),
  });

  // Rule 3: Player start clearance
  const hasHostileManagers = Boolean(
    ctx.hasSession &&
      (managersAvailability.hazards || managersAvailability.enemies)
  );
  const startCollisions = [];
  if (
    startCell &&
    Number.isInteger(startCell.row) &&
    Number.isInteger(startCell.col) &&
    hasHostileManagers
  ) {
    for (let i = 0; i < liveEntities.length; i += 1) {
      const e = liveEntities[i];
      const checkCoord = e.spawnGridCoord || e.gridCoord;
      if (!checkCoord) continue;
      if (
        checkCoord.row === startCell.row &&
        checkCoord.col === startCell.col &&
        (e.categoryId === SANDBOX_CATEGORY_IDS.HAZARDS ||
          e.categoryId === SANDBOX_CATEGORY_IDS.ENEMIES)
      ) {
        startCollisions.push(e);
      }
    }
  }
  rules.push({
    id: 'player_start_clearance',
    title: 'Player Start Cell Clearance',
    status:
      !startCell || !hasHostileManagers
        ? 'UNAVAILABLE'
        : startCollisions.length === 0
          ? 'PASS'
          : 'FAIL',
    detail: !startCell
      ? 'Player start cell unavailable.'
      : !hasHostileManagers
        ? 'Active hazard and enemy runtime managers unavailable.'
        : startCollisions.length === 0
          ? `Start cell (${startCell.row}, ${startCell.col}) is clear of hazards and enemies.`
          : `${startCollisions.length} hostile entity(s) spawned on start cell (${startCell.row}, ${startCell.col}).`,
    violations: startCollisions.map((e) => `${e.label} (${e.id})`),
  });

  // Rule 4: Enemy minimum distance from start
  const bfsDistances = maze ? computeBfsDistancesFromStart(maze) : null;
  const safetyZones = maze ? getEnemySafetyZonesForMaze(maze) : null;
  const minSafeDist = safetyZones?.minStartDistance ?? 4;
  const hasEnemyManager = Boolean(ctx.hasSession && managersAvailability.enemies);
  const enemyDistanceViolations = [];
  const liveEnemies = liveEntities.filter(
    (e) => e.categoryId === SANDBOX_CATEGORY_IDS.ENEMIES
  );
  if (bfsDistances && hasEnemyManager && liveEnemies.length > 0) {
    for (let i = 0; i < liveEnemies.length; i += 1) {
      const e = liveEnemies[i];
      if (e.isManual) continue;
      const coord = e.spawnGridCoord || e.gridCoord;
      if (!coord) continue;
      const dist = bfsDistances[coord.row]?.[coord.col];
      if (typeof dist === 'number' && dist >= 0 && dist < minSafeDist) {
        enemyDistanceViolations.push({
          label: e.label,
          coord,
          dist,
        });
      }
    }
  }
  rules.push({
    id: 'enemy_min_distance',
    title: 'Enemy Minimum Safe Distance',
    status:
      !bfsDistances || !hasEnemyManager
        ? 'UNAVAILABLE'
        : enemyDistanceViolations.length === 0
          ? 'PASS'
          : 'WARNING',
    detail: !bfsDistances
      ? 'Start BFS distance field unavailable.'
      : !hasEnemyManager
        ? 'Active enemy runtime manager unavailable.'
        : liveEnemies.length === 0
          ? 'No active enemies spawned in current session.'
          : enemyDistanceViolations.length === 0
            ? `All automatic enemies meet the >=${minSafeDist}-cell BFS start clearance.`
            : `${enemyDistanceViolations.length} automatic enemy(s) within ${minSafeDist} BFS cells of start.`,
    violations: enemyDistanceViolations.map(
      (v) => `${v.label} at (${v.coord.row},${v.coord.col}) dist=${v.dist}`
    ),
  });

  // Rule 5: Manual placement coordinate & identity fidelity
  const failedManuals = manualChecks.filter((m) => m.status !== 'MATCHED');
  rules.push({
    id: 'manual_coordinate_fidelity',
    title: 'Manual Placement Coordinate Fidelity',
    status: !sandboxConfig
      ? 'UNAVAILABLE'
      : manualChecks.length === 0
        ? 'PASS'
        : !ctx.hasSession
          ? 'UNAVAILABLE'
          : failedManuals.length === 0
            ? 'PASS'
            : 'FAIL',
    detail: !sandboxConfig
      ? 'Sandbox configuration unavailable.'
      : manualChecks.length === 0
        ? 'No manual coordinate placements configured.'
        : !ctx.hasSession
          ? 'Active 3D scene session unavailable to verify manual coordinates.'
          : failedManuals.length === 0
            ? `All ${manualChecks.length} manual placement(s) matched exact grid coordinates.`
            : `${failedManuals.length} of ${manualChecks.length} manual placement(s) did not match expected coordinates.`,
    violations:
      ctx.hasSession
        ? failedManuals
            .slice(0, 8)
            .map(
              (m) =>
                `${m.label} (${m.requestedRow},${m.requestedCol}): ${m.status}${m.reason ? ` - ${m.reason}` : ''}`
            )
        : [],
  });

  // Rule 6: Automatic quantity & disabled exclusions
  const disabledLeaks = [];
  if (sandboxConfig && hasRuntimeEntitiesSource) {
    for (let i = 0; i < liveEntities.length; i += 1) {
      const e = liveEntities[i];
      const cfgItem = categories[e.categoryId]?.items?.[e.entityType];
      if (cfgItem && (cfgItem.enabled === false || cfgItem.quantity === 0)) {
        disabledLeaks.push(e);
      }
    }
  }
  const totalFailedGen =
    validationReport?.totalFailed ?? validationReport?.totals?.failed ?? 0;
  rules.push({
    id: 'automatic_quantity_and_exclusions',
    title: 'Requested Quantities & Disabled Exclusions',
    status:
      !sandboxConfig || !hasRuntimeEntitiesSource
        ? 'UNAVAILABLE'
        : disabledLeaks.length > 0
          ? 'FAIL'
          : totalFailedGen > 0
            ? 'WARNING'
            : 'PASS',
    detail: !sandboxConfig
      ? 'Sandbox configuration unavailable.'
      : !hasRuntimeEntitiesSource
        ? 'Active 3D scene session or entity managers unavailable.'
        : disabledLeaks.length > 0
          ? `${disabledLeaks.length} disabled or zero-quantity entity(s) found active in scene.`
          : totalFailedGen > 0
            ? `Zero disabled leaks; ${totalFailedGen} requested placement(s) could not be satisfied by maze constraints.`
            : 'All disabled types excluded and all requested placements satisfied.',
    violations: disabledLeaks
      .slice(0, 8)
      .map((e) => `${e.label} (${e.categoryId}:${e.entityType})`),
  });

  // Rule 7: Engine registration alignment
  const managerMismatchIssues = [];
  if (maze && ctx.hasSession) {
    if (Array.isArray(maze.hazards) && managersAvailability.hazards) {
      const liveHazCount = liveData.countsByCategory.hazards;
      if (liveHazCount !== maze.hazards.length) {
        managerMismatchIssues.push(
          `Hazards: maze=${maze.hazards.length}, live=${liveHazCount}`
        );
      }
    }
    if (Array.isArray(maze.hidingSpots) && managersAvailability.hidingSpots) {
      const liveHideCount = liveData.countsByCategory.hidingSpots;
      if (liveHideCount !== maze.hidingSpots.length) {
        managerMismatchIssues.push(
          `Hiding Spots: maze=${maze.hidingSpots.length}, live=${liveHideCount}`
        );
      }
    }
    if (Array.isArray(maze.enemies) && managersAvailability.enemies) {
      const liveEnemyCount = liveData.countsByCategory.enemies;
      if (liveEnemyCount !== maze.enemies.length) {
        managerMismatchIssues.push(
          `Enemies: maze=${maze.enemies.length}, live=${liveEnemyCount}`
        );
      }
    }
    if (managersAvailability.collectibles) {
      let expectedCollectiblesCount = Array.isArray(maze.keycards)
        ? maze.keycards.length
        : 0;
      if (maze.collectibles && typeof maze.collectibles === 'object') {
        for (const list of Object.values(maze.collectibles)) {
          if (Array.isArray(list)) {
            expectedCollectiblesCount += list.length;
          }
        }
      }
      const liveCollectiblesCount = liveData.countsByCategory.collectibles;
      // Picked-up items are removed from CollectibleManager, so live count may
      // be <= expected during play, but never > expected.
      if (liveCollectiblesCount > expectedCollectiblesCount) {
        managerMismatchIssues.push(
          `Collectibles: maze=${expectedCollectiblesCount}, live=${liveCollectiblesCount}`
        );
      }
    }
  }
  const missingManagers = Object.entries(managersAvailability)
    .filter(([, present]) => !present)
    .map(([name]) => name);
  rules.push({
    id: 'engine_registration',
    title: 'Runtime Engine Registration Alignment',
    status: !ctx.hasSession
      ? 'UNAVAILABLE'
      : availableManagerCount === 0
        ? 'UNAVAILABLE'
        : managerMismatchIssues.length > 0 || availableManagerCount < 4
          ? 'WARNING'
          : 'PASS',
    detail: !ctx.hasSession
      ? 'Active 3D scene session unavailable.'
      : availableManagerCount === 0
        ? 'No runtime entity managers are currently initialized.'
        : managerMismatchIssues.length > 0
          ? `Manager count variance detected (${managerMismatchIssues.join('; ')}).`
          : availableManagerCount < 4
            ? `${availableManagerCount}/4 runtime managers connected (unavailable: ${missingManagers.join(', ')}).`
            : `${availableManagerCount}/4 runtime managers connected and aligned with maze data.`,
    violations:
      managerMismatchIssues.length > 0
        ? managerMismatchIssues
        : availableManagerCount > 0 && availableManagerCount < 4
          ? missingManagers.map((m) => `Manager unavailable: ${m}`)
          : [],
  });

  // -------------------------------------------------------------------------
  // 4. Overall Status & Summary Totals
  // -------------------------------------------------------------------------
  const hasRuleFail = rules.some((r) => r.status === 'FAIL');
  const hasRuleWarning = rules.some(
    (r) => r.status === 'WARNING' || r.status === 'UNAVAILABLE'
  );
  const warnings = Array.isArray(validationReport?.warnings)
    ? validationReport.warnings
    : [];
  const blockingErrors = Array.isArray(validationReport?.blockingErrors)
    ? validationReport.blockingErrors
    : [];
  const failures = Array.isArray(validationReport?.failures)
    ? validationReport.failures
    : [];
  const excludedEntities = Array.isArray(validationReport?.excludedEntities)
    ? validationReport.excludedEntities
    : [];
  const omittedByConstraints = Array.isArray(
    validationReport?.omittedByConstraints
  )
    ? validationReport.omittedByConstraints
    : [];

  let overallStatus = 'PASS';
  if (hasRuleFail || blockingErrors.length > 0) {
    overallStatus = 'FAIL';
  } else if (
    hasRuleWarning ||
    warnings.length > 0 ||
    failures.length > 0 ||
    !validationReport
  ) {
    overallStatus = 'WARNING';
  }

  const categorySummaries = validationReport?.categorySummaries || null;
  const totals = validationReport
    ? {
        requested:
          validationReport.totalRequested ??
          validationReport.totals?.requested ??
          0,
        placed:
          validationReport.totalPlaced ?? validationReport.totals?.placed ?? 0,
        failed:
          validationReport.totalFailed ?? validationReport.totals?.failed ?? 0,
        manualRequested: validationReport.totalManualRequested ?? 0,
        manualPlaced:
          validationReport.totalManualPlaced ??
          Object.values(categorySummaries || {}).reduce(
            (acc, bucket) => acc + (bucket?.manual || 0),
            0
          ),
        automaticRequested: validationReport.totalAutomaticRequested ?? 0,
        automaticPlaced:
          validationReport.totalAutomaticPlaced ??
          Object.values(categorySummaries || {}).reduce(
            (acc, bucket) => acc + (bucket?.automatic || 0),
            0
          ),
        allPreferencesAchieved: Boolean(
          validationReport.allPreferencesAchieved ??
            validationReport.totals?.allPreferencesAchieved
        ),
        anyFallbackUsed: Boolean(
          validationReport.anyFallbackUsed ??
            validationReport.totals?.anyFallbackUsed
        ),
        allowPreferenceFallback: Boolean(
          validationReport.allowPreferenceFallback ??
            sandboxConfig?.allowPreferenceFallback
        ),
      }
    : null;

  return {
    generatedAtMs: Date.now(),
    overallStatus,
    meta: {
      seed: liveData.seed,
      mode: maze?.gameMode || sandboxConfig?.mode || 'sandbox',
      dimensions:
        Number.isInteger(rows) && Number.isInteger(cols)
          ? { rows, cols, label: `${rows} × ${cols}` }
          : null,
      cellSize: CELL_SIZE,
      liveEntityCount: liveEntities.length,
      playerPosition: liveData.playerPosition,
      playerGridCell: liveData.playerGridCell,
      devBrightnessOverride: liveData.devBrightnessOverride,
    },
    availability: liveData.availability,
    totals,
    categorySummaries,
    warnings,
    blockingErrors,
    excludedEntities,
    omittedByConstraints,
    failures,
    comparisonRows,
    rules,
    manualChecks,
    liveEntities,
    countsByCategory: liveData.countsByCategory,
  };
}
