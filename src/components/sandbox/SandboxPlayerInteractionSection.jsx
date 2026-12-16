import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Button from '../common/Button';
import { useSettingsOptional } from '../../context/SettingsContext';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  DEFAULT_MAX_BATTERY,
  FLASHLIGHT_DRAIN_RATE_PER_SEC,
  FLASHLIGHT_LOW_BATTERY_THRESHOLD,
  FLASHLIGHT_RECHARGE_RATE_PER_SEC,
  HIDING_EXPOSURE_DECAY_RATE,
  INITIAL_FLASHLIGHT_ACTIVE,
} from '../../game/mechanics/flashlightConfig';
import {
  FLARE_AMMO_PICKUP_REWARD,
  FLARE_FIRE_COOLDOWN_SEC,
  FLARE_PROJECTILE_MAX_DISTANCE,
  FLARE_PROJECTILE_SPEED,
  FLARE_RELOAD_COMMIT_PROGRESS,
  FLARE_RELOAD_DURATION_SEC,
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  resolveEnemyIncapacitationDuration,
} from '../../game/mechanics/flareGunConfig';
import {
  CAMERA_MODES,
  DEFAULT_CONTROL_SETTINGS,
  DEFAULT_GAMEPLAY_SETTINGS,
  THIRD_PERSON_CAMERA_MODES,
} from '../../utils/persistence';
import {
  ACCESSIBILITY_DEFAULTS,
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import {
  formatFovDegrees,
  formatSensitivity,
} from '../settings/settingsConfig';

/**
 * Authoritative Android runtime constants grounded in `PlayerController`,
 * `CameraRig`, `renderConfig`, `flashlightConfig`, `flareGunConfig`,
 * `gameReducer`, and `HidingSpotManager`.
 *
 * Displayed read-only so developers have exact runtime specs without inventing
 * unsupported Sandbox stat sliders or world-object overrides.
 */
export const PLAYER_INTERACTION_BASELINE_SPECS = Object.freeze({
  movement: Object.freeze({
    walkSpeedMps: 5.5,
    sprintSpeedMps: 9.0,
    collisionRadiusM: 0.75,
    maxStamina: 100,
    staminaDrainPerSec: 32,
    staminaRegenPerSec: 42,
    recoveryDelaySec: 0.7,
    exhaustionThreshold: 35,
  }),
  camera: Object.freeze({
    firstPersonEyeHeightM: 1.65,
    firstPersonForwardOffsetM: 0.095,
    thirdPersonDistancesM: Object.freeze({ close: 2.4, medium: 4.2, far: 6.2 }),
    thirdPersonHeightM: 2.2,
    thirdPersonShoulderOffsetM: 0.45,
    modeTransitionSec: 0.35,
  }),
  health: Object.freeze({
    startingHp: 100,
    maxHp: 100,
    postHitImmunitySec: 1.1,
  }),
  flashlight: Object.freeze({
    startsActive: INITIAL_FLASHLIGHT_ACTIVE,
    maxBattery: DEFAULT_MAX_BATTERY,
    drainPerSec: FLASHLIGHT_DRAIN_RATE_PER_SEC,
    rechargePerSec: FLASHLIGHT_RECHARGE_RATE_PER_SEC,
    lowBatteryFlickerPct: FLASHLIGHT_LOW_BATTERY_THRESHOLD,
    hidingExposureDecayPerSec: HIDING_EXPOSURE_DECAY_RATE,
  }),
  flareGun: Object.freeze({
    startingAmmo: STARTING_FLARE_AMMO,
    maxAmmo: MAX_FLARE_AMMO,
    pickupReward: FLARE_AMMO_PICKUP_REWARD,
    fireCooldownSec: FLARE_FIRE_COOLDOWN_SEC,
    reloadDurationSec: FLARE_RELOAD_DURATION_SEC,
    reloadCommitPct: Math.round(FLARE_RELOAD_COMMIT_PROGRESS * 100),
    projectileSpeedMps: FLARE_PROJECTILE_SPEED,
    projectileRangeM: FLARE_PROJECTILE_MAX_DISTANCE,
    level1IncapStandardSec: resolveEnemyIncapacitationDuration('wraith', 1),
    level1IncapRevenantSec: resolveEnemyIncapacitationDuration('revenant', 1),
  }),
  hidingInteraction: Object.freeze({
    triggerRadiusRangeLabel: '2.25m – 2.45m',
    interactDebounceMs: 180,
    reenterCooldownRangeLabel: '0.35s – 1.10s',
    compromisedCooldownRangeLabel: '2.5s – 3.5s',
    visibilityRule: 'Blocks wall-occluded prompts and active-threat entry.',
  }),
});

/**
 * Explicit list of player/interaction overrides NOT supported in Android
 * Sandbox config/runtime (kept read-only as boundary documentation rather than
 * inventing unsupported sliders or duplicating other Sandbox categories).
 */
export const UNSUPPORTED_PLAYER_INTERACTION_FEATURES = Object.freeze([
  Object.freeze({
    id: 'stat_multipliers',
    label: 'Player Speed / Stamina / HP / Torch / Flare Multipliers & God Mode',
    reason:
      'Neither Web Sandbox nor Android Sandbox exposes player stat multipliers, infinite stamina/battery/ammo, or invincibility toggles in sandboxConfig.js.',
  }),
  Object.freeze({
    id: 'spawn_override',
    label: 'Custom Player Spawn Cell / Facing Yaw Override',
    reason:
      'Player spawn always uses maze.start with automatic corridor clearance and starting yaw facing.',
  }),
  Object.freeze({
    id: 'per_sandbox_settings_fork',
    label: 'Per-Sandbox Camera / Touch Control Fork',
    reason:
      'Camera perspective, FOV, touch sensitivity, invert-Y, haptics, reduced motion, and wayfinder visibility come from global SettingsContext to avoid diverging from or mutating Adventure settings.',
  }),
  Object.freeze({
    id: 'dev_brightness',
    label: 'Non-Production Dev Brightness Boost',
    reason:
      'Web Sandbox HUD exposes an extra visibility override on MazeSceneEngine; Android NativeSceneSession does not yet provide a brightness override.',
  }),
  Object.freeze({
    id: 'hazard_repair',
    label: 'Interactive Hazard Repairs',
    reason:
      'Facility hazards are not yet implemented in the Android runtime (ANDROID_SANDBOX_CAPABILITIES.categories.hazards.supported = false).',
  }),
]);

function formatPerspectiveLabel(cameraMode, thirdPersonMode) {
  if (cameraMode === CAMERA_MODES.FIRST_PERSON) {
    return 'First Person (1P)';
  }
  const tpSuffix =
    thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
      ? 'Free Look'
      : 'Character Follow';
  return `Third Person (3P · ${tpSuffix})`;
}

function formatTouchControlsLabel(mode) {
  if (mode === 'always') return 'Always On';
  if (mode === 'off') return 'Hidden (Off)';
  return 'Auto';
}

/**
 * Pure read-only formatter deriving active device camera, look, and touch
 * interaction summary from global `SettingsContext` values (never mutates
 * `sandboxConfig` or `SettingsContext`).
 */
export function resolveDevicePlayerSettingsSummary(deviceSettings = null) {
  const gameplay = deviceSettings?.gameplay || {};
  const controls = deviceSettings?.controls || {};

  const cameraMode =
    gameplay.cameraMode || DEFAULT_GAMEPLAY_SETTINGS.cameraMode;
  const thirdPersonCameraMode =
    gameplay.thirdPersonCameraMode ||
    DEFAULT_GAMEPLAY_SETTINGS.thirdPersonCameraMode;
  const rawFov = Number(gameplay.fieldOfView);
  const fieldOfView = Number.isFinite(rawFov)
    ? rawFov
    : DEFAULT_GAMEPLAY_SETTINGS.fieldOfView;
  const touchControls =
    controls.touchControls || DEFAULT_CONTROL_SETTINGS.touchControls;
  const rawSensitivity = Number(controls.touchLookSensitivity);
  const touchLookSensitivity = Number.isFinite(rawSensitivity)
    ? rawSensitivity
    : DEFAULT_CONTROL_SETTINGS.touchLookSensitivity;

  const invertY =
    controls.invertY !== undefined
      ? Boolean(controls.invertY)
      : DEFAULT_CONTROL_SETTINGS.invertY;
  const touchHaptics =
    controls.touchHaptics !== undefined
      ? Boolean(controls.touchHaptics)
      : DEFAULT_CONTROL_SETTINGS.touchHaptics;
  const cameraShake =
    gameplay.cameraShake !== undefined
      ? Boolean(gameplay.cameraShake)
      : DEFAULT_GAMEPLAY_SETTINGS.cameraShake;
  const reducedMotion =
    gameplay.reducedMotion !== undefined
      ? Boolean(gameplay.reducedMotion)
      : DEFAULT_GAMEPLAY_SETTINGS.reducedMotion;
  const wayfinderGuide =
    gameplay.wayfinderGuide !== undefined
      ? Boolean(gameplay.wayfinderGuide)
      : DEFAULT_GAMEPLAY_SETTINGS.wayfinderGuide;

  return {
    cameraMode,
    thirdPersonCameraMode,
    fieldOfView,
    touchControls,
    touchLookSensitivity,
    deviceCameraLabel: formatPerspectiveLabel(cameraMode, thirdPersonCameraMode),
    deviceFovLabel: formatFovDegrees(fieldOfView),
    touchControlsLabel: formatTouchControlsLabel(touchControls),
    touchSensitivityLabel: formatSensitivity(touchLookSensitivity),
    invertY,
    touchHaptics,
    cameraShake,
    reducedMotion,
    wayfinderGuide,
  };
}

/**
 * Reusable Android Sandbox Player & Interaction section (Prompt 07/10).
 *
 * Strictly scoped to Player & Interaction truth:
 * - Never exposes environmental-object or collectible controls.
 * - Never mutates `sandboxConfig` or `SettingsContext`.
 * - Displays read-only global device camera/touch bindings from `SettingsContext`
 *   (with optional `onOpenSettings` navigation callback), authoritative Android
 *   player/torch/flare/hiding runtime specifications, and explicit exclusions.
 */
export default function SandboxPlayerInteractionSection({
  disabled = false,
  loading = false,
  runtimePlayerStatus = null,
  onOpenSettings = null,
  compact: compactProp,
  testID = 'sandbox-player-interaction-section',
}) {
  const settingsCtx = useSettingsOptional();
  const { stableHeight } = useKeyboardMetrics();
  const isCompact =
    compactProp !== undefined
      ? Boolean(compactProp)
      : stableHeight > 0 && stableHeight < 460;
  const isLocked = Boolean(disabled || loading);

  const deviceSummary = useMemo(
    () =>
      resolveDevicePlayerSettingsSummary({
        gameplay: settingsCtx?.gameplay,
        controls: settingsCtx?.controls,
      }),
    [settingsCtx?.gameplay, settingsCtx?.controls]
  );

  const [showSpecsPanel, setShowSpecsPanel] = useState(true);
  const [showBoundaryNotes, setShowBoundaryNotes] = useState(true);

  const toggleSpecsPanel = useCallback(() => {
    setShowSpecsPanel((prev) => !prev);
  }, []);

  const toggleBoundaryNotes = useCallback(() => {
    setShowBoundaryNotes((prev) => !prev);
  }, []);

  return (
    <View
      style={[styles.sectionRoot, isCompact && styles.sectionRootCompact]}
      testID={testID}
    >
      {/* Header */}
      <View style={styles.headerBlock}>
        <View style={styles.titleRow}>
          <Text style={styles.sectionTitle}>Player &amp; Interaction</Text>
          <View style={[styles.statusPill, styles.statusPillInfo]}>
            <Text style={[styles.statusPillText, styles.statusPillTextInfo]}>
              Read-Only Runtime Scope
            </Text>
          </View>
        </View>
        <Text style={styles.sectionSubtitle}>
          Sandbox runs on the standard Android player, camera, torch, flare gun,
          and hiding interaction runtime alongside your global device settings.
          No per-Sandbox stat multipliers or world-object toggles live here.
        </Text>
      </View>

      {/* Live Global Device Camera, Look & Touch Bindings (Read-Only) */}
      <View style={styles.deviceCard} testID="player-device-settings-card">
        <View style={styles.deviceHeaderRow}>
          <View style={styles.deviceHeaderCopy}>
            <Text style={styles.groupTitle}>
              Active Device Camera &amp; Touch Controls
            </Text>
            <Text style={styles.deviceSubtitle}>
              Read directly from global SettingsContext (shared with Adventure
              mode; never stored inside Sandbox presets). First/Third Person and
              3P camera distance can also switch live in the gameplay HUD.
            </Text>
          </View>
          {typeof onOpenSettings === 'function' ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={onOpenSettings}
              disabled={isLocked}
              testID="player-interaction-open-settings-button"
            >
              Device Settings
            </Button>
          ) : null}
        </View>

        <View style={styles.metricsRow}>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Perspective</Text>
            <Text style={styles.metricValue}>
              {deviceSummary.deviceCameraLabel}
            </Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Field of View</Text>
            <Text style={styles.metricValue}>{deviceSummary.deviceFovLabel}</Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Touch Controls</Text>
            <Text style={styles.metricValue}>
              {deviceSummary.touchControlsLabel}
            </Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Look Sensitivity</Text>
            <Text style={styles.metricValue}>
              {deviceSummary.touchSensitivityLabel}
              {deviceSummary.invertY ? ' (Invert Y)' : ''}
            </Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Haptics / Motion</Text>
            <Text style={styles.metricValue}>
              {deviceSummary.touchHaptics ? 'Haptics ON' : 'Haptics OFF'} ·{' '}
              {deviceSummary.reducedMotion ? 'Reduced Motion' : 'Full Motion'}
              {deviceSummary.cameraShake ? '' : ' · Shake OFF'}
            </Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricLabel}>Wayfinder Guide</Text>
            <Text style={styles.metricValue}>
              {deviceSummary.wayfinderGuide ? 'Enabled' : 'Hidden'}
            </Text>
          </View>
        </View>
      </View>

      {/* Authoritative Android Player & Interaction Runtime Specs (Collapsible) */}
      <View style={styles.specsContainer}>
        <Pressable
          onPress={toggleSpecsPanel}
          accessibilityRole="button"
          accessibilityLabel={`${showSpecsPanel ? 'Hide' : 'Show'} Android player and interaction runtime specs`}
          accessibilityState={{ expanded: showSpecsPanel }}
          testID="player-interaction-specs-toggle"
          style={({ pressed }) => [
            styles.specsHeaderRow,
            pressed && styles.specsHeaderPressed,
          ]}
        >
          <View style={styles.specsHeaderTitleGroup}>
            <Text style={styles.specsHeading}>
              Android Player &amp; Interaction Runtime Specs
            </Text>
            <Text style={styles.specsControllerTag}>
              PlayerController · CameraRig · flashlightConfig · flareGunConfig ·
              HidingSpotManager
            </Text>
          </View>
          <Text style={styles.chevronText}>
            {showSpecsPanel ? 'Collapse' : 'Expand'}
          </Text>
        </Pressable>

        {showSpecsPanel ? (
          <View style={styles.specsBody}>
            <View style={styles.specRowsList}>
              <View style={styles.specLine}>
                <Text style={styles.specKey}>Movement &amp; Stamina</Text>
                <Text style={styles.specVal}>
                  Walk{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.movement.walkSpeedMps.toFixed(
                    1
                  )}{' '}
                  m/s · Sprint{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.movement.sprintSpeedMps.toFixed(
                    1
                  )}{' '}
                  m/s · Radius{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.movement.collisionRadiusM.toFixed(
                    2
                  )}
                  m · Stamina{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.movement.maxStamina} (-
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.movement
                      .staminaDrainPerSec
                  }
                  /s sprint, +
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.movement
                      .staminaRegenPerSec
                  }
                  /s regen after{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.movement.recoveryDelaySec}
                  s, exhaust unlock &ge;{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.movement
                      .exhaustionThreshold
                  }
                  ).
                </Text>
              </View>
              <View style={styles.specLine}>
                <Text style={styles.specKey}>Camera Rig Framing</Text>
                <Text style={styles.specVal}>
                  1P eye{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.camera
                      .firstPersonEyeHeightM
                  }
                  m (+
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.camera
                      .firstPersonForwardOffsetM
                  }
                  m forward) · 3P presets{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.camera
                      .thirdPersonDistancesM.close
                  }
                  m /{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.camera
                      .thirdPersonDistancesM.medium
                  }
                  m /{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.camera
                      .thirdPersonDistancesM.far
                  }
                  m ({PLAYER_INTERACTION_BASELINE_SPECS.camera.thirdPersonHeightM}
                  m height,{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.camera
                      .thirdPersonShoulderOffsetM
                  }
                  m shoulder offset) ·{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.camera.modeTransitionSec}s
                  mode blend with swept wall collision.
                </Text>
              </View>
              <View style={styles.specLine}>
                <Text style={styles.specKey}>Health &amp; Hit Window</Text>
                <Text style={styles.specVal}>
                  Starts at{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.health.startingHp}/
                  {PLAYER_INTERACTION_BASELINE_SPECS.health.maxHp} HP with{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.health.postHitImmunitySec}
                  s post-hit immunity; non-lethal hit cancels hiding entry or
                  forces eject.
                </Text>
              </View>
              <View style={styles.specLine}>
                <Text style={styles.specKey}>Torch / Flashlight</Text>
                <Text style={styles.specVal}>
                  Starts{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flashlight.startsActive
                    ? 'ON'
                    : 'OFF'}{' '}
                  with{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flashlight.maxBattery}%
                  battery (-
                  {PLAYER_INTERACTION_BASELINE_SPECS.flashlight.drainPerSec}/s
                  active, +
                  {PLAYER_INTERACTION_BASELINE_SPECS.flashlight.rechargePerSec}
                  /s off, flicker &lt;{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.flashlight
                      .lowBatteryFlickerPct
                  }
                  %). Leaving torch ON while concealed leaks cover (+
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.flashlight
                      .hidingExposureDecayPerSec
                  }
                  /s exposure decay).
                </Text>
              </View>
              <View style={styles.specLine}>
                <Text style={styles.specKey}>Break-Action Flare Gun</Text>
                <Text style={styles.specVal}>
                  Starts loaded with{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flareGun.startingAmmo}/
                  {PLAYER_INTERACTION_BASELINE_SPECS.flareGun.maxAmmo} rounds ·{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flareGun.fireCooldownSec}s
                  cooldown ·{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flareGun.reloadDurationSec}
                  s reload (commits at{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flareGun.reloadCommitPct}
                  %) ·{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.flareGun
                      .projectileSpeedMps
                  }{' '}
                  m/s /{' '}
                  {PLAYER_INTERACTION_BASELINE_SPECS.flareGun.projectileRangeM}m
                  range. Incapacitates Wraith/Phantom{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.flareGun
                      .level1IncapStandardSec
                  }
                  s, Revenant{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.flareGun
                      .level1IncapRevenantSec
                  }
                  s (Level 1). Blocked while hiding or during elevator rides.
                </Text>
              </View>
              <View style={styles.specLine}>
                <Text style={styles.specKey}>Hiding Interaction</Text>
                <Text style={styles.specVal}>
                  Trigger radius{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.hidingInteraction
                      .triggerRadiusRangeLabel
                  }{' '}
                  ·{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.hidingInteraction
                      .interactDebounceMs
                  }
                  ms debounce ·{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.hidingInteraction
                      .reenterCooldownRangeLabel
                  }{' '}
                  re-enter ·{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.hidingInteraction
                      .compromisedCooldownRangeLabel
                  }{' '}
                  compromised cooldown.{' '}
                  {
                    PLAYER_INTERACTION_BASELINE_SPECS.hidingInteraction
                      .visibilityRule
                  }
                </Text>
              </View>
            </View>
          </View>
        ) : null}
      </View>

      {/* Unsupported Player & Sandbox Overrides (Collapsible) */}
      <View style={styles.specsContainer}>
        <Pressable
          onPress={toggleBoundaryNotes}
          accessibilityRole="button"
          accessibilityLabel={`${showBoundaryNotes ? 'Hide' : 'Show'} unsupported player and Sandbox overrides`}
          accessibilityState={{ expanded: showBoundaryNotes }}
          testID="player-interaction-boundaries-toggle"
          style={({ pressed }) => [
            styles.specsHeaderRow,
            pressed && styles.specsHeaderPressed,
          ]}
        >
          <View style={styles.specsHeaderTitleGroup}>
            <Text style={styles.specsHeading}>
              Unsupported Player &amp; Sandbox Overrides
            </Text>
            <Text style={styles.specsControllerTag}>
              Explicitly excluded (no unsupported toggles or sliders)
            </Text>
          </View>
          <Text style={styles.chevronText}>
            {showBoundaryNotes ? 'Collapse' : 'Expand'}
          </Text>
        </Pressable>

        {showBoundaryNotes ? (
          <View style={styles.specsBody}>
            <View style={styles.specRowsList}>
              {UNSUPPORTED_PLAYER_INTERACTION_FEATURES.map((entry) => (
                <View key={entry.id} style={styles.specLine}>
                  <Text style={styles.specKey}>{entry.label}</Text>
                  <Text style={styles.specVal}>{entry.reason}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      {/* Optional Host Runtime Player Telemetry Callout */}
      {runtimePlayerStatus &&
      typeof runtimePlayerStatus.message === 'string' ? (
        <View
          style={[
            styles.callout,
            runtimePlayerStatus.level === 'error'
              ? styles.calloutError
              : runtimePlayerStatus.level === 'warning'
                ? styles.calloutWarning
                : styles.calloutInfo,
          ]}
          testID="player-interaction-runtime-status-callout"
        >
          <Text style={styles.calloutTitle}>Runtime Player Status</Text>
          <Text
            style={
              runtimePlayerStatus.level === 'error'
                ? styles.calloutErrorText
                : runtimePlayerStatus.level === 'warning'
                  ? styles.calloutWarningText
                  : styles.calloutInfoText
            }
          >
            {runtimePlayerStatus.message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionRoot: {
    gap: SPACING[4],
  },
  sectionRootCompact: {
    gap: SPACING[3],
  },
  headerBlock: {
    gap: SPACING[1],
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  sectionTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.lg,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sectionSubtitle: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: 20,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  statusPill: {
    paddingVertical: 4,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  statusPillInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  statusPillText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  statusPillTextInfo: {
    color: COLORS.cyan,
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.display.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  deviceCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: SPACING[3],
  },
  deviceHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  deviceHeaderCopy: {
    flex: 1,
    minWidth: 210,
    gap: 4,
  },
  deviceSubtitle: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  metricTile: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 130,
    padding: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: 2,
  },
  metricLabel: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10,
    textTransform: 'uppercase',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  metricValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  specsContainer: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    overflow: 'hidden',
  },
  specsHeaderRow: {
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  specsHeaderPressed: {
    backgroundColor: COLORS.bgElevatedHover,
  },
  specsHeaderTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  specsHeading: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  specsControllerTag: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  chevronText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    textTransform: 'uppercase',
    color: COLORS.player,
    includeFontPadding: false,
  },
  specsBody: {
    padding: SPACING[3],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
    gap: SPACING[2],
  },
  specRowsList: {
    gap: SPACING[2],
  },
  specLine: {
    gap: 2,
  },
  specKey: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    textTransform: 'uppercase',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  specVal: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  callout: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 4,
  },
  calloutError: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  calloutWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  calloutInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  calloutTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  calloutErrorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17.5,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  calloutWarningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17.5,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  calloutInfoText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17.5,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
});
