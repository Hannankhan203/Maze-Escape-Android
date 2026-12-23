/**
 * Minimap telemetry throttling, stationary/heartbeat gating, and zero-allocation
 * scratch frame population extracted from NativeSceneSession.
 */
export const MINIMAP_TELEMETRY_INTERVAL_MS = 55;
export const MINIMAP_ENEMY_TELEMETRY_INTERVAL_MS = 128;
export const MINIMAP_POS_DELTA_SQ_EPSILON = 1e-4;
export const MINIMAP_YAW_DELTA_EPSILON = 0.005;

export function createMinimapTelemetryState() {
  return {
    lastPublishMs: -Infinity,
    lastEnemyPublishMs: -Infinity,
    lastEnemyCount: -1,
    lastHazardCount: -1,
    lastHazardSignature: 0,
    lastCellRow: -1,
    lastCellCol: -1,
    lastWorldX: NaN,
    lastWorldZ: NaN,
    lastYaw: NaN,
    dirty: false,
  };
}

export function resetMinimapTelemetryState(state) {
  if (!state) return;
  state.lastPublishMs = -Infinity;
  state.lastEnemyPublishMs = -Infinity;
  state.lastEnemyCount = -1;
  state.lastHazardCount = -1;
  state.lastHazardSignature = 0;
  state.dirty = false;
}

export function evaluateMinimapPublishGate(
  lastState,
  {
    force = false,
    dirty = false,
    nowMs = 0,
    enemyCount = 0,
    hazardCount = 0,
    hazardSignature = 0,
  } = {}
) {
  const enemyCountChanged = enemyCount !== lastState.lastEnemyCount;
  const hazardChanged =
    hazardCount !== lastState.lastHazardCount ||
    hazardSignature !== lastState.lastHazardSignature;
  const immediate = force || dirty || enemyCountChanged || hazardChanged;
  const withinInterval =
    !immediate &&
    nowMs - lastState.lastPublishMs < MINIMAP_TELEMETRY_INTERVAL_MS;

  return {
    shouldAttempt: !withinInterval,
    immediate,
    enemyCountChanged,
  };
}

export function shouldSkipStationaryMinimapPublish(
  lastState,
  {
    cellRow = 0,
    cellCol = 0,
    worldX = 0,
    worldZ = 0,
    yaw = 0,
    enemyCount = 0,
    nowMs = 0,
    normalizeAngleFn,
  } = {}
) {
  const dx = worldX - lastState.lastWorldX;
  const dz = worldZ - lastState.lastWorldZ;
  const rawYawDiff = yaw - lastState.lastYaw;
  const yawDelta = Math.abs(
    typeof normalizeAngleFn === 'function'
      ? normalizeAngleFn(rawYawDiff)
      : rawYawDiff
  );
  const isPlayerStationary =
    cellRow === lastState.lastCellRow &&
    cellCol === lastState.lastCellCol &&
    dx * dx + dz * dz < MINIMAP_POS_DELTA_SQ_EPSILON &&
    yawDelta < MINIMAP_YAW_DELTA_EPSILON;
  if (!isPlayerStationary) {
    return false;
  }
  const enemyHeartbeatDue =
    enemyCount > 0 &&
    nowMs - lastState.lastEnemyPublishMs >= MINIMAP_ENEMY_TELEMETRY_INTERVAL_MS;
  return !enemyHeartbeatDue;
}

export function populateMinimapFrameScratch(
  scratch,
  {
    maze = null,
    x = 0,
    y = 0,
    z = 0,
    cellRow = 0,
    cellCol = 0,
    yaw = 0,
    enemies = null,
    hazards = null,
    hazardManager = null,
  } = {}
) {
  if (!scratch) return null;
  scratch.maze = maze;
  scratch.playerWorldPos.x = x;
  scratch.playerWorldPos.y = y;
  scratch.playerWorldPos.z = z;
  scratch.playerGridCell.row = cellRow;
  scratch.playerGridCell.col = cellCol;
  scratch.yaw = yaw;
  scratch.enemies = enemies;
  scratch.hazards = hazards;
  scratch.hazardManager = hazardManager;
  return scratch;
}
