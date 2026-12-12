import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NativeGameplayViewport from '../components/game/NativeGameplayViewport';
import PauseMenu from '../components/game/PauseMenu';
import StaminaIndicator from '../components/game/StaminaIndicator';
import VirtualJoystick from '../components/game/VirtualJoystick';
import {
  combineMovementInput,
  createTouchControlRouter,
  DEFAULT_JOYSTICK_BASE_SIZE,
  DEFAULT_JOYSTICK_DEADZONE,
  DEFAULT_JOYSTICK_MAX_RADIUS,
  DEFAULT_JOYSTICK_THUMB_SIZE,
  NEUTRAL_MOVEMENT_INPUT,
  resolveTouchControlsEnabled,
  RIGHT_LOOK_REGION_LEFT_RATIO,
} from '../components/game/touchControlUtils';
import { useSettingsOptional } from '../context/SettingsContext';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDERER_DEFAULTS,
  resolveRenderConfig,
} from '../game/three/renderConfig';
import { buildStaminaHudSnapshot } from '../game/three/staminaHudUtils';
import { createMazeSceneData } from '../game/world/mazeSceneModel';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';

const SPRINT_BUTTON_SIZE = 58;
const SPRINT_HIT_PADDING = 8;
const JOYSTICK_HIT_PADDING = 14;

/**
 * Full-screen landscape gameplay viewport host for THE ABYSS Android.
 *
 * Hosts the native 3D viewport, bottom-left VirtualJoystick, bottom-right
 * dedicated Sprint hold control, isolated right-side camera-look surface via
 * a unified identifier-tracked multi-touch router (including sprint-to-look
 * handoff), and Pause/Settings/Save/Auth overlays.
 */
export default function GameplayScreen({
  reducedMotion = false,
  isTransitioning = false,
  isExternalOverlayOpen = false,
  initialLevel = 1,
  initialSeed = undefined,
  initialBaseSeed = undefined,
  mazeSceneData: externalMazeSceneData = null,
  onViewportReady = null,
  onViewportError = null,
  onExitToMenu = null,
  onOpenSettings = null,
  onOpenSaveLoad = null,
  onOpenAuthModal = null,
}) {
  const insets = useSafeAreaInsets();
  const settingsContext = useSettingsOptional();

  const [isPauseMenuOpen, setIsPauseMenuOpen] = useState(false);
  const [isSprintPressed, setIsSprintPressed] = useState(false);
  const [staminaHud, setStaminaHud] = useState(() => buildStaminaHudSnapshot());
  const [isAppActive, setIsAppActive] = useState(
    () => !AppState.currentState || AppState.currentState === 'active'
  );

  // Lazily generate the initial Level 1 (13x13) maze once per mounted gameplay
  // launch so re-renders, viewport resizes, settings changes, and GL context
  // recovery reuse the exact same maze data while a fresh launch creates a new maze.
  const [launchMazeSceneData] = useState(() =>
    externalMazeSceneData
      ? null
      : createMazeSceneData({
          level: initialLevel,
          ...(initialSeed !== undefined ? { seed: initialSeed } : {}),
          ...(initialBaseSeed !== undefined ? { baseSeed: initialBaseSeed } : {}),
        })
  );
  const activeMazeSceneData = externalMazeSceneData || launchMazeSceneData;

  const renderConfig = useMemo(() => {
    const graphics = settingsContext?.graphics;
    const gameplay = settingsContext?.gameplay;
    const controls = settingsContext?.controls;

    return resolveRenderConfig({
      qualityPreset: graphics?.qualityPreset ?? DEFAULT_RENDER_QUALITY_PRESET,
      antialias: graphics?.antialias,
      fogEnabled: graphics?.volumetricFog,
      particlesEnabled: graphics?.particlesEnabled,
      highContrast: graphics?.highContrast,
      fieldOfView: gameplay?.fieldOfView,
      reducedMotion: Boolean(reducedMotion || gameplay?.reducedMotion),
      mouseSensitivity: controls?.mouseSensitivity,
      touchLookSensitivity: controls?.touchLookSensitivity,
      invertY: controls?.invertY,
      thirdPersonCameraMode: gameplay?.thirdPersonCameraMode,
    });
  }, [
    reducedMotion,
    settingsContext?.graphics?.qualityPreset,
    settingsContext?.graphics?.antialias,
    settingsContext?.graphics?.volumetricFog,
    settingsContext?.graphics?.particlesEnabled,
    settingsContext?.graphics?.highContrast,
    settingsContext?.gameplay?.fieldOfView,
    settingsContext?.gameplay?.reducedMotion,
    settingsContext?.gameplay?.thirdPersonCameraMode,
    settingsContext?.controls?.mouseSensitivity,
    settingsContext?.controls?.touchLookSensitivity,
    settingsContext?.controls?.invertY,
  ]);

  const showTouchControls = useMemo(
    () =>
      resolveTouchControlsEnabled(settingsContext?.controls?.touchControls, {
        platformOS: Platform.OS,
      }),
    [settingsContext?.controls?.touchControls]
  );

  const viewportBridgeRef = useRef(null);
  const joystickRef = useRef(null);
  const coordinatorRef = useRef(null);
  const coordinatorWindowOriginRef = useRef({ x: 0, y: 0 });
  const coordinatorSizeRef = useRef({ width: 0, height: 0 });
  const joystickLayoutRef = useRef(null);
  const sprintLayoutRef = useRef(null);

  const movementInputRef = useRef({ ...NEUTRAL_MOVEMENT_INPUT });
  const joystickVectorRef = useRef({ forward: 0, strafe: 0 });
  const sprintHeldRef = useRef(false);

  const syncCombinedMovementInput = useCallback(() => {
    const combined = combineMovementInput(
      joystickVectorRef.current,
      sprintHeldRef.current
    );

    if (movementInputRef.current && typeof movementInputRef.current === 'object') {
      movementInputRef.current.forward = combined.forward;
      movementInputRef.current.strafe = combined.strafe;
      movementInputRef.current.sprint = combined.sprint;
    }

    viewportBridgeRef.current?.setMovementInput?.(combined);
  }, []);

  const handleJoystickChange = useCallback(
    (nextVector) => {
      joystickVectorRef.current = {
        forward: nextVector?.forward ?? 0,
        strafe: nextVector?.strafe ?? 0,
      };
      syncCombinedMovementInput();
    },
    [syncCombinedMovementInput]
  );

  const setSprintHeld = useCallback(
    (held) => {
      const nextHeld = Boolean(held);
      if (sprintHeldRef.current !== nextHeld) {
        sprintHeldRef.current = nextHeld;
        setIsSprintPressed(nextHeld);
      }
      syncCombinedMovementInput();
    },
    [syncCombinedMovementInput]
  );

  const resetAllControlInputs = useCallback(() => {
    joystickVectorRef.current = { forward: 0, strafe: 0 };
    if (sprintHeldRef.current) {
      sprintHeldRef.current = false;
      setIsSprintPressed(false);
    }

    if (movementInputRef.current && typeof movementInputRef.current === 'object') {
      movementInputRef.current.forward = 0;
      movementInputRef.current.strafe = 0;
      movementInputRef.current.sprint = false;
    }

    joystickRef.current?.reset?.();
    viewportBridgeRef.current?.resetMovementInput?.();
    viewportBridgeRef.current?.resetCameraGesture?.();
  }, []);

  const touchRouter = useMemo(
    () =>
      createTouchControlRouter({
        onJoystickStart: (point) => {
          joystickRef.current?.handleTouchStartPoint?.(point);
        },
        onJoystickMove: (point) => {
          joystickRef.current?.handleTouchMovePoint?.(point);
        },
        onJoystickReset: () => {
          joystickVectorRef.current = { forward: 0, strafe: 0 };
          joystickRef.current?.reset?.();
          syncCombinedMovementInput();
        },
        onSprintStart: () => {
          setSprintHeld(true);
        },
        onSprintReset: () => {
          setSprintHeld(false);
        },
        onLookStart: (point) => {
          viewportBridgeRef.current?.beginLookTouch?.(
            point.identifier,
            point.x,
            point.y
          );
        },
        onLookMove: (point) => {
          viewportBridgeRef.current?.moveLookTouch?.(
            point.identifier,
            point.x,
            point.y
          );
        },
        onLookReset: () => {
          viewportBridgeRef.current?.resetCameraGesture?.();
        },
      }),
    [setSprintHeld, syncCombinedMovementInput]
  );

  const updateControlBoundsInRouter = useCallback(() => {
    const jLayout = joystickLayoutRef.current;
    const sLayout = sprintLayoutRef.current;

    if (jLayout && jLayout.width > 0 && jLayout.height > 0) {
      const centerX = jLayout.x + jLayout.width / 2;
      const centerY = jLayout.y + jLayout.height / 2;
      const hitRadius =
        Math.max(jLayout.width, jLayout.height) / 2 + JOYSTICK_HIT_PADDING;

      joystickRef.current?.setCenterCoordinates?.(centerX, centerY);
      touchRouter.setBounds({
        joystick: {
          x: jLayout.x,
          y: jLayout.y,
          width: jLayout.width,
          height: jLayout.height,
          centerX,
          centerY,
          hitRadius,
        },
      });
    } else {
      touchRouter.setBounds({ joystick: null });
    }

    if (sLayout && sLayout.width > 0 && sLayout.height > 0) {
      touchRouter.setBounds({
        sprint: {
          x: sLayout.x,
          y: sLayout.y,
          width: sLayout.width,
          height: sLayout.height,
          padding: SPRINT_HIT_PADDING,
          handoffPadding: SPRINT_HIT_PADDING,
        },
      });
    } else {
      touchRouter.setBounds({ sprint: null });
    }
  }, [touchRouter]);

  const handleCoordinatorLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (layout && layout.width > 0 && layout.height > 0) {
        coordinatorSizeRef.current = {
          width: layout.width,
          height: layout.height,
        };
        touchRouter.setBounds({
          look: {
            x: layout.width * RIGHT_LOOK_REGION_LEFT_RATIO,
            y: 0,
            width: layout.width * (1 - RIGHT_LOOK_REGION_LEFT_RATIO),
            height: layout.height,
          },
        });
      }

      if (
        coordinatorRef.current &&
        typeof coordinatorRef.current.measureInWindow === 'function'
      ) {
        coordinatorRef.current.measureInWindow((wx, wy) => {
          if (Number.isFinite(wx) && Number.isFinite(wy)) {
            coordinatorWindowOriginRef.current = { x: wx, y: wy };
          }
        });
      }
    },
    [touchRouter]
  );

  const handleLookRegionLayout = useCallback(
    (bounds) => {
      if (bounds && bounds.width > 0 && bounds.height > 0) {
        touchRouter.setBounds({ look: bounds });
      }
    },
    [touchRouter]
  );

  const handleJoystickLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (!layout) return;
      joystickLayoutRef.current = {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height,
      };
      updateControlBoundsInRouter();
    },
    [updateControlBoundsInRouter]
  );

  const handleSprintLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (!layout) return;
      sprintLayoutRef.current = {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height,
      };
      updateControlBoundsInRouter();
    },
    [updateControlBoundsInRouter]
  );

  const getPointerOriginOffset = useCallback(() => {
    const origin = coordinatorWindowOriginRef.current;
    if (origin && (origin.x !== 0 || origin.y !== 0)) {
      return origin;
    }
    return null;
  }, []);

  const handleCoordinatorTouchStart = useCallback(
    (event) => {
      touchRouter.handleTouchesStart(
        event?.nativeEvent?.changedTouches,
        getPointerOriginOffset()
      );
    },
    [getPointerOriginOffset, touchRouter]
  );

  const handleCoordinatorTouchMove = useCallback(
    (event) => {
      touchRouter.handleTouchesMove(
        event?.nativeEvent?.changedTouches,
        event?.nativeEvent?.touches,
        getPointerOriginOffset()
      );
    },
    [getPointerOriginOffset, touchRouter]
  );

  const handleCoordinatorTouchEnd = useCallback(
    (event) => {
      touchRouter.handleTouchesEnd(
        event?.nativeEvent?.changedTouches,
        event?.nativeEvent?.touches
      );
    },
    [touchRouter]
  );

  const handleCoordinatorTouchCancel = useCallback(
    (event) => {
      touchRouter.handleTouchesCancel(
        event?.nativeEvent?.changedTouches,
        event?.nativeEvent?.touches
      );
    },
    [touchRouter]
  );

  // Desktop Web mouse drag fallback so browser previews can look/drag cleanly
  // without interfering with native multi-touch on Android/iOS.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return undefined;
    }

    const handleWindowMouseMove = (domEvent) => {
      if ((domEvent.buttons & 1) !== 1) return;
      touchRouter.handleTouchesMove(
        [
          {
            identifier: '__mouse__',
            pageX: domEvent.pageX,
            pageY: domEvent.pageY,
          },
        ],
        null,
        coordinatorWindowOriginRef.current
      );
    };

    const handleWindowMouseUp = (domEvent) => {
      touchRouter.handleTouchesEnd(
        [
          {
            identifier: '__mouse__',
            pageX: domEvent.pageX,
            pageY: domEvent.pageY,
          },
        ],
        null
      );
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [touchRouter]);

  const handleWebMouseDown = useCallback(
    (event) => {
      if (Platform.OS !== 'web') return;
      const nativeEvent = event?.nativeEvent;
      if (!nativeEvent || nativeEvent.button !== 0) return;
      touchRouter.handleTouchesStart(
        [
          {
            identifier: '__mouse__',
            pageX: nativeEvent.pageX,
            pageY: nativeEvent.pageY,
          },
        ],
        coordinatorWindowOriginRef.current
      );
    },
    [touchRouter]
  );

  const handleOpenPause = useCallback(() => {
    if (isTransitioning) return;
    touchRouter.resetAll();
    resetAllControlInputs();
    setIsPauseMenuOpen(true);
  }, [isTransitioning, resetAllControlInputs, touchRouter]);

  const handleResume = useCallback(() => {
    setIsPauseMenuOpen(false);
  }, []);

  const handleExitToMenu = useCallback(() => {
    touchRouter.resetAll();
    resetAllControlInputs();
    setIsPauseMenuOpen(false);
    if (typeof onExitToMenu === 'function') {
      onExitToMenu();
    }
  }, [onExitToMenu, resetAllControlInputs, touchRouter]);

  const handleStaminaChange = useCallback((nextStaminaSnapshot) => {
    if (!nextStaminaSnapshot || typeof nextStaminaSnapshot !== 'object') {
      return;
    }
    setStaminaHud(nextStaminaSnapshot);
  }, []);

  const handleViewportContextLost = useCallback(() => {
    touchRouter.resetAll();
    resetAllControlInputs();
    setStaminaHud(buildStaminaHudSnapshot());
  }, [resetAllControlInputs, touchRouter]);

  const handleViewportError = useCallback(
    (error) => {
      touchRouter.resetAll();
      resetAllControlInputs();
      setStaminaHud(buildStaminaHudSnapshot());
      if (typeof onViewportError === 'function') {
        onViewportError(error);
      }
    },
    [onViewportError, resetAllControlInputs, touchRouter]
  );

  // Intercept Android hardware back button to toggle the pause overlay cleanly.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isTransitioning || isExternalOverlayOpen) {
        return false;
      }
      setIsPauseMenuOpen((prev) => !prev);
      return true;
    });

    return () => subscription.remove();
  }, [isTransitioning, isExternalOverlayOpen]);

  // Clear active touch gestures when the app moves out of active foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const nextActive = nextState === 'active';
      setIsAppActive(nextActive);
      if (!nextActive) {
        touchRouter.resetAll();
        resetAllControlInputs();
      }
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [resetAllControlInputs, touchRouter]);

  const isViewportPaused = Boolean(
    !isTransitioning && (isPauseMenuOpen || isExternalOverlayOpen)
  );
  const controlsBlocked = Boolean(
    isViewportPaused || isTransitioning || isExternalOverlayOpen || !isAppActive
  );
  const isTouchHudVisible = Boolean(
    showTouchControls &&
      !isTransitioning &&
      !isPauseMenuOpen &&
      !isExternalOverlayOpen
  );

  useEffect(() => {
    touchRouter.setConfig({
      enabled: !controlsBlocked,
      touchMovementEnabled: showTouchControls,
    });

    if (controlsBlocked) {
      resetAllControlInputs();
    } else if (!showTouchControls) {
      joystickLayoutRef.current = null;
      sprintLayoutRef.current = null;
      touchRouter.setBounds({ joystick: null, sprint: null });
      joystickVectorRef.current = { forward: 0, strafe: 0 };
      if (sprintHeldRef.current) {
        sprintHeldRef.current = false;
        setIsSprintPressed(false);
      }
      if (movementInputRef.current && typeof movementInputRef.current === 'object') {
        movementInputRef.current.forward = 0;
        movementInputRef.current.strafe = 0;
        movementInputRef.current.sprint = false;
      }
      viewportBridgeRef.current?.resetMovementInput?.();
    }
  }, [controlsBlocked, resetAllControlInputs, showTouchControls, touchRouter]);

  useEffect(
    () => () => {
      touchRouter.resetAll();
      resetAllControlInputs();
    },
    [resetAllControlInputs, touchRouter]
  );

  const isStaminaHudVisible = Boolean(
    !isTransitioning &&
      !isPauseMenuOpen &&
      !isExternalOverlayOpen &&
      isAppActive
  );

  useEffect(() => {
    if (isTransitioning) {
      setStaminaHud(buildStaminaHudSnapshot());
    }
  }, [isTransitioning]);

  const topInset = Math.max(insets.top, SPACING[3]);
  const bottomInset = Math.max(insets.bottom, SPACING[4]);
  const leftInset = Math.max(insets.left, SPACING[5]);
  const rightInset = Math.max(insets.right, SPACING[5]);

  return (
    <View
      style={styles.root}
      collapsable={false}
      testID="gameplay-screen"
    >
      <View
        ref={coordinatorRef}
        style={styles.touchCoordinator}
        collapsable={false}
        onLayout={handleCoordinatorLayout}
        onTouchStart={controlsBlocked ? undefined : handleCoordinatorTouchStart}
        onTouchMove={controlsBlocked ? undefined : handleCoordinatorTouchMove}
        onTouchEnd={controlsBlocked ? undefined : handleCoordinatorTouchEnd}
        onTouchCancel={
          controlsBlocked ? undefined : handleCoordinatorTouchCancel
        }
        onMouseDown={
          Platform.OS === 'web' && !controlsBlocked
            ? handleWebMouseDown
            : undefined
        }
        testID="gameplay-touch-coordinator"
      >
        <NativeGameplayViewport
          ref={viewportBridgeRef}
          movementInputRef={movementInputRef}
          renderConfig={renderConfig}
          mazeSceneData={activeMazeSceneData}
          isPaused={isViewportPaused}
          isInteractionDisabled={isTransitioning}
          externalTouchCoordinator
          onLookRegionLayout={handleLookRegionLayout}
          onStaminaChange={handleStaminaChange}
          onReady={onViewportReady}
          onContextLost={handleViewportContextLost}
          onError={handleViewportError}
          onExitToMenu={handleExitToMenu}
        />

        {isTouchHudVisible ? (
          <>
            <View
              pointerEvents="box-none"
              collapsable={false}
              onLayout={handleJoystickLayout}
              style={[
                styles.bottomLeftJoystick,
                {
                  bottom: bottomInset,
                  left: leftInset,
                },
              ]}
              testID="gameplay-touch-controls"
            >
              <VirtualJoystick
                ref={joystickRef}
                disabled={controlsBlocked}
                deadzone={DEFAULT_JOYSTICK_DEADZONE}
                size={DEFAULT_JOYSTICK_BASE_SIZE}
                thumbSize={DEFAULT_JOYSTICK_THUMB_SIZE}
                maxRadius={DEFAULT_JOYSTICK_MAX_RADIUS}
                externalTouchManaged
                onChange={handleJoystickChange}
              />
            </View>

            <View
              pointerEvents="box-none"
              collapsable={false}
              onLayout={handleSprintLayout}
              style={[
                styles.bottomRightSprint,
                {
                  bottom: bottomInset + 12,
                  right: rightInset,
                },
              ]}
              testID="gameplay-sprint-control"
            >
              <View
                accessible
                accessibilityRole="button"
                accessibilityLabel="Sprint"
                accessibilityHint="Press and hold while moving to sprint, or drag outward to look while sprinting."
                accessibilityState={{
                  disabled: controlsBlocked,
                  selected: isSprintPressed,
                }}
                testID="gameplay-sprint-btn"
                style={[
                  styles.sprintButton,
                  isSprintPressed ? styles.sprintButtonActive : null,
                ]}
              >
                <View style={styles.sprintChevrons} accessible={false}>
                  <View
                    style={[
                      styles.sprintChevronBar,
                      isSprintPressed ? styles.sprintChevronBarActive : null,
                    ]}
                  />
                  <View
                    style={[
                      styles.sprintChevronBar,
                      isSprintPressed ? styles.sprintChevronBarActive : null,
                    ]}
                  />
                </View>
                <Text
                  style={[
                    styles.sprintLabel,
                    isSprintPressed ? styles.sprintLabelActive : null,
                  ]}
                >
                  RUN
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </View>

      {!isTransitioning ? (
        <View
          pointerEvents="box-none"
          style={[styles.hudOverlay, { top: topInset, left: leftInset }]}
        >
          <Pressable
            onPress={handleOpenPause}
            accessibilityRole="button"
            accessibilityLabel="Open Pause Menu"
            testID="gameplay-pause-btn"
            style={({ pressed }) => [
              styles.pauseButton,
              pressed ? styles.pauseButtonPressed : null,
            ]}
          >
            <View
              style={styles.pauseBars}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
            >
              <View style={styles.pauseBar} />
              <View style={styles.pauseBar} />
            </View>
            <Text style={styles.pauseLabel}>PAUSE</Text>
          </Pressable>
        </View>
      ) : null}

      {isStaminaHudVisible ? (
        <View
          pointerEvents="none"
          style={[styles.staminaHudOverlay, { top: topInset, right: rightInset }]}
        >
          <StaminaIndicator
            visible={isStaminaHudVisible}
            stamina={staminaHud.stamina}
            maxStamina={staminaHud.maxStamina}
            isExhausted={staminaHud.isExhausted}
            isSprinting={staminaHud.isSprinting}
            status={staminaHud.status}
            reducedMotion={renderConfig.reducedMotion}
          />
        </View>
      ) : null}

      <PauseMenu
        visible={isPauseMenuOpen && !isTransitioning && !isExternalOverlayOpen}
        onResume={handleResume}
        onExitToMenu={handleExitToMenu}
        onOpenSettings={onOpenSettings}
        onOpenSaveLoad={onOpenSaveLoad}
        onOpenAuthModal={onOpenAuthModal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
  },
  touchCoordinator: {
    flex: 1,
    position: 'relative',
  },
  hudOverlay: {
    position: 'absolute',
    zIndex: 20,
  },
  staminaHudOverlay: {
    position: 'absolute',
    zIndex: 20,
  },
  bottomLeftJoystick: {
    position: 'absolute',
    zIndex: 12,
  },
  bottomRightSprint: {
    position: 'absolute',
    zIndex: 12,
  },
  sprintButton: {
    width: SPRINT_BUTTON_SIZE,
    height: SPRINT_BUTTON_SIZE,
    borderRadius: SPRINT_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: 'rgba(12, 18, 28, 0.72)',
    borderWidth: 1.5,
    borderColor: 'rgba(74, 98, 133, 0.72)',
  },
  sprintButtonActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    borderColor: COLORS.player,
  },
  sprintChevrons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  sprintChevronBar: {
    width: 6,
    height: 10,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: COLORS.textSecondary,
    transform: [{ rotate: '45deg' }],
  },
  sprintChevronBarActive: {
    borderColor: COLORS.playerGlow,
  },
  sprintLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 1,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sprintLabelActive: {
    color: COLORS.playerGlow,
  },
  pauseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: RADII.sm,
    backgroundColor: 'rgba(13, 18, 28, 0.78)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  pauseButtonPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.92)',
    borderColor: COLORS.player,
  },
  pauseBars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  pauseBar: {
    width: 3,
    height: 12,
    borderRadius: 1,
    backgroundColor: COLORS.textPrimary,
  },
  pauseLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 1.2,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
});
