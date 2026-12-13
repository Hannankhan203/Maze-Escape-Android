/**
 * Collectibles & Abilities Configuration for THE ABYSS (Android / Expo)
 *
 * Ported directly from reference/web-pause-screen/source/src/game/mechanics/collectiblesConfig.js.
 * Defines the canonical 12-item catalog (11 collectibles + flare ammo) used by
 * the Abilities Reference sub-view in the Pause Screen, inventory displays, and
 * cloud save compatibility.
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
 * Complete catalog of collectible & ability definitions.
 * Hotkey slots match the canonical reference order; touch-action badges
 * adapt cleanly for native Android controls.
 */
export const COLLECTIBLE_DEFINITIONS = Object.freeze({
  [COLLECTIBLE_TYPES.HEALTH_CAPSULE]: Object.freeze({
    type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
    name: 'Health Capsule',
    shortName: 'Med-Cap',
    category: COLLECTIBLE_CATEGORY.SURVIVAL,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 1,
    hotkeyLabel: 'Slot 1',
    color: '#ef4444',
    accentColor: '#fca5a5',
    emissiveColor: '#dc2626',
    healAmount: 35,
    scoreBonus: 120,
    minLevel: 1,
    description: 'Restores 35% of your maximum health when activated.',
    effectSummary: '+35% Health',
    pickupFeedback: 'Stored Health Capsule',
  }),
  [COLLECTIBLE_TYPES.ENERGY_CELL]: Object.freeze({
    type: COLLECTIBLE_TYPES.ENERGY_CELL,
    name: 'Energy Cell',
    shortName: 'Battery',
    category: COLLECTIBLE_CATEGORY.SURVIVAL,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 2,
    hotkeyLabel: 'Slot 2',
    color: '#22c55e',
    accentColor: '#86efac',
    emissiveColor: '#16a34a',
    rechargeAmount: 45,
    scoreBonus: 100,
    minLevel: 1,
    description: 'Recharges 45% of your flashlight battery on demand.',
    effectSummary: '+45% Battery',
    pickupFeedback: 'Stored Energy Cell',
  }),
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: Object.freeze({
    type: COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
    name: 'Spectral Compass',
    shortName: 'Compass',
    category: COLLECTIBLE_CATEGORY.NAVIGATION,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 3,
    hotkeyLabel: 'Slot 3',
    color: '#38bdf8',
    accentColor: '#bae6fd',
    emissiveColor: '#0284c7',
    durationMs: 25000,
    scoreBonus: 140,
    minLevel: 1,
    description:
      'Points toward the exit or nearest uncollected keycard for 25s.',
    effectSummary: 'Wayfinder (25s)',
    pickupFeedback: 'Stored Spectral Compass',
  }),
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: Object.freeze({
    type: COLLECTIBLE_TYPES.PHANTOM_VEIL,
    name: 'Phantom Veil',
    shortName: 'Veil',
    category: COLLECTIBLE_CATEGORY.DEFENSE,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 4,
    hotkeyLabel: 'Slot 4',
    color: '#a855f7',
    accentColor: '#e9d5ff',
    emissiveColor: '#7e22ce',
    durationMs: 12000,
    scoreBonus: 180,
    minLevel: 2,
    description:
      'Grants spectral stealth, rendering you invisible to enemies for 12s.',
    effectSummary: 'Stealth (12s)',
    pickupFeedback: 'Stored Phantom Veil',
  }),
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: Object.freeze({
    type: COLLECTIBLE_TYPES.TIME_FRAGMENT,
    name: 'Time Fragment',
    shortName: 'Chronos',
    category: COLLECTIBLE_CATEGORY.DEFENSE,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 5,
    hotkeyLabel: 'Slot 5',
    color: '#06b6d4',
    accentColor: '#a5f3fc',
    emissiveColor: '#0891b2',
    durationMs: 10000,
    enemySlowFactor: 0.45,
    scoreBonus: 175,
    minLevel: 3,
    description: 'Distorts time, slowing nearby enemy movement by 55% for 10s.',
    effectSummary: 'Slow Enemies (10s)',
    pickupFeedback: 'Stored Time Fragment',
  }),
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: Object.freeze({
    type: COLLECTIBLE_TYPES.WATCHERS_EYE,
    name: "Watcher's Eye",
    shortName: 'Sight',
    category: COLLECTIBLE_CATEGORY.NAVIGATION,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 6,
    hotkeyLabel: 'Slot 6',
    color: '#e879f9',
    accentColor: '#f5d0fe',
    emissiveColor: '#c026d3',
    durationMs: 18000,
    scoreBonus: 160,
    minLevel: 2,
    description:
      'Reveals nearby enemies and keycard locations on radar for 18s.',
    effectSummary: 'Entity Sense (18s)',
    pickupFeedback: "Stored Watcher's Eye",
  }),
  [COLLECTIBLE_TYPES.ECHO_PULSE]: Object.freeze({
    type: COLLECTIBLE_TYPES.ECHO_PULSE,
    name: 'Echo Pulse',
    shortName: 'Pulse',
    category: COLLECTIBLE_CATEGORY.UTILITY,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 7,
    hotkeyLabel: 'Slot 7',
    color: '#6366f1',
    accentColor: '#c7d2fe',
    emissiveColor: '#4f46e5',
    pulseDurationMs: 2600,
    stunDurationMs: 3200,
    radiusCells: 5,
    scoreBonus: 165,
    minLevel: 2,
    description:
      'Emits a sonic wave revealing corridors and stunning nearby enemies.',
    effectSummary: 'Sonar + Stun',
    pickupFeedback: 'Stored Echo Pulse',
  }),
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: Object.freeze({
    type: COLLECTIBLE_TYPES.SPIRIT_LANTERN,
    name: 'Spirit Lantern',
    shortName: 'Lantern',
    category: COLLECTIBLE_CATEGORY.UTILITY,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 8,
    hotkeyLabel: 'Slot 8',
    color: '#fbbf24',
    accentColor: '#fef08a',
    emissiveColor: '#d97706',
    durationMs: 20000,
    scoreBonus: 150,
    minLevel: 1,
    description:
      'Projects warm radial aura light without draining battery for 20s.',
    effectSummary: 'Aura Light (20s)',
    pickupFeedback: 'Stored Spirit Lantern',
  }),
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: Object.freeze({
    type: COLLECTIBLE_TYPES.ECHO_REVEAL,
    name: 'Echo Reveal',
    shortName: 'Path',
    category: COLLECTIBLE_CATEGORY.NAVIGATION,
    activation: COLLECTIBLE_ACTIVATION_MODE.MANUAL,
    hotkeySlot: 9,
    hotkeyLabel: 'Slot 9',
    color: '#14b8a6',
    accentColor: '#99f6e4',
    emissiveColor: '#0d9488',
    durationMs: 12000,
    scoreBonus: 150,
    minLevel: 1,
    description:
      'Illuminates a glowing shortest path along the floor to the exit for 12s.',
    effectSummary: 'Exit Path (12s)',
    pickupFeedback: 'Stored Echo Reveal',
  }),
  [COLLECTIBLE_TYPES.WARDING_CHARM]: Object.freeze({
    type: COLLECTIBLE_TYPES.WARDING_CHARM,
    name: 'Warding Charm',
    shortName: 'Ward',
    category: COLLECTIBLE_CATEGORY.DEFENSE,
    activation: COLLECTIBLE_ACTIVATION_MODE.PASSIVE,
    hotkeySlot: null,
    hotkeyLabel: 'Auto',
    color: '#f59e0b',
    accentColor: '#fde68a',
    emissiveColor: '#b45309',
    maxStacks: 2,
    scoreBonus: 200,
    minLevel: 1,
    description:
      'Automatically absorbs the next enemy strike and repels the attacker.',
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
    color: '#60a5fa',
    accentColor: '#dbeafe',
    emissiveColor: '#2563eb',
    scoreBonus: 250,
    minLevel: 1,
    description:
      'Crystalline essence that boosts your score and unlocks mastery stars.',
    effectSummary: '+250 Score',
    pickupFeedback: '+250 Soul Shards',
  }),
  [COLLECTIBLE_TYPES.FLARE_AMMO]: Object.freeze({
    type: COLLECTIBLE_TYPES.FLARE_AMMO,
    name: 'Flare Ammo',
    shortName: 'Flares',
    category: COLLECTIBLE_CATEGORY.COMBAT,
    activation: COLLECTIBLE_ACTIVATION_MODE.IMMEDIATE,
    hotkeySlot: null,
    hotkeyLabel: 'Ammo',
    color: '#f97316',
    accentColor: '#fed7aa',
    emissiveColor: '#ea580c',
    ammoAmount: FLARE_AMMO_PICKUP_REWARD,
    scoreBonus: 110,
    minLevel: 3,
    description:
      'Rare pyrotechnic flare canisters (+2 rounds) that replenish your Flare Gun (max 3).',
    effectSummary: '+2 Flares (Max 3)',
    pickupFeedback: '+2 Flare Rounds',
  }),
});

export const COLLECTIBLE_TYPE_LIST = Object.freeze(
  Object.values(COLLECTIBLE_TYPES)
);

export const INVENTORY_COLLECTIBLE_TYPES = Object.freeze(
  COLLECTIBLE_TYPE_LIST.filter(
    (type) =>
      COLLECTIBLE_DEFINITIONS[type].activation ===
      COLLECTIBLE_ACTIVATION_MODE.MANUAL
  )
);

export const HOTKEY_COLLECTIBLE_ORDER = Object.freeze(
  INVENTORY_COLLECTIBLE_TYPES.slice().sort(
    (a, b) =>
      (COLLECTIBLE_DEFINITIONS[a].hotkeySlot || 99) -
      (COLLECTIBLE_DEFINITIONS[b].hotkeySlot || 99)
  )
);

export function getCollectibleDefinition(type) {
  return COLLECTIBLE_DEFINITIONS[type] || null;
}

export function createInitialInventory() {
  const inventory = {};
  for (let i = 0; i < INVENTORY_COLLECTIBLE_TYPES.length; i += 1) {
    inventory[INVENTORY_COLLECTIBLE_TYPES[i]] = 0;
  }
  return inventory;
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
