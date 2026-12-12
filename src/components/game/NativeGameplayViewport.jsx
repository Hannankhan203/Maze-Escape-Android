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
    lastDx: 0,
    lastDy: 0,
  });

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

  // Single-finger GTA-style free-look swipe responder. Uses refs exclusively so
  // continuous swiping triggers zero React re-renders.
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_event, gestureState) => {
          if (interactionBlockedRef.current) return false;
          if (!sessionRef.current || sessionRef.current.isDisposed) return false;
          if (gestureState.numberActiveTouches !== 1) return false;
          return (
            Math.hypot(gestureState.dx, gestureState.dy) >=
            CAMERA_RIG_DEFAULTS.touchDragSlopDp
          );
        },
        onMoveShouldSetPanResponderCapture: () => false,
        onPanResponderGrant: (_event, gestureState) => {
          gestureRef.current.active = true;
          gestureRef.current.lastDx = gestureState.dx;
          gestureRef.current.lastDy = gestureState.dy;
        },
        onPanResponderMove: (_event, gestureState) => {
          const session = sessionRef.current;
          if (interactionBlockedRef.current || !session || session.isDisposed) {
            resetCameraGesture();
            return;
          }

          // Ignore multi-touch / pinch inputs (zoom is excluded in Prompt 6)
          // and re-anchor cleanly so lifting one finger never jumps the camera.
          if (gestureState.numberActiveTouches !== 1) {
            gestureRef.current.active = false;
            gestureRef.current.lastDx = gestureState.dx;
            gestureRef.current.lastDy = gestureState.dy;
            return;
          }

          if (!gestureRef.current.active) {
            gestureRef.current.active = true;
            gestureRef.current.lastDx = gestureState.dx;
            gestureRef.current.lastDy = gestureState.dy;
            return;
          }

          const rawDeltaX = gestureState.dx - gestureRef.current.lastDx;
          const rawDeltaY = gestureState.dy - gestureRef.current.lastDy;
          gestureRef.current.lastDx = gestureState.dx;
          gestureRef.current.lastDy = gestureState.dy;

          if (rawDeltaX === 0 && rawDeltaY === 0) return;

          const maxDelta = CAMERA_RIG_DEFAULTS.maxSingleMoveDeltaDp;
          const deltaX = Math.max(-maxDelta, Math.min(maxDelta, rawDeltaX));
          const deltaY = Math.max(-maxDelta, Math.min(maxDelta, rawDeltaY));

          session.applyCameraLookDelta(deltaX, deltaY);
        },
        onPanResponderRelease: () => {
          resetCameraGesture();
        },
        onPanResponderTerminate: () => {
          resetCameraGesture();
        },
        onPanResponderTerminationRequest: () => true,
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

        const isCancelled = () =>
          !isMountedRef.current ||
          initTokenRef.current !== activeInitToken ||
          sessionRef.current !== session ||
          session.isDisposed;

        session
          .initializeAsync({ isCancelled })
          .then((initialized) => {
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
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    if (width <= 0 || height <= 0) return;

    layoutSizeRef.current = { width, height };
    if (sessionRef.current && !sessionRef.current.isDisposed) {
      sessionRef.current.resize(width, height);
    }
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
            testID="gameplay-camera-gesture-layer"
            {...panResponder.panHandlers}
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
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
    overflow: 'hidden',
  },
  glSurface: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
  },
  gestureOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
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
