import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NativeGameplayViewport from '../components/game/NativeGameplayViewport';
import PauseMenu from '../components/game/PauseMenu';
import { useSettingsOptional } from '../context/SettingsContext';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDERER_DEFAULTS,
  resolveRenderConfig,
} from '../game/three/renderConfig';
import { createMazeSceneData } from '../game/world/mazeSceneModel';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';

/**
 * Full-screen landscape gameplay viewport host for THE ABYSS Android.
 *
 * Mounts the native 3D viewport and connects the existing PauseMenu,
 * Settings, Save/Load, and Auth flows cleanly without introducing an extra
 * loading screen or gameplay mechanics yet.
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
    settingsContext?.controls?.mouseSensitivity,
    settingsContext?.controls?.touchLookSensitivity,
    settingsContext?.controls?.invertY,
  ]);

  const handleOpenPause = useCallback(() => {
    if (isTransitioning) return;
    setIsPauseMenuOpen(true);
  }, [isTransitioning]);

  const handleResume = useCallback(() => {
    setIsPauseMenuOpen(false);
  }, []);

  const handleExitToMenu = useCallback(() => {
    setIsPauseMenuOpen(false);
    if (typeof onExitToMenu === 'function') {
      onExitToMenu();
    }
  }, [onExitToMenu]);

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

  const isViewportPaused = Boolean(
    !isTransitioning && (isPauseMenuOpen || isExternalOverlayOpen)
  );

  const topInset = Math.max(insets.top, SPACING[3]);
  const leftInset = Math.max(insets.left, SPACING[4]);

  return (
    <View style={styles.root} collapsable={false} testID="gameplay-screen">
      <NativeGameplayViewport
        renderConfig={renderConfig}
        mazeSceneData={activeMazeSceneData}
        isPaused={isViewportPaused}
        isInteractionDisabled={isTransitioning}
        onReady={onViewportReady}
        onError={onViewportError}
        onExitToMenu={handleExitToMenu}
      />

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
  hudOverlay: {
    position: 'absolute',
    zIndex: 10,
  },
  pauseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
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
