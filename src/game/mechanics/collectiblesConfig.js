/**
 * Collectibles & Abilities Configuration for THE ABYSS (Android / Expo)
 *
 * Canonical catalog aligned 1:1 with `reference/web-collectibles/source/src/game/mechanics/collectiblesConfig.js`
 * while preserving the rich UI metadata used by `AbilitiesContent.jsx` and HUD components.
 */

import { FLARE_AMMO_PICKUP_REWARD } from './flareGunConfig';

export const COLLECTIBLE_TYPES = Object.freeze({
  HEALTH_CAPSULE: 'health_capsule',
  SOUL_SHARDS: 'soul_shards',
  SPECTRAL_COMPASS: 'spectral_compass',
  PHANTOM_VEIL: 'phantom_veil',
  ENERGY_CELL: 'energy_cell',
  WARDING_CHARM: 'warding_charm',
  TIME_FRAGMENT: 'time_fragment',
  WATCHERS_EYE: 'watchers_eye',
  ECHO_PULSE: 'echo_pulse',
  SPIRIT_LANTERN: 'spirit_lantern',
  ECHO_REVEAL: 'echo_reveal',
  FLARE_AMMO: 'flare_ammo',
});

export const KEYCARD_COLLECTIBLE_TYPE = 'resonance_keycard';

export const PERMANENT_COLLECTIBLE_CATEGORIES = Object.freeze([
  COLLECTIBLE_TYPES.SOUL_SHARDS,
  COLLECTIBLE_TYPES.HEALTH_CAPSULE,
  KEYCARD_COLLECTIBLE_TYPE,
  COLLECTIBLE_TYPES.ECHO_REVEAL,
]);

export const OPTIONAL_COLLECTIBLE_CATEGORIES = Object.freeze([
  COLLECTIBLE_TYPES.ENERGY_CELL,
  COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
  COLLECTIBLE_TYPES.PHANTOM_VEIL,
  COLLECTIBLE_TYPES.WARDING_CHARM,
  COLLECTIBLE_TYPES.TIME_FRAGMENT,
  COLLECTIBLE_TYPES.WATCHERS_EYE,
  COLLECTIBLE_TYPES.ECHO_PULSE,
  COLLECTIBLE_TYPES.SPIRIT_LANTERN,
]);

export const ALL_COLLECTIBLE_CATEGORIES = Object.freeze([
  ...PERMANENT_COLLECTIBLE_CATEGORIES,
  ...OPTIONAL_COLLECTIBLE_CATEGORIES,
]);

export const OPTIONAL_COLLECTIBLE_PICK_COUNT = 4;
export const ACTIVE_COLLECTIBLE_CATEGORY_COUNT = 8;

export const COLLECTIBLE_ACTIVATION_MODE = Object.freeze({
  MANUAL: 'manual',
  PASSIVE: 'passive',
  IMMEDIATE: 'immediate',
});

export const COLLECTIBLE_CATEGORY = Object.freeze({
  SURVIVAL: 'survival',
  NAVIGATION: 'navigation',
  DEFENSE: 'defense',
  UTILITY: 'utility',
  PROGRESSION: 'progression',
  COMBAT: 'combat',
});

/**
 * Authoritative simulation config consumed by placement, reducer, and effects.
 */
export const COLLECTIBLE_CONFIG = Object.freeze({
  [COLLECTIBLE_TYPES.HEALTH_CAPSULE]: Object.freeze({
    type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
    label: 'Health Capsule',
    shortLabel: 'Health',
    category: 'vitality',
    shortcut: '',
    restorePercent: 25,
    description:
      'Restores 25% of maximum player health. Cannot be collected when health is full.',
    durationMs: 0,
    stackable: false,
  }),
  [COLLECTIBLE_TYPES.SOUL_SHARDS]: Object.freeze({
    type: COLLECTIBLE_TYPES.SOUL_SHARDS,
    label: 'Soul Shards',
    shortLabel: 'Shards',
    category: 'resonance',
    shortcut: '',
    scoreValue: 125,
    description:
      'Resonance fragment pulsing with supernatural energy. Increases survival score (+125).',
    durationMs: 0,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: Object.freeze({
    type: COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
    label: 'Spectral Compass',
    shortLabel: 'Compass',
    category: 'artifact',
    shortcut: '',
    description:
      'Temporarily attracts nearby Soul Shards toward the player for 6 seconds.',
    durationMs: 6000,
    stackable: false,
  }),
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: Object.freeze({
    type: COLLECTIBLE_TYPES.PHANTOM_VEIL,
    label: 'Phantom Veil',
    shortLabel: 'Veil',
    category: 'artifact',
    shortcut: 'Q',
    description:
      'Store and manually activate to conceal player from enemy detection for 4 seconds.',
    durationMs: 4000,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.ENERGY_CELL]: Object.freeze({
    type: COLLECTIBLE_TYPES.ENERGY_CELL,
    label: 'Energy Cell',
    shortLabel: 'Battery',
    category: 'power',
    shortcut: '',
    restorePercent: 30,
    description:
      'Restores 30% of maximum flashlight battery. Cannot be collected when battery is full.',
    durationMs: 0,
    stackable: false,
  }),
  [COLLECTIBLE_TYPES.WARDING_CHARM]: Object.freeze({
    type: COLLECTIBLE_TYPES.WARDING_CHARM,
    label: 'Warding Charm',
    shortLabel: 'Warden',
    category: 'relic',
    shortcut: '',
    description: 'Absorbs one enemy attack, granting one-hit protection.',
    durationMs: 0,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: Object.freeze({
    type: COLLECTIBLE_TYPES.TIME_FRAGMENT,
    label: 'Time Fragment',
    shortLabel: 'Time',
    category: 'relic',
    shortcut: 'T',
    description:
      'Store and manually activate to slow nearby enemies within 8 tiles by 50% for 5 seconds.',
    durationMs: 5000,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: Object.freeze({
    type: COLLECTIBLE_TYPES.WATCHERS_EYE,
    label: "Watcher's Eye",
    shortLabel: 'Eye',
    category: 'artifact',
    shortcut: 'F',
    description:
      'Store and manually activate to reveal nearby enemies through walls within 10 tiles for 6 seconds.',
    durationMs: 6000,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.ECHO_PULSE]: Object.freeze({
    type: COLLECTIBLE_TYPES.ECHO_PULSE,
    label: 'Echo Pulse',
    shortLabel: 'Pulse',
    category: 'consumable',
    shortcut: 'E',
    description:
      'Store and manually activate to emit a pulse stunning nearby enemies within 6 tiles for 2 seconds.',
    durationMs: 2000,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: Object.freeze({
    type: COLLECTIBLE_TYPES.SPIRIT_LANTERN,
    label: 'Spirit Lantern',
    shortLabel: 'Lantern',
    category: 'artifact',
    shortcut: '',
    description:
      'Illuminates the area and reveals nearby paths within 8 tiles for 8 seconds.',
    durationMs: 8000,
    stackable: false,
  }),
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: Object.freeze({
    type: COLLECTIBLE_TYPES.ECHO_REVEAL,
    label: 'Echo Reveal',
    shortLabel: 'Echo',
    category: 'ability',
    shortcut: '',
    description: 'Reveals the BFS shortest route to the exit gate.',
    durationMs: 4500,
    stackable: true,
  }),
  [COLLECTIBLE_TYPES.FLARE_AMMO]: Object.freeze({
    type: COLLECTIBLE_TYPES.FLARE_AMMO,
    label: 'Flare Ammo',
    shortLabel: 'Flares',
    category: 'ordnance',
    shortcut: '',
    ammoAmount: FLARE_AMMO_PICKUP_REWARD,
    description: `Restores up to +${FLARE_AMMO_PICKUP_REWARD} Flare Gun rounds. Cannot be collected when flare ammo is full.`,
    durationMs: 0,
    stackable: false,
  }),
});

export const MANUAL_COLLECTIBLE_TYPES = Object.freeze([
  COLLECTIBLE_TYPES.PHANTOM_VEIL,
  COLLECTIBLE_TYPES.TIME_FRAGMENT,
  COLLECTIBLE_TYPES.WATCHERS_EYE,
  COLLECTIBLE_TYPES.ECHO_PULSE,
]);

/**
 * Rich UI catalog for Pause Screen Abilities Reference, HUD, and hotbar.
 * Synchronized 1:1 with authoritative COLLECTIBLE_CONFIG values.
 */
export const COLLECTIBLE_DEFINITIONS = Object.freeze({
  [COLLECTIBLE_TYPES.HEALTH_CAPSULE]: Object.freeze({
    type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
    name: 'Health Capsule',
    shortName: 'Med-Cap',
    category: COLLECTIBLE_CATEGORY.SURVIVAL,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Auto',
    color: '#ef4444',
    accentColor: '#fecaca',
    emissiveColor: '#dc2626',
    healAmount: 25,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.HEALTH_CAPSULE].description,
    effectSummary: '+25% Health',
    pickupFeedback: 'Health Restored (+25%)',
  }),
  [COLLECTIBLE_TYPES.ENERGY_CELL]: Object.freeze({
    type: COLLECTIBLE_TYPES.ENERGY_CELL,
    name: 'Energy Cell',
    shortName: 'Battery',
    category: COLLECTIBLE_CATEGORY.SURVIVAL,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Auto',
    color: '#34d399',
    accentColor: '#a7f3d0',
    emissiveColor: '#059669',
    rechargeAmount: 30,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ENERGY_CELL].description,
    effectSummary: '+30% Battery',
    pickupFeedback: 'Battery Recharged (+30%)',
  }),
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: Object.freeze({
    type: COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
    name: 'Spectral Compass',
    shortName: 'Compass',
    category: COLLECTIBLE_CATEGORY.NAVIGATION,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Auto',
    color: '#38bdf8',
    accentColor: '#bae6fd',
    emissiveColor: '#0284c7',
    durationMs: 6000,
    scoreBonus: 100,
    minLevel: 1,
    description:
      COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.SPECTRAL_COMPASS].description,
    effectSummary: 'Magnet Shards (6s)',
    pickupFeedback: 'Spectral Compass Activated (6s)',
  }),
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: Object.freeze({
    type: COLLECTIBLE_TYPES.PHANTOM_VEIL,
    name: 'Phantom Veil',
    shortName: 'Veil',
    category: COLLECTIBLE_CATEGORY.DEFENSE,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 1,
    hotkeyLabel: 'Slot Q',
    shortcut: 'Q',
    color: '#a855f7',
    accentColor: '#e9d5ff',
    emissiveColor: '#7e22ce',
    durationMs: 4000,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.PHANTOM_VEIL].description,
    effectSummary: 'Stealth (4s)',
    pickupFeedback: 'Stored Phantom Veil',
  }),
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: Object.freeze({
    type: COLLECTIBLE_TYPES.TIME_FRAGMENT,
    name: 'Time Fragment',
    shortName: 'Time',
    category: COLLECTIBLE_CATEGORY.DEFENSE,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 2,
    hotkeyLabel: 'Slot T',
    shortcut: 'T',
    color: '#22d3ee',
    accentColor: '#a5f3fc',
    emissiveColor: '#0891b2',
    durationMs: 5000,
    enemySlowFactor: 0.5,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.TIME_FRAGMENT].description,
    effectSummary: 'Slow 50% (5s)',
    pickupFeedback: 'Stored Time Fragment',
  }),
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: Object.freeze({
    type: COLLECTIBLE_TYPES.WATCHERS_EYE,
    name: "Watcher's Eye",
    shortName: 'Eye',
    category: COLLECTIBLE_CATEGORY.NAVIGATION,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 3,
    hotkeyLabel: 'Slot F',
    shortcut: 'F',
    color: '#e879f9',
    accentColor: '#f5d0fe',
    emissiveColor: '#c026d3',
    durationMs: 6000,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.WATCHERS_EYE].description,
    effectSummary: 'Entity Sense (6s)',
    pickupFeedback: "Stored Watcher's Eye",
  }),
  [COLLECTIBLE_TYPES.ECHO_PULSE]: Object.freeze({
    type: COLLECTIBLE_TYPES.ECHO_PULSE,
    name: 'Echo Pulse',
    shortName: 'Pulse',
    category: COLLECTIBLE_CATEGORY.UTILITY,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 4,
    hotkeyLabel: 'Slot E',
    shortcut: 'E',
    color: '#6366f1',
    accentColor: '#c7d2fe',
    emissiveColor: '#4f46e5',
    durationMs: 2000,
    stunDurationMs: 2000,
    radiusCells: 6,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ECHO_PULSE].description,
    effectSummary: 'Sonar + Stun (2s)',
    pickupFeedback: 'Stored Echo Pulse',
  }),
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: Object.freeze({
    type: COLLECTIBLE_TYPES.SPIRIT_LANTERN,
    name: 'Spirit Lantern',
    shortName: 'Lantern',
    category: COLLECTIBLE_CATEGORY.UTILITY,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Auto',
    color: '#fbbf24',
    accentColor: '#fef08a',
    emissiveColor: '#d97706',
    durationMs: 8000,
    scoreBonus: 100,
    minLevel: 1,
    description:
      COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.SPIRIT_LANTERN].description,
    effectSummary: 'Aura Light (8s)',
    pickupFeedback: 'Spirit Lantern Ignited (8s)',
  }),
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: Object.freeze({
    type: COLLECTIBLE_TYPES.ECHO_REVEAL,
    name: 'Echo Reveal',
    shortName: 'Echo',
    category: COLLECTIBLE_CATEGORY.NAVIGATION,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Auto',
    color: '#2dd4bf',
    accentColor: '#99f6e4',
    emissiveColor: '#0d9488',
    durationMs: 4500,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ECHO_REVEAL].description,
    effectSummary: 'Exit Path (4.5s)',
    pickupFeedback: 'Echo Reveal Activated',
  }),
  [COLLECTIBLE_TYPES.WARDING_CHARM]: Object.freeze({
    type: COLLECTIBLE_TYPES.WARDING_CHARM,
    name: 'Warding Charm',
    shortName: 'Warden',
    category: COLLECTIBLE_CATEGORY.DEFENSE,
    activation: COLLECTIBLE_ACTIVATION_MODE.PASSIVE,
    hotkeySlot: null,
    hotkeyLabel: 'Shield',
    color: '#f59e0b',
    accentColor: '#fde68a',
    emissiveColor: '#b45309',
    maxStacks: 99,
    scoreBonus: 100,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.WARDING_CHARM].description,
    effectSummary: 'Blocks 1 Hit',
    pickupFeedback: 'Warding Charm Equipped',
  }),
  [COLLECTIBLE_TYPES.SOUL_SHARDS]: Object.freeze({
    type: COLLECTIBLE_TYPES.SOUL_SHARDS,
    name: 'Soul Shards',
    shortName: 'Shards',
    category: COLLECTIBLE_CATEGORY.PROGRESSION,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Score',
    color: '#38bdf8',
    accentColor: '#dbeafe',
    emissiveColor: '#0284c7',
    scoreBonus: 125,
    minLevel: 1,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.SOUL_SHARDS].description,
    effectSummary: '+125 Score',
    pickupFeedback: '+125 Soul Shards',
  }),
  [COLLECTIBLE_TYPES.FLARE_AMMO]: Object.freeze({
    type: COLLECTIBLE_TYPES.FLARE_AMMO,
    name: 'Flare Ammo',
    shortName: 'Flares',
    category: COLLECTIBLE_CATEGORY.COMBAT,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Ammo',
    color: '#fb923c',
    accentColor: '#fed7aa',
    emissiveColor: '#ea580c',
    ammoAmount: FLARE_AMMO_PICKUP_REWARD,
    scoreBonus: 100,
    minLevel: 3,
    description: COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.FLARE_AMMO].description,
    effectSummary: `+${FLARE_AMMO_PICKUP_REWARD} Flares (Max 3)`,
    pickupFeedback: `+${FLARE_AMMO_PICKUP_REWARD} Flare Rounds`,
  }),
});

export const COLLECTIBLE_TYPE_LIST = Object.freeze(
  Object.values(COLLECTIBLE_TYPES)
);

/**
 * Canonical 11 inventory map keys persisted in `state.inventory` and
 * validated by Firestore rules (excludes immediate `flare_ammo`).
 */
export const INVENTORY_COLLECTIBLE_TYPES = Object.freeze([
  COLLECTIBLE_TYPES.HEALTH_CAPSULE,
  COLLECTIBLE_TYPES.SOUL_SHARDS,
  COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
  COLLECTIBLE_TYPES.PHANTOM_VEIL,
  COLLECTIBLE_TYPES.ENERGY_CELL,
  COLLECTIBLE_TYPES.WARDING_CHARM,
  COLLECTIBLE_TYPES.TIME_FRAGMENT,
  COLLECTIBLE_TYPES.WATCHERS_EYE,
  COLLECTIBLE_TYPES.ECHO_PULSE,
  COLLECTIBLE_TYPES.SPIRIT_LANTERN,
  COLLECTIBLE_TYPES.ECHO_REVEAL,
]);

export const HOTKEY_COLLECTIBLE_ORDER = Object.freeze([
  COLLECTIBLE_TYPES.PHANTOM_VEIL,
  COLLECTIBLE_TYPES.TIME_FRAGMENT,
  COLLECTIBLE_TYPES.WATCHERS_EYE,
  COLLECTIBLE_TYPES.ECHO_PULSE,
]);

export const POWERUP_TYPES = {
  ECHO_REVEAL: COLLECTIBLE_TYPES.ECHO_REVEAL,
};

export const POWERUP_CONFIG = {
  [COLLECTIBLE_TYPES.ECHO_REVEAL]:
    COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ECHO_REVEAL],
};

export function getCollectibleDefinition(type) {
  return COLLECTIBLE_DEFINITIONS[type] || null;
}

export function createInitialInventory() {
  const inv = {};
  for (let i = 0; i < INVENTORY_COLLECTIBLE_TYPES.length; i += 1) {
    inv[INVENTORY_COLLECTIBLE_TYPES[i]] = 0;
  }
  return inv;
}

export function createInitialActiveEffects() {
  return {
    echoRevealRemainingMs: 0,
    phantomVeilRemainingMs: 0,
    spectralCompassRemainingMs: 0,
    wardingCharmsCount: 0,
    timeFragmentRemainingMs: 0,
    watchersEyeRemainingMs: 0,
    spiritLanternRemainingMs: 0,
  };
}
