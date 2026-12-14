import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '../common/Button';
import Modal from '../common/Modal';
import SubPageShell from '../common/SubPageShell';
import { useAuth } from '../../context/useAuth';
import { useSettings } from '../../context/SettingsContext';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import {
  CAMERA_MODE_OPTIONS,
  GRAPHICS_PRESET_OPTIONS,
  SCARE_INTENSITY_OPTIONS,
  SETTINGS_TABS,
  THIRD_PERSON_CAMERA_OPTIONS,
  TOUCH_CONTROL_OPTIONS,
  describeSettingsSyncStatus,
  formatFovDegrees,
  formatMouseSensitivityPercent,
  formatPercent,
  formatPreservedKeyBindingsSummary,
  formatSensitivity,
  resolveRecommendedGraphicsPreset,
} from './settingsConfig';
import {
  SettingsSegmentedRow,
  SettingsSliderRow,
  SettingsToggleRow,
} from './SettingsControls';

const TAB_SUBTITLES = Object.freeze({
  audio: 'Volumes & sensory audio',
  controls: 'Touch & preserved keys',
  graphics: 'Presets & visual effects',
  gameplay: 'Motion, saves & horror',
});

function resolveInitialTab(candidate) {
  return SETTINGS_TABS.some((tab) => tab.id === candidate)
    ? candidate
    : 'audio';
}

function SyncStatusStrip({ syncInfo, onRetrySync, isSyncing, compact }) {
  const [expanded, setExpanded] = useState(false);

  const toneStyles = useMemo(() => {
    switch (syncInfo.tone) {
      case 'success':
        return {
          box: styles.syncBoxSuccess,
          dot: styles.syncDotSuccess,
          title: styles.syncTitleSuccess,
          detail: styles.syncDetailMuted,
        };
      case 'warning':
        return {
          box: styles.syncBoxWarning,
          dot: styles.syncDotWarning,
          title: styles.syncTitleWarning,
          detail: styles.syncDetailWarning,
        };
      case 'error':
        return {
          box: styles.syncBoxError,
          dot: styles.syncDotError,
          title: styles.syncTitleError,
          detail: styles.syncDetailError,
        };
      case 'info':
      case 'neutral':
      default:
        return {
          box: styles.syncBoxInfo,
          dot:
            syncInfo.tone === 'info'
              ? styles.syncDotInfo
              : styles.syncDotNeutral,
          title: styles.syncTitleInfo,
          detail: styles.syncDetailMuted,
        };
    }
  }, [syncInfo.tone]);

  const forceShowDetail =
    syncInfo.tone === 'error' || syncInfo.tone === 'warning';
  const showDetail = forceShowDetail || expanded;

  return (
    <View
      style={[
        styles.syncStrip,
        compact && styles.syncStripCompact,
        toneStyles.box,
      ]}
      testID="settings-sync-banner"
    >
      <View style={styles.syncMainRow}>
        <Pressable
          onPress={() => {
            if (!forceShowDetail) {
              setExpanded((prev) => !prev);
            }
          }}
          disabled={forceShowDetail}
          accessibilityRole={forceShowDetail ? 'text' : 'button'}
          accessibilityLabel={`Sync status: ${syncInfo.title}`}
          accessibilityHint={syncInfo.detail}
          style={styles.syncSummaryPressable}
        >
          <View style={[styles.syncDot, toneStyles.dot]} />
          <Text
            style={[styles.syncTitle, toneStyles.title]}
            numberOfLines={1}
          >
            {syncInfo.title}
          </Text>
          {!forceShowDetail ? (
            <Text style={styles.syncChevronHint}>
              {expanded ? 'Hide details' : 'Details'}
            </Text>
          ) : null}
        </Pressable>

        {syncInfo.canRetry && typeof onRetrySync === 'function' ? (
          <Button
            variant="secondary"
            size="sm"
            onPress={onRetrySync}
            disabled={isSyncing}
            testID="settings-retry-sync-btn"
          >
            Retry Sync
          </Button>
        ) : null}
      </View>

      {showDetail && syncInfo.detail ? (
        <Text style={[styles.syncDetail, toneStyles.detail]}>
          {syncInfo.detail}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Full-Screen Native Android Settings Page for THE ABYSS.
 *
 * Uses `SubPageShell` (`scrollable={false}`) over the mounted Start Screen or
 * Pause context so background ambience remains uninterrupted:
 *  - Wide/landscape viewports (`>= 560dp` content width): two-pane layout with
 *    a fixed 184–200dp vertical category rail and an independent scrollable
 *    settings content pane.
 *  - Narrow/portrait viewports (`< 560dp` content width): compact horizontal
 *    4-tab category strip pinned above a full-width scrollable settings pane.
 *
 * Preserves all 28 canonical settings fields, all 14 desktop key bindings,
 * AsyncStorage + Firestore cloud sync, Retry Sync, graphics device
 * recommendations, Restore Defaults confirmation (via ModalPortal), and smart
 * `flushCloudSync()` on exit.
 */
export default function SettingsView({
  visible = false,
  onClose = null,
  initialTab = 'audio',
  isEmbedded = false,
}) {
  if (!visible && !isEmbedded) {
    return null;
  }

  const resolvedTab = resolveInitialTab(initialTab);

  return (
    <SettingsViewInner
      key={resolvedTab}
      onClose={onClose}
      initialTab={resolvedTab}
      isEmbedded={isEmbedded}
    />
  );
}

function SettingsViewInner({
  onClose,
  initialTab = 'audio',
  isEmbedded = false,
}) {
  const { isConfigured, isAuthenticated, isLocalGuest } = useAuth();
  const {
    audio,
    controls,
    graphics,
    gameplay,
    syncState,
    isSyncing,
    hasPendingSync,
    isOnline,
    lastSyncError,
    updateSetting,
    resetSettings,
    retryCloudSync,
    flushCloudSync,
  } = useSettings();
  const { left: insetLeft, right: insetRight } = useSafeAreaInsets();
  const { stableWidth, stableHeight } = useKeyboardMetrics();

  const [activeTab, setActiveTab] = useState(initialTab);
  const [confirmResetVisible, setConfirmResetVisible] = useState(false);
  const [showPreservedBindings, setShowPreservedBindings] = useState(false);
  const [statusNotice, setStatusNotice] = useState(null);

  const contentScrollRef = useRef(null);
  const isClosingRef = useRef(false);
  const flushCloudSyncRef = useRef(flushCloudSync);
  flushCloudSyncRef.current = flushCloudSync;

  useEffect(() => {
    isClosingRef.current = false;
    return () => {
      isClosingRef.current = false;
      if (isEmbedded && typeof flushCloudSyncRef.current === 'function') {
        flushCloudSyncRef.current().catch(() => {});
      }
    };
  }, [isEmbedded]);

  const recommendedGraphicsPreset = useMemo(
    () => resolveRecommendedGraphicsPreset(),
    []
  );
  const recommendedPresetLabel = useMemo(() => {
    const match = GRAPHICS_PRESET_OPTIONS.find(
      (opt) => opt.value === recommendedGraphicsPreset
    );
    return match ? match.label : 'Balanced';
  }, [recommendedGraphicsPreset]);

  const preservedBindings = useMemo(
    () => formatPreservedKeyBindingsSummary(controls?.keyBindings),
    [controls?.keyBindings]
  );

  const syncInfo = useMemo(
    () =>
      describeSettingsSyncStatus({
        syncState,
        isConfigured,
        isAuthenticated,
        isLocalGuest,
        isOnline,
        lastSyncError,
      }),
    [
      syncState,
      isConfigured,
      isAuthenticated,
      isLocalGuest,
      isOnline,
      lastSyncError,
    ]
  );

  const isCompactHeight = stableHeight > 0 && stableHeight < 460;
  const sidePadding =
    Math.max(insetLeft, isCompactHeight ? SPACING[4] : SPACING[5]) +
    Math.max(insetRight, isCompactHeight ? SPACING[4] : SPACING[5]);
  const maxPageContentWidth = 1040;
  const availableContentWidth = Math.min(
    maxPageContentWidth,
    Math.max(0, stableWidth - sidePadding)
  );
  const useTwoPane = availableContentWidth >= 560;
  const railWidth = availableContentWidth >= 780 ? 200 : 184;
  const dialogMaxWidth = Math.min(460, Math.max(260, stableWidth - sidePadding));

  const handleSelectTab = useCallback((tabId) => {
    setStatusNotice(null);
    setActiveTab(tabId);
    contentScrollRef.current?.scrollTo?.({ y: 0, animated: false });
  }, []);

  const handleClose = useCallback(() => {
    if (isClosingRef.current) {
      return;
    }
    isClosingRef.current = true;
    setConfirmResetVisible(false);
    setStatusNotice(null);

    // Flush queued changes when exiting, avoiding redundant cloud writes when already synced.
    if (hasPendingSync && typeof flushCloudSync === 'function') {
      void flushCloudSync();
    }

    if (typeof onClose === 'function') {
      onClose();
    }
  }, [flushCloudSync, hasPendingSync, onClose]);

  const handleOpenResetConfirm = useCallback(() => {
    setStatusNotice(null);
    setConfirmResetVisible(true);
  }, []);

  const handleResetConfirmed = useCallback(() => {
    resetSettings();
    setConfirmResetVisible(false);
    setStatusNotice('All settings restored to defaults.');
  }, [resetSettings]);

  const handleApplyRecommendedGraphics = useCallback(() => {
    updateSetting('graphics', 'qualityPreset', recommendedGraphicsPreset);
    setStatusNotice(`Applied ${recommendedPresetLabel} preset for this device.`);
  }, [recommendedGraphicsPreset, recommendedPresetLabel, updateSetting]);

  const activeSettingsContent = (
    <>
      {activeTab === 'audio' ? (
        <View style={styles.sectionStack} testID="settings-section-audio">
          <Text style={styles.sectionHeading}>Volume Levels</Text>

          <SettingsSliderRow
            title="Master Volume"
            description="Controls overall volume across Start Screen ambience and future gameplay audio."
            value={audio.master}
            min={0}
            max={1}
            step={0.05}
            formatValue={formatPercent}
            onValueChange={(val) => updateSetting('audio', 'master', val)}
            scopeTag="Live"
            scopeActive
            testID="setting-audio-master"
          />

          <SettingsSliderRow
            title="Ambience & Drones"
            description="Controls Start Screen industrial & psychological dread soundscape volume."
            value={audio.ambience}
            min={0}
            max={1}
            step={0.05}
            formatValue={formatPercent}
            onValueChange={(val) => updateSetting('audio', 'ambience', val)}
            scopeTag="Live"
            scopeActive
            testID="setting-audio-ambience"
          />

          <SettingsSliderRow
            title="Sound Effects (SFX)"
            description="Controls live flashlight toggle clicks now; footsteps, hazards, and enemy cues connect in upcoming phases."
            value={audio.effects}
            min={0}
            max={1}
            step={0.05}
            formatValue={formatPercent}
            onValueChange={(val) => updateSetting('audio', 'effects', val)}
            scopeTag="Partial Live"
            scopeActive
            testID="setting-audio-effects"
          />

          <SettingsSliderRow
            title="Music & Tension Stems"
            description="Saved for upcoming in-game tension layers and chase stingers."
            value={audio.music}
            min={0}
            max={1}
            step={0.05}
            formatValue={formatPercent}
            onValueChange={(val) => updateSetting('audio', 'music', val)}
            scopeTag="Gameplay Pending"
            testID="setting-audio-music"
          />

          <Text style={styles.sectionHeading}>Sensory Options</Text>

          <SettingsToggleRow
            title="Mute All Audio"
            description="Immediately silences Start Screen audio layers without changing your saved volume levels."
            value={audio.muted}
            onValueChange={(val) => updateSetting('audio', 'muted', val)}
            scopeTag="Live"
            scopeActive
            testID="setting-audio-muted"
          />

          <SettingsToggleRow
            title="3D Spatial Audio"
            description="Saved preference for directional distance attenuation in upcoming 3D gameplay."
            value={audio.spatialAudio}
            onValueChange={(val) => updateSetting('audio', 'spatialAudio', val)}
            scopeTag="Gameplay Pending"
            testID="setting-audio-spatial"
          />

          <SettingsToggleRow
            title="Acoustic Corridor Reverb"
            description="Saved preference for facility corridor echoes and footstep reflections."
            value={audio.footstepEchoes}
            onValueChange={(val) =>
              updateSetting('audio', 'footstepEchoes', val)
            }
            scopeTag="Gameplay Pending"
            testID="setting-audio-echoes"
          />

          <SettingsToggleRow
            title="Audio Subtitles"
            description="Displays on-screen captions for collectible, keycard, ability, and facility audio cues during gameplay."
            value={audio.subtitles}
            onValueChange={(val) => updateSetting('audio', 'subtitles', val)}
            scopeTag="Live"
            scopeActive
            testID="setting-audio-subtitles"
          />
        </View>
      ) : null}

      {activeTab === 'controls' ? (
        <View style={styles.sectionStack} testID="settings-section-controls">
          <Text style={styles.sectionHeading}>Touch & Camera Controls</Text>

          <SettingsSegmentedRow
            title="Touch Controls Overlay"
            description="Controls virtual joystick and sprint button visibility during 3D exploration (camera look remains active)."
            value={controls.touchControls}
            options={TOUCH_CONTROL_OPTIONS}
            onValueChange={(val) =>
              updateSetting('controls', 'touchControls', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-controls-touch-mode"
          />

          <SettingsSliderRow
            title="Touch Look Sensitivity"
            description="Adjusts touch camera drag speed (0.5x to 5.0x) during 3D exploration."
            value={controls.touchLookSensitivity}
            min={0.5}
            max={5.0}
            step={0.1}
            formatValue={formatSensitivity}
            onValueChange={(val) =>
              updateSetting('controls', 'touchLookSensitivity', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-controls-touch-sens"
          />

          <SettingsToggleRow
            title="Invert Y-Axis"
            description="Reverses vertical camera pitch direction during touch look."
            value={controls.invertY}
            onValueChange={(val) => updateSetting('controls', 'invertY', val)}
            scopeTag="Live"
            scopeActive
            testID="setting-controls-invert-y"
          />

          <SettingsToggleRow
            title="Touch Haptics"
            description="Triggers tactile feedback for collectible pickups, keycards, gate unlocks, and ability activations on mobile devices."
            value={controls.touchHaptics}
            onValueChange={(val) =>
              updateSetting('controls', 'touchHaptics', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-controls-haptics"
          />

          <View style={styles.infoPanel}>
            <View style={styles.infoPanelHeader}>
              <View style={styles.infoPanelHeaderText}>
                <Text style={styles.infoPanelTitle}>
                  Cross-Platform Desktop Schema Preserved
                </Text>
                <Text style={styles.infoPanelBody}>
                  Desktop mouse sensitivity (
                  {formatMouseSensitivityPercent(controls.mouseSensitivity)}) and 14 keyboard bindings remain safely stored and synced to your account without cluttering Android touch settings.
                </Text>
              </View>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setShowPreservedBindings((prev) => !prev)}
                testID="settings-toggle-preserved-bindings-btn"
              >
                {showPreservedBindings ? 'Hide Keys' : 'Inspect Keys'}
              </Button>
            </View>

            {showPreservedBindings ? (
              <View style={styles.bindingsGrid} testID="settings-bindings-grid">
                {preservedBindings.map((entry) => (
                  <View
                    key={entry.actionId}
                    style={[
                      styles.bindingItem,
                      !useTwoPane && styles.bindingItemSingleCol,
                    ]}
                  >
                    <Text style={styles.bindingLabel} numberOfLines={1}>
                      {entry.label}
                    </Text>
                    <Text style={styles.bindingKey}>{entry.token}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {activeTab === 'graphics' ? (
        <View style={styles.sectionStack} testID="settings-section-graphics">
          <View style={styles.infoPanel}>
            <View style={styles.infoPanelHeader}>
              <View style={styles.infoPanelHeaderText}>
                <Text style={styles.infoPanelTitle}>
                  Native 3D Renderer Preferences
                </Text>
                <Text style={styles.infoPanelBody}>
                  Adjusts render scale, lighting budget, atmospheric fog, and corridor visibility for the native 3D viewport while persisting locally and syncing to your account.
                </Text>
              </View>
              <Button
                variant="secondary"
                size="sm"
                onPress={handleApplyRecommendedGraphics}
                testID="settings-graphics-auto-btn"
              >
                {`Auto (${recommendedPresetLabel})`}
              </Button>
            </View>
          </View>

          <SettingsSegmentedRow
            title="Graphics Quality Preset"
            description="Selects render scale, texture tier, and lighting budget for the native 3D engine."
            value={graphics.qualityPreset}
            options={GRAPHICS_PRESET_OPTIONS}
            onValueChange={(val) =>
              updateSetting('graphics', 'qualityPreset', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-graphics-preset"
          />

          <SettingsToggleRow
            title="Edge Smoothing (Antialiasing)"
            description="Reduces jagged edges along industrial walls and grates (applied on viewport launch)."
            value={graphics.antialias}
            onValueChange={(val) => updateSetting('graphics', 'antialias', val)}
            scopeTag="On Launch"
            testID="setting-graphics-antialias"
          />

          <SettingsToggleRow
            title="Volumetric Vault Fog"
            description="Enables atmospheric depth fog throughout facility corridors."
            value={graphics.volumetricFog}
            onValueChange={(val) =>
              updateSetting('graphics', 'volumetricFog', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-graphics-fog"
          />

          <SettingsToggleRow
            title="Floating Dust & Particles"
            description="Renders airborne dust motes inside corridors when Balanced or High quality is active."
            value={graphics.particlesEnabled}
            onValueChange={(val) =>
              updateSetting('graphics', 'particlesEnabled', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-graphics-particles"
          />

          <SettingsToggleRow
            title="High-Contrast Wall Outlines"
            description="Boosts corridor edge contrast to aid visibility in low-light areas."
            value={graphics.highContrast}
            onValueChange={(val) =>
              updateSetting('graphics', 'highContrast', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-graphics-high-contrast"
          />
        </View>
      ) : null}

      {activeTab === 'gameplay' ? (
        <View style={styles.sectionStack} testID="settings-section-gameplay">
          <Text style={styles.sectionHeading}>Active Systems</Text>

          <SettingsToggleRow
            title="Cloud Autosave"
            description="Automatically writes campaign checkpoints to your dedicated cloud Autosave slot when enabled during active runs."
            value={gameplay.autosaveEnabled}
            onValueChange={(val) =>
              updateSetting('gameplay', 'autosaveEnabled', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-gameplay-autosave"
          />

          <SettingsToggleRow
            title="Reduced Motion"
            description="Shortens launch transitions and dampens secondary character & camera motion."
            value={gameplay.reducedMotion}
            onValueChange={(val) =>
              updateSetting('gameplay', 'reducedMotion', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-gameplay-reduced-motion"
          />

          <Text style={styles.sectionHeading}>Camera &amp; Perspective</Text>

          <SettingsSegmentedRow
            title="Camera Perspective"
            description="Switches between over-the-shoulder Third Person (default) and immersive First Person view."
            value={gameplay.cameraMode}
            options={CAMERA_MODE_OPTIONS}
            onValueChange={(val) =>
              updateSetting('gameplay', 'cameraMode', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-gameplay-camera-mode"
          />

          <SettingsSegmentedRow
            title="Third-Person Camera Mode"
            description="Chooses whether touch look orbits freely around your explorer (Free Look) or steers over-the-shoulder facing (Character Follow)."
            value={gameplay.thirdPersonCameraMode}
            options={THIRD_PERSON_CAMERA_OPTIONS}
            onValueChange={(val) =>
              updateSetting('gameplay', 'thirdPersonCameraMode', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-gameplay-third-person"
          />

          <SettingsSliderRow
            title="Vertical Field of View (FOV)"
            description="Sets base camera perspective angle (55°–85° in 5° steps)."
            value={gameplay.fieldOfView}
            min={55}
            max={85}
            step={5}
            formatValue={formatFovDegrees}
            onValueChange={(val) =>
              updateSetting('gameplay', 'fieldOfView', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-gameplay-fov"
          />

          <Text style={styles.sectionHeading}>
            Campaign & Horror Preferences
          </Text>

          <SettingsSegmentedRow
            title="Horror Director Intensity"
            description="Tunes atmospheric dread spikes, lighting flickers, and psychological anomalies."
            value={gameplay.scareIntensity}
            options={SCARE_INTENSITY_OPTIONS}
            onValueChange={(val) =>
              updateSetting('gameplay', 'scareIntensity', val)
            }
            scopeTag="Gameplay Pending"
            testID="setting-gameplay-scare-intensity"
          />

          <SettingsToggleRow
            title="Visual Scares & Anomalies"
            description="Enables spectral flickers and visual distortions in corridor events."
            value={gameplay.visualScaresEnabled}
            onValueChange={(val) =>
              updateSetting('gameplay', 'visualScaresEnabled', val)
            }
            scopeTag="Gameplay Pending"
            testID="setting-gameplay-visual-scares"
          />

          <SettingsToggleRow
            title="Wayfinder Objective Compass"
            description="Displays the minimap Wayfinder compass ring and allows directional objective hints toward Resonance Keycards and extraction."
            value={gameplay.wayfinderGuide}
            onValueChange={(val) =>
              updateSetting('gameplay', 'wayfinderGuide', val)
            }
            scopeTag="Live"
            scopeActive
            testID="setting-gameplay-wayfinder"
          />

          <SettingsToggleRow
            title="Camera Shake & Sway"
            description="Enables sprint head bob and heavy hazard impact tremor."
            value={gameplay.cameraShake}
            onValueChange={(val) =>
              updateSetting('gameplay', 'cameraShake', val)
            }
            scopeTag="Gameplay Pending"
            testID="setting-gameplay-camera-shake"
          />
        </View>
      ) : null}
    </>
  );

  const settingsBodyContent = (
    <View
      style={[
        styles.pageLayout,
        isCompactHeight && styles.pageLayoutCompact,
      ]}
      testID={isEmbedded ? 'settings-embedded-body' : undefined}
    >
          <SyncStatusStrip
            syncInfo={syncInfo}
            onRetrySync={retryCloudSync}
            isSyncing={isSyncing}
            compact={isCompactHeight}
          />

          {statusNotice ? (
            <View style={styles.noticeBox} testID="settings-status-notice">
              <Text style={styles.noticeText}>{statusNotice}</Text>
            </View>
          ) : null}

          {useTwoPane ? (
            <View style={styles.twoPaneSplit}>
              <View
                style={[styles.categoryRail, { width: railWidth }]}
                accessibilityRole="tablist"
                accessibilityLabel="Settings categories"
                testID="settings-category-rail"
              >
                <ScrollView
                  style={styles.railScroll}
                  contentContainerStyle={styles.railList}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                >
                  {SETTINGS_TABS.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <Pressable
                        key={tab.id}
                        onPress={() => handleSelectTab(tab.id)}
                        accessibilityRole="tab"
                        accessibilityLabel={tab.label}
                        accessibilityState={{ selected }}
                        testID={`settings-tab-${tab.id}`}
                        style={({ pressed }) => [
                          styles.railTabButton,
                          isCompactHeight && styles.railTabButtonCompact,
                          selected && styles.railTabButtonSelected,
                          pressed && !selected && styles.railTabButtonPressed,
                        ]}
                      >
                        <View
                          style={[
                            styles.railActiveAccent,
                            selected && styles.railActiveAccentVisible,
                          ]}
                        />
                        <View style={styles.railTabCopy}>
                          <Text
                            style={[
                              styles.railTabLabel,
                              selected && styles.railTabLabelSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {tab.label}
                          </Text>
                          {!isCompactHeight && TAB_SUBTITLES[tab.id] ? (
                            <Text
                              style={styles.railTabSublabel}
                              numberOfLines={1}
                            >
                              {TAB_SUBTITLES[tab.id]}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.railFooter}>
                  <Button
                    variant="ghost"
                    size="sm"
                    fullWidth
                    onPress={handleOpenResetConfirm}
                    testID="settings-restore-defaults-btn"
                  >
                    Restore Defaults
                  </Button>
                </View>
              </View>

              <ScrollView
                ref={contentScrollRef}
                style={styles.contentScroll}
                contentContainerStyle={styles.twoPaneScrollContent}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
                bounces={false}
                overScrollMode="never"
                testID="settings-content-scroll"
              >
                {activeSettingsContent}
              </ScrollView>
            </View>
          ) : (
            <View style={styles.narrowStack}>
              <View
                style={styles.narrowTabBar}
                accessibilityRole="tablist"
                accessibilityLabel="Settings categories"
                testID="settings-category-tabs"
              >
                {SETTINGS_TABS.map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <Pressable
                      key={tab.id}
                      onPress={() => handleSelectTab(tab.id)}
                      accessibilityRole="tab"
                      accessibilityLabel={tab.label}
                      accessibilityState={{ selected }}
                      testID={`settings-tab-${tab.id}`}
                      style={({ pressed }) => [
                        styles.narrowTabButton,
                        selected && styles.narrowTabButtonSelected,
                        pressed && !selected && styles.narrowTabButtonPressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.narrowTabLabel,
                          selected && styles.narrowTabLabelSelected,
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <ScrollView
                ref={contentScrollRef}
                style={styles.contentScroll}
                contentContainerStyle={styles.narrowScrollContent}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
                bounces={false}
                overScrollMode="never"
                testID="settings-content-scroll"
              >
                {activeSettingsContent}

                <View style={styles.narrowResetCard}>
                  <Text style={styles.narrowResetHint}>
                    Reset all Audio, Controls, Graphics, and Gameplay preferences back to factory defaults.
                  </Text>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={handleOpenResetConfirm}
                    testID="settings-restore-defaults-btn"
                  >
                    Restore Defaults
                  </Button>
                </View>
              </ScrollView>
            </View>
          )}
        </View>
  );

  return (
    <>
      {isEmbedded ? (
        settingsBodyContent
      ) : (
        <SubPageShell
          visible
          title="SETTINGS"
          subtitle="Preferences apply immediately and persist across sessions"
          onBack={handleClose}
          backLabel="Back"
          maxContentWidth={maxPageContentWidth}
          scrollable={false}
          testID="settings-page"
          backTestID="settings-back-btn"
          scrollTestID="settings-body"
        >
          {settingsBodyContent}
        </SubPageShell>
      )}

      {confirmResetVisible ? (
        <Modal
          visible
          onClose={() => setConfirmResetVisible(false)}
          title="RESTORE DEFAULTS"
          subtitle="Reset all categories to default values"
          size="sm"
          maxWidth={dialogMaxWidth}
          footer={
            <View style={styles.resetModalFooter} testID="settings-reset-confirm-bar">
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setConfirmResetVisible(false)}
                testID="settings-reset-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onPress={handleResetConfirmed}
                testID="settings-reset-confirm-btn"
              >
                Confirm Restore
              </Button>
            </View>
          }
          accessibilityLabel="Confirm Restore Default Settings"
          testID="settings-reset-confirm-modal"
        >
          <View style={styles.resetConfirmBox}>
            <Text style={styles.resetConfirmTitle}>
              Restore Default Settings?
            </Text>
            <Text style={styles.resetConfirmBody}>
              Restore all Audio, Controls, Graphics, and Gameplay settings to default values? Restored defaults save locally and synchronize to your signed-in account.
            </Text>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pageLayout: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    gap: SPACING[3],
  },
  pageLayoutCompact: {
    gap: SPACING[2],
  },
  syncStrip: {
    width: '100%',
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    gap: 5,
  },
  syncStripCompact: {
    paddingVertical: 6,
    paddingHorizontal: SPACING[2],
  },
  syncBoxSuccess: {
    backgroundColor: 'rgba(139, 195, 74, 0.1)',
    borderColor: 'rgba(139, 195, 74, 0.35)',
  },
  syncBoxWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  syncBoxError: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  syncBoxInfo: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  syncMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  syncSummaryPressable: {
    flex: 1,
    minWidth: 0,
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  syncDot: {
    width: 8,
    height: 8,
    borderRadius: RADII.full,
    flexShrink: 0,
  },
  syncDotSuccess: {
    backgroundColor: COLORS.exit,
  },
  syncDotWarning: {
    backgroundColor: COLORS.player,
  },
  syncDotError: {
    backgroundColor: COLORS.danger,
  },
  syncDotInfo: {
    backgroundColor: COLORS.cyan,
  },
  syncDotNeutral: {
    backgroundColor: COLORS.textMuted,
  },
  syncTitle: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  syncTitleSuccess: {
    color: COLORS.exit,
  },
  syncTitleWarning: {
    color: COLORS.warningText,
  },
  syncTitleError: {
    color: COLORS.errorText,
  },
  syncTitleInfo: {
    color: COLORS.textPrimary,
  },
  syncChevronHint: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
    marginLeft: 'auto',
  },
  syncDetail: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  syncDetailMuted: {
    color: COLORS.textSecondary,
  },
  syncDetailWarning: {
    color: COLORS.warningText,
  },
  syncDetailError: {
    color: COLORS.errorText,
  },
  noticeBox: {
    paddingVertical: 7,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: 'rgba(139, 195, 74, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(139, 195, 74, 0.45)',
  },
  noticeText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12.5,
    color: COLORS.exit,
    includeFontPadding: false,
  },
  twoPaneSplit: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    flexDirection: 'row',
    gap: SPACING[4],
  },
  categoryRail: {
    flexShrink: 0,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.md,
    padding: SPACING[2],
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  railScroll: {
    flex: 1,
    minHeight: 0,
  },
  railList: {
    gap: 6,
  },
  railTabButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingVertical: 8,
    paddingRight: SPACING[2],
    paddingLeft: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  railTabButtonCompact: {
    minHeight: 38,
    paddingVertical: 6,
  },
  railTabButtonSelected: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.playerBorder,
  },
  railTabButtonPressed: {
    backgroundColor: COLORS.bgChamber,
    borderColor: COLORS.borderStone,
  },
  railActiveAccent: {
    width: 3,
    alignSelf: 'stretch',
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  railActiveAccentVisible: {
    backgroundColor: COLORS.player,
  },
  railTabCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  railTabLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  railTabLabelSelected: {
    color: COLORS.player,
  },
  railTabSublabel: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  railFooter: {
    flexShrink: 0,
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  narrowStack: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    gap: SPACING[3],
  },
  narrowTabBar: {
    flexShrink: 0,
    flexDirection: 'row',
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.sm,
    padding: 3,
    gap: 4,
  },
  narrowTabButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 6,
  },
  narrowTabButtonSelected: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.player,
  },
  narrowTabButtonPressed: {
    backgroundColor: COLORS.bgChamber,
  },
  narrowTabLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlign: 'center',
  },
  narrowTabLabelSelected: {
    color: COLORS.player,
  },
  contentScroll: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
  twoPaneScrollContent: {
    paddingRight: SPACING[1],
    paddingBottom: SPACING[4],
  },
  narrowScrollContent: {
    gap: SPACING[4],
    paddingBottom: SPACING[4],
  },
  narrowResetCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
  },
  narrowResetHint: {
    flex: 1,
    minWidth: 180,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  sectionStack: {
    gap: SPACING[3],
  },
  sectionHeading: {
    marginTop: SPACING[1],
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: COLORS.player,
    includeFontPadding: false,
  },
  infoPanel: {
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.sm,
    padding: SPACING[3],
    gap: SPACING[3],
  },
  infoPanelHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  infoPanelHeaderText: {
    flex: 1,
    minWidth: 200,
    gap: 4,
  },
  infoPanelTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  infoPanelBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  bindingsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  bindingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    flexBasis: 185,
    flexGrow: 1,
    minWidth: 0,
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  bindingItemSingleCol: {
    flexBasis: '100%',
  },
  bindingLabel: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  bindingKey: {
    flexShrink: 0,
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    color: COLORS.player,
    includeFontPadding: false,
  },
  resetConfirmBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    gap: 6,
  },
  resetConfirmTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  resetConfirmBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  resetModalFooter: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING[2],
  },
});
