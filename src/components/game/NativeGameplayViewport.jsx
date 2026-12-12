import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GLView } from 'expo-gl';
import Button from '../common/Button';
import { NativeSceneSession } from '../../game/three/NativeSceneSession';
import {
  CAMERA_RIG_DEFAULTS,
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDERER_DEFAULTS,
  resolveRenderConfig,
} from '../../game/three/renderConfig';
import { createMazeSceneData } from '../../game/world/mazeSceneModel';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

const MAX_AUTO_CONTEXT_RECOVERIES = 1;
const DIAG_TOUCH_MOVE_THROTTLE_MS = 180;

function formatDiagTouchSummary(event) {
  const nativeEvent = event?.nativeEvent || {};
  const touches = Array.isArray(nativeEvent.touches) ? nativeEvent.touches : [];
  const changedTouches = Array.isArray(nativeEvent.changedTouches)
    ? nativeEvent.changedTouches
    : [];
  const primary = touches[0] || changedTouches[0] || nativeEvent;
  const roundCoord = (val) =>
    Number.isFinite(val) ? Math.round(val * 10) / 10 : null;

  return {
    touchesCount: touches.length,
    changedCount: changedTouches.length,
    historyActiveTouches: event?.touchHistory?.numberActiveTouches ?? null,
    pageX: roundCoord(primary?.pageX),
    pageY: roundCoord(primary?.pageY),
    locationX: roundCoord(primary?.locationX),
    locationY: roundCoord(primary?.locationY),
  };
}

/**
 * Native Expo GLView + Three.js gameplay viewport component.
 *
 * Responsibilities:
 * - Mounts a single native GLView surface sized to its container.
 * - Creates and owns one NativeSceneSession per GL context.
 * - Handles layout resize, AppState foreground/background transitions,
 *   external pause state, and GL context loss cleanly.
 * - Guarantees deterministic disposal on unmount or context replacement.
 * - Catches initialization or runtime WebGL errors gracefully without
 *   crashing the surrounding application.
 */
export default function NativeGameplayViewport({
  renderConfig: renderConfigInput = null,
  mazeSceneData: mazeSceneDataInput = null,
  mazeOptions = null,
  isPaused = false,
  isInteractionDisabled = false,
  onReady = null,
  onError = null,
  onExitToMenu = null,
}) {
  const resolvedConfig = useMemo(
    () =>
      resolveRenderConfig(
        renderConfigInput || { qualityPreset: DEFAULT_RENDER_QUALITY_PRESET }
      ),
    [renderConfigInput]
  );

  // If no pre-built maze scene model was injected by GameplayScreen, generate
  // one lazily on mount so re-renders, resizes, settings changes, and GL
  // context recovery never duplicate maze generation.
  const [fallbackMazeSceneData] = useState(() =>
    mazeSceneDataInput ? null : createMazeSceneData(mazeOptions || { level: 1 })
  );
  const activeMazeSceneData = mazeSceneDataInput || fallbackMazeSceneData;

  const [surfaceKey, setSurfaceKey] = useState(0);
  const [viewportError, setViewportError] = useState(null);
  const [isAppActive, setIsAppActive] = useState(
    () => !AppState.currentState || AppState.currentState === 'active'
  );

  const isMountedRef = useRef(true);
  const sessionRef = useRef(null);
  const layoutSizeRef = useRef({ width: 0, height: 0 });
  const configRef = useRef(resolvedConfig);
  const mazeSceneDataRef = useRef(activeMazeSceneData);
  const effectivePausedRef = useRef(Boolean(isPaused || !isAppActive));
  const interactionBlockedRef = useRef(
    Boolean(isPaused || !isAppActive || isInteractionDisabled)
  );
  const autoRecoveryCountRef = useRef(0);
  const initTokenRef = useRef(0);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  const gestureRef = useRef({
    active: false,
    slopExceeded: false,
    slopAnchorDx: 0,
    slopAnchorDy: 0,
    lastDx: 0,
    lastDy: 0,
  });
  const diagOverlayLayoutRef = useRef({ width: 0, height: 0 });
  const diagTouchMoveLastLogMsRef = useRef(0);
  const diagTouchMoveLoggedSinceStartRef = useRef(false);
  const diagMoveShouldLastLogMsRef = useRef(0);
  const diagMoveCaptureLastLogMsRef = useRef(0);
  const diagPanMoveLastLogMsRef = useRef(0);
  const diagPanMoveLoggedAfterSlopRef = useRef(false);

  configRef.current = resolvedConfig;
  mazeSceneDataRef.current = activeMazeSceneData;
  onReadyRef.current = onReady;
  onErrorRef.current = onError;

  const effectivePaused = Boolean(isPaused || !isAppActive);
  const interactionBlocked = Boolean(effectivePaused || isInteractionDisabled);
  effectivePausedRef.current = effectivePaused;
  interactionBlockedRef.current = interactionBlocked;

  const resetCameraGesture = useCallback(() => {
    gestureRef.current.active = false;
    gestureRef.current.slopExceeded = false;
    gestureRef.current.slopAnchorDx = 0;
    gestureRef.current.slopAnchorDy = 0;
    gestureRef.current.lastDx = 0;
    gestureRef.current.lastDy = 0;
  }, []);

  const disposeActiveSession = useCallback(() => {
    initTokenRef.current += 1;
    resetCameraGesture();
    const activeSession = sessionRef.current;
    sessionRef.current = null;
    if (activeSession) {
      activeSession.dispose();
    }
  }, [resetCameraGesture]);

  // Single-finger GTA-style free-look swipe responder. Claims responder on
  // single-touch start so Android's JSResponderHandler calls
  // requestDisallowInterceptTouchEvent(true) immediately on ACTION_DOWN, while
  // enforcing the 4dp drag slop before emitting deltas. Uses refs exclusively
  // so continuous swiping triggers zero React re-renders.
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (event, gestureState) => {
          const session = sessionRef.current;
          const blocked = Boolean(interactionBlockedRef.current);
          const hasSession = Boolean(session);
          const sessionDisposed = Boolean(session?.isDisposed);
          const activeTouches =
            gestureState?.numberActiveTouches ||
            event?.nativeEvent?.touches?.length ||
            0;

          let accepted = false;
          let reason = 'accepted';
          if (blocked) {
            reason = 'interactionBlocked';
          } else if (!hasSession) {
            reason = 'noSession';
          } else if (sessionDisposed) {
            reason = 'sessionDisposed';
          } else if (activeTouches !== 1) {
            reason = `activeTouches=${activeTouches}`;
          } else {
            accepted = true;
          }

          console.log('[ABYSS-TOUCH-DIAG][PanResponder] startShouldSet', {
            accepted,
            reason,
            interactionBlocked: blocked,
            hasSession,
            isSceneInitialized: Boolean(session?.isSceneInitialized),
            sessionDisposed,
            sessionPaused: Boolean(session?.isPaused),
            gestureNumberActiveTouches: gestureState?.numberActiveTouches ?? null,
            activeTouches,
            ...formatDiagTouchSummary(event),
          });

          return accepted;
        },
        onStartShouldSetPanResponderCapture: (event, gestureState) => {
          console.log('[ABYSS-TOUCH-DIAG][PanResponder] startShouldSetCapture', {
            accepted: false,
            gestureNumberActiveTouches: gestureState?.numberActiveTouches ?? null,
            touchesCount: event?.nativeEvent?.touches?.length ?? 0,
          });
          return false;
        },
        onMoveShouldSetPanResponder: (event, gestureState) => {
          const session = sessionRef.current;
          const blocked = Boolean(interactionBlockedRef.current);
          const hasSession = Boolean(session);
          const sessionDisposed = Boolean(session?.isDisposed);
          const activeTouches = gestureState?.numberActiveTouches ?? 0;
          const dx = gestureState?.dx ?? 0;
          const dy = gestureState?.dy ?? 0;
          const dist = Math.hypot(dx, dy);
          const slopDp = CAMERA_RIG_DEFAULTS.touchDragSlopDp;

          let accepted = false;
          let reason = 'accepted';
          if (blocked) {
            reason = 'interactionBlocked';
          } else if (!hasSession) {
            reason = 'noSession';
          } else if (sessionDisposed) {
            reason = 'sessionDisposed';
          } else if (activeTouches !== 1) {
            reason = `activeTouches=${activeTouches}`;
          } else if (dist < slopDp) {
            reason = 'belowSlop';
          } else {
            accepted = true;
          }

          const now = Date.now();
          if (
            accepted ||
            now - diagMoveShouldLastLogMsRef.current >= DIAG_TOUCH_MOVE_THROTTLE_MS
          ) {
            diagMoveShouldLastLogMsRef.current = now;
            console.log('[ABYSS-TOUCH-DIAG][PanResponder] moveShouldSet', {
              accepted,
              reason,
              dx: Math.round(dx * 10) / 10,
              dy: Math.round(dy * 10) / 10,
              hypot: Math.round(dist * 10) / 10,
              slopDp,
              activeTouches,
              touchesCount: event?.nativeEvent?.touches?.length ?? 0,
            });
          }

          return accepted;
        },
        onMoveShouldSetPanResponderCapture: (_event, gestureState) => {
          const now = Date.now();
          if (
            now - diagMoveCaptureLastLogMsRef.current >= DIAG_TOUCH_MOVE_THROTTLE_MS
          ) {
            diagMoveCaptureLastLogMsRef.current = now;
            console.log('[ABYSS-TOUCH-DIAG][PanResponder] moveShouldSetCapture', {
              accepted: false,
              activeTouches: gestureState?.numberActiveTouches ?? 0,
              dx: Math.round((gestureState?.dx ?? 0) * 10) / 10,
              dy: Math.round((gestureState?.dy ?? 0) * 10) / 10,
            });
          }
          return false;
        },
        onPanResponderGrant: (event, gestureState) => {
          gestureRef.current.active = true;
          gestureRef.current.slopExceeded = false;
          gestureRef.current.slopAnchorDx = gestureState.dx;
          gestureRef.current.slopAnchorDy = gestureState.dy;
          gestureRef.current.lastDx = gestureState.dx;
          gestureRef.current.lastDy = gestureState.dy;
          diagPanMoveLastLogMsRef.current = 0;
          diagPanMoveLoggedAfterSlopRef.current = false;

          console.log('[ABYSS-TOUCH-DIAG][PanResponder] grant', {
            x0: Math.round((gestureState?.x0 ?? 0) * 10) / 10,
            y0: Math.round((gestureState?.y0 ?? 0) * 10) / 10,
            dx: gestureState?.dx ?? 0,
            dy: gestureState?.dy ?? 0,
            activeTouches: gestureState?.numberActiveTouches ?? null,
            shouldBlockNative: !interactionBlockedRef.current,
            overlaySize: diagOverlayLayoutRef.current,
            ...formatDiagTouchSummary(event),
          });
        },
        onPanResponderStart: (_event, gestureState) => {
          console.log('[ABYSS-TOUCH-DIAG][PanResponder] responderStart', {
            activeTouches: gestureState?.numberActiveTouches ?? null,
            wasActive: gestureRef.current.active,
          });
          if (gestureState.numberActiveTouches !== 1) {
            gestureRef.current.active = false;
            gestureRef.current.lastDx = gestureState.dx;
            gestureRef.current.lastDy = gestureState.dy;
          }
        },
        onPanResponderMove: (_event, gestureState) => {
          const session = sessionRef.current;
          const now = Date.now();
          if (interactionBlockedRef.current || !session || session.isDisposed) {
            console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.rejected', {
              reason: interactionBlockedRef.current
                ? 'interactionBlocked'
                : !session
                  ? 'noSession'
                  : 'sessionDisposed',
              activeTouches: gestureState?.numberActiveTouches ?? null,
              dx: Math.round((gestureState?.dx ?? 0) * 10) / 10,
              dy: Math.round((gestureState?.dy ?? 0) * 10) / 10,
            });
            resetCameraGesture();
            return;
          }

          // Ignore multi-touch / pinch inputs (zoom is excluded in Prompt 6)
          // and re-anchor cleanly so lifting one finger never jumps the camera.
          if (gestureState.numberActiveTouches !== 1) {
            if (
              now - diagPanMoveLastLogMsRef.current >= DIAG_TOUCH_MOVE_THROTTLE_MS
            ) {
              diagPanMoveLastLogMsRef.current = now;
              console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.rejected', {
                reason: 'multiTouch',
                activeTouches: gestureState?.numberActiveTouches ?? null,
                dx: Math.round((gestureState?.dx ?? 0) * 10) / 10,
                dy: Math.round((gestureState?.dy ?? 0) * 10) / 10,
              });
            }
            gestureRef.current.active = false;
            gestureRef.current.lastDx = gestureState.dx;
            gestureRef.current.lastDy = gestureState.dy;
            return;
          }

          if (!gestureRef.current.active) {
            gestureRef.current.active = true;
            gestureRef.current.lastDx = gestureState.dx;
            gestureRef.current.lastDy = gestureState.dy;
            if (!gestureRef.current.slopExceeded) {
              gestureRef.current.slopAnchorDx = gestureState.dx;
              gestureRef.current.slopAnchorDy = gestureState.dy;
            }
            console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.reanchored', {
              activeTouches: gestureState.numberActiveTouches,
              dx: Math.round(gestureState.dx * 10) / 10,
              dy: Math.round(gestureState.dy * 10) / 10,
              slopExceeded: gestureRef.current.slopExceeded,
            });
            return;
          }

          if (!gestureRef.current.slopExceeded) {
            const movedDistance = Math.hypot(
              gestureState.dx - gestureRef.current.slopAnchorDx,
              gestureState.dy - gestureRef.current.slopAnchorDy
            );
            if (movedDistance < CAMERA_RIG_DEFAULTS.touchDragSlopDp) {
              if (
                now - diagPanMoveLastLogMsRef.current >=
                DIAG_TOUCH_MOVE_THROTTLE_MS
              ) {
                diagPanMoveLastLogMsRef.current = now;
                console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.deadzone', {
                  activeTouches: gestureState.numberActiveTouches,
                  dx: Math.round(gestureState.dx * 10) / 10,
                  dy: Math.round(gestureState.dy * 10) / 10,
                  movedDistance: Math.round(movedDistance * 10) / 10,
                  slopDp: CAMERA_RIG_DEFAULTS.touchDragSlopDp,
                  slopExceeded: false,
                });
              }
              return;
            }
            gestureRef.current.slopExceeded = true;
            console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.slopExceeded', {
              activeTouches: gestureState.numberActiveTouches,
              movedDistance: Math.round(movedDistance * 10) / 10,
              dx: Math.round(gestureState.dx * 10) / 10,
              dy: Math.round(gestureState.dy * 10) / 10,
            });
          }

          const rawDeltaX = gestureState.dx - gestureRef.current.lastDx;
          const rawDeltaY = gestureState.dy - gestureRef.current.lastDy;
          gestureRef.current.lastDx = gestureState.dx;
          gestureRef.current.lastDy = gestureState.dy;

          if (rawDeltaX === 0 && rawDeltaY === 0) {
            if (
              now - diagPanMoveLastLogMsRef.current >= DIAG_TOUCH_MOVE_THROTTLE_MS
            ) {
              diagPanMoveLastLogMsRef.current = now;
              console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.zeroDelta', {
                activeTouches: gestureState.numberActiveTouches,
                dx: Math.round(gestureState.dx * 10) / 10,
                dy: Math.round(gestureState.dy * 10) / 10,
                slopExceeded: true,
              });
            }
            return;
          }

          const maxDelta = CAMERA_RIG_DEFAULTS.maxSingleMoveDeltaDp;
          const deltaX = Math.max(-maxDelta, Math.min(maxDelta, rawDeltaX));
          const deltaY = Math.max(-maxDelta, Math.min(maxDelta, rawDeltaY));

          const acceptedBySession = session.applyCameraLookDelta(deltaX, deltaY);
          if (
            !diagPanMoveLoggedAfterSlopRef.current ||
            now - diagPanMoveLastLogMsRef.current >= DIAG_TOUCH_MOVE_THROTTLE_MS
          ) {
            diagPanMoveLoggedAfterSlopRef.current = true;
            diagPanMoveLastLogMsRef.current = now;
            console.log('[ABYSS-TOUCH-DIAG][PanResponder] move.cameraInput', {
              acceptedBySession,
              activeTouches: gestureState.numberActiveTouches,
              slopExceeded: gestureRef.current.slopExceeded,
              dx: Math.round(gestureState.dx * 10) / 10,
              dy: Math.round(gestureState.dy * 10) / 10,
              rawDeltaX: Math.round(rawDeltaX * 100) / 100,
              rawDeltaY: Math.round(rawDeltaY * 100) / 100,
              deltaX: Math.round(deltaX * 100) / 100,
              deltaY: Math.round(deltaY * 100) / 100,
            });
          }
        },
        onPanResponderEnd: (_event, gestureState) => {
          console.log('[ABYSS-TOUCH-DIAG][PanResponder] responderEnd', {
            activeTouches: gestureState?.numberActiveTouches ?? null,
          });
          if (gestureState.numberActiveTouches !== 1) {
            gestureRef.current.active = false;
          }
        },
        onPanResponderRelease: (_event, gestureState) => {
          console.log('[ABYSS-TOUCH-DIAG][PanResponder] release', {
            activeTouches: gestureState?.numberActiveTouches ?? null,
            dx: Math.round((gestureState?.dx ?? 0) * 10) / 10,
            dy: Math.round((gestureState?.dy ?? 0) * 10) / 10,
            slopExceeded: gestureRef.current.slopExceeded,
          });
          resetCameraGesture();
        },
        onPanResponderTerminate: (_event, gestureState) => {
          console.log('[ABYSS-TOUCH-DIAG][PanResponder] terminate', {
            activeTouches: gestureState?.numberActiveTouches ?? null,
            dx: Math.round((gestureState?.dx ?? 0) * 10) / 10,
            dy: Math.round((gestureState?.dy ?? 0) * 10) / 10,
            slopExceeded: gestureRef.current.slopExceeded,
          });
          resetCameraGesture();
        },
        onPanResponderTerminationRequest: (_event, gestureState) => {
          const allowTermination = Boolean(
            interactionBlockedRef.current ||
              !sessionRef.current ||
              sessionRef.current.isDisposed
          );
          console.log('[ABYSS-TOUCH-DIAG][PanResponder] terminationRequest', {
            allowTermination,
            interactionBlocked: Boolean(interactionBlockedRef.current),
            hasSession: Boolean(sessionRef.current),
            sessionDisposed: Boolean(sessionRef.current?.isDisposed),
            activeTouches: gestureState?.numberActiveTouches ?? null,
          });
          return allowTermination;
        },
        onShouldBlockNativeResponder: () => {
          const blockNative = !interactionBlockedRef.current;
          console.log(
            '[ABYSS-TOUCH-DIAG][PanResponder] shouldBlockNativeResponder',
            { blockNative }
          );
          return blockNative;
        },
      }),
    [resetCameraGesture]
  );

  // Track React mount lifecycle and unconditionally dispose owned GL resources on unmount.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      disposeActiveSession();
    };
  }, [disposeActiveSession]);

  // Pause rendering when Android/iOS moves the app into background/inactive state.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (!isMountedRef.current) return;
      setIsAppActive(nextState === 'active');
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, []);

  // Track viewport & interaction state transitions for runtime touch diagnostics.
  useEffect(() => {
    const session = sessionRef.current;
    console.log('[ABYSS-TOUCH-DIAG][Viewport] state', {
      platform: Platform.OS,
      overlayMounted: !viewportError,
      viewportError: viewportError || null,
      isInteractionDisabled: Boolean(isInteractionDisabled),
      isPaused: Boolean(isPaused),
      isAppActive: Boolean(isAppActive),
      effectivePaused,
      interactionBlocked,
      overlayPointerEvents: interactionBlocked ? 'none' : 'auto',
      overlayLayout: diagOverlayLayoutRef.current,
      hasSession: Boolean(session),
      isSceneInitialized: Boolean(session?.isSceneInitialized),
      sessionDisposed: Boolean(session?.isDisposed),
      sessionPaused: Boolean(session?.isPaused),
    });
  }, [
    viewportError,
    isInteractionDisabled,
    isPaused,
    isAppActive,
    effectivePaused,
    interactionBlocked,
  ]);

  // Reset any in-flight swipe gesture when interaction is disabled (e.g. launch transition).
  useEffect(() => {
    if (interactionBlocked) {
      resetCameraGesture();
    }
  }, [interactionBlocked, resetCameraGesture]);

  // Synchronize pause/resume state with the active session and clear any in-flight gesture.
  useEffect(() => {
    if (effectivePaused) {
      resetCameraGesture();
    }

    const session = sessionRef.current;
    if (!session || session.isDisposed) return;

    if (effectivePaused) {
      session.pause();
    } else {
      session.resume();
    }
  }, [effectivePaused, resetCameraGesture]);

  // Apply live render and camera configuration updates without rebuilding scene geometry.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || session.isDisposed) return;

    session.updateConfig({
      qualityPreset: resolvedConfig.presetId,
      antialias: resolvedConfig.renderer.antialias,
      fieldOfView: resolvedConfig.camera.fov,
      reducedMotion: resolvedConfig.reducedMotion,
      highContrast: resolvedConfig.highContrast,
      fogEnabled: resolvedConfig.environment.fogEnabled,
      particlesEnabled: resolvedConfig.environment.particlesEnabled,
      invertY: resolvedConfig.cameraRig.invertY,
      touchLookSensitivityRad: resolvedConfig.cameraRig.touchLookSensitivity,
      cameraDistancePreset: resolvedConfig.cameraRig.distancePreset,
    });
  }, [resolvedConfig]);

  const reportViewportFailure = useCallback((error, fallbackMessage) => {
    if (!isMountedRef.current) return;
    const message =
      (error && typeof error.message === 'string' && error.message.trim()) ||
      fallbackMessage ||
      'Unable to initialize the 3D graphics viewport on this device.';

    setViewportError(message);

    if (typeof onErrorRef.current === 'function') {
      onErrorRef.current(error instanceof Error ? error : new Error(message));
    }
  }, []);

  const handleContextLost = useCallback(() => {
    disposeActiveSession();
    if (!isMountedRef.current) return;

    // Attempt a single automatic surface rebuild if the OS reclaimed the GL surface.
    if (autoRecoveryCountRef.current < MAX_AUTO_CONTEXT_RECOVERIES) {
      autoRecoveryCountRef.current += 1;
      setViewportError(null);
      setSurfaceKey((prev) => prev + 1);
      return;
    }

    reportViewportFailure(
      new Error('The 3D graphics context was lost.'),
      'The 3D graphics context was interrupted. You can retry the viewport or return to the main menu.'
    );
  }, [disposeActiveSession, reportViewportFailure]);

  const handleContextCreate = useCallback(
    (gl) => {
      if (!isMountedRef.current) {
        return;
      }

      // Prevent duplicate renderers or render loops if Expo supplies a new GL context.
      disposeActiveSession();
      const activeInitToken = initTokenRef.current;
      setViewportError(null);

      try {
        const { width, height } = layoutSizeRef.current;
        const currentConfig = configRef.current;

        const session = new NativeSceneSession({
          gl,
          mazeSceneData: mazeSceneDataRef.current,
          deferSceneBuild: true,
          renderConfig: {
            qualityPreset: currentConfig.presetId,
            antialias: currentConfig.renderer.antialias,
            fieldOfView: currentConfig.camera.fov,
            reducedMotion: currentConfig.reducedMotion,
            highContrast: currentConfig.highContrast,
            fogEnabled: currentConfig.environment.fogEnabled,
            particlesEnabled: currentConfig.environment.particlesEnabled,
            invertY: currentConfig.cameraRig.invertY,
            touchLookSensitivityRad: currentConfig.cameraRig.touchLookSensitivity,
            cameraDistancePreset: currentConfig.cameraRig.distancePreset,
          },
          layoutWidth: width,
          layoutHeight: height,
          onFirstFrame: () => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            console.log('[ABYSS-TOUCH-DIAG][Viewport] onFirstFrame', {
              interactionBlocked: Boolean(interactionBlockedRef.current),
              effectivePaused: Boolean(effectivePausedRef.current),
              overlayLayout: diagOverlayLayoutRef.current,
            });
            autoRecoveryCountRef.current = 0;
            if (typeof onReadyRef.current === 'function') {
              onReadyRef.current();
            }
          },
          onContextLost: handleContextLost,
          onError: (runtimeError) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            disposeActiveSession();
            reportViewportFailure(
              runtimeError,
              'A rendering error interrupted the 3D viewport.'
            );
          },
        });

        if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
          session.dispose();
          return;
        }

        sessionRef.current = session;
        console.log('[ABYSS-TOUCH-DIAG][Viewport] sessionCreated', {
          layoutWidth: width,
          layoutHeight: height,
          interactionBlocked: Boolean(interactionBlockedRef.current),
          effectivePaused: Boolean(effectivePausedRef.current),
        });

        const isCancelled = () =>
          !isMountedRef.current ||
          initTokenRef.current !== activeInitToken ||
          sessionRef.current !== session ||
          session.isDisposed;

        session
          .initializeAsync({ isCancelled })
          .then((initialized) => {
            console.log('[ABYSS-TOUCH-DIAG][Viewport] initializeAsync.done', {
              initialized: Boolean(initialized),
              cancelled: isCancelled(),
              effectivePaused: Boolean(effectivePausedRef.current),
              interactionBlocked: Boolean(interactionBlockedRef.current),
              isSceneInitialized: Boolean(session.isSceneInitialized),
              sessionDisposed: Boolean(session.isDisposed),
            });
            if (!initialized || isCancelled()) {
              return;
            }
            if (!effectivePausedRef.current) {
              session.start();
            }
          })
          .catch((asyncInitError) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            disposeActiveSession();
            reportViewportFailure(
              asyncInitError,
              'Unable to initialize the 3D scene on this device.'
            );
          });
      } catch (initError) {
        disposeActiveSession();
        reportViewportFailure(
          initError,
          'Unable to start the 3D renderer on this device.'
        );
      }
    },
    [disposeActiveSession, handleContextLost, reportViewportFailure]
  );

  const handleLayout = useCallback((event) => {
    const { width, height } = event?.nativeEvent?.layout || {};
    console.log('[ABYSS-TOUCH-DIAG][Viewport] container.onLayout', {
      width: Number.isFinite(width) ? Math.round(width) : width,
      height: Number.isFinite(height) ? Math.round(height) : height,
    });
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    if (width <= 0 || height <= 0) return;

    layoutSizeRef.current = { width, height };
    if (sessionRef.current && !sessionRef.current.isDisposed) {
      sessionRef.current.resize(width, height);
    }
  }, []);

  const handleGestureOverlayLayout = useCallback((event) => {
    const layout = event?.nativeEvent?.layout || {};
    const width = Math.round(layout.width ?? 0);
    const height = Math.round(layout.height ?? 0);
    diagOverlayLayoutRef.current = { width, height };
    console.log('[ABYSS-TOUCH-DIAG][Viewport] gestureOverlay.onLayout', {
      x: Math.round(layout.x ?? 0),
      y: Math.round(layout.y ?? 0),
      width,
      height,
      interactionBlocked: Boolean(interactionBlockedRef.current),
      pointerEvents: interactionBlockedRef.current ? 'none' : 'auto',
    });
  }, []);

  const handleOverlayTouchStart = useCallback((event) => {
    diagTouchMoveLoggedSinceStartRef.current = false;
    diagTouchMoveLastLogMsRef.current = 0;
    console.log('[ABYSS-TOUCH-DIAG][TouchDispatch] onTouchStart', {
      interactionBlocked: Boolean(interactionBlockedRef.current),
      overlayLayout: diagOverlayLayoutRef.current,
      ...formatDiagTouchSummary(event),
    });
  }, []);

  const handleOverlayTouchMove = useCallback((event) => {
    const now = Date.now();
    if (
      !diagTouchMoveLoggedSinceStartRef.current ||
      now - diagTouchMoveLastLogMsRef.current >= DIAG_TOUCH_MOVE_THROTTLE_MS
    ) {
      diagTouchMoveLoggedSinceStartRef.current = true;
      diagTouchMoveLastLogMsRef.current = now;
      console.log('[ABYSS-TOUCH-DIAG][TouchDispatch] onTouchMove', {
        ...formatDiagTouchSummary(event),
      });
    }
  }, []);

  const handleOverlayTouchEnd = useCallback((event) => {
    console.log('[ABYSS-TOUCH-DIAG][TouchDispatch] onTouchEnd', {
      ...formatDiagTouchSummary(event),
    });
  }, []);

  const handleOverlayTouchCancel = useCallback((event) => {
    console.log('[ABYSS-TOUCH-DIAG][TouchDispatch] onTouchCancel', {
      ...formatDiagTouchSummary(event),
    });
  }, []);

  const handleRetryViewport = useCallback(() => {
    disposeActiveSession();
    autoRecoveryCountRef.current = 0;
    setViewportError(null);
    setSurfaceKey((prev) => prev + 1);
  }, [disposeActiveSession]);

  // Keep webglContextAttributes referentially stable for the lifetime of each
  // mounted GLView surface so live settings updates (FOV, fog, contrast,
  // motion, quality) do not trigger GLView.web.js's context-loss reset path.
  const webContextAttributes = useMemo(() => {
    const rendererConfig = configRef.current.renderer;
    return {
      alpha: rendererConfig.alpha,
      antialias: rendererConfig.antialias,
      depth: rendererConfig.depth,
      stencil: rendererConfig.stencil,
      preserveDrawingBuffer: rendererConfig.preserveDrawingBuffer,
      powerPreference: rendererConfig.powerPreference,
    };
  }, [surfaceKey]);

  return (
    <View
      style={styles.container}
      onLayout={handleLayout}
      collapsable={false}
      testID="native-gameplay-viewport"
    >
      {!viewportError ? (
        <>
          <GLView
            key={surfaceKey}
            style={styles.glSurface}
            pointerEvents="none"
            msaaSamples={Platform.OS === 'ios' ? resolvedConfig.msaaSamples : undefined}
            webglContextAttributes={
              Platform.OS === 'web' ? webContextAttributes : undefined
            }
            onContextCreate={handleContextCreate}
            onContextLost={Platform.OS === 'web' ? handleContextLost : undefined}
          />
          <View
            style={styles.gestureOverlay}
            pointerEvents={interactionBlocked ? 'none' : 'auto'}
            collapsable={false}
            onLayout={handleGestureOverlayLayout}
            testID="gameplay-camera-gesture-layer"
            {...panResponder.panHandlers}
            onTouchStart={handleOverlayTouchStart}
            onTouchMove={handleOverlayTouchMove}
            onTouchEnd={handleOverlayTouchEnd}
            onTouchCancel={handleOverlayTouchCancel}
          />
        </>
      ) : (
        <View style={styles.errorOverlay} testID="viewport-error-fallback">
          <View style={styles.errorCard}>
            <Text style={styles.errorHeading}>3D VIEWPORT UNAVAILABLE</Text>
            <Text style={styles.errorBody}>{viewportError}</Text>
            <View style={styles.errorActions}>
              <Button
                variant="primary"
                size="md"
                onPress={handleRetryViewport}
                testID="viewport-retry-btn"
              >
                Retry Viewport
              </Button>
              {typeof onExitToMenu === 'function' ? (
                <Button
                  variant="secondary"
                  size="md"
                  onPress={onExitToMenu}
                  testID="viewport-exit-menu-btn"
                >
                  Return to Menu
                </Button>
              ) : null}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
    overflow: 'hidden',
  },
  glSurface: {
    flex: 1,
    width: '100%',
    height: '100%',
    zIndex: 0,
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
  },
  gestureOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
    backgroundColor: 'transparent',
  },
  errorOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[6],
    backgroundColor: COLORS.bgDeep,
  },
  errorCard: {
    width: '100%',
    maxWidth: 440,
    padding: SPACING[5],
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: SPACING[3],
  },
  errorHeading: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.base,
    letterSpacing: 1.4,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  errorBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: 20,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[3],
    marginTop: SPACING[1],
  },
});
