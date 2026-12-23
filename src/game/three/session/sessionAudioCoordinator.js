/**
 * Safe error-isolated audio event dispatchers and reusable hazard audio event
 * payload assemblers extracted from NativeSceneSession.
 */
export function safeInvokeAudioCallback(
  callback,
  payload,
  { returnBoolean = false } = {}
) {
  if (typeof callback !== 'function' || !payload) {
    return returnBoolean ? false : undefined;
  }
  try {
    const result = callback(payload);
    return returnBoolean ? Boolean(result) : result;
  } catch {
    // Isolate audio listener errors from simulation loop.
    return returnBoolean ? false : undefined;
  }
}

function assignWorldOrListenerPos(ev, worldPos, worldPosScratch, listenerPos) {
  if (worldPos && worldPosScratch) {
    worldPosScratch.x = Number(worldPos.x) || 0;
    worldPosScratch.y = Number(worldPos.y) || 0;
    worldPosScratch.z = Number(worldPos.z) || 0;
    ev.worldPos = worldPosScratch;
  } else {
    ev.worldPos = listenerPos;
  }
}

export function populateHazardInteractionAudioEvent(
  ev,
  {
    action,
    hazardType = null,
    worldPos = null,
    worldPosScratch = null,
    listenerPos = null,
    maze = null,
    nowMs = 0,
  } = {}
) {
  if (!ev || !action) return false;
  assignWorldOrListenerPos(ev, worldPos, worldPosScratch, listenerPos);
  ev.action = 'interaction';
  ev.interactionAction = action;
  ev.hazardType = hazardType || null;
  ev.stage = null;
  ev.immediate = false;
  ev.listenerPos = listenerPos;
  ev.maze = maze;
  ev.nowMs = nowMs;
  return true;
}

export function populateDuctClearingStageAudioEvent(
  ev,
  {
    stage = 'brace',
    worldPos = null,
    worldPosScratch = null,
    listenerPos = null,
    maze = null,
    nowMs = 0,
  } = {}
) {
  if (!ev || !stage) return false;
  assignWorldOrListenerPos(ev, worldPos, worldPosScratch, listenerPos);
  ev.action = 'duct_stage';
  ev.interactionAction = null;
  ev.hazardType = null;
  ev.stage = stage;
  ev.immediate = false;
  ev.listenerPos = listenerPos;
  ev.maze = maze;
  ev.nowMs = nowMs;
  return true;
}

export function populateStopDuctAudioEvent(
  ev,
  { immediate = false, nowMs = 0 } = {}
) {
  if (!ev) return false;
  ev.action = 'stop_duct';
  ev.interactionAction = null;
  ev.hazardType = null;
  ev.stage = null;
  ev.immediate = Boolean(immediate);
  ev.worldPos = null;
  ev.listenerPos = null;
  ev.maze = null;
  ev.nowMs = nowMs;
  return true;
}
