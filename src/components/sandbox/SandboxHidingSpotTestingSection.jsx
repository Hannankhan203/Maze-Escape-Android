import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  ACCESSIBILITY_DEFAULTS,
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { PLACEMENT_PREFERENCE_REGISTRY } from '../../game/generation/placementPreferences';
import {
  ALL_HIDING_SPOT_TYPES,
  HIDING_SPOT_CONFIG,
  HIDING_SPOT_TYPES,
} from '../../game/mechanics/hidingConfig';
import {
  SANDBOX_CATEGORIES,
  SANDBOX_CATEGORY_IDS,
  SANDBOX_GLOBAL_LIMITS,
  getItemQuantityLimits,
  getSandboxCategorySummary,
  getSupportedPlacementPreferences,
  normalizeSandboxConfig,
  setCategoryAllEnabled,
  setItemPlacementPreference,
  setItemQuantity,
  setSandboxAllowFallback,
  toggleSandboxItem,
  validateSandboxConfig,
} from '../../game/sandbox/sandboxConfig';

const HIDING_SPOTS_CATEGORY_META = SANDBOX_CATEGORIES.find(
  (category) => category.id === SANDBOX_CATEGORY_IDS.HIDING_SPOTS
);

const HIDING_SPOT_CATALOG_ITEMS = Object.freeze(
  HIDING_SPOTS_CATEGORY_META?.items || []
);

const HIDING_SPOT_ID_SET = new Set(
  HIDING_SPOT_CATALOG_ITEMS.map((item) => item.id)
);

const EMPTY_MAP = Object.freeze({});
const EMPTY_LIST = Object.freeze([]);

const ENCLOSURE_LABELS = Object.freeze({
  enclosed: 'Enclosed',
  elevated: 'Elevated',
  crouched: 'Crouched',
  recessed: 'Recessed',
  semi_enclosed: 'Semi-Enclosed',
});

const TOPOLOGY_LABELS = Object.freeze({
  straight: 'Straight corridor',
  corner: 'Corner turn',
  dead_end: 'Dead end',
  t_junction: 'T-junction',
});

/**
 * Authoritative runtime & controller behavioral notes for each of the 8 Android
 * hiding-spot implementations, verified against `hidingConfig.js`,
 * `hidingSpotPlacement.js`, `HidingSpotAgent.js`, `HidingSpotManager.js`,
 * `HidingControllerEngineBridge.js`, `NativeSceneSession.js`, and all 8
 * `src/game/three/hiding/*HidingController.js` controllers.
 */
const CONTROLLER_BEHAVIOR_NOTES = Object.freeze({
  [HIDING_SPOT_TYPES.METAL_CUPBOARD]: Object.freeze({
    controllerName: 'MetalCupboardHidingController',
    doorOrCoverMechanic: 'Hinged locker door swings open during entry/exit and latches shut while concealed.',
    colliderRule: 'Solid OBB when empty (`blocksWhenEmpty`); enemy-passable during occupancy/transition.',
    cameraBehavior: 'Constrained interior peep look arc; 3P doorway cutaway (0.30 opacity) when looking inside.',
    damageInterruption: 'Non-lethal hit during entry cancels cleanly back to entry anchor; while concealed forces eject.',
    specialPrerequisite: 'Requires adjacent backing wall and >= 1.92m unobstructed corridor passability.',
  }),
  [HIDING_SPOT_TYPES.ELEVATED_PLATFORM]: Object.freeze({
    controllerName: 'ElevatedPlatformHidingController',
    doorOrCoverMechanic: 'Vertical ladder/ledge haul to catwalk deck (+1.88m elevation) with prone crouch.',
    colliderRule: 'Solid OBB when empty (`blocksWhenEmpty`); suppresses empty OBB while climbing/mounted.',
    cameraBehavior: '360-degree overhead look (`yawHalfArc: null`) with `suppressVerticalGrounding: true`.',
    damageInterruption: 'Non-lethal hit during climb cancels cleanly to ground entry anchor; while perched triggers drop exit.',
    specialPrerequisite: 'Elevated +1.88m vertical mount suppresses floor grounding; enemies on ground cannot collide with perched OBB.',
  }),
  [HIDING_SPOT_TYPES.PIPE_CRAWLSPACE]: Object.freeze({
    controllerName: 'PipeCrawlspaceHidingController',
    doorOrCoverMechanic: 'Parts hanging vinyl curtain strip plane (y = 1.335m) to crawl under low pipes (1.10m clearance).',
    colliderRule: 'Solid OBB when empty (`blocksWhenEmpty`); enemy-only collision suppressed while occupied/entering.',
    cameraBehavior: 'Wide crouched under-pipe look arc (+/-0.52 rad*pi); 3P curtain/pipe cutaway during concealment.',
    damageInterruption: 'Non-lethal hit during crawl-in cancels to corridor anchor; lethal or forced eject exits past curtain.',
    specialPrerequisite: 'Full crouch pose (`crouchWeight: 1.0`, eye height 0.72m) beneath overhead pipe geometry.',
  }),
  [HIDING_SPOT_TYPES.MACHINERY_HIDING]: Object.freeze({
    controllerName: 'MachineryHidingController',
    doorOrCoverMechanic: 'Releases turbine bay latch and hinged inspection hatch to slip inside compressor deck (+0.12m).',
    colliderRule: 'Solid OBB when empty (`blocksWhenEmpty`); enemy-passable when occupied. Hides 3P player mesh.',
    cameraBehavior: 'Louver slot peep look (`yawHalfArc +/-0.40pi`); `suppressVerticalGrounding: true`; 3P side-offset cutaway avoids turbine.',
    damageInterruption: 'Non-lethal hit during entry cancels back to corridor anchor; forced eject pushes out through hatch.',
    specialPrerequisite: 'Sandbox catalog ID `machinery_hiding` maps to `Compressor Housing` in `hidingConfig.js`; shortest hold timer (18s).',
  }),
  [HIDING_SPOT_TYPES.WALL_ALCOVE]: Object.freeze({
    controllerName: 'WallAlcoveHidingController',
    doorOrCoverMechanic: 'No moving door; steps sideways into recessed concrete bay (0.32m depth) with subtle crouch.',
    colliderRule: 'Non-blocking when empty (`blocksWhenEmpty: false`) so corridors stay walkable until occupied.',
    cameraBehavior: 'Tightest constrained look arc (`+/-0.34pi`), forward 1P offset (+0.11m), and 3P front inspection orbit.',
    damageInterruption: 'Non-lethal hit during step-in cancels immediately to anchor; forced eject steps into corridor.',
    specialPrerequisite: 'Semi-open recess exposes player to enemy `closeDiscoveryRadius` (2.15m) if enemy inspects up close.',
  }),
  [HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS]: Object.freeze({
    controllerName: 'HeavyCurtainsHidingController',
    doorOrCoverMechanic: 'Spring-driven bilateral vinyl curtain strips part (0.14m peep slit when concealed, wider when exiting).',
    colliderRule: 'Non-blocking when empty (`blocksWhenEmpty: false`); blocks enemy vision (`blocksVision: true`).',
    cameraBehavior: 'Peep-slit look arc (`+/-0.36pi`); 3P applies 0.35 curtain cutaway opacity; very quiet entry (1.6m range).',
    damageInterruption: 'Non-lethal hit during slip-in cancels to anchor; forced exit triggers loud curtain rail clatter (5.5m).',
    specialPrerequisite: 'Vinyl strips do not stop close inspection (`closeDiscoveryRadius: 1.85m`); flashlight leaks through slit.',
  }),
  [HIDING_SPOT_TYPES.FLOOR_HATCH]: Object.freeze({
    controllerName: 'FloorHatchHidingController',
    doorOrCoverMechanic: 'Counterbalanced steel lid opens while descending ladder into -1.24m recessed pit, closes to 0.18 1P peep.',
    colliderRule: 'Non-blocking when empty (`blocksWhenEmpty: false`); requires matching `floorHatchCutouts` in maze floor.',
    cameraBehavior: '360-degree upward pit look (`yawHalfArc: null`, `maxPitch: +0.85 rad`); `suppressVerticalGrounding: true`; 3P 0.28 cutaway.',
    damageInterruption: 'Unique mid-entry interruption: non-lethal damage while descending triggers smooth `_interruptEntryToFastExit()` ladder climb-out.',
    specialPrerequisite: 'Deepest vertical offset (-1.24m) and depends on procedural `floorHatchCutouts` floor mesh alignment.',
  }),
  [HIDING_SPOT_TYPES.STORAGE_SHELVES]: Object.freeze({
    controllerName: 'StorageShelvesHidingController',
    doorOrCoverMechanic: 'Lifts rear tarpaulin flap (`tarpPivotLocal y = 1.36m`) to crouch behind steel storage racks (1.355m mid-shelf).',
    colliderRule: 'Solid OBB when empty (`blocksWhenEmpty`); enemy-passable during occupancy; blocks enemy line-of-sight.',
    cameraBehavior: 'Widest directional crouched arc (`+/-0.56pi`); full crouch (`crouchWeight: 1.0`); 3P 0.28 cutaway opacity.',
    damageInterruption: 'Non-lethal hit during duck-in cancels to entry anchor; forced eject drops tarp loudly (6.8m).',
    specialPrerequisite: 'Subject to `closeDiscoveryRadius` (1.95m) if patrolling enemy searches immediately beside racks.',
  }),
});

function formatYawArcLabel(yawHalfArc) {
  if (yawHalfArc === null || yawHalfArc === undefined) {
    return '360 deg Free Look';
  }
  const halfDeg = Math.round((yawHalfArc * 180) / Math.PI);
  return `+/-${halfDeg} deg constrained`;
}

function formatOffsetLabel(yOffset) {
  if (!Number.isFinite(yOffset) || Math.abs(yOffset) < 0.01) {
    return '0.00m (Floor)';
  }
  const sign = yOffset > 0 ? '+' : '';
  return `${sign}${yOffset.toFixed(2)}m${yOffset > 0 ? ' (Elevated)' : ' (Pit)'}`;
}

/**
 * Builds combined catalog + mechanics + controller runtime metadata for a hiding spot.
 */
export function getHidingSpotTestingSpecs(spotType) {
  const catalogItem =
    HIDING_SPOT_CATALOG_ITEMS.find((item) => item.id === spotType) || null;
  const mechanicsCfg = HIDING_SPOT_CONFIG[spotType] || null;
  const controllerNotes = CONTROLLER_BEHAVIOR_NOTES[spotType] || null;
  if (!catalogItem && !mechanicsCfg) {
    return null;
  }

  const concealmentPct = mechanicsCfg
    ? Math.round((mechanicsCfg.concealment || 0) * 100)
    : 0;
  const maxDurationSec = mechanicsCfg?.maxDurationSec ?? 0;
  const warningSec = mechanicsCfg
    ? Math.round(maxDurationSec * (mechanicsCfg.warningRatio ?? 0.75))
    : 0;
  const verticalOffsetY =
    mechanicsCfg?.placement?.verticalElevation ??
    mechanicsCfg?.cameraPose?.playerOffsetY ??
    0;
  const preferredTopologies = (
    mechanicsCfg?.placement?.preferredTopologies || []
  ).map((topo) => TOPOLOGY_LABELS[topo] || topo);

  return Object.freeze({
    id: spotType,
    sandboxLabel: catalogItem?.label || mechanicsCfg?.label || spotType,
    mechanicsLabel: mechanicsCfg?.label || catalogItem?.label || spotType,
    shortLabel: mechanicsCfg?.shortLabel || catalogItem?.label || spotType,
    description: catalogItem?.description || '',
    enclosureRaw: mechanicsCfg?.enclosure || 'enclosed',
    enclosureLabel:
      ENCLOSURE_LABELS[mechanicsCfg?.enclosure] || mechanicsCfg?.enclosure || 'Enclosed',
    interactPrompt: mechanicsCfg?.interactPrompt || 'Hide',
    exitPrompt: mechanicsCfg?.exitPrompt || 'Exit Hiding Spot',
    concealmentPct,
    maxDurationSec,
    warningSec,
    triggerRadius: mechanicsCfg?.triggerRadius ?? 2.35,
    closeDiscoveryRadius: mechanicsCfg?.closeDiscoveryRadius ?? 0,
    noiseDampingPct: Math.round((mechanicsCfg?.noiseDamping ?? 0) * 100),
    entrySoundRange: mechanicsCfg?.entrySoundRange ?? 0,
    exitSoundRange: mechanicsCfg?.exitSoundRange ?? 0,
    ejectSoundRange: mechanicsCfg?.ejectSoundRange ?? 0,
    flashlightExposureRate: mechanicsCfg?.flashlightExposureRate ?? 0,
    flashlightDetectRange: mechanicsCfg?.flashlightDetectRange ?? 0,
    verticalOffsetY,
    verticalOffsetLabel: formatOffsetLabel(verticalOffsetY),
    suppressVerticalGrounding: Boolean(
      mechanicsCfg?.placement?.suppressVerticalGrounding ||
        Math.abs(verticalOffsetY) > 0.05
    ),
    requiresFloorCutout: spotType === HIDING_SPOT_TYPES.FLOOR_HATCH,
    blocksWhenEmpty: Boolean(
      mechanicsCfg?.placement?.colliderSpec?.blocksWhenEmpty
    ),
    hidePlayerMesh: Boolean(mechanicsCfg?.hidePlayerMesh),
    crouchWeight: mechanicsCfg?.placement?.crouchWeight ?? 0,
    yawLookArcLabel: formatYawArcLabel(mechanicsCfg?.cameraPose?.yawHalfArc),
    preferredTopologies,
    corridorRequirement: 'Adjacent wall + >= 1.92m unobstructed corridor width',
    preEntryBlockers:
      'Blocked during active hazard interactions, sequence protection, cooldowns (0.35s-1.1s re-enter / 2.5s-3.5s compromised), or direct enemy LOS/close-proximity denial.',
    controllerName: controllerNotes?.controllerName || 'HidingController',
    doorOrCoverMechanic: controllerNotes?.doorOrCoverMechanic || '',
    colliderRule: controllerNotes?.colliderRule || '',
    cameraBehavior: controllerNotes?.cameraBehavior || '',
    damageInterruption: controllerNotes?.damageInterruption || '',
    specialPrerequisite: controllerNotes?.specialPrerequisite || '',
  });
}

export const HIDING_SPOT_TESTING_SPECS = Object.freeze(
  Object.fromEntries(
    ALL_HIDING_SPOT_TYPES.map((spotType) => [
      spotType,
      getHidingSpotTestingSpecs(spotType),
    ])
  )
);

/**
 * Checks whether a single hiding spot type is currently isolated in `config`
 * (selected spot is enabled with non-zero quantity, all other 7 hiding spots are disabled).
 */
export function isHidingSpotIsolatedInConfig(config, spotType) {
  if (!spotType || !HIDING_SPOT_ID_SET.has(spotType)) return false;
  const { config: normalized } = normalizeSandboxConfig(config);
  const items =
    normalized.categories?.[SANDBOX_CATEGORY_IDS.HIDING_SPOTS]?.items || {};

  const targetEntry = items[spotType];
  if (!targetEntry?.enabled || targetEntry.quantity === 0) {
    return false;
  }

  for (const item of HIDING_SPOT_CATALOG_ITEMS) {
    if (item.id === spotType) continue;
    if (items[item.id]?.enabled) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the ID of the currently isolated hiding spot if exactly one spot is
 * enabled (and non-zero), or `null` otherwise.
 */
export function getIsolatedHidingSpotId(config) {
  const { config: normalized } = normalizeSandboxConfig(config);
  const items =
    normalized.categories?.[SANDBOX_CATEGORY_IDS.HIDING_SPOTS]?.items || {};
  const enabledNonZero = [];
  for (const item of HIDING_SPOT_CATALOG_ITEMS) {
    const entry = items[item.id];
    if (entry?.enabled) {
      if (entry.quantity === 0) return null;
      enabledNonZero.push(item.id);
    }
  }
  return enabledNonZero.length === 1 ? enabledNonZero[0] : null;
}

function cloneHidingItemsMap(items = {}) {
  const copy = {};
  for (const item of HIDING_SPOT_CATALOG_ITEMS) {
    const src = items[item.id];
    if (!src) continue;
    copy[item.id] = {
      enabled: Boolean(src.enabled),
      quantity:
        src.quantity === null || src.quantity === undefined
          ? null
          : Math.max(0, Math.floor(Number(src.quantity) || 0)),
      placementPreference:
        typeof src.placementPreference === 'string' && src.placementPreference
          ? src.placementPreference
          : 'auto',
      placementMode: src.placementMode || 'auto',
      manualPlacements: Array.isArray(src.manualPlacements)
        ? src.manualPlacements.map((p) => ({ ...p }))
        : [],
    };
  }
  return copy;
}

/**
 * Immutably isolates a single hiding spot type in `sandboxConfig` for focused testing.
 * - Enables `targetSpotId` (preserving its positive/Auto quantity, or raising `0` to `1`
 *   when `ensureSpawnableQuantity` is true so an isolated test can spawn).
 * - Disables all other 7 hiding spots without erasing their saved quantity,
 *   placementPreference, or manualPlacements.
 * - Leaves all unrelated categories (`enemies`, `collectibles`, `hazards`,
 *   `environmentalObjects`), `seed`, and `allowPreferenceFallback` intact.
 */
export function isolateHidingSpotInConfig(
  config,
  targetSpotId,
  { ensureSpawnableQuantity = true, testQuantity = undefined, mazeDimensions = null } = {}
) {
  const { config: base } = normalizeSandboxConfig(config);
  const targetMeta = HIDING_SPOT_CATALOG_ITEMS.find(
    (item) => item.id === targetSpotId
  );
  if (!targetMeta) {
    return {
      config: base,
      notices: [`Unknown hiding spot type '${String(targetSpotId)}'.`],
      isolated: false,
    };
  }

  const prevHidingItems =
    base.categories?.[SANDBOX_CATEGORY_IDS.HIDING_SPOTS]?.items || {};
  const nextItems = cloneHidingItemsMap(prevHidingItems);
  const notices = [];

  for (const item of HIDING_SPOT_CATALOG_ITEMS) {
    const entry = nextItems[item.id];
    if (!entry) continue;

    if (item.id === targetSpotId) {
      entry.enabled = true;
      if (testQuantity !== undefined) {
        if (testQuantity === null || testQuantity === '') {
          entry.quantity = null;
        } else {
          const limits = getItemQuantityLimits(
            SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
            targetSpotId,
            mazeDimensions
          );
          const numeric = Math.floor(Number(testQuantity));
          if (Number.isFinite(numeric)) {
            entry.quantity = Math.max(
              ensureSpawnableQuantity ? Math.max(1, limits.min) : limits.min,
              Math.min(limits.max, numeric)
            );
          }
        }
      } else if (ensureSpawnableQuantity && entry.quantity === 0) {
        entry.quantity = 1;
        notices.push(
          `Raised ${targetMeta.label} quantity from 0 to 1 so the isolated test can spawn.`
        );
      }
    } else {
      entry.enabled = false;
    }
  }

  const draft = {
    ...base,
    customModified: true,
    categories: {
      ...base.categories,
      [SANDBOX_CATEGORY_IDS.HIDING_SPOTS]: {
        items: nextItems,
      },
    },
  };

  const normalized = normalizeSandboxConfig(draft);
  notices.unshift(
    `Isolated ${targetMeta.label} for individual testing (other 7 hiding spots disabled with settings preserved).`
  );

  return {
    config: normalized.config,
    notices: Array.from(new Set([...notices, ...(normalized.notices || [])])),
    isolated: true,
  };
}

/**
 * Immutably restores a previously captured `categories.hidingSpots` snapshot
 * (or enables all 8 hiding spots when no snapshot is provided), leaving every
 * other Sandbox category, `seed`, and `allowPreferenceFallback` intact.
 */
export function restoreHidingSpotsInConfig(config, savedSnapshot = null) {
  const { config: base } = normalizeSandboxConfig(config);
  if (!savedSnapshot || !savedSnapshot.items) {
    const enabledAll = setCategoryAllEnabled(
      base,
      SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
      true
    );
    return {
      config: enabledAll.config,
      notices: [
        'Enabled all 8 hiding spots (no prior isolation snapshot to restore).',
        ...(enabledAll.notices || []),
      ],
      restoredFromSnapshot: false,
    };
  }

  const restoredItems = cloneHidingItemsMap(savedSnapshot.items);
  const draft = {
    ...base,
    activePreset:
      savedSnapshot.activePreset !== undefined
        ? savedSnapshot.activePreset
        : base.activePreset,
    customModified:
      typeof savedSnapshot.customModified === 'boolean'
        ? savedSnapshot.customModified
        : base.customModified,
    categories: {
      ...base.categories,
      [SANDBOX_CATEGORY_IDS.HIDING_SPOTS]: {
        items: restoredItems,
      },
    },
  };

  const normalized = normalizeSandboxConfig(draft);
  return {
    config: normalized.config,
    notices: Array.from(
      new Set([
        'Restored previous Hiding Spots configuration.',
        ...(normalized.notices || []),
      ])
    ),
    restoredFromSnapshot: true,
  };
}

function isHidingValidationMessage(message, categoryLabel) {
  if (typeof message !== 'string' || !message) return false;
  const lower = message.toLowerCase();
  if (categoryLabel && lower.includes(String(categoryLabel).toLowerCase())) {
    return true;
  }
  if (
    lower.includes('global limit') ||
    lower.includes('hiding spot') ||
    lower.includes('hidingspots')
  ) {
    return true;
  }
  for (const spotId of HIDING_SPOT_ID_SET) {
    if (lower.includes(spotId.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function resolvePreferenceMetadata(prefId, supportedPrefs) {
  const safeId = typeof prefId === 'string' && prefId ? prefId : 'auto';
  const registryEntry = PLACEMENT_PREFERENCE_REGISTRY[safeId] || null;
  const catalogEntry =
    supportedPrefs.find((pref) => pref.id === safeId) || null;
  return {
    id: safeId,
    label:
      registryEntry?.label ||
      catalogEntry?.label ||
      PLACEMENT_PREFERENCE_REGISTRY.auto?.label ||
      'Automatic / Balanced',
    description:
      registryEntry?.description ||
      PLACEMENT_PREFERENCE_REGISTRY.auto?.description ||
      '',
  };
}

function formatSpotStateSummary(entry) {
  const enabled = Boolean(entry?.enabled);
  const qty = entry?.quantity;
  const pref = entry?.placementPreference || 'auto';
  const manualCount = Array.isArray(entry?.manualPlacements)
    ? entry.manualPlacements.length
    : 0;
  const qtyLabel =
    qty === null || qty === undefined
      ? 'Auto'
      : qty === 0
        ? 'Disabled (0)'
        : `Qty ${qty}`;
  return {
    enabled,
    qty,
    pref,
    manualCount,
    qtyLabel,
    statusLabel: !enabled ? 'Disabled' : qty === 0 ? 'Disabled (0)' : qtyLabel,
  };
}

function SwitchIndicator({ checked, disabled }) {
  return (
    <View
      style={[
        styles.switchTrack,
        checked ? styles.switchTrackOn : styles.switchTrackOff,
        disabled && styles.switchTrackDisabled,
      ]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {checked ? (
        <>
          <Text style={[styles.switchStateText, styles.switchStateTextOn]}>
            ON
          </Text>
          <View style={[styles.switchThumb, styles.switchThumbOn]} />
        </>
      ) : (
        <>
          <View style={[styles.switchThumb, styles.switchThumbOff]} />
          <Text style={[styles.switchStateText, styles.switchStateTextOff]}>
            OFF
          </Text>
        </>
      )}
    </View>
  );
}

/**
 * Reusable Sandbox Individual Hiding-Spot Testing module for THE ABYSS (Android).
 *
 * Allows users and QA developers to:
 * - Browse and select any of the 8 canonical Android hiding spots without losing
 *   unrelated configuration across spots or Sandbox categories.
 * - Configure each spot individually (enable/disable, integer or Auto quantity,
 *   placement preference, and strict fallback semantics) on normalized `sandboxConfig`.
 * - Isolate a selected hiding spot cleanly for testing, and restore the prior
 *   hiding-spot setup (or re-enable all 8) without mutating unrelated categories.
 * - Inspect real Android stealth, vertical offset, camera, collider, and
 *   interaction prerequisites/limitations grounded in the 8 runtime controllers.
 * - Optionally launch an isolated Sandbox test run when hosted by `DeveloperSandboxView`.
 */
export default function SandboxHidingSpotTestingSection({
  sandboxConfig,
  onChangeConfig,
  selectedSpotType: controlledSelectedSpotType,
  defaultSelectedSpotType = HIDING_SPOT_TYPES.METAL_CUPBOARD,
  onSelectSpotType,
  onLaunchIsolatedTest,
  onStartTestLevel,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  hidingPlacementReport = null,
  runtimeTestStatus = null,
  showFallbackToggle = false,
  compact: compactProp,
  testID = 'sandbox-hiding-spot-testing-section',
}) {
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const isCompact =
    compactProp !== undefined
      ? Boolean(compactProp)
      : stableHeight > 0 && stableHeight < 460;
  const useTwoColumns = !isCompact && stableWidth >= 740;
  const isLocked = Boolean(disabled || loading);

  const normalization = useMemo(
    () => normalizeSandboxConfig(sandboxConfig),
    [sandboxConfig]
  );
  const normalizedConfig = normalization.config;
  const validation = useMemo(
    () => validateSandboxConfig(normalizedConfig),
    [normalizedConfig]
  );

  const categorySummary = useMemo(
    () =>
      getSandboxCategorySummary(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS
      ),
    [normalizedConfig]
  );
  const categoryCap =
    SANDBOX_GLOBAL_LIMITS.categoryCaps[SANDBOX_CATEGORY_IDS.HIDING_SPOTS] ?? 32;

  const hidingItemsMap =
    normalizedConfig.categories?.[SANDBOX_CATEGORY_IDS.HIDING_SPOTS]?.items ||
    EMPTY_MAP;

  const [uncontrolledSelectedSpot, setUncontrolledSelectedSpot] = useState(() =>
    HIDING_SPOT_ID_SET.has(defaultSelectedSpotType)
      ? defaultSelectedSpotType
      : ALL_HIDING_SPOT_TYPES[0]
  );

  const resolvedSelectedSpotId = useMemo(() => {
    const candidate =
      controlledSelectedSpotType !== undefined
        ? controlledSelectedSpotType
        : uncontrolledSelectedSpot;
    return HIDING_SPOT_ID_SET.has(candidate)
      ? candidate
      : ALL_HIDING_SPOT_TYPES[0];
  }, [controlledSelectedSpotType, uncontrolledSelectedSpot]);

  const isolatedSpotId = useMemo(
    () => getIsolatedHidingSpotId(normalizedConfig),
    [normalizedConfig]
  );
  const isSelectedSpotIsolated = isolatedSpotId === resolvedSelectedSpotId;

  const hidingConfigSnapshot = useMemo(
    () =>
      JSON.stringify({
        activePreset: normalizedConfig.activePreset,
        customModified: normalizedConfig.customModified,
        allowPreferenceFallback: normalizedConfig.allowPreferenceFallback,
        hidingSpots:
          normalizedConfig.categories?.[SANDBOX_CATEGORY_IDS.HIDING_SPOTS],
      }),
    [normalizedConfig]
  );

  const [uiState, setUiState] = useState(() => ({
    snapshot: hidingConfigSnapshot,
    draftQuantities: {},
    quantityErrors: {},
    actionNotices: [],
    preferenceModalOpen: false,
    showSpecsPanel: true,
    preIsolationSnapshot: null,
  }));

  const isSameSnapshot = uiState.snapshot === hidingConfigSnapshot;
  const draftQuantities = isSameSnapshot ? uiState.draftQuantities : EMPTY_MAP;
  const quantityErrors = isSameSnapshot ? uiState.quantityErrors : EMPTY_MAP;
  const actionNotices = isSameSnapshot ? uiState.actionNotices : EMPTY_LIST;
  const preferenceModalOpen = isSameSnapshot
    ? uiState.preferenceModalOpen
    : false;
  const showSpecsPanel = uiState.showSpecsPanel;
  const activePreIsolationSnapshot = useMemo(() => {
    if (!uiState.preIsolationSnapshot) return null;
    // Keep the saved pre-isolation snapshot valid only while config stays in an isolated single-spot state.
    return isolatedSpotId ? uiState.preIsolationSnapshot : null;
  }, [uiState.preIsolationSnapshot, isolatedSpotId]);

  const handleSelectSpot = useCallback(
    (spotId) => {
      if (!HIDING_SPOT_ID_SET.has(spotId)) return;
      if (controlledSelectedSpotType === undefined) {
        setUncontrolledSelectedSpot(spotId);
      }
      setUiState((prev) => ({
        ...prev,
        preferenceModalOpen: false,
      }));
      if (typeof onSelectSpotType === 'function') {
        onSelectSpotType(spotId);
      }
    },
    [controlledSelectedSpotType, onSelectSpotType]
  );

  const commitConfigResult = useCallback(
    (
      result,
      {
        extraNotices = [],
        clearedItemId = null,
        clearAllDrafts = false,
        nextPreIsolationSnapshot = undefined,
      } = {}
    ) => {
      const nextConfig = result?.config || normalizedConfig;
      const combinedNotices = Array.from(
        new Set(
          [
            ...(Array.isArray(extraNotices) ? extraNotices : []),
            ...(Array.isArray(result?.notices) ? result.notices : []),
          ].filter(Boolean)
        )
      );
      const nextSnapshot = JSON.stringify({
        activePreset: nextConfig.activePreset,
        customModified: nextConfig.customModified,
        allowPreferenceFallback: nextConfig.allowPreferenceFallback,
        hidingSpots:
          nextConfig.categories?.[SANDBOX_CATEGORY_IDS.HIDING_SPOTS],
      });

      setUiState((prev) => {
        const prevMatches = prev.snapshot === hidingConfigSnapshot;
        const nextDrafts = clearAllDrafts
          ? {}
          : prevMatches
            ? { ...prev.draftQuantities }
            : {};
        const nextErrors = clearAllDrafts
          ? {}
          : prevMatches
            ? { ...prev.quantityErrors }
            : {};
        if (clearedItemId) {
          delete nextDrafts[clearedItemId];
          delete nextErrors[clearedItemId];
        }
        const resolvedSavedSnapshot =
          nextPreIsolationSnapshot !== undefined
            ? nextPreIsolationSnapshot
            : prev.preIsolationSnapshot;

        return {
          ...prev,
          snapshot: nextSnapshot,
          draftQuantities: nextDrafts,
          quantityErrors: nextErrors,
          actionNotices: combinedNotices,
          preferenceModalOpen: false,
          preIsolationSnapshot: resolvedSavedSnapshot,
        };
      });

      if (typeof onChangeConfig === 'function') {
        onChangeConfig(nextConfig, combinedNotices);
      }
      return nextConfig;
    },
    [normalizedConfig, hidingConfigSnapshot, onChangeConfig]
  );

  const handleToggleAllHidingSpots = useCallback(
    (nextEnabled) => {
      if (isLocked) return;
      const result = setCategoryAllEnabled(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        Boolean(nextEnabled)
      );
      commitConfigResult(result, {
        clearAllDrafts: true,
        nextPreIsolationSnapshot: null,
      });
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleToggleSpot = useCallback(
    (spotId, nextEnabled) => {
      if (isLocked) return;
      const result = toggleSandboxItem(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        spotId,
        nextEnabled
      );
      commitConfigResult(result, { clearedItemId: spotId });
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleToggleAllowFallback = useCallback(
    (nextAllowed) => {
      if (isLocked) return;
      const result = setSandboxAllowFallback(normalizedConfig, nextAllowed);
      commitConfigResult(result);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const clearItemDraftAndError = useCallback(
    (spotId) => {
      setUiState((prev) => {
        const base =
          prev.snapshot === hidingConfigSnapshot
            ? prev
            : {
                ...prev,
                snapshot: hidingConfigSnapshot,
                draftQuantities: {},
                quantityErrors: {},
                actionNotices: [],
                preferenceModalOpen: false,
              };
        const nextDrafts = { ...base.draftQuantities };
        const nextErrors = { ...base.quantityErrors };
        delete nextDrafts[spotId];
        delete nextErrors[spotId];
        return {
          ...base,
          draftQuantities: nextDrafts,
          quantityErrors: nextErrors,
        };
      });
    },
    [hidingConfigSnapshot]
  );

  const commitQuantity = useCallback(
    (spotId, nextQty, limits) => {
      if (isLocked) return;
      if (nextQty === null || nextQty === undefined || nextQty === '') {
        const result = setItemQuantity(
          normalizedConfig,
          SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
          spotId,
          null
        );
        commitConfigResult(result, { clearedItemId: spotId });
        return;
      }

      const rawNum = Number(nextQty);
      if (!Number.isFinite(rawNum) || !Number.isInteger(rawNum)) {
        setUiState((prev) => ({
          ...prev,
          snapshot: hidingConfigSnapshot,
          quantityErrors: {
            ...(prev.snapshot === hidingConfigSnapshot ? prev.quantityErrors : {}),
            [spotId]: `Enter a whole number between ${limits.min} and ${limits.max}.`,
          },
        }));
        return;
      }

      const notices = [];
      let bounded = rawNum;
      if (bounded < limits.min) {
        bounded = limits.min;
        notices.push(`Adjusted quantity to minimum (${limits.min}).`);
      } else if (bounded > limits.max) {
        bounded = limits.max;
        notices.push(`Adjusted quantity to per-spot limit (${limits.max}).`);
      }

      const result = setItemQuantity(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        spotId,
        bounded
      );
      commitConfigResult(result, {
        extraNotices: notices,
        clearedItemId: spotId,
      });
    },
    [isLocked, normalizedConfig, hidingConfigSnapshot, commitConfigResult]
  );

  const handleStepQuantity = useCallback(
    (spotId, delta, currentQuantity, limits) => {
      if (isLocked) return;
      const baseValue =
        currentQuantity === null || currentQuantity === undefined
          ? 0
          : currentQuantity;
      const candidate = Math.max(
        limits.min,
        Math.min(limits.max, baseValue + delta)
      );
      commitQuantity(spotId, candidate, limits);
    },
    [isLocked, commitQuantity]
  );

  const handleQuantityTextChange = useCallback(
    (spotId, textValue, limits) => {
      if (isLocked) return;
      const cleaned = String(textValue ?? '');
      const trimmed = cleaned.trim();

      setUiState((prev) => {
        const base =
          prev.snapshot === hidingConfigSnapshot
            ? prev
            : {
                ...prev,
                snapshot: hidingConfigSnapshot,
                draftQuantities: {},
                quantityErrors: {},
                actionNotices: [],
                preferenceModalOpen: false,
              };
        const nextErrors = { ...base.quantityErrors };
        if (trimmed === '') {
          delete nextErrors[spotId];
        } else if (!/^\d+$/.test(trimmed)) {
          nextErrors[spotId] = `Enter an integer from ${limits.min} to ${limits.max}, or tap Auto.`;
        } else {
          const parsed = Number(trimmed);
          if (parsed < limits.min || parsed > limits.max) {
            nextErrors[spotId] = `Must be between ${limits.min} and ${limits.max} (current maze cap).`;
          } else {
            delete nextErrors[spotId];
          }
        }
        return {
          ...base,
          draftQuantities: {
            ...base.draftQuantities,
            [spotId]: cleaned,
          },
          quantityErrors: nextErrors,
        };
      });

      if (trimmed !== '' && /^\d+$/.test(trimmed)) {
        const parsed = Number(trimmed);
        if (parsed >= limits.min && parsed <= limits.max) {
          const result = setItemQuantity(
            normalizedConfig,
            SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
            spotId,
            parsed
          );
          if (result?.config) {
            commitConfigResult(result, {
              extraNotices: [],
              clearedItemId: null,
            });
          }
        }
      }
    },
    [isLocked, hidingConfigSnapshot, normalizedConfig, commitConfigResult]
  );

  const handleQuantityBlur = useCallback(
    (spotId, limits) => {
      const draft = draftQuantities[spotId];
      if (draft === undefined) return;
      const trimmed = String(draft).trim();
      if (trimmed === '') {
        clearItemDraftAndError(spotId);
        return;
      }
      if (!/^\d+$/.test(trimmed)) {
        clearItemDraftAndError(spotId);
        return;
      }
      const parsed = Number(trimmed);
      if (parsed < limits.min || parsed > limits.max) {
        commitQuantity(spotId, parsed, limits);
        return;
      }
      clearItemDraftAndError(spotId);
    },
    [draftQuantities, clearItemDraftAndError, commitQuantity]
  );

  const handleSelectPreference = useCallback(
    (spotId, prefId) => {
      if (isLocked) return;
      const result = setItemPlacementPreference(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        spotId,
        prefId
      );
      commitConfigResult(result);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleIsolateSpot = useCallback(
    (spotId, options = {}) => {
      if (isLocked) return null;
      // Preserve the original multi-spot snapshot when switching between isolated spots.
      const snapshotToKeep =
        activePreIsolationSnapshot ||
        (isHidingSpotIsolatedInConfig(normalizedConfig, spotId)
          ? null
          : {
              items: cloneHidingItemsMap(hidingItemsMap),
              activePreset: normalizedConfig.activePreset,
              customModified: normalizedConfig.customModified,
            });

      const result = isolateHidingSpotInConfig(normalizedConfig, spotId, {
        ensureSpawnableQuantity: true,
        mazeDimensions,
        ...options,
      });
      return commitConfigResult(result, {
        clearedItemId: spotId,
        nextPreIsolationSnapshot: snapshotToKeep,
      });
    },
    [
      isLocked,
      activePreIsolationSnapshot,
      normalizedConfig,
      hidingItemsMap,
      mazeDimensions,
      commitConfigResult,
    ]
  );

  const handleRestorePreviousConfig = useCallback(() => {
    if (isLocked) return;
    const result = restoreHidingSpotsInConfig(
      normalizedConfig,
      activePreIsolationSnapshot
    );
    commitConfigResult(result, {
      clearAllDrafts: true,
      nextPreIsolationSnapshot: null,
    });
  }, [
    isLocked,
    normalizedConfig,
    activePreIsolationSnapshot,
    commitConfigResult,
  ]);

  const launchHandler = onLaunchIsolatedTest || onStartTestLevel;
  const hasLaunchHandler = typeof launchHandler === 'function';

  const handleRunIsolatedTest = useCallback(() => {
    if (isLocked || !hasLaunchHandler) return;
    const alreadyIsolated = isHidingSpotIsolatedInConfig(
      normalizedConfig,
      resolvedSelectedSpotId
    );
    const preparedConfig = alreadyIsolated
      ? normalizedConfig
      : handleIsolateSpot(resolvedSelectedSpotId);
    launchHandler(preparedConfig || normalizedConfig, {
      categoryId: SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
      spotType: resolvedSelectedSpotId,
      alreadyIsolated,
      isolated: true,
    });
  }, [
    isLocked,
    hasLaunchHandler,
    normalizedConfig,
    resolvedSelectedSpotId,
    handleIsolateSpot,
    launchHandler,
  ]);

  const selectedCatalogMeta = useMemo(
    () =>
      HIDING_SPOT_CATALOG_ITEMS.find(
        (item) => item.id === resolvedSelectedSpotId
      ) || HIDING_SPOT_CATALOG_ITEMS[0],
    [resolvedSelectedSpotId]
  );

  const selectedEntry = hidingItemsMap[resolvedSelectedSpotId] || {
    enabled: false,
    quantity: null,
    placementPreference: 'auto',
    manualPlacements: [],
  };
  const selectedSpecs = HIDING_SPOT_TESTING_SPECS[resolvedSelectedSpotId];
  const selectedState = formatSpotStateSummary(selectedEntry);
  const selectedLimits = getItemQuantityLimits(
    SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
    resolvedSelectedSpotId,
    mazeDimensions
  );
  const selectedSupportedPrefs = useMemo(
    () =>
      getSupportedPlacementPreferences(
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        resolvedSelectedSpotId
      ),
    [resolvedSelectedSpotId]
  );
  const selectedPrefMeta = resolvePreferenceMetadata(
    selectedState.pref,
    selectedSupportedPrefs
  );
  const isAutoQty =
    selectedEntry.quantity === null || selectedEntry.quantity === undefined;
  const selectedInputText =
    draftQuantities[resolvedSelectedSpotId] !== undefined
      ? draftQuantities[resolvedSelectedSpotId]
      : isAutoQty
        ? ''
        : String(selectedEntry.quantity);
  const selectedQtyError = quantityErrors[resolvedSelectedSpotId] || null;
  const canDecrement =
    !isLocked && (isAutoQty ? false : selectedEntry.quantity > selectedLimits.min);
  const canIncrement =
    !isLocked &&
    (isAutoQty ? selectedLimits.max >= 1 : selectedEntry.quantity < selectedLimits.max);

  const hidingErrors = useMemo(
    () =>
      validation.errors.filter((msg) =>
        isHidingValidationMessage(msg, HIDING_SPOTS_CATEGORY_META?.label)
      ),
    [validation.errors]
  );
  const hidingWarnings = useMemo(
    () =>
      validation.warnings.filter((msg) =>
        isHidingValidationMessage(msg, HIDING_SPOTS_CATEGORY_META?.label)
      ),
    [validation.warnings]
  );

  const selectedReportMetrics = useMemo(() => {
    if (!hidingPlacementReport || typeof hidingPlacementReport !== 'object') {
      return null;
    }
    const requestedCount =
      hidingPlacementReport.requestedByType?.[resolvedSelectedSpotId] ?? null;
    const placedCount =
      hidingPlacementReport.placedByType?.[resolvedSelectedSpotId] ?? null;
    const missingCount =
      hidingPlacementReport.missingByType?.[resolvedSelectedSpotId] ?? null;
    const prefMeta =
      hidingPlacementReport.preferencesByType?.[resolvedSelectedSpotId] || null;
    const failures = Array.isArray(hidingPlacementReport.failures)
      ? hidingPlacementReport.failures.filter(
          (f) => f?.type === resolvedSelectedSpotId
        )
      : [];
    const unselectedSpawnCount = Number.isFinite(
      hidingPlacementReport.unselectedSpawnCount
    )
      ? hidingPlacementReport.unselectedSpawnCount
      : null;

    if (
      requestedCount === null &&
      placedCount === null &&
      missingCount === null &&
      !prefMeta &&
      failures.length === 0 &&
      unselectedSpawnCount === null
    ) {
      return null;
    }

    return {
      requestedCount,
      placedCount,
      missingCount,
      prefMeta,
      failures,
      unselectedSpawnCount,
    };
  }, [hidingPlacementReport, resolvedSelectedSpotId]);

  const setPreferenceModalOpen = useCallback((open) => {
    setUiState((prev) => ({
      ...prev,
      preferenceModalOpen: Boolean(open),
    }));
  }, []);

  const toggleSpecsPanel = useCallback(() => {
    setUiState((prev) => ({
      ...prev,
      showSpecsPanel: !prev.showSpecsPanel,
    }));
  }, []);

  const isolatedSpotLabel = isolatedSpotId
    ? HIDING_SPOT_TESTING_SPECS[isolatedSpotId]?.sandboxLabel || isolatedSpotId
    : null;

  return (
    <View
      testID={testID}
      accessibilityLabel="Sandbox Individual Hiding-Spot Testing"
      style={styles.sectionRoot}
    >
      {/* Header & Isolation Status */}
      <View style={styles.sectionHeader}>
        <View style={styles.headerTitleGroup}>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Hiding-Spot Individual Testing
            </Text>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryBadgeText}>
                {categorySummary.enabledCount}/{categorySummary.itemCount} enabled
              </Text>
            </View>
            <View
              style={[
                styles.isolationModeBadge,
                isolatedSpotId
                  ? styles.isolationModeBadgeActive
                  : styles.isolationModeBadgeDefault,
              ]}
              testID="hiding-isolation-mode-badge"
            >
              <Text
                style={[
                  styles.isolationModeBadgeText,
                  isolatedSpotId
                    ? styles.isolationModeBadgeTextActive
                    : styles.isolationModeBadgeTextDefault,
                ]}
              >
                {isolatedSpotId
                  ? `Isolated: ${isolatedSpotLabel}`
                  : categorySummary.enabledCount === 0
                    ? 'All Disabled'
                    : 'Multi-Spot Mix'}
              </Text>
            </View>
          </View>
          <Text style={styles.sectionSubtitle}>
            Select any of the 8 Android hiding spots to inspect its stealth and
            camera mechanics, adjust individual spawn settings, or isolate it cleanly
            for focused testing without altering other Sandbox categories.
          </Text>
        </View>

        <View style={styles.headerMetaActions}>
          <View style={styles.capReadout}>
            <Text style={styles.capLabel}>Category Cap</Text>
            <Text style={styles.capValue}>
              {categorySummary.configuredSpawnTotal} / {categoryCap}
            </Text>
          </View>

          <View style={styles.headerButtonsRow}>
            <Button
              size="sm"
              variant="secondary"
              disabled={isLocked || categorySummary.enabledCount === 8}
              onPress={() => handleToggleAllHidingSpots(true)}
              accessibilityLabel="Enable all 8 hiding spots"
              testID="hiding-enable-all-button"
            >
              Enable All 8
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={isLocked || categorySummary.enabledCount === 0}
              onPress={() => handleToggleAllHidingSpots(false)}
              accessibilityLabel="Disable all 8 hiding spots"
              testID="hiding-disable-all-button"
            >
              Disable All
            </Button>
          </View>
        </View>
      </View>

      {/* Optional Placement Preference Fallback Policy Strip */}
      {showFallbackToggle ? (
        <View style={styles.policyRow}>
          <View style={styles.policyTextBlock}>
            <Text style={styles.policyTitle}>
              Strict Placement Preference Mode
            </Text>
            <Text style={styles.policyDescription}>
              {normalizedConfig.allowPreferenceFallback
                ? 'Fallback enabled: spots may spill to general candidate cells if preferred topology/cells are unavailable.'
                : 'Strict mode (default): hiding spots only spawn in valid cells matching their selected placement preference.'}
            </Text>
          </View>
          <Button
            size="sm"
            variant={
              normalizedConfig.allowPreferenceFallback ? 'primary' : 'secondary'
            }
            disabled={isLocked}
            onPress={() =>
              handleToggleAllowFallback(!normalizedConfig.allowPreferenceFallback)
            }
            accessibilityLabel="Toggle placement preference fallback"
            accessibilityState={{
              checked: Boolean(normalizedConfig.allowPreferenceFallback),
            }}
            testID="hiding-fallback-toggle-button"
          >
            {normalizedConfig.allowPreferenceFallback
              ? 'Fallback: ON'
              : 'Fallback: STRICT'}
          </Button>
        </View>
      ) : null}

      {/* Individual Selector Grid (All 8 Canonical Spots) */}
      <View style={styles.selectorBlock}>
        <View style={styles.selectorHeaderRow}>
          <Text style={styles.selectorSectionHeading}>
            1. Select Hiding Spot ({HIDING_SPOT_CATALOG_ITEMS.length})
          </Text>
          <Text style={styles.selectorHintText}>
            Switching selection preserves all spots and categories
          </Text>
        </View>

        <View
          style={[
            styles.selectorGrid,
            useTwoColumns && styles.selectorGridTwoCol,
          ]}
        >
          {HIDING_SPOT_CATALOG_ITEMS.map((item) => {
            const entry = hidingItemsMap[item.id] || {
              enabled: false,
              quantity: null,
              placementPreference: 'auto',
              manualPlacements: [],
            };
            const state = formatSpotStateSummary(entry);
            const specs = HIDING_SPOT_TESTING_SPECS[item.id];
            const isSelected = item.id === resolvedSelectedSpotId;
            const isIsolated = isolatedSpotId === item.id;

            return (
              <Pressable
                key={item.id}
                onPress={() => handleSelectSpot(item.id)}
                accessibilityRole="button"
                accessibilityLabel={`Select ${item.label}. ${state.statusLabel}. ${specs?.enclosureLabel || ''}, ${specs?.concealmentPct || 0}% concealment.`}
                accessibilityState={{ selected: isSelected }}
                testID={`hiding-selector-card-${item.id}`}
                style={({ pressed }) => [
                  styles.selectorCard,
                  useTwoColumns && styles.selectorCardTwoCol,
                  !state.enabled && styles.selectorCardDisabled,
                  isSelected && styles.selectorCardSelected,
                  pressed && styles.selectorCardPressed,
                ]}
              >
                <View style={styles.selectorCardTopRow}>
                  <View style={styles.selectorTitleCol}>
                    <Text
                      style={[
                        styles.selectorTitle,
                        !state.enabled && styles.selectorTitleDisabled,
                        isSelected && styles.selectorTitleSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    <Text style={styles.selectorIdText} numberOfLines={1}>
                      {item.id}
                    </Text>
                  </View>

                  <View style={styles.selectorBadgeGroup}>
                    {isIsolated ? (
                      <View style={styles.badgeIsolated}>
                        <Text style={styles.badgeIsolatedText}>ISOLATED</Text>
                      </View>
                    ) : null}
                    {isSelected ? (
                      <View style={styles.badgeSelected}>
                        <Text style={styles.badgeSelectedText}>SELECTED</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <View style={styles.selectorCardBottomRow}>
                  <View
                    style={[
                      styles.statePill,
                      !state.enabled
                        ? styles.statePillMuted
                        : state.qty === 0
                          ? styles.statePillWarning
                          : state.qty === null
                            ? styles.statePillInfo
                            : styles.statePillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statePillText,
                        !state.enabled
                          ? styles.statePillTextMuted
                          : state.qty === 0
                            ? styles.statePillTextWarning
                            : state.qty === null
                              ? styles.statePillTextInfo
                              : styles.statePillTextActive,
                      ]}
                    >
                      {state.statusLabel}
                    </Text>
                  </View>

                  {state.manualCount > 0 ? (
                    <View style={styles.statePillInfo}>
                      <Text style={styles.statePillTextInfo}>
                        Manual {state.manualCount}
                      </Text>
                    </View>
                  ) : null}

                  <Text style={styles.selectorMetaSummary} numberOfLines={1}>
                    {specs?.enclosureLabel} · {specs?.concealmentPct}% ·{' '}
                    {specs?.maxDurationSec}s
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Selected Spot Configuration + Isolation Controls */}
      <View
        style={styles.detailCard}
        testID={`hiding-detail-panel-${resolvedSelectedSpotId}`}
      >
        <View style={styles.detailHeaderRow}>
          <View style={styles.detailTitleCol}>
            <View style={styles.detailTitleLine}>
              <Text style={styles.detailTitle}>
                {selectedCatalogMeta?.label}
              </Text>
              <View style={styles.enclosureBadge}>
                <Text style={styles.enclosureBadgeText}>
                  {selectedSpecs?.enclosureLabel}
                </Text>
              </View>
              {selectedSpecs &&
              selectedSpecs.mechanicsLabel !== selectedSpecs.sandboxLabel ? (
                <View style={styles.aliasBadge}>
                  <Text style={styles.aliasBadgeText}>
                    Runtime: {selectedSpecs.mechanicsLabel}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.detailDescription}>
              {selectedCatalogMeta?.description}
            </Text>
          </View>

          <Pressable
            onPress={() =>
              handleToggleSpot(resolvedSelectedSpotId, !selectedState.enabled)
            }
            disabled={isLocked}
            accessibilityRole="switch"
            accessibilityLabel={`Enable ${selectedCatalogMeta?.label}`}
            accessibilityState={{
              checked: selectedState.enabled,
              disabled: isLocked,
            }}
            hitSlop={4}
            testID={`hiding-toggle-${resolvedSelectedSpotId}`}
            style={styles.switchPressable}
          >
            <SwitchIndicator
              checked={selectedState.enabled}
              disabled={isLocked}
            />
          </Pressable>
        </View>

        {/* Isolation & Test Preparation Bar */}
        <View style={styles.isolationBar}>
          <View style={styles.isolationCopy}>
            <Text style={styles.isolationHeading}>
              Individual Spot Isolation
            </Text>
            <Text style={styles.isolationDescription}>
              {isSelectedSpotIsolated
                ? `Only ${selectedCatalogMeta?.label} is active in Hiding Spots (the other 7 are paused with settings preserved).`
                : `Disable the other 7 hiding spots so level generation spawns only ${selectedCatalogMeta?.label}. Unrelated categories stay unchanged.`}
            </Text>
          </View>

          <View style={styles.isolationActionsRow}>
            <Button
              size="sm"
              variant={isSelectedSpotIsolated ? 'secondary' : 'primary'}
              disabled={isLocked || isSelectedSpotIsolated}
              onPress={() => handleIsolateSpot(resolvedSelectedSpotId)}
              accessibilityLabel={`Isolate ${selectedCatalogMeta?.label} for individual testing`}
              testID="hiding-isolate-selected-button"
            >
              {isSelectedSpotIsolated
                ? `${selectedSpecs?.shortLabel} Isolated`
                : `Isolate ${selectedSpecs?.shortLabel}`}
            </Button>

            {isolatedSpotId ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={isLocked}
                onPress={handleRestorePreviousConfig}
                accessibilityLabel="Restore previous hiding spots configuration"
                testID="hiding-restore-config-button"
              >
                {activePreIsolationSnapshot ? 'Restore Previous' : 'Enable All 8'}
              </Button>
            ) : null}

            {hasLaunchHandler ? (
              <Button
                size="sm"
                variant="primary"
                disabled={isLocked}
                onPress={handleRunIsolatedTest}
                accessibilityLabel={`Launch isolated test session for ${selectedCatalogMeta?.label}`}
                testID="hiding-launch-isolated-test-button"
              >
                Test {selectedSpecs?.shortLabel} Now
              </Button>
            ) : null}
          </View>
        </View>

        {!hasLaunchHandler ? (
          <View
            style={[styles.callout, styles.calloutInfo]}
            testID="hiding-host-boundary-notice"
          >
            <Text style={styles.calloutInfoText}>
              Isolated configuration updates normalized Sandbox state immediately.
              Live 3D Sandbox session launch attaches when hosted inside
              DeveloperSandboxView (`onLaunchIsolatedTest`).
            </Text>
          </View>
        ) : null}

        {/* Quantity & Placement Controls */}
        <View style={styles.controlsGrid}>
          <View style={styles.controlBlock}>
            <View style={styles.controlLabelRow}>
              <Text style={styles.controlLabel}>Spawn Quantity</Text>
              <Text style={styles.limitHint}>
                Limits: {selectedLimits.min}–{selectedLimits.max} (cat max{' '}
                {selectedLimits.categoryMax})
              </Text>
            </View>

            <View style={styles.stepperRow}>
              <Pressable
                onPress={() =>
                  handleStepQuantity(
                    resolvedSelectedSpotId,
                    -1,
                    selectedEntry.quantity,
                    selectedLimits
                  )
                }
                disabled={!canDecrement}
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${selectedCatalogMeta?.label} quantity`}
                accessibilityState={{ disabled: !canDecrement }}
                testID={`hiding-qty-dec-${resolvedSelectedSpotId}`}
                style={({ pressed }) => [
                  styles.stepButton,
                  !canDecrement && styles.stepButtonDisabled,
                  pressed && canDecrement && styles.stepButtonPressed,
                ]}
              >
                <Text style={styles.stepButtonText}>-</Text>
              </Pressable>

              <TextInput
                value={selectedInputText}
                onChangeText={(text) =>
                  handleQuantityTextChange(
                    resolvedSelectedSpotId,
                    text,
                    selectedLimits
                  )
                }
                onBlur={() =>
                  handleQuantityBlur(resolvedSelectedSpotId, selectedLimits)
                }
                editable={!isLocked}
                keyboardType="number-pad"
                returnKeyType="done"
                placeholder="Auto"
                placeholderTextColor={COLORS.textMuted}
                accessibilityLabel={`${selectedCatalogMeta?.label} spawn quantity`}
                testID={`hiding-qty-input-${resolvedSelectedSpotId}`}
                style={[
                  styles.qtyInput,
                  selectedQtyError && styles.qtyInputError,
                  selectedEntry.quantity === 0 && styles.qtyInputZero,
                ]}
              />

              <Pressable
                onPress={() =>
                  handleStepQuantity(
                    resolvedSelectedSpotId,
                    1,
                    selectedEntry.quantity,
                    selectedLimits
                  )
                }
                disabled={!canIncrement}
                accessibilityRole="button"
                accessibilityLabel={`Increase ${selectedCatalogMeta?.label} quantity`}
                accessibilityState={{ disabled: !canIncrement }}
                testID={`hiding-qty-inc-${resolvedSelectedSpotId}`}
                style={({ pressed }) => [
                  styles.stepButton,
                  !canIncrement && styles.stepButtonDisabled,
                  pressed && canIncrement && styles.stepButtonPressed,
                ]}
              >
                <Text style={styles.stepButtonText}>+</Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  commitQuantity(resolvedSelectedSpotId, null, selectedLimits)
                }
                disabled={isLocked || isAutoQty}
                accessibilityRole="button"
                accessibilityLabel={`Set ${selectedCatalogMeta?.label} quantity to Auto`}
                accessibilityState={{
                  disabled: isLocked || isAutoQty,
                  selected: isAutoQty,
                }}
                testID={`hiding-qty-auto-${resolvedSelectedSpotId}`}
                style={({ pressed }) => [
                  styles.autoButton,
                  isAutoQty ? styles.autoButtonActive : styles.autoButtonReset,
                  (isLocked || isAutoQty) && styles.stepButtonDisabled,
                  pressed && !isLocked && !isAutoQty && styles.autoButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.autoButtonText,
                    isAutoQty && styles.autoButtonTextActive,
                  ]}
                >
                  {isAutoQty ? 'Auto ON' : 'Set Auto'}
                </Text>
              </Pressable>
            </View>

            {selectedQtyError ? (
              <Text style={styles.inlineErrorText}>{selectedQtyError}</Text>
            ) : null}

            {!selectedState.enabled ? (
              <View style={styles.disabledPreservedBar}>
                <Text style={styles.disabledPreservedText}>
                  Disabled — preserved: {selectedState.qtyLabel} ·{' '}
                  {selectedPrefMeta.label}
                  {selectedState.manualCount > 0
                    ? ` · Manual coords: ${selectedState.manualCount}`
                    : ''}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.controlBlock}>
            <View style={styles.controlLabelRow}>
              <Text style={styles.controlLabel}>Placement Preference</Text>
              <Text style={styles.limitHint}>
                {normalizedConfig.allowPreferenceFallback
                  ? 'Fallback allowed'
                  : 'Strict mode'}
              </Text>
            </View>

            <Pressable
              onPress={() => !isLocked && setPreferenceModalOpen(true)}
              disabled={isLocked}
              accessibilityRole="button"
              accessibilityLabel={`Placement preference for ${selectedCatalogMeta?.label}: ${selectedPrefMeta.label}`}
              accessibilityState={{ disabled: isLocked }}
              testID={`hiding-pref-selector-${resolvedSelectedSpotId}`}
              style={({ pressed }) => [
                styles.prefSelectorButton,
                isLocked && styles.stepButtonDisabled,
                pressed && !isLocked && styles.prefSelectorPressed,
              ]}
            >
              <View style={styles.prefSelectorCopy}>
                <Text style={styles.prefSelectorValue} numberOfLines={1}>
                  {selectedPrefMeta.label}
                </Text>
                <Text style={styles.prefSelectorDesc} numberOfLines={2}>
                  {selectedPrefMeta.description}
                </Text>
              </View>
              <Text style={styles.prefSelectorChevron}>Change</Text>
            </Pressable>
          </View>
        </View>

        {/* Runtime Specs, Camera, Movement & Prerequisites */}
        <View style={styles.specsContainer}>
          <Pressable
            onPress={toggleSpecsPanel}
            accessibilityRole="button"
            accessibilityLabel={`${showSpecsPanel ? 'Hide' : 'Show'} Android runtime behavior and prerequisites for ${selectedCatalogMeta?.label}`}
            accessibilityState={{ expanded: showSpecsPanel }}
            testID="hiding-specs-toggle-button"
            style={({ pressed }) => [
              styles.specsHeaderRow,
              pressed && styles.specsHeaderPressed,
            ]}
          >
            <View style={styles.specsHeaderTitleGroup}>
              <Text style={styles.specsHeading}>
                Android Runtime Specs & Prerequisites
              </Text>
              <Text style={styles.specsControllerTag}>
                {selectedSpecs?.controllerName}
              </Text>
            </View>
            <Text style={styles.prefSelectorChevron}>
              {showSpecsPanel ? 'Collapse' : 'Expand'}
            </Text>
          </Pressable>

          {showSpecsPanel && selectedSpecs ? (
            <View style={styles.specsBody}>
              <View style={styles.metricsRow}>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>Concealment</Text>
                  <Text style={styles.metricValue}>
                    {selectedSpecs.concealmentPct}%
                  </Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>Safe Hold / Warn</Text>
                  <Text style={styles.metricValue}>
                    {selectedSpecs.maxDurationSec}s / {selectedSpecs.warningSec}s
                  </Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>Trigger Radius</Text>
                  <Text style={styles.metricValue}>
                    {selectedSpecs.triggerRadius.toFixed(2)}m
                  </Text>
                </View>
                <View style={styles.metricTile}>
                  <Text style={styles.metricLabel}>Vertical Offset</Text>
                  <Text style={styles.metricValue}>
                    {selectedSpecs.verticalOffsetLabel}
                  </Text>
                </View>
              </View>

              <View style={styles.specRowsList}>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>HUD Prompts</Text>
                  <Text style={styles.specVal}>
                    Enter: &ldquo;{selectedSpecs.interactPrompt}&rdquo; · Exit:
                    &ldquo;{selectedSpecs.exitPrompt}&rdquo;
                  </Text>
                </View>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>Camera & Look</Text>
                  <Text style={styles.specVal}>
                    {selectedSpecs.yawLookArcLabel} ·{' '}
                    {selectedSpecs.cameraBehavior}
                  </Text>
                </View>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>Entry / Cover</Text>
                  <Text style={styles.specVal}>
                    {selectedSpecs.doorOrCoverMechanic}
                  </Text>
                </View>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>Close Discovery & Light</Text>
                  <Text style={styles.specVal}>
                    {selectedSpecs.closeDiscoveryRadius > 0
                      ? `Exposed within ${selectedSpecs.closeDiscoveryRadius.toFixed(2)}m close inspection.`
                      : 'No close-proximity auto-discovery unless compromised.'}{' '}
                    Flashlight ON raises exposure (+
                    {selectedSpecs.flashlightExposureRate}/s, visible at{' '}
                    {selectedSpecs.flashlightDetectRange}m).
                  </Text>
                </View>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>Colliders & Topology</Text>
                  <Text style={styles.specVal}>
                    {selectedSpecs.colliderRule} Topologies:{' '}
                    {selectedSpecs.preferredTopologies.join(', ')}.
                  </Text>
                </View>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>Damage & Pre-Entry Rules</Text>
                  <Text style={styles.specVal}>
                    {selectedSpecs.damageInterruption} {selectedSpecs.preEntryBlockers}
                  </Text>
                </View>
                <View style={styles.specLine}>
                  <Text style={styles.specKey}>Spot Notes</Text>
                  <Text style={styles.specVal}>
                    {selectedSpecs.corridorRequirement}.{' '}
                    {selectedSpecs.specialPrerequisite}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </View>

      {/* Optional Runtime Placement Report / Host Test Status */}
      {selectedReportMetrics ? (
        <View
          style={[
            styles.callout,
            selectedReportMetrics.missingCount > 0 ||
            selectedReportMetrics.failures.length > 0
              ? styles.calloutWarning
              : styles.calloutInfo,
          ]}
          testID="hiding-placement-report-callout"
        >
          <Text style={styles.calloutTitle}>
            Latest Generation Placement Report — {selectedCatalogMeta?.label}
          </Text>
          <Text
            style={
              selectedReportMetrics.missingCount > 0
                ? styles.calloutWarningText
                : styles.calloutInfoText
            }
          >
            Requested: {selectedReportMetrics.requestedCount ?? 'Auto'} · Placed:{' '}
            {selectedReportMetrics.placedCount ?? 0}
            {selectedReportMetrics.missingCount
              ? ` · Unplaced: ${selectedReportMetrics.missingCount}`
              : ''}
            {selectedReportMetrics.unselectedSpawnCount !== null
              ? ` · Unselected spots spawned: ${selectedReportMetrics.unselectedSpawnCount}`
              : ''}
            {selectedReportMetrics.prefMeta?.fallbackUsed
              ? ' (preference fallback used)'
              : ''}
          </Text>
          {selectedReportMetrics.failures.map((failure, index) => (
            <Text
              key={`${failure?.reason || 'failure'}-${index}`}
              style={styles.calloutWarningText}
            >
              - {failure?.reason || 'Placement constraint prevented spawning.'}
            </Text>
          ))}
        </View>
      ) : null}

      {runtimeTestStatus && typeof runtimeTestStatus.message === 'string' ? (
        <View
          style={[
            styles.callout,
            runtimeTestStatus.level === 'error'
              ? styles.calloutError
              : runtimeTestStatus.level === 'warning'
                ? styles.calloutWarning
                : styles.calloutInfo,
          ]}
          testID="hiding-runtime-test-status-callout"
        >
          <Text style={styles.calloutTitle}>Runtime Test Status</Text>
          <Text
            style={
              runtimeTestStatus.level === 'error'
                ? styles.calloutErrorText
                : runtimeTestStatus.level === 'warning'
                  ? styles.calloutWarningText
                  : styles.calloutInfoText
            }
          >
            {runtimeTestStatus.message}
          </Text>
        </View>
      ) : null}

      {/* Config Validation & Notices */}
      {hidingErrors.length > 0 ? (
        <View style={[styles.callout, styles.calloutError]}>
          <Text style={styles.calloutTitle}>Configuration Errors</Text>
          {hidingErrors.map((errMsg, idx) => (
            <Text key={`hiding-err-${idx}`} style={styles.calloutErrorText}>
              - {errMsg}
            </Text>
          ))}
        </View>
      ) : null}

      {hidingWarnings.length > 0 ? (
        <View style={[styles.callout, styles.calloutWarning]}>
          <Text style={styles.calloutTitle}>Warnings</Text>
          {hidingWarnings.map((warnMsg, idx) => (
            <Text key={`hiding-warn-${idx}`} style={styles.calloutWarningText}>
              - {warnMsg}
            </Text>
          ))}
        </View>
      ) : null}

      {actionNotices.length > 0 ? (
        <View style={[styles.callout, styles.calloutInfo]}>
          <Text style={styles.calloutTitle}>Configuration Updates</Text>
          {actionNotices.map((noticeMsg, idx) => (
            <Text key={`hiding-notice-${idx}`} style={styles.calloutInfoText}>
              - {noticeMsg}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Placement Preference Modal */}
      <Modal
        visible={preferenceModalOpen}
        onClose={() => setPreferenceModalOpen(false)}
        title={`${selectedCatalogMeta?.label || 'Hiding Spot'} Placement`}
        subtitle="Select a placement preference for procedural Sandbox generation."
        size="md"
        footer={
          <Button
            size="sm"
            variant="secondary"
            onPress={() => setPreferenceModalOpen(false)}
          >
            Close
          </Button>
        }
        testID="hiding-preference-modal"
      >
        <View style={styles.prefModalList}>
          {selectedSupportedPrefs.map((prefOption) => {
            const prefMeta = resolvePreferenceMetadata(
              prefOption.id,
              selectedSupportedPrefs
            );
            const isSelected = selectedState.pref === prefOption.id;
            return (
              <Pressable
                key={prefOption.id}
                onPress={() =>
                  handleSelectPreference(resolvedSelectedSpotId, prefOption.id)
                }
                accessibilityRole="radio"
                accessibilityLabel={`${prefMeta.label}. ${prefMeta.description}`}
                accessibilityState={{ selected: isSelected }}
                testID={`hiding-pref-option-${prefOption.id}`}
                style={({ pressed }) => [
                  styles.prefOptionRow,
                  isSelected && styles.prefOptionRowSelected,
                  pressed && !isSelected && styles.prefOptionRowPressed,
                ]}
              >
                <View style={styles.prefOptionCopy}>
                  <View style={styles.prefOptionTitleRow}>
                    <Text
                      style={[
                        styles.prefOptionTitle,
                        isSelected && styles.prefOptionTitleSelected,
                      ]}
                    >
                      {prefMeta.label}
                    </Text>
                    <Text style={styles.prefOptionId}>{prefOption.id}</Text>
                  </View>
                  <Text style={styles.prefOptionDesc}>
                    {prefMeta.description}
                  </Text>
                </View>

                <View
                  style={[
                    styles.radioOuter,
                    isSelected && styles.radioOuterSelected,
                  ]}
                >
                  {isSelected ? <View style={styles.radioInner} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionRoot: {
    width: '100%',
    gap: SPACING[3],
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  headerTitleGroup: {
    flex: 1,
    minWidth: 240,
    gap: SPACING[1],
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  sectionTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.lg,
    lineHeight: Math.round(TYPOGRAPHY.sizes.lg * TYPOGRAPHY.lineHeights.tight),
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  categoryBadge: {
    paddingVertical: 3,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  categoryBadgeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  isolationModeBadge: {
    paddingVertical: 3,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  isolationModeBadgeActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: COLORS.player,
  },
  isolationModeBadgeDefault: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.borderStone,
  },
  isolationModeBadgeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  isolationModeBadgeTextActive: {
    color: COLORS.playerHover,
  },
  isolationModeBadgeTextDefault: {
    color: COLORS.textSecondary,
  },
  sectionSubtitle: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: 19,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  headerMetaActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  capReadout: {
    paddingVertical: 6,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    alignItems: 'flex-end',
  },
  capLabel: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  capValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  headerButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  policyRow: {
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
  policyTextBlock: {
    flex: 1,
    minWidth: 210,
    gap: 2,
  },
  policyTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  policyDescription: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  selectorBlock: {
    gap: SPACING[2],
  },
  selectorHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  selectorSectionHeading: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  selectorHintText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  selectorGrid: {
    gap: SPACING[2],
  },
  selectorGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
  },
  selectorCard: {
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    padding: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
    gap: 6,
  },
  selectorCardTwoCol: {
    width: '48.8%',
    flexGrow: 1,
  },
  selectorCardDisabled: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderFaint,
  },
  selectorCardSelected: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
  },
  selectorCardPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  selectorCardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  selectorTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  selectorTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  selectorTitleDisabled: {
    color: COLORS.textSecondary,
  },
  selectorTitleSelected: {
    color: COLORS.playerHover,
  },
  selectorIdText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  selectorBadgeGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  badgeIsolated: {
    paddingVertical: 2,
    paddingHorizontal: 5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(245, 158, 11, 0.20)',
    borderWidth: 1,
    borderColor: COLORS.player,
  },
  badgeIsolatedText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 9.5,
    color: COLORS.player,
    includeFontPadding: false,
  },
  badgeSelected: {
    paddingVertical: 2,
    paddingHorizontal: 5,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.player,
  },
  badgeSelectedText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 9.5,
    color: COLORS.textInverse,
    includeFontPadding: false,
  },
  selectorCardBottomRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  statePill: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  statePillMuted: {
    backgroundColor: COLORS.bgChamber,
    borderColor: COLORS.borderStone,
  },
  statePillWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  statePillInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  statePillActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: COLORS.playerBorder,
  },
  statePillText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  statePillTextMuted: {
    color: COLORS.textMuted,
  },
  statePillTextWarning: {
    color: COLORS.warningText,
  },
  statePillTextInfo: {
    color: COLORS.infoText,
  },
  statePillTextActive: {
    color: COLORS.playerHover,
  },
  selectorMetaSummary: {
    flex: 1,
    minWidth: 90,
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    textAlign: 'right',
    includeFontPadding: false,
  },
  detailCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevated,
    gap: SPACING[3],
  },
  detailHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  detailTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  detailTitleLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  detailTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.md,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  enclosureBadge: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  enclosureBadgeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    textTransform: 'uppercase',
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  aliasBadge: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  aliasBadgeText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  detailDescription: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  switchPressable: {
    minWidth: 74,
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    justifyContent: 'center',
  },
  switchTrack: {
    flexShrink: 0,
    width: 74,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    justifyContent: 'space-between',
  },
  switchTrackOn: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: COLORS.player,
  },
  switchTrackOff: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  switchTrackDisabled: {
    opacity: 0.55,
  },
  switchThumb: {
    width: 20,
    height: 24,
    borderRadius: 4,
  },
  switchThumbOn: {
    backgroundColor: COLORS.player,
  },
  switchThumbOff: {
    backgroundColor: COLORS.textMuted,
  },
  switchStateText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  switchStateTextOn: {
    color: COLORS.player,
  },
  switchStateTextOff: {
    color: COLORS.textMuted,
  },
  isolationBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.playerBorder,
    backgroundColor: COLORS.bgChamber,
  },
  isolationCopy: {
    flex: 1,
    minWidth: 210,
    gap: 3,
  },
  isolationHeading: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  isolationDescription: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  isolationActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  controlsGrid: {
    gap: SPACING[3],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  controlBlock: {
    gap: 6,
  },
  controlLabelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  controlLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  limitHint: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  stepButton: {
    width: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    height: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevatedHover,
  },
  stepButtonDisabled: {
    opacity: 0.4,
  },
  stepButtonText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  qtyInput: {
    flex: 1,
    minWidth: 64,
    height: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  qtyInputError: {
    borderColor: COLORS.danger,
  },
  qtyInputZero: {
    borderColor: COLORS.warningBorder,
    color: COLORS.warningText,
  },
  autoButton: {
    minWidth: 74,
    height: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoButtonActive: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  autoButtonReset: {
    backgroundColor: COLORS.bgChamber,
    borderColor: COLORS.borderStone,
  },
  autoButtonPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevatedHover,
  },
  autoButtonText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  autoButtonTextActive: {
    color: COLORS.infoText,
  },
  inlineErrorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  disabledPreservedBar: {
    paddingVertical: 6,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  disabledPreservedText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    lineHeight: 15,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  prefSelectorButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
  },
  prefSelectorPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  prefSelectorCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  prefSelectorValue: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefSelectorDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    lineHeight: 15.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  prefSelectorChevron: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  specsContainer: {
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    overflow: 'hidden',
  },
  specsHeaderRow: {
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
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
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  specsHeading: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  specsControllerTag: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  specsBody: {
    padding: SPACING[3],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
    gap: SPACING[3],
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  metricTile: {
    flexGrow: 1,
    minWidth: 120,
    padding: SPACING[2],
    borderRadius: RADII.xs,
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
    fontSize: 12.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  specRowsList: {
    gap: 8,
  },
  specLine: {
    gap: 2,
  },
  specKey: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.playerHover,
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
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
  },
  calloutInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  calloutWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  calloutError: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  calloutTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  calloutInfoText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  calloutWarningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  calloutErrorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  prefModalList: {
    gap: SPACING[2],
  },
  prefOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  prefOptionRowSelected: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: COLORS.player,
  },
  prefOptionRowPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  prefOptionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  prefOptionTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  prefOptionTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefOptionTitleSelected: {
    color: COLORS.playerHover,
  },
  prefOptionId: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  prefOptionDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  radioOuter: {
    flexShrink: 0,
    width: 20,
    height: 20,
    borderRadius: RADII.full,
    borderWidth: 2,
    borderColor: COLORS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: COLORS.player,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: RADII.full,
    backgroundColor: COLORS.player,
  },
});
