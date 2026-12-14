import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { COLORS, SHADOWS } from '../../theme/tokens';
import {
  computeJoystickOutput,
  computeJoystickThumbOffset,
  DEFAULT_JOYSTICK_BASE_SIZE,
  DEFAULT_JOYSTICK_DEADZONE,
  DEFAULT_JOYSTICK_MAX_RADIUS,
  DEFAULT_JOYSTICK_THUMB_SIZE,
  DEFAULT_JOYSTICK_VISUAL_THRESHOLD_DP,
  findTouchByIdentifier,
  NEUTRAL_MOVEMENT_INPUT,
} from './touchControlUtils';

/**
 * Reusable, zero-re-render analog virtual joystick for THE ABYSS Android.
 *
 * Emits `{ forward, strafe, sprint }` on input changes while updating the thumb
 * indicator purely through `Animated.ValueXY` and refs so touch movement never
 * triggers React state updates at 60 FPS.
 *
 * Works both standalone (via its own `onTouch*` handlers) and under a
 * parent multi-touch coordinator (via imperative touch methods).
 */
const VirtualJoystick = forwardRef(function VirtualJoystick(
  {
    onChange = null,
    disabled = false,
    deadzone = DEFAULT_JOYSTICK_DEADZONE,
    size = DEFAULT_JOYSTICK_BASE_SIZE,
    thumbSize = DEFAULT_JOYSTICK_THUMB_SIZE,
    maxRadius = DEFAULT_JOYSTICK_MAX_RADIUS,
    visualThreshold = DEFAULT_JOYSTICK_VISUAL_THRESHOLD_DP,
    externalTouchManaged = false,
    onCenterMeasured = null,
    style = null,
    testID = 'virtual-joystick',
  },
  ref
) {
  const safeBaseSize =
    Number.isFinite(size) && size > 0 ? size : DEFAULT_JOYSTICK_BASE_SIZE;
  const safeThumbSize =
    Number.isFinite(thumbSize) && thumbSize > 0
      ? thumbSize
      : DEFAULT_JOYSTICK_THUMB_SIZE;
  const safeMaxRadius =
    Number.isFinite(maxRadius) && maxRadius > 0
      ? maxRadius
      : DEFAULT_JOYSTICK_MAX_RADIUS;

  const baseRef = useRef(null);
  const activeTouchIdRef = useRef(null);
  const touchOriginRef = useRef(null);
  const centerRef = useRef({
    x: safeBaseSize / 2,
    y: safeBaseSize / 2,
    measured: false,
  });
  const lastEmittedRef = useRef({ ...NEUTRAL_MOVEMENT_INPUT });

  const disabledRef = useRef(Boolean(disabled));
  const deadzoneRef = useRef(deadzone);
  const maxRadiusRef = useRef(safeMaxRadius);
  const visualThresholdRef = useRef(visualThreshold);
  const onChangeRef = useRef(onChange);
  const onCenterMeasuredRef = useRef(onCenterMeasured);

  disabledRef.current = Boolean(disabled);
  deadzoneRef.current = deadzone;
  maxRadiusRef.current = safeMaxRadius;
  visualThresholdRef.current = visualThreshold;
  onChangeRef.current = onChange;
  onCenterMeasuredRef.current = onCenterMeasured;

  const thumbOffset = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const activeHighlight = useRef(new Animated.Value(0)).current;

  const emitOutput = useCallback((nextOutput, { force = false } = {}) => {
    const forward = nextOutput?.forward ?? 0;
    const strafe = nextOutput?.strafe ?? 0;
    const sprint = Boolean(nextOutput?.sprint);

    const prev = lastEmittedRef.current;
    const changed =
      force ||
      prev.forward !== forward ||
      prev.strafe !== strafe ||
      prev.sprint !== sprint;

    if (!changed) {
      return;
    }

    lastEmittedRef.current = { forward, strafe, sprint };
    if (typeof onChangeRef.current === 'function') {
      onChangeRef.current({ forward, strafe, sprint });
    }
  }, []);

  const refreshCenterFromWindow = useCallback(() => {
    const node = baseRef.current;
    if (!node || typeof node.measureInWindow !== 'function') {
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      if (
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        width > 0 &&
        height > 0
      ) {
        const cx = x + width / 2;
        const cy = y + height / 2;
        centerRef.current = { x: cx, y: cy, measured: true };
        if (typeof onCenterMeasuredRef.current === 'function') {
          onCenterMeasuredRef.current({
            x,
            y,
            width,
            height,
            centerX: cx,
            centerY: cy,
          });
        }
      }
    });
  }, []);

  const reset = useCallback(
    ({ forceEmit = false } = {}) => {
      activeTouchIdRef.current = null;
      touchOriginRef.current = null;
      thumbOffset.setValue({ x: 0, y: 0 });
      activeHighlight.setValue(0);
      emitOutput(NEUTRAL_MOVEMENT_INPUT, { force: forceEmit });
    },
    [activeHighlight, emitOutput, thumbOffset]
  );

  const applyPointerCoordinates = useCallback(
    (pointerX, pointerY) => {
      if (disabledRef.current) {
        reset();
        return;
      }

      const origin = touchOriginRef.current || { x: pointerX, y: pointerY };
      if (!touchOriginRef.current) {
        touchOriginRef.current = origin;
      }

      const moveDx = pointerX - origin.x;
      const moveDy = pointerY - origin.y;
      const output = computeJoystickOutput(
        moveDx,
        moveDy,
        maxRadiusRef.current,
        deadzoneRef.current
      );

      thumbOffset.setValue(
        computeJoystickThumbOffset(
          moveDx,
          moveDy,
          maxRadiusRef.current,
          visualThresholdRef.current
        )
      );

      emitOutput({
        forward: output.forward,
        strafe: output.strafe,
        sprint: false,
      });
    },
    [emitOutput, reset, thumbOffset]
  );

  const handleTouchStartPoint = useCallback(
    (point) => {
      if (disabledRef.current || !point) {
        return false;
      }

      const identifier = point.identifier;
      if (
        identifier === null ||
        identifier === undefined ||
        activeTouchIdRef.current !== null
      ) {
        return false;
      }

      const px = Number.isFinite(point.x)
        ? point.x
        : Number.isFinite(point.pageX)
          ? point.pageX
          : NaN;
      const py = Number.isFinite(point.y)
        ? point.y
        : Number.isFinite(point.pageY)
          ? point.pageY
          : NaN;

      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        return false;
      }

      // If mounted standalone before async measureInWindow completes, infer
      // the exact view center from pageX - locationX synchronously.
      if (
        !externalTouchManaged &&
        !centerRef.current.measured &&
        Number.isFinite(point.locationX) &&
        Number.isFinite(point.locationY)
      ) {
        centerRef.current = {
          x: px - point.locationX + safeBaseSize / 2,
          y: py - point.locationY + safeBaseSize / 2,
          measured: true,
        };
      }

      activeTouchIdRef.current = identifier;
      // Capture independent per-gesture touch origin so initial touch-down
      // keeps the visual thumb centered and movement neutral until actual drag.
      touchOriginRef.current = { x: px, y: py };
      thumbOffset.setValue({ x: 0, y: 0 });
      activeHighlight.setValue(1);
      applyPointerCoordinates(px, py);
      return true;
    },
    [activeHighlight, applyPointerCoordinates, externalTouchManaged, safeBaseSize, thumbOffset]
  );

  const handleTouchMovePoint = useCallback(
    (point) => {
      if (disabledRef.current || !point) {
        if (disabledRef.current) reset();
        return false;
      }
      if (
        activeTouchIdRef.current === null ||
        point.identifier !== activeTouchIdRef.current
      ) {
        return false;
      }

      const px = Number.isFinite(point.x)
        ? point.x
        : Number.isFinite(point.pageX)
          ? point.pageX
          : NaN;
      const py = Number.isFinite(point.y)
        ? point.y
        : Number.isFinite(point.pageY)
          ? point.pageY
          : NaN;

      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        return false;
      }

      applyPointerCoordinates(px, py);
      return true;
    },
    [applyPointerCoordinates, reset]
  );

  const handleTouchEndPoint = useCallback(
    (point) => {
      if (activeTouchIdRef.current === null) {
        return false;
      }
      if (point && point.identifier !== activeTouchIdRef.current) {
        return false;
      }
      reset();
      return true;
    },
    [reset]
  );

  const setCenterCoordinates = useCallback((cx, cy) => {
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      centerRef.current = { x: cx, y: cy, measured: true };
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      handleTouchStartPoint,
      handleTouchMovePoint,
      handleTouchEndPoint,
      handleTouchCancelPoint: handleTouchEndPoint,
      setCenterCoordinates,
      refreshBounds: refreshCenterFromWindow,
      reset,
    }),
    [
      handleTouchEndPoint,
      handleTouchMovePoint,
      handleTouchStartPoint,
      refreshCenterFromWindow,
      reset,
      setCenterCoordinates,
    ]
  );

  useEffect(() => {
    if (disabled) {
      reset({ forceEmit: true });
    }
  }, [disabled, reset]);

  useEffect(
    () => () => {
      activeTouchIdRef.current = null;
      touchOriginRef.current = null;
      thumbOffset.setValue({ x: 0, y: 0 });
      activeHighlight.setValue(0);
      if (typeof onChangeRef.current === 'function') {
        onChangeRef.current({ ...NEUTRAL_MOVEMENT_INPUT });
      }
    },
    [activeHighlight, thumbOffset]
  );

  const handleStandaloneTouchStart = useCallback(
    (event) => {
      if (externalTouchManaged || disabledRef.current) return;
      const changed = event?.nativeEvent?.changedTouches;
      if (!Array.isArray(changed)) return;
      for (let i = 0; i < changed.length; i += 1) {
        if (handleTouchStartPoint(changed[i])) {
          break;
        }
      }
    },
    [externalTouchManaged, handleTouchStartPoint]
  );

  const handleStandaloneTouchMove = useCallback(
    (event) => {
      if (externalTouchManaged || activeTouchIdRef.current === null) return;
      const nativeEvent = event?.nativeEvent;
      const matched =
        findTouchByIdentifier(
          nativeEvent?.changedTouches,
          activeTouchIdRef.current
        ) ||
        findTouchByIdentifier(nativeEvent?.touches, activeTouchIdRef.current);
      if (matched) {
        handleTouchMovePoint(matched);
      }
    },
    [externalTouchManaged, handleTouchMovePoint]
  );

  const handleStandaloneTouchEnd = useCallback(
    (event) => {
      if (externalTouchManaged || activeTouchIdRef.current === null) return;
      const nativeEvent = event?.nativeEvent;
      const ended = findTouchByIdentifier(
        nativeEvent?.changedTouches,
        activeTouchIdRef.current
      );
      const stillPresent = findTouchByIdentifier(
        nativeEvent?.touches,
        activeTouchIdRef.current
      );
      if (ended || !stillPresent) {
        reset();
      }
    },
    [externalTouchManaged, reset]
  );

  const handleStandaloneTouchCancel = useCallback(
    (event) => {
      if (externalTouchManaged || activeTouchIdRef.current === null) return;
      const changed = event?.nativeEvent?.changedTouches;
      if (
        !Array.isArray(changed) ||
        changed.length === 0 ||
        findTouchByIdentifier(changed, activeTouchIdRef.current)
      ) {
        reset();
      }
    },
    [externalTouchManaged, reset]
  );

  const dynamicSizes = useMemo(() => {
    const baseRadius = safeBaseSize / 2;
    const thumbRadius = safeThumbSize / 2;
    const deadzoneDiameter = Math.max(
      16,
      Math.round(safeMaxRadius * 2 * Math.max(0.1, deadzone))
    );
    return {
      baseContainer: {
        width: safeBaseSize,
        height: safeBaseSize,
        borderRadius: baseRadius,
      },
      activeOuterRing: {
        width: safeBaseSize,
        height: safeBaseSize,
        borderRadius: baseRadius,
      },
      innerDeadzoneRing: {
        width: deadzoneDiameter,
        height: deadzoneDiameter,
        borderRadius: deadzoneDiameter / 2,
      },
      thumb: {
        width: safeThumbSize,
        height: safeThumbSize,
        borderRadius: thumbRadius,
      },
      thumbCore: {
        width: Math.round(safeThumbSize * 0.42),
        height: Math.round(safeThumbSize * 0.42),
        borderRadius: Math.round(safeThumbSize * 0.21),
      },
    };
  }, [deadzone, safeBaseSize, safeMaxRadius, safeThumbSize]);

  const thumbAnimatedStyle = useMemo(
    () => ({
      transform: [
        { translateX: thumbOffset.x },
        { translateY: thumbOffset.y },
      ],
    }),
    [thumbOffset]
  );

  const activeRingStyle = useMemo(
    () => ({
      opacity: activeHighlight,
    }),
    [activeHighlight]
  );

  return (
    <View
      ref={baseRef}
      collapsable={false}
      onLayout={externalTouchManaged ? undefined : refreshCenterFromWindow}
      onTouchStart={
        externalTouchManaged ? undefined : handleStandaloneTouchStart
      }
      onTouchMove={externalTouchManaged ? undefined : handleStandaloneTouchMove}
      onTouchEnd={externalTouchManaged ? undefined : handleStandaloneTouchEnd}
      onTouchCancel={
        externalTouchManaged ? undefined : handleStandaloneTouchCancel
      }
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Movement Joystick"
      accessibilityHint="Drag in any direction to move. Release to stop."
      accessibilityState={{ disabled: Boolean(disabled) }}
      testID={testID}
      style={[
        styles.base,
        dynamicSizes.baseContainer,
        disabled ? styles.disabled : null,
        style,
      ]}
    >
      {/* Subtle dark-industrial directional guide hairlines */}
      <View
        pointerEvents="none"
        style={styles.crosshairHorizontal}
        accessible={false}
      />
      <View
        pointerEvents="none"
        style={styles.crosshairVertical}
        accessible={false}
      />

      {/* Cardinal rim notches */}
      <View pointerEvents="none" style={[styles.tick, styles.tickTop]} />
      <View pointerEvents="none" style={[styles.tick, styles.tickBottom]} />
      <View pointerEvents="none" style={[styles.tick, styles.tickLeft]} />
      <View pointerEvents="none" style={[styles.tick, styles.tickRight]} />

      {/* Center deadzone marker */}
      <View
        pointerEvents="none"
        style={[styles.deadzoneRing, dynamicSizes.innerDeadzoneRing]}
      />

      {/* Active engagement border ring (zero React re-renders) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.activeRing,
          dynamicSizes.activeOuterRing,
          activeRingStyle,
        ]}
      />

      {/* Movable analog thumb */}
      <Animated.View
        pointerEvents="none"
        style={[styles.thumb, dynamicSizes.thumb, thumbAnimatedStyle]}
        testID={`${testID}-thumb`}
      >
        <View style={[styles.thumbCore, dynamicSizes.thumbCore]} />
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumbActiveHighlight,
            dynamicSizes.thumb,
            activeRingStyle,
          ]}
        />
      </Animated.View>
    </View>
  );
});

const MemoizedVirtualJoystick = memo(VirtualJoystick);
MemoizedVirtualJoystick.displayName = 'VirtualJoystick';

export default MemoizedVirtualJoystick;

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12, 18, 28, 0.56)',
    borderWidth: 1.5,
    borderColor: 'rgba(74, 98, 133, 0.65)',
    position: 'relative',
  },
  disabled: {
    opacity: 0.4,
  },
  activeRing: {
    position: 'absolute',
    top: -1.5,
    left: -1.5,
    borderWidth: 1.5,
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.06)',
  },
  crosshairHorizontal: {
    position: 'absolute',
    left: '18%',
    right: '18%',
    height: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
  },
  crosshairVertical: {
    position: 'absolute',
    top: '18%',
    bottom: '18%',
    width: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
  },
  tick: {
    position: 'absolute',
    backgroundColor: 'rgba(148, 163, 184, 0.42)',
    borderRadius: 1,
  },
  tickTop: {
    top: 7,
    width: 2,
    height: 7,
  },
  tickBottom: {
    bottom: 7,
    width: 2,
    height: 7,
  },
  tickLeft: {
    left: 7,
    width: 7,
    height: 2,
  },
  tickRight: {
    right: 7,
    width: 7,
    height: 2,
  },
  deadzoneRing: {
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    backgroundColor: 'rgba(9, 13, 20, 0.32)',
  },
  thumb: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(31, 45, 64, 0.92)',
    borderWidth: 1.5,
    borderColor: COLORS.borderActive,
    ...SHADOWS.slab,
  },
  thumbCore: {
    backgroundColor: 'rgba(148, 163, 184, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(241, 245, 249, 0.18)',
  },
  thumbActiveHighlight: {
    position: 'absolute',
    top: -1.5,
    left: -1.5,
    borderWidth: 1.5,
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
  },
});
