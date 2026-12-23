import React, { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { COLORS } from '../../theme/tokens';

/**
 * Restrained crimson edge vignette flashed on authoritative player damage events.
 * Uses pure Animated opacity with native driver so repeated hits cleanly restart
 * without per-frame React state churn, and honors `reducedMotion` by gently
 * fading edge opacity instead of relying on camera shake alone.
 */
const DamageFeedbackOverlay = memo(function DamageFeedbackOverlay({
  pulseKey = 0,
  intensity = 1,
  isLethal = false,
  reducedMotion = false,
}) {
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const activeAnimationRef = useRef(null);

  useEffect(() => {
    if (activeAnimationRef.current) {
      activeAnimationRef.current.stop();
      activeAnimationRef.current = null;
    }

    if (!pulseKey || pulseKey <= 0) {
      opacityAnim.setValue(0);
      return undefined;
    }

    const clampedIntensity = Math.max(0.25, Math.min(1, Number(intensity) || 1));
    const peakOpacity = reducedMotion
      ? Math.min(0.32, (isLethal ? 0.3 : 0.22) + clampedIntensity * 0.08)
      : Math.min(0.6, (isLethal ? 0.54 : 0.34) + clampedIntensity * 0.18);
    const attackMs = reducedMotion ? 160 : 65;
    const decayMs = reducedMotion ? 360 : 440;

    opacityAnim.setValue(0);
    const sequence = Animated.sequence([
      Animated.timing(opacityAnim, {
        toValue: peakOpacity,
        duration: attackMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: decayMs,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    ]);

    activeAnimationRef.current = sequence;
    sequence.start(() => {
      if (activeAnimationRef.current === sequence) {
        activeAnimationRef.current = null;
      }
    });

    return () => {
      if (activeAnimationRef.current === sequence) {
        sequence.stop();
        activeAnimationRef.current = null;
      }
    };
  }, [intensity, isLethal, opacityAnim, pulseKey, reducedMotion]);

  useEffect(
    () => () => {
      if (activeAnimationRef.current) {
        activeAnimationRef.current.stop();
        activeAnimationRef.current = null;
      }
      opacityAnim.setValue(0);
    },
    [opacityAnim]
  );

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="gameplay-damage-feedback-overlay"
      style={[
        styles.container,
        {
          opacity: opacityAnim,
        },
      ]}
    >
      <View style={[styles.edgeBand, styles.edgeTop]} />
      <View style={[styles.edgeBand, styles.edgeBottom]} />
      <View style={[styles.edgeBandVertical, styles.edgeLeft]} />
      <View style={[styles.edgeBandVertical, styles.edgeRight]} />
      <View style={styles.perimeterRing} />
    </Animated.View>
  );
});

DamageFeedbackOverlay.displayName = 'DamageFeedbackOverlay';

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 15,
  },
  edgeBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 44,
    backgroundColor: COLORS.dangerVignetteBg,
  },
  edgeBandVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 44,
    backgroundColor: COLORS.dangerVignetteBg,
  },
  edgeTop: {
    top: 0,
  },
  edgeBottom: {
    bottom: 0,
  },
  edgeLeft: {
    left: 0,
  },
  edgeRight: {
    right: 0,
  },
  perimeterRing: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 10,
    borderColor: COLORS.dangerVignetteBorder,
  },
});

export default DamageFeedbackOverlay;
