import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { COLORS, FONT_FAMILIES, FONT_WEIGHTS, RADII, SPACING } from '../../theme/tokens';
import {
  SUBTITLE_LIFETIME_MS,
  SUBTITLE_MAX_ENTRIES,
  createSubtitleQueueController,
} from './subtitleQueue';

const SubtitleItemRow = React.memo(function SubtitleItemRow({
  id,
  text,
  reducedMotion,
}) {
  const [appearAnim] = useState(() =>
    new Animated.Value(reducedMotion ? 1 : 0)
  );

  useEffect(() => {
    if (reducedMotion) {
      appearAnim.setValue(1);
      return undefined;
    }
    appearAnim.setValue(0);
    const anim = Animated.timing(appearAnim, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [appearAnim, id, reducedMotion]);

  const translateY = reducedMotion
    ? 0
    : appearAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [6, 0],
      });

  return (
    <Animated.View
      style={[
        styles.item,
        {
          opacity: appearAnim,
          transform: [{ translateY }],
        },
      ]}
      testID={`audio-subtitle-item-${id}`}
    >
      <Text style={styles.itemText} numberOfLines={2}>
        {text}
      </Text>
    </Animated.View>
  );
});

/**
 * Native React Native priority-ordered audio subtitles overlay.
 * Subscribes cleanly to the AudioEngineContext subtitle stream, caps concurrent
 * cues at SUBTITLE_MAX_ENTRIES (6) with priority eviction, and returns null
 * whenever subtitles are disabled, paused, or inactive.
 */
export function AudioSubtitlesOverlay({
  audioEngine,
  enabled = false,
  paused = false,
  gameOver = false,
  won = false,
  reducedMotion = false,
  topOffset = 88,
  rightOffset = 12,
  maxWidth = 232,
}) {
  const [subtitles, setSubtitles] = useState([]);
  const timersRef = useRef(new Map());
  const isMountedRef = useRef(true);

  const isActive = Boolean(
    audioEngine &&
      typeof audioEngine.subscribeSubtitles === 'function' &&
      enabled &&
      !paused &&
      !gameOver &&
      !won
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const timersMap = timersRef.current;

    if (!isActive) {
      for (const timerId of timersMap.values()) {
        clearTimeout(timerId);
      }
      timersMap.clear();
      return undefined;
    }

    const controller = createSubtitleQueueController({
      timersMap,
      lifetimeMs: SUBTITLE_LIFETIME_MS,
      maxEntries: SUBTITLE_MAX_ENTRIES,
      onChange: (nextEntries) => {
        if (isMountedRef.current) {
          setSubtitles(nextEntries);
        }
      },
    });

    const unsubscribeSubtitles = audioEngine.subscribeSubtitles((entry) => {
      controller.push(entry);
    });

    const unsubscribeClear =
      typeof audioEngine.subscribeSubtitleClear === 'function'
        ? audioEngine.subscribeSubtitleClear(() => {
            controller.clear({ notify: true });
          })
        : null;

    return () => {
      unsubscribeSubtitles?.();
      unsubscribeClear?.();
      controller.clear({ notify: isMountedRef.current });
      controller.dispose();
    };
  }, [audioEngine, isActive]);

  if (!isActive || subtitles.length === 0) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityLabel="Audio subtitles"
      style={[
        styles.container,
        {
          top: topOffset,
          right: rightOffset,
          maxWidth,
        },
      ]}
      testID="audio-subtitles-overlay"
    >
      {subtitles.map((sub) => (
        <SubtitleItemRow
          key={sub.id}
          id={sub.id}
          text={sub.text}
          reducedMotion={reducedMotion}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    zIndex: 25,
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 5,
  },
  item: {
    backgroundColor: 'rgba(10, 15, 24, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING[2] + 2,
    paddingVertical: SPACING[1] + 1,
    shadowColor: '#020408',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 4,
    elevation: 4,
  },
  itemText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.35,
    color: COLORS.textPrimary,
    textAlign: 'right',
    includeFontPadding: false,
  },
});

export default AudioSubtitlesOverlay;
