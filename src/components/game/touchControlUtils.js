/**
 * Pure math, settings-policy, and multi-touch routing helpers for
 * THE ABYSS Android native touch controls.
 *
 * Kept free of React Native / DOM imports so it runs identically across
 * native Android/iOS, Web, and headless Node/Bun verification checks.
 */

export const DEFAULT_JOYSTICK_DEADZONE = 0.14;
export const DEFAULT_JOYSTICK_BASE_SIZE = 140;
export const DEFAULT_JOYSTICK_THUMB_SIZE = 52;
export const DEFAULT_JOYSTICK_MAX_RADIUS = 50;
export const DEFAULT_JOYSTICK_VISUAL_THRESHOLD_DP = 3;
export const RIGHT_LOOK_REGION_LEFT_RATIO = 0.46;

export const NEUTRAL_MOVEMENT_INPUT = Object.freeze({
  forward: 0,
  strafe: 0,
  sprint: false,
});

export function clampUnitAxis(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }
  if (numeric < -1) return -1;
  if (numeric > 1) return 1;
  return numeric;
}

export function clampDeadzone(deadzone = DEFAULT_JOYSTICK_DEADZONE) {
  const numeric = Number(deadzone);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_JOYSTICK_DEADZONE;
  }
  if (numeric < 0) return 0;
  if (numeric > 0.9) return 0.9;
  return numeric;
}

export function clampOffsetToRadius(
  dx,
  dy,
  maxRadius = DEFAULT_JOYSTICK_MAX_RADIUS
) {
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeDy = Number.isFinite(dy) ? dy : 0;
  const safeRadius =
    Number.isFinite(maxRadius) && maxRadius > 0
      ? maxRadius
      : DEFAULT_JOYSTICK_MAX_RADIUS;
  const distance = Math.hypot(safeDx, safeDy);
  if (!Number.isFinite(distance) || distance <= 1e-6) {
    return { x: 0, y: 0 };
  }
  if (distance <= safeRadius) {
    return { x: safeDx, y: safeDy };
  }
  const scale = safeRadius / distance;
  return {
    x: safeDx * scale,
    y: safeDy * scale,
  };
}

/**
 * Computes visual thumb offset relative to the captured gesture origin `(dx, dy)`.
 * Keeps the thumb strictly centered on initial touch-down and ignores tiny
 * sub-threshold native touch jitter before clamping within `maxRadius`.
 */
export function computeJoystickThumbOffset(
  dx,
  dy,
  maxRadius = DEFAULT_JOYSTICK_MAX_RADIUS,
  visualThreshold = DEFAULT_JOYSTICK_VISUAL_THRESHOLD_DP
) {
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeDy = Number.isFinite(dy) ? dy : 0;
  const safeThreshold =
    Number.isFinite(visualThreshold) && visualThreshold >= 0
      ? visualThreshold
      : DEFAULT_JOYSTICK_VISUAL_THRESHOLD_DP;
  const distance = Math.hypot(safeDx, safeDy);
  if (!Number.isFinite(distance) || distance <= safeThreshold) {
    return { x: 0, y: 0 };
  }
  return clampOffsetToRadius(safeDx, safeDy, maxRadius);
}

/**
 * Converts raw pointer displacement `(dx, dy)` relative to joystick center into
 * normalized analog `{ forward, strafe, sprint }` output and clamped thumb offsets.
 *
 * Coordinate convention:
 * - Up-screen (`dy < 0`) -> `forward > 0`
 * - Down-screen (`dy > 0`) -> `forward < 0`
 * - Right (`dx > 0`) -> `strafe > 0`
 * - Left (`dx < 0`) -> `strafe < 0`
 * - Diagonal magnitude is radially normalized so combined length never exceeds 1.0
 *   while preserving partial analog deflection between `deadzone` and `maxRadius`.
 */
export function computeJoystickOutput(
  dx,
  dy,
  maxRadius = DEFAULT_JOYSTICK_MAX_RADIUS,
  deadzone = DEFAULT_JOYSTICK_DEADZONE
) {
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeDy = Number.isFinite(dy) ? dy : 0;
  const safeRadius =
    Number.isFinite(maxRadius) && maxRadius > 0
      ? maxRadius
      : DEFAULT_JOYSTICK_MAX_RADIUS;
  const safeDeadzone = clampDeadzone(deadzone);

  const distance = Math.hypot(safeDx, safeDy);
  if (!Number.isFinite(distance) || distance <= 1e-6) {
    return {
      forward: 0,
      strafe: 0,
      sprint: false,
      magnitude: 0,
      rawNormalized: 0,
      clampedDx: 0,
      clampedDy: 0,
    };
  }

  const dirX = safeDx / distance;
  const dirY = safeDy / distance;
  const clampedDistance = Math.min(distance, safeRadius);
  const clampedDx = dirX * clampedDistance;
  const clampedDy = dirY * clampedDistance;

  const rawNormalized = Math.min(1, distance / safeRadius);
  if (rawNormalized <= safeDeadzone) {
    return {
      forward: 0,
      strafe: 0,
      sprint: false,
      magnitude: 0,
      rawNormalized,
      clampedDx,
      clampedDy,
    };
  }

  const denominator = Math.max(1e-6, 1 - safeDeadzone);
  const scaledMagnitude = Math.max(
    0,
    Math.min(1, (rawNormalized - safeDeadzone) / denominator)
  );

  let strafe = clampUnitAxis(dirX * scaledMagnitude);
  let forward = clampUnitAxis(-dirY * scaledMagnitude);

  const combinedLength = Math.hypot(forward, strafe);
  if (combinedLength > 1 + 1e-6) {
    strafe = clampUnitAxis(strafe / combinedLength);
    forward = clampUnitAxis(forward / combinedLength);
  }

  return {
    forward,
    strafe,
    sprint: false,
    magnitude: scaledMagnitude,
    rawNormalized,
    clampedDx,
    clampedDy,
  };
}

/**
 * Merges analog joystick axes with dedicated sprint hold state.
 * Sprint is active only when held AND movement axes are non-neutral.
 */
export function combineMovementInput(joystickInput = null, sprintHeld = false) {
  const forward = clampUnitAxis(joystickInput?.forward);
  const strafe = clampUnitAxis(joystickInput?.strafe);
  const hasMovement = Math.abs(forward) > 1e-6 || Math.abs(strafe) > 1e-6;

  return {
    forward,
    strafe,
    sprint: Boolean(sprintHeld && hasMovement),
  };
}

/**
 * Resolves `controls.touchControls` ('auto' | 'always' | 'off') cleanly against
 * platform and device touch capabilities.
 */
export function resolveTouchControlsEnabled(
  touchControlsSetting = 'auto',
  capabilities = {}
) {
  if (touchControlsSetting === 'off') {
    return false;
  }
  if (touchControlsSetting === 'always') {
    return true;
  }

  const platformOS =
    typeof capabilities.platformOS === 'string'
      ? capabilities.platformOS
      : undefined;

  if (platformOS === 'android' || platformOS === 'ios') {
    return true;
  }

  if (typeof capabilities.hasTouch === 'boolean') {
    return capabilities.hasTouch;
  }

  if (
    Number.isFinite(capabilities.maxTouchPoints) &&
    capabilities.maxTouchPoints > 0
  ) {
    return true;
  }

  if (platformOS === 'web') {
    try {
      if (typeof window !== 'undefined') {
        if ('ontouchstart' in window) {
          return true;
        }
        if (
          typeof navigator !== 'undefined' &&
          Number(navigator.maxTouchPoints) > 0
        ) {
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }

  // Fallback for native-like runtimes without explicit platform override.
  return true;
}

export function extractTouchPoint(touch, originOffset = null) {
  if (!touch || typeof touch !== 'object') {
    return null;
  }
  const identifier = touch.identifier;
  if (identifier === null || identifier === undefined) {
    return null;
  }

  const rawX = Number.isFinite(touch.pageX)
    ? touch.pageX
    : Number.isFinite(touch.clientX)
      ? touch.clientX
      : Number.isFinite(touch.locationX)
        ? touch.locationX
        : NaN;
  const rawY = Number.isFinite(touch.pageY)
    ? touch.pageY
    : Number.isFinite(touch.clientY)
      ? touch.clientY
      : Number.isFinite(touch.locationY)
        ? touch.locationY
        : NaN;

  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
    return null;
  }

  const offsetX = Number.isFinite(originOffset?.x) ? originOffset.x : 0;
  const offsetY = Number.isFinite(originOffset?.y) ? originOffset.y : 0;

  return {
    identifier,
    x: rawX - offsetX,
    y: rawY - offsetY,
    rawX,
    rawY,
  };
}

export function findTouchByIdentifier(touchList, identifier) {
  if (
    !Array.isArray(touchList) ||
    identifier === null ||
    identifier === undefined
  ) {
    return null;
  }
  for (let i = 0; i < touchList.length; i += 1) {
    const touch = touchList[i];
    if (touch && touch.identifier === identifier) {
      return touch;
    }
  }
  return null;
}

export function normalizeEdgePadding(padding = 0, fallback = 0) {
  if (typeof padding === 'number' && Number.isFinite(padding)) {
    return { top: padding, right: padding, bottom: padding, left: padding };
  }
  if (padding && typeof padding === 'object') {
    return {
      top: Number.isFinite(padding.top) ? padding.top : fallback,
      right: Number.isFinite(padding.right) ? padding.right : fallback,
      bottom: Number.isFinite(padding.bottom) ? padding.bottom : fallback,
      left: Number.isFinite(padding.left) ? padding.left : fallback,
    };
  }
  const safeFallback = Number.isFinite(fallback) ? fallback : 0;
  return {
    top: safeFallback,
    right: safeFallback,
    bottom: safeFallback,
    left: safeFallback,
  };
}

export function resolveMinTouchTargetPadding(
  rect,
  minSize = 44,
  basePadding = 6,
  maxPadding = null
) {
  const base = normalizeEdgePadding(basePadding, 0);
  const rw = Number.isFinite(rect?.width) ? Math.max(0, rect.width) : 0;
  const rh = Number.isFinite(rect?.height) ? Math.max(0, rect.height) : 0;
  const safeMin = Number.isFinite(minSize) && minSize > 0 ? minSize : 44;

  const capTop =
    maxPadding && Number.isFinite(maxPadding.top) ? maxPadding.top : Infinity;
  const capRight =
    maxPadding && Number.isFinite(maxPadding.right)
      ? maxPadding.right
      : Infinity;
  const capBottom =
    maxPadding && Number.isFinite(maxPadding.bottom)
      ? maxPadding.bottom
      : Infinity;
  const capLeft =
    maxPadding && Number.isFinite(maxPadding.left) ? maxPadding.left : Infinity;

  let left = Math.min(base.left, capLeft);
  let right = Math.min(base.right, capRight);
  let top = Math.min(base.top, capTop);
  let bottom = Math.min(base.bottom, capBottom);

  const deficitX = Math.max(0, safeMin - (rw + left + right));
  if (deficitX > 0) {
    const addLeft = Math.min(Math.max(0, capLeft - left), Math.ceil(deficitX / 2));
    left += addLeft;
    const remX = Math.max(0, safeMin - (rw + left + right));
    const addRight = Math.min(Math.max(0, capRight - right), remX);
    right += addRight;
    const stillRemX = Math.max(0, safeMin - (rw + left + right));
    if (stillRemX > 0) {
      left += Math.min(Math.max(0, capLeft - left), stillRemX);
    }
  }

  const deficitY = Math.max(0, safeMin - (rh + top + bottom));
  if (deficitY > 0) {
    const addTop = Math.min(Math.max(0, capTop - top), Math.ceil(deficitY / 2));
    top += addTop;
    const remY = Math.max(0, safeMin - (rh + top + bottom));
    const addBottom = Math.min(Math.max(0, capBottom - bottom), remY);
    bottom += addBottom;
    const stillRemY = Math.max(0, safeMin - (rh + top + bottom));
    if (stillRemY > 0) {
      top += Math.min(Math.max(0, capTop - top), stillRemY);
    }
  }

  return { top, right, bottom, left };
}

export function isPointInRect(x, y, rect, padding = 0) {
  if (!rect || typeof rect !== 'object') {
    return false;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return false;
  }
  const rx = Number(rect.x);
  const ry = Number(rect.y);
  const rw = Number(rect.width);
  const rh = Number(rect.height);
  const pad = normalizeEdgePadding(padding, 0);

  if (
    !Number.isFinite(rx) ||
    !Number.isFinite(ry) ||
    !Number.isFinite(rw) ||
    !Number.isFinite(rh) ||
    rw <= 0 ||
    rh <= 0
  ) {
    return false;
  }

  return (
    x >= rx - pad.left &&
    x <= rx + rw + pad.right &&
    y >= ry - pad.top &&
    y <= ry + rh + pad.bottom
  );
}

export function isPointInJoystickBounds(x, y, joystickBounds) {
  if (!joystickBounds || typeof joystickBounds !== 'object') {
    return false;
  }
  if (
    Number.isFinite(joystickBounds.centerX) &&
    Number.isFinite(joystickBounds.centerY) &&
    Number.isFinite(joystickBounds.hitRadius) &&
    joystickBounds.hitRadius > 0
  ) {
    const dx = x - joystickBounds.centerX;
    const dy = y - joystickBounds.centerY;
    return Math.hypot(dx, dy) <= joystickBounds.hitRadius;
  }
  return isPointInRect(
    x,
    y,
    joystickBounds,
    Number.isFinite(joystickBounds.padding) ? joystickBounds.padding : 0
  );
}

/**
 * Multi-touch ownership router for simultaneous VirtualJoystick, Sprint, and
 * right-side CameraLook controls.
 *
 * Ensures React Native Android's single-target root touch dispatch routes
 * independent pointers by `touch.identifier` without gesture stealing,
 * cross-control bleed, or stuck state across end/cancel/pause transitions.
 */
export function createTouchControlRouter(callbacks = {}) {
  let joystickTouchId = null;
  let sprintTouchId = null;
  let lookTouchId = null;
  let enabled = true;
  let touchMovementEnabled = true;

  const buttonTouches = new Map();

  const bounds = {
    joystick: null,
    sprint: null,
    look: null,
    actionButtons: [],
  };

  function findActionButtonById(buttonId) {
    for (let i = 0; i < bounds.actionButtons.length; i += 1) {
      const btn = bounds.actionButtons[i];
      if (btn && btn.id === buttonId) {
        return btn;
      }
    }
    return null;
  }

  function findHitActionButton(x, y) {
    for (let i = bounds.actionButtons.length - 1; i >= 0; i -= 1) {
      const btn = bounds.actionButtons[i];
      if (!btn || !btn.id) continue;
      if (isPointInRect(x, y, btn, btn.padding ?? 6)) {
        return btn;
      }
    }
    return null;
  }

  function clearJoystick() {
    if (joystickTouchId !== null) {
      joystickTouchId = null;
      callbacks.onJoystickReset?.();
    }
  }

  function clearSprint() {
    if (sprintTouchId !== null) {
      sprintTouchId = null;
      callbacks.onSprintReset?.();
    }
  }

  function clearLook() {
    if (lookTouchId !== null) {
      lookTouchId = null;
      callbacks.onLookReset?.();
    }
  }

  function clearAllButtons() {
    if (buttonTouches.size === 0) return;
    const activeEntries = Array.from(buttonTouches.entries());
    buttonTouches.clear();
    for (let i = 0; i < activeEntries.length; i += 1) {
      const buttonId = activeEntries[i][1];
      callbacks.onActionButtonPressCancel?.(buttonId);
    }
  }

  function resetAll() {
    const hadJoystick = joystickTouchId !== null;
    const hadSprint = sprintTouchId !== null;
    const hadLook = lookTouchId !== null;

    joystickTouchId = null;
    sprintTouchId = null;
    lookTouchId = null;
    clearAllButtons();

    if (hadJoystick) {
      callbacks.onJoystickReset?.();
    }
    if (hadSprint) {
      callbacks.onSprintReset?.();
    }
    if (hadLook) {
      callbacks.onLookReset?.();
    }
  }

  function setConfig(nextConfig = {}) {
    if (typeof nextConfig.enabled === 'boolean') {
      enabled = nextConfig.enabled;
    }
    if (typeof nextConfig.touchMovementEnabled === 'boolean') {
      touchMovementEnabled = nextConfig.touchMovementEnabled;
    }

    if (!enabled) {
      resetAll();
      return;
    }

    if (!touchMovementEnabled) {
      clearJoystick();
      clearSprint();
    }
  }

  function setBounds(partialBounds = {}) {
    if (Object.prototype.hasOwnProperty.call(partialBounds, 'joystick')) {
      bounds.joystick = partialBounds.joystick || null;
    }
    if (Object.prototype.hasOwnProperty.call(partialBounds, 'sprint')) {
      bounds.sprint = partialBounds.sprint || null;
    }
    if (Object.prototype.hasOwnProperty.call(partialBounds, 'look')) {
      bounds.look = partialBounds.look || null;
    }
    if (Object.prototype.hasOwnProperty.call(partialBounds, 'actionButtons')) {
      bounds.actionButtons = Array.isArray(partialBounds.actionButtons)
        ? partialBounds.actionButtons.filter(Boolean)
        : [];
    }
  }

  function handleTouchesStart(changedTouches = [], originOffset = null) {
    if (!enabled || !Array.isArray(changedTouches)) {
      return;
    }

    for (let i = 0; i < changedTouches.length; i += 1) {
      const point = extractTouchPoint(changedTouches[i], originOffset);
      if (!point) continue;

      const { identifier, x, y } = point;

      // Never allow an already-tracked identifier or extra touch to steal ownership.
      if (
        identifier === joystickTouchId ||
        identifier === sprintTouchId ||
        identifier === lookTouchId ||
        buttonTouches.has(identifier)
      ) {
        continue;
      }

      if (
        touchMovementEnabled &&
        sprintTouchId === null &&
        isPointInRect(x, y, bounds.sprint, bounds.sprint?.padding ?? 6)
      ) {
        sprintTouchId = identifier;
        callbacks.onSprintStart?.(point);
        continue;
      }

      if (
        touchMovementEnabled &&
        joystickTouchId === null &&
        isPointInJoystickBounds(x, y, bounds.joystick)
      ) {
        joystickTouchId = identifier;
        callbacks.onJoystickStart?.(point);
        continue;
      }

      const hitButton = findHitActionButton(x, y);
      if (hitButton) {
        buttonTouches.set(identifier, hitButton.id);
        if (!hitButton.disabled) {
          callbacks.onActionButtonPressIn?.(hitButton.id, point);
        }
        continue;
      }

      if (
        lookTouchId === null &&
        !(
          touchMovementEnabled &&
          isPointInRect(x, y, bounds.sprint, bounds.sprint?.padding ?? 6)
        ) &&
        isPointInRect(x, y, bounds.look, 0)
      ) {
        lookTouchId = identifier;
        callbacks.onLookStart?.(point);
      }
    }
  }

  function handleTouchesMove(changedTouches = [], allTouches = null, originOffset = null) {
    if (!enabled) {
      return;
    }

    const candidates =
      Array.isArray(changedTouches) && changedTouches.length > 0
        ? changedTouches
        : Array.isArray(allTouches)
          ? allTouches
          : [];

    for (let i = 0; i < candidates.length; i += 1) {
      const point = extractTouchPoint(candidates[i], originOffset);
      if (!point) continue;

      const { identifier, x, y } = point;

      if (identifier === joystickTouchId) {
        callbacks.onJoystickMove?.(point);
      }

      const wasLookOwner = identifier === lookTouchId;

      if (identifier === sprintTouchId) {
        callbacks.onSprintMove?.(point);

        // Sprint-to-look handoff: once a RUN-owned finger drags outside the RUN
        // control area into the look region, acquire camera look without
        // releasing sprint ownership and anchor look at the exact handoff point.
        const sprintHandoffPadding =
          bounds.sprint?.handoffPadding ?? bounds.sprint?.padding ?? 6;
        if (
          !wasLookOwner &&
          lookTouchId === null &&
          isPointInRect(x, y, bounds.look, 0) &&
          !isPointInRect(x, y, bounds.sprint, sprintHandoffPadding)
        ) {
          lookTouchId = identifier;
          callbacks.onLookStart?.(point);
        }
      }

      if (wasLookOwner) {
        callbacks.onLookMove?.(point);
      }
    }

    // Reconcile active ownership against `allTouches` when provided so a dropped
    // pointer-up on another finger cannot leave sprint, joystick, look, or HUD buttons stuck.
    if (Array.isArray(allTouches)) {
      if (
        joystickTouchId !== null &&
        !findTouchByIdentifier(allTouches, joystickTouchId)
      ) {
        clearJoystick();
      }
      if (
        sprintTouchId !== null &&
        !findTouchByIdentifier(allTouches, sprintTouchId)
      ) {
        clearSprint();
      }
      if (
        lookTouchId !== null &&
        !findTouchByIdentifier(allTouches, lookTouchId)
      ) {
        clearLook();
      }
      if (buttonTouches.size > 0) {
        for (const [id, buttonId] of buttonTouches.entries()) {
          if (!findTouchByIdentifier(allTouches, id)) {
            buttonTouches.delete(id);
            callbacks.onActionButtonPressCancel?.(buttonId);
          }
        }
      }
    }
  }

  function handleTouchesEnd(changedTouches = [], allTouches = null, originOffset = null) {
    if (Array.isArray(changedTouches)) {
      for (let i = 0; i < changedTouches.length; i += 1) {
        const rawTouch = changedTouches[i];
        const id = rawTouch?.identifier;
        if (id === null || id === undefined) continue;

        if (id === joystickTouchId) {
          clearJoystick();
        }
        if (id === sprintTouchId) {
          clearSprint();
        }
        if (id === lookTouchId) {
          clearLook();
        }
        if (buttonTouches.has(id)) {
          const buttonId = buttonTouches.get(id);
          buttonTouches.delete(id);
          const btn = findActionButtonById(buttonId);
          if (!btn?.disabled) {
            callbacks.onActionButtonPressOut?.(buttonId);
          }

          const point = extractTouchPoint(rawTouch, originOffset);
          const basePad = normalizeEdgePadding(btn?.padding, 6);
          const releaseSlop = {
            top: basePad.top + 18,
            right: basePad.right + 18,
            bottom: basePad.bottom + 18,
            left: basePad.left + 18,
          };
          const releasedInside =
            btn &&
            (point ? isPointInRect(point.x, point.y, btn, releaseSlop) : true);
          if (enabled && btn && !btn.disabled && releasedInside) {
            callbacks.onActionButtonPress?.(buttonId, point);
          }
        }
      }
    }

    // Reconcile against remaining active pointers in case a pointer-up dropped.
    if (Array.isArray(allTouches)) {
      if (
        joystickTouchId !== null &&
        !findTouchByIdentifier(allTouches, joystickTouchId)
      ) {
        clearJoystick();
      }
      if (
        sprintTouchId !== null &&
        !findTouchByIdentifier(allTouches, sprintTouchId)
      ) {
        clearSprint();
      }
      if (
        lookTouchId !== null &&
        !findTouchByIdentifier(allTouches, lookTouchId)
      ) {
        clearLook();
      }
      if (buttonTouches.size > 0) {
        for (const [id, buttonId] of buttonTouches.entries()) {
          if (!findTouchByIdentifier(allTouches, id)) {
            buttonTouches.delete(id);
            callbacks.onActionButtonPressCancel?.(buttonId);
          }
        }
      }
    }
  }

  function handleTouchesCancel(changedTouches = [], allTouches = null) {
    if (
      !Array.isArray(changedTouches) ||
      changedTouches.length === 0 ||
      (Array.isArray(allTouches) && allTouches.length === 0)
    ) {
      resetAll();
      return;
    }

    for (let i = 0; i < changedTouches.length; i += 1) {
      const id = changedTouches[i]?.identifier;
      if (id === null || id === undefined) continue;
      if (id === joystickTouchId) clearJoystick();
      if (id === sprintTouchId) clearSprint();
      if (id === lookTouchId) clearLook();
      if (buttonTouches.has(id)) {
        const buttonId = buttonTouches.get(id);
        buttonTouches.delete(id);
        callbacks.onActionButtonPressCancel?.(buttonId);
      }
    }

    if (Array.isArray(allTouches)) {
      if (
        joystickTouchId !== null &&
        !findTouchByIdentifier(allTouches, joystickTouchId)
      ) {
        clearJoystick();
      }
      if (
        sprintTouchId !== null &&
        !findTouchByIdentifier(allTouches, sprintTouchId)
      ) {
        clearSprint();
      }
      if (
        lookTouchId !== null &&
        !findTouchByIdentifier(allTouches, lookTouchId)
      ) {
        clearLook();
      }
      for (const [id, buttonId] of buttonTouches.entries()) {
        if (!findTouchByIdentifier(allTouches, id)) {
          buttonTouches.delete(id);
          callbacks.onActionButtonPressCancel?.(buttonId);
        }
      }
    }
  }

  function getActiveIds() {
    return {
      joystickTouchId,
      sprintTouchId,
      lookTouchId,
      buttonTouchIds: Array.from(buttonTouches.entries()),
    };
  }

  return {
    setConfig,
    setBounds,
    handleTouchesStart,
    handleTouchesMove,
    handleTouchesEnd,
    handleTouchesCancel,
    resetAll,
    getActiveIds,
  };
}
