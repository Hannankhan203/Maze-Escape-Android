/**
 * Static Enemy Codex Reference Data for THE ABYSS (Android).
 *
 * Strictly grounded in authoritative Android simulation constants and verified
 * original Web reference behavior (`enemyPlacement.js`, `levelProgression.js`,
 * `flareGunConfig.js`, `minimap.js`, `collectiblesConfig.js`, `EnemyAgent.js`,
 * and `reference/web-enemies/documentation/*_TECHNICAL_REFERENCE.md`).
 *
 * Neither the Web reference nor Android implements an enemy discovery/unlock
 * persistence system; this module therefore exposes a static reference catalog
 * covering all three supported enemy archetypes: Wraith, Phantom, and Revenant.
 */

import {
  ALL_ENEMY_TYPES,
  ENEMY_ARCHETYPES,
  ENEMY_TYPES,
  resolveEnemyAiConfigForLevel,
} from '../generation/enemyPlacement';
import { ENEMY_PROGRESSION_SCHEDULE } from './levelProgression';
import {
  ENEMY_FLARE_HITBOX_HEIGHTS,
  INCAPACITATION_DURATION_BOUNDS,
  resolveEnemyIncapacitationDuration,
} from './flareGunConfig';
import {
  ENEMY_DIRECT_SIGHT_RADIUS_TILES,
  WATCHERS_EYE_REVEAL_RADIUS_TILES,
} from './minimap';
import { COLLECTIBLE_CONFIG, COLLECTIBLE_TYPES } from './collectiblesConfig';

export const ENEMY_CODEX_ORDER = Object.freeze([
  ENEMY_TYPES.WRAITH,
  ENEMY_TYPES.PHANTOM,
  ENEMY_TYPES.REVENANT,
]);

export const CODEX_PREVIEW_STATES = Object.freeze([
  Object.freeze({ id: 'patrol', label: 'Patrol' }),
  Object.freeze({ id: 'investigate', label: 'Alert' }),
  Object.freeze({ id: 'chase', label: 'Chase' }),
  Object.freeze({ id: 'incapacitated', label: 'Stunned' }),
]);

const FLARE_SAMPLE_LEVELS = Object.freeze([1, 5, 10, 11, 15, 20, 30]);

function formatSeconds(sec) {
  if (!Number.isFinite(sec)) return '—';
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}s` : `${rounded.toFixed(1)}s`;
}

function formatMeters(val) {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 100) / 100;
  return `${rounded} m`;
}

function formatSpeed(val) {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 100) / 100;
  return `${rounded} m/s`;
}

function formatDegrees(val) {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 10) / 10;
  return `${rounded}°`;
}

function buildFlareDurationRows(type) {
  return Object.freeze(
    FLARE_SAMPLE_LEVELS.map((level) => {
      const durationSec = resolveEnemyIncapacitationDuration(type, level);
      return Object.freeze({
        level,
        label: level === 30 ? 'Lv 30+' : `Lv ${level}`,
        durationSec,
        formatted: formatSeconds(durationSec),
        isRevenantDebut: type === ENEMY_TYPES.REVENANT && level === 11,
      });
    })
  );
}

function buildScalingSnapshot(type, sampleLevel) {
  const resolved = resolveEnemyAiConfigForLevel(type, sampleLevel);
  return Object.freeze({
    level: sampleLevel,
    patrolSpeed: resolved.patrolSpeed,
    investigateSpeed: resolved.investigateSpeed,
    chaseSpeed: resolved.chaseSpeed,
    visionRange: resolved.visionRange,
    hearingSprintRange: resolved.hearingSprintRange,
    hearingWalkRange: resolved.hearingWalkRange,
  });
}

function buildEntry(type, meta) {
  const archetype = ENEMY_ARCHETYPES[type];
  const ai = archetype.ai;
  const maxScaling = ai.levelScaling || {};
  const hitboxHeight = ENEMY_FLARE_HITBOX_HEIGHTS[type] ?? 2.0;

  return Object.freeze({
    type,
    name: archetype.label,
    classification: meta.classification,
    accentColor: meta.accentColor,
    accentHex: meta.accentHex,
    accentSoftBg: meta.accentSoftBg,
    accentBorder: meta.accentBorder,
    debutFloorLabel: meta.debutFloorLabel,
    summary: meta.summary,
    silhouette: meta.silhouette,
    audioCues: meta.audioCues,
    progressionNotes: meta.progressionNotes,
    behaviorNotes: meta.behaviorNotes,
    combatNotes: meta.combatNotes,
    minimapNotes: meta.minimapNotes,
    counterplayTips: Object.freeze(meta.counterplayTips),
    previewCamera: Object.freeze(meta.previewCamera),
    dimensions: Object.freeze({
      radius: archetype.radius,
      scale: Object.freeze([...archetype.scale]),
      flareHitboxHeight: hitboxHeight,
    }),
    stats: Object.freeze({
      patrolSpeed: formatSpeed(ai.patrolSpeed),
      investigateSpeed: formatSpeed(ai.investigateSpeed),
      chaseSpeed: formatSpeed(ai.chaseSpeed),
      turnSpeed: `${ai.turnSpeed} rad/s`,
      visionRange: formatMeters(ai.visionRange),
      visionFovDeg: formatDegrees(ai.visionFovDeg),
      hearingSprintRange: formatMeters(ai.hearingSprintRange),
      hearingWalkRange: formatMeters(ai.hearingWalkRange),
      closeProximityRange: formatMeters(ai.closeProximityRange),
      detectionDelaySec: formatSeconds(ai.detectionDelaySec),
      loseSightTimeSec: formatSeconds(ai.loseSightTimeSec),
      searchDurationSec: formatSeconds(ai.searchDurationSec),
      attackDamage: `${ai.attackDamage} HP`,
      attackRange: formatMeters(ai.attackRange),
      attackCooldownSec: formatSeconds(ai.attackCooldownSec),
      attackHitDelaySec: formatSeconds(ai.attackHitDelaySec),
      flareResistance:
        type === ENEMY_TYPES.REVENANT
          ? '50% shorter Flare stun'
          : 'Standard Flare stun',
    }),
    scalingCaps: Object.freeze({
      chaseSpeedMax: `${Math.round((maxScaling.chaseSpeedMaxMultiplier || 1) * 100)}%`,
      visionRangeMax: `${Math.round((maxScaling.visionRangeMaxMultiplier || 1) * 100)}%`,
      hearingRangeMax: `${Math.round((maxScaling.hearingRangeMaxMultiplier || 1) * 100)}%`,
      sampleLevel15: buildScalingSnapshot(type, 15),
    }),
    flareDurations: buildFlareDurationRows(type),
  });
}

export const ENEMY_CODEX_ENTRIES = Object.freeze({
  [ENEMY_TYPES.WRAITH]: buildEntry(ENEMY_TYPES.WRAITH, {
    classification: 'Spectral Pursuer',
    accentColor: '#38bdf8',
    accentHex: 0x38bdf8,
    accentSoftBg: 'rgba(56, 189, 248, 0.14)',
    accentBorder: 'rgba(56, 189, 248, 0.42)',
    debutFloorLabel: 'Level 1+',
    summary:
      'An elongated hovering specter built for relentless corridor pursuit. The Wraith carries the highest base chase speed and longest lose-sight persistence among all three entities, punishing straight-line retreats.',
    silhouette:
      'Hovering pale-gray humanoid silhouette wrapped in torn dark burial robes that dissolve into translucent spectral mist tendrils. Glowing cyan eye cores shift to amber-orange when investigating and bright crimson-rose during active chase.',
    audioCues:
      'Spectral metallic chime on alert, resonant layered chase chord when locking on, hollow whistling breath and bandpass-filtered spectral groans in nearby corridors.',
    progressionNotes:
      'Appears from Level 1 onward. Levels 1–3 spawn a single deterministic intro archetype (Wraith or Phantom); from Level 4 onward Wraiths patrol alongside Phantoms, and from Level 11 onward alongside Revenants as well.',
    behaviorNotes:
      'Patrols facility corridors on direct grid routes and maintains pursuit for 2.35s after sight breaks before searching for 3.2s. Its close-proximity awareness triggers at 1.65m even outside its forward cone.',
    combatNotes:
      'Deals 25 HP per strike at 1.35m reach with a 1.75s cooldown (0.38s windup hit delay). Unlike the Phantom and Revenant, Wraith sight checks do not rely on prop occlusion.',
    minimapNotes:
      `Rendered as a crimson 8-point star on the minimap when inside unobstructed corridor line of sight within ${ENEMY_DIRECT_SIGHT_RADIUS_TILES} tiles on discovered cells, or as a violet-tinted star within ${WATCHERS_EYE_REVEAL_RADIUS_TILES} tiles while Watcher's Eye is active.`,
    counterplayTips: [
      'Break corridor line of sight around corners early so its 2.35s persistence timer expires before it closes distance.',
      'Manage sprint noise around intersections: sprinting carries out to 11.0m at base level (walking carries 4.5m).',
      'Use a Flare Gun shot to incapacitate it for 90s on Level 1 (scaling down to 25s at Level 30+), or trigger Echo Pulse / Time Fragment to escape tight hallways.',
    ],
    previewCamera: {
      distance: 3.15,
      cameraY: 1.32,
      targetY: 1.18,
    },
  }),

  [ENEMY_TYPES.PHANTOM]: buildEntry(ENEMY_TYPES.PHANTOM, {
    classification: 'Acoustic Stalker',
    accentColor: '#2dd4bf',
    accentHex: 0x2dd4bf,
    accentSoftBg: 'rgba(45, 212, 191, 0.14)',
    accentBorder: 'rgba(45, 212, 191, 0.42)',
    debutFloorLabel: 'Level 1+',
    summary:
      'A hunched, hyper-alert stalker with the widest field of view, highest acoustic sensitivity, fastest detection delay, and longest search persistence. Phantoms excel at flushing out sprinting or noisy survivors.',
    silhouette:
      'Shorter hunched cadaverous figure (0.93x height scale) standing on crooked articulated legs in a mud-stained rotting burial coat and trousers, topped with sparse dark hair and sunken cataract eyes (muted teal in patrol, amber-yellow on alert, crimson in chase).',
    audioCues:
      'Dual high-pitched telemetry pings on investigation, rapid shrieking frequency sweep on chase engage, fast scurrying footsteps, and raspy close-range whispers.',
    progressionNotes:
      'Appears from Level 1 onward as part of the Levels 1–3 intro pool, pairs with Wraiths from Level 4 onward, and scales more steeply with floor depth (up to 1.30x chase speed, 1.28x vision, and 1.32x hearing range).',
    behaviorNotes:
      'Sweeps its head dynamically (±60°) while patrolling and investigating, expanding effective corridor coverage beyond its 140.4° vision cone. Immediately re-targets fresh sound disturbances—including nearby hiding-spot exits—and searches areas for 4.8s.',
    combatNotes:
      'Strikes for 20 HP at 1.4m reach with the fastest repeat cadence (1.45s cooldown, 0.32s hit delay). Uses sub-cell collision-aware navigation around environmental props, and solid props can occlude its line of sight.',
    minimapNotes:
      `Rendered as a crimson 8-point star on the minimap when inside unobstructed corridor line of sight within ${ENEMY_DIRECT_SIGHT_RADIUS_TILES} tiles on discovered cells, or as a violet-tinted star within ${WATCHERS_EYE_REVEAL_RADIUS_TILES} tiles while Watcher's Eye is active.`,
    counterplayTips: [
      'Avoid sprinting when you hear scurrying footsteps: Phantom sprint hearing starts at 15.5m (and walking still carries 7.8m), scaling further on deeper floors.',
      'Use solid environmental props to block its vision cone, and wait until it moves well clear before exiting a hiding spot so exit noise does not trigger immediate re-targeting.',
      'Standard Flare Gun incapacitation applies (90s at Level 1 down to 25s at Level 30+); keep moving through its 4.8s search window if you only break sight without stunning it.',
    ],
    previewCamera: {
      distance: 2.85,
      cameraY: 1.08,
      targetY: 0.96,
    },
  }),

  [ENEMY_TYPES.REVENANT]: buildEntry(ENEMY_TYPES.REVENANT, {
    classification: 'Abyssal Heavy',
    accentColor: '#fb923c',
    accentHex: 0xfb923c,
    accentSoftBg: 'rgba(251, 146, 60, 0.15)',
    accentBorder: 'rgba(251, 146, 60, 0.45)',
    debutFloorLabel: 'Level 11+ (or Sandbox)',
    summary:
      'A towering void entity that trades raw sprint speed for devastating 40 HP strikes, extended melee reach, hiding-spot disruption, and 50% Flare Gun resistance. Three unmitigated hits are lethal from full health.',
    silhouette:
      'Oversized abyssal figure (1.18x height, 1.12x width) draped in layered translucent obsidian-violet shrouds and surrounded by rising spectral shadow motes. Glowing ember-orange eyes flare into fiery crimson during chase.',
    audioCues:
      'Deep industrial relay pulse on alert, reverberant sub-bass chase horn on target lock, heavy resonant footstep thuds, and cavernous abyssal growls.',
    progressionNotes:
      'Enters Adventure progression at Level 11 (1–2 Revenants across Levels 11–15, expanding to roughly 30% of the enemy roster on Level 16+). Can be spawned on any floor via Developer Sandbox.',
    behaviorNotes:
      'Slower in patrol (1.85 m/s) and chase (3.65 m/s) with a narrower 99° vision cone and 0.48s detection delay. Tracks aggressively during attack windup (1.7x turn speed) with a forward lunge (0.75 m/s), then narrows its turn rate during the cleave strike (0.48x) and circles during attack cooldown. Close-proximity awareness (1.5m) is suppressed if the player is elevated by at least 1.15m.',
    combatNotes:
      'Inflicts 40 HP per blow at 2.05m reach (extended to 2.70m against compromised non-elevated hiding spots) on a 2.35s cooldown (0.58s hit delay). If it spots or actively chases you while entering a hiding spot without Phantom Veil, it cancels your hide entry mid-transition.',
    minimapNotes:
      `Distinguished on the minimap by a larger crimson-and-gold shield marker (violet-tinted under Watcher's Eye). Follows the same ${ENEMY_DIRECT_SIGHT_RADIUS_TILES}-tile direct LOS and ${WATCHERS_EYE_REVEAL_RADIUS_TILES}-tile Watcher's Eye visibility rules.`,
    counterplayTips: [
      'Never duck into a ground-level hiding spot while a Revenant has line of sight unless Phantom Veil is active—it will cancel your hide entry and can strike compromised spots from 2.70m away.',
      'Sidestep late during its 0.58s attack windup: its cleave turn rate drops sharply right before impact, and its slower chase speed leaves room to outpace it around loops.',
      'Account for hardened Flare Gun resistance: incapacitation lasts 50% as long as Wraith/Phantom (28.4s on its Level 11 debut, down to 12s at Level 30+; 45s at Level 1 in Sandbox).',
    ],
    previewCamera: {
      distance: 3.55,
      cameraY: 1.48,
      targetY: 1.32,
    },
  }),
});

export function getEnemyCodexEntry(type) {
  if (typeof type === 'string' && Object.prototype.hasOwnProperty.call(ENEMY_CODEX_ENTRIES, type)) {
    return ENEMY_CODEX_ENTRIES[type];
  }
  return ENEMY_CODEX_ENTRIES[ENEMY_TYPES.WRAITH];
}

export const CODEX_SHARED_INTERACTIONS = Object.freeze([
  Object.freeze({
    id: 'minimap-visibility',
    title: 'Minimap Detection Rules',
    body: `Enemy markers appear on the minimap only when an entity is on a discovered cell within ${ENEMY_DIRECT_SIGHT_RADIUS_TILES} tiles of unobstructed corridor line of sight, or within ${WATCHERS_EYE_REVEAL_RADIUS_TILES} tiles while Watcher's Eye is active. Wraiths and Phantoms appear as crimson stars; Revenants appear as larger crimson-gold shields.`,
  }),
  Object.freeze({
    id: 'flare-gun',
    title: 'Flare Gun Incapacitation',
    body: `Direct Flare Gun hits immobilize Wraiths and Phantoms for ${INCAPACITATION_DURATION_BOUNDS.minSec}–${INCAPACITATION_DURATION_BOUNDS.maxSec}s depending on floor depth. Revenants suffer 50% shorter stun windows (${INCAPACITATION_DURATION_BOUNDS.revenantMinSec}–${INCAPACITATION_DURATION_BOUNDS.revenantMaxSec}s). Incapacitated enemies drop their chase state and display a recovery warning cue before resuming patrol.`,
  }),
  Object.freeze({
    id: 'abilities',
    title: 'Defensive Collectibles',
    body: `${COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.PHANTOM_VEIL].label} conceals you from enemy detection for 4s (preventing hide-entry interruption); ${COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.TIME_FRAGMENT].label} slows enemies within 8 tiles by 50% for 5s; ${COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ECHO_PULSE].label} stuns enemies within 6 tiles for 2s; ${COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.WARDING_CHARM].label} absorbs one enemy attack.`,
  }),
  Object.freeze({
    id: 'progression',
    title: 'Adventure Floor Scaling & Sandbox',
    body: `Adventure floors introduce enemies gradually (1 entity on Level 1 up to ${ENEMY_PROGRESSION_SCHEDULE[ENEMY_PROGRESSION_SCHEDULE.length - 1].maxCount} max entities on deep floors) with asymptotic speed, vision, and hearing scaling. Developer Sandbox lets you inspect or test any combination of the ${ALL_ENEMY_TYPES.length} archetypes—including 0-enemy runs or early Revenants—on any floor.`,
  }),
]);
