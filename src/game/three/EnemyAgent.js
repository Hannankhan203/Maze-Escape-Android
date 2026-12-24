// Autonomous 3D enemy agent (Wraith, Phantom, Revenant) AI, navigation, perception, and combat.
import {
  ENEMY_ARCHETYPES,
  ENEMY_TYPES,
  getEnemyArchetypeConfig,
  normalizeEnemyType,
} from '../generation/enemyPlacement.js';
import {
  findCollisionAwarePath,
  findShortestPath,
} from '../generation/pathfinder.js';
import {
  BASE_INCAPACITATION_DURATION_SECONDS,
  resolveEnemyIncapacitationDuration,
} from '../mechanics/flareGunConfig.js';
import {
  NAV_CLEARANCE_MARGIN,
  getNavigationClearanceRadius,
  hasLineOfSightInMaze,
  isCellWalkable,
  isPointClearInMaze,
  isSegmentClearInMaze,
  resolveGridCollision,
} from '../world/gridCollision.js';
import {
  hasUnobstructedPropLineOfSight,
  hasUnobstructedPropVisionLineOfSight,
} from '../world/propCollision.js';
import { CELL_SIZE, gridToWorld, worldToGrid } from '../world/worldCoords.js';
import {
  buildEnemy,
  disposeEnemy,
  resetRevenantVortexGeometry,
  setEnemyQualityPreset,
  setEnemySensorLightEnabled,
  setEnemyWatchersEyeReveal,
  updateEnemyVisualState,
  updateRevenantVortexGeometry,
} from './buildEnemy.js';
import { syncEnemyHighContrast } from './highContrastOutlines.js';
import { normalizeQualityPreset } from './renderConfig.js';

export { ENEMY_ARCHETYPES, ENEMY_TYPES };

export const TIME_FRAGMENT_RADIUS_TILES = 8;
export const TIME_FRAGMENT_SPEED_MULTIPLIER = 0.5;
export const WATCHERS_EYE_RADIUS_TILES = 10;
export const ECHO_PULSE_RADIUS_TILES = 6;
export const ECHO_PULSE_STUN_DURATION_SEC = 2.0;
export const VERTICAL_AWARENESS_THRESHOLD = 1.15;

export const ENEMY_STATES = {
  IDLE: 'idle',
  PATROL: 'patrol',
  INVESTIGATE: 'investigate',
  CHASE: 'chase',
  SEARCH: 'search',
  ATTACK: 'attack',
  INCAPACITATED: 'incapacitated',
};

export const DEFAULT_ENEMY_CONFIG = ENEMY_ARCHETYPES[ENEMY_TYPES.WRAITH];

function clampUnit(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep01(t) {
  const c = clampUnit(t);
  return c * c * (3 - 2 * c);
}

function snapOut01(t, power = 2.2) {
  const c = clampUnit(t);
  return 1 - Math.pow(1 - c, power);
}

function createEmptyPose() {
  return {
    uYOffset: 0,
    uRx: 0,
    uRy: 0,
    uRz: 0,
    lowerRobeRx: 0,
    lowerRobeRz: 0,
    nRx: 0,
    nRy: 0,
    nRz: 0,
    hRx: 0,
    hRy: 0,
    hRz: 0,
    lArmRx: 0,
    lArmRy: 0,
    lArmRz: 0,
    rArmRx: 0,
    rArmRy: 0,
    rArmRz: 0,
    lElbRx: 0,
    lElbRy: 0,
    lElbRz: 0,
    rElbRx: 0,
    rElbRy: 0,
    rElbRz: 0,
    lWrRx: 0,
    lWrRy: 0,
    lWrRz: 0,
    rWrRx: 0,
    rWrRy: 0,
    rWrRz: 0,
    lLegRx: 0,
    lLegRz: 0,
    rLegRx: 0,
    rLegRz: 0,
    lKneeRx: 0,
    rKneeRx: 0,
  };
}

const POSE_KEYS = Object.keys(createEmptyPose());

function buildPose(base, overrides = null) {
  return Object.freeze({ ...base, ...(overrides || {}) });
}

const ARCHETYPE_REST_ATTACK_POSES = {
  [ENEMY_TYPES.WRAITH]: buildPose(createEmptyPose(), {
    uRx: -0.08,
    lowerRobeRx: -0.06,
    nRx: -0.1,
    hRx: 0.06,
    lArmRx: 0.08,
    lArmRz: -0.06,
    rArmRx: 0.08,
    rArmRz: 0.06,
    lElbRx: 0.36,
    rElbRx: 0.38,
    lWrRx: -0.16,
    rWrRx: -0.2,
    lLegRx: -0.04,
    rLegRx: -0.04,
  }),
  [ENEMY_TYPES.PHANTOM]: buildPose(createEmptyPose(), {
    uRx: -0.15,
    uRy: 0.05,
    uRz: -0.055,
    nRx: -0.12,
    nRy: -0.03,
    nRz: 0.085,
    hRx: 0.1,
    hRz: -0.11,
    lArmRx: -0.04,
    lArmRz: -0.07,
    rArmRx: 0.14,
    rArmRz: 0.06,
    lElbRx: 0.26,
    rElbRx: 0.62,
    lWrRx: -0.14,
    rWrRx: 0.16,
    lLegRx: -0.06,
    lLegRz: -0.045,
    rLegRx: 0.04,
    rLegRz: 0.03,
    lKneeRx: -0.22,
    rKneeRx: -0.16,
  }),
  [ENEMY_TYPES.REVENANT]: buildPose(createEmptyPose(), {
    uRx: -0.11,
    uRz: 0.035,
    nRx: -0.16,
    nRz: -0.095,
    hRx: 0.1,
    hRz: 0.135,
    lArmRx: -0.05,
    lArmRz: -0.08,
    rArmRx: -0.03,
    rArmRz: 0.09,
    lElbRx: 0.32,
    rElbRx: 0.36,
    lWrRx: -0.14,
    rWrRx: -0.16,
    lLegRx: -0.22,
    lLegRz: -0.04,
    rLegRx: -0.22,
    rLegRz: 0.035,
  }),
};

function buildVariation(id, enemyType, label, cfg) {
  const rest = ARCHETYPE_REST_ATTACK_POSES[enemyType] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
  return Object.freeze({
    id,
    enemyType,
    label,
    windupRatio: cfg.windupRatio ?? 0.54,
    followRatio: cfg.followRatio ?? 0.3,
    strikePower: cfg.strikePower ?? 2.35,
    poses: Object.freeze({
      windup: buildPose(rest, cfg.windup),
      impact: buildPose(rest, cfg.impact),
      follow: buildPose(rest, cfg.follow),
      recover: buildPose(rest, cfg.recover || null),
    }),
  });
}

export const ENEMY_ATTACK_VARIATIONS = Object.freeze({
  [ENEMY_TYPES.WRAITH]: Object.freeze([
    buildVariation('wraith_dual_rising_strike', ENEMY_TYPES.WRAITH, 'Dual-Hand Rising Strike', {
      windupRatio: 0.54,
      followRatio: 0.32,
      strikePower: 2.1,
      windup: {
        uYOffset: -0.035,
        uRx: 0.05,
        uRz: -0.04,
        lowerRobeRx: -0.04,
        nRx: 0.02,
        hRx: 0.12,
        hRz: 0.16,
        lArmRx: -0.58,
        lArmRz: -0.34,
        rArmRx: -0.64,
        rArmRz: 0.34,
        lElbRx: 1.02,
        rElbRx: 1.08,
        lWrRx: -0.28,
        lWrRz: -0.1,
        rWrRx: -0.3,
        rWrRz: 0.1,
        lLegRx: -0.08,
        rLegRx: -0.1,
      },
      impact: {
        uYOffset: 0.065,
        uRx: -0.34,
        uRz: 0.04,
        lowerRobeRx: -0.26,
        nRx: -0.24,
        hRx: 0.22,
        hRz: -0.12,
        lArmRx: 1.46,
        lArmRz: 0.1,
        rArmRx: 1.54,
        rArmRz: -0.1,
        lElbRx: 0.22,
        rElbRx: 0.2,
        lWrRx: 0.42,
        lWrRz: 0.12,
        rWrRx: 0.44,
        rWrRz: -0.12,
        lLegRx: -0.34,
        rLegRx: -0.3,
      },
      follow: {
        uYOffset: 0.095,
        uRx: -0.24,
        lowerRobeRx: -0.2,
        nRx: -0.18,
        hRx: 0.16,
        hRz: -0.06,
        lArmRx: 1.88,
        lArmRz: -0.16,
        rArmRx: 1.94,
        rArmRz: 0.16,
        lElbRx: 0.34,
        rElbRx: 0.32,
        lWrRx: 0.22,
        rWrRx: 0.24,
        lLegRx: -0.24,
        rLegRx: -0.22,
      },
    }),
    buildVariation('wraith_single_hand_slash', ENEMY_TYPES.WRAITH, 'Single-Hand Slash', {
      windupRatio: 0.5,
      followRatio: 0.3,
      strikePower: 2.5,
      windup: {
        uYOffset: 0.025,
        uRx: -0.12,
        uRy: -0.46,
        uRz: -0.12,
        lowerRobeRx: -0.12,
        lowerRobeRz: -0.12,
        nRx: -0.06,
        nRy: 0.22,
        hRx: 0.1,
        hRy: 0.2,
        hRz: 0.14,
        lArmRx: -0.36,
        lArmRz: -0.26,
        rArmRx: 0.94,
        rArmRy: 0.56,
        rArmRz: 0.92,
        lElbRx: 0.84,
        rElbRx: 0.44,
        lWrRx: -0.22,
        rWrRx: 0.18,
        rWrRy: 0.35,
        lLegRx: -0.18,
        rLegRx: -0.12,
      },
      impact: {
        uYOffset: 0.01,
        uRx: -0.32,
        uRy: 0.32,
        uRz: 0.1,
        lowerRobeRx: -0.22,
        lowerRobeRz: 0.14,
        nRx: -0.18,
        nRy: -0.16,
        hRx: 0.18,
        hRy: -0.14,
        hRz: -0.16,
        lArmRx: -0.44,
        lArmRz: -0.32,
        rArmRx: 1.44,
        rArmRy: 0.64,
        rArmRz: -0.14,
        lElbRx: 0.72,
        rElbRx: 0.14,
        rElbRy: 0.25,
        lWrRx: -0.18,
        rWrRx: 0.36,
        rWrRy: 0.45,
        rWrRz: -0.22,
        lLegRx: -0.28,
        rLegRx: -0.34,
      },
      follow: {
        uYOffset: -0.015,
        uRx: -0.26,
        uRy: 0.56,
        uRz: 0.14,
        lowerRobeRx: -0.18,
        lowerRobeRz: 0.18,
        nRx: -0.16,
        nRy: -0.28,
        hRx: 0.14,
        hRy: -0.22,
        hRz: -0.12,
        lArmRx: -0.32,
        lArmRz: -0.24,
        rArmRx: 1.12,
        rArmRy: 0.48,
        rArmRz: -0.78,
        lElbRx: 0.62,
        rElbRx: 0.24,
        rWrRx: 0.2,
        rWrRz: -0.28,
        lLegRx: -0.2,
        rLegRx: -0.24,
      },
    }),
    buildVariation('wraith_overhead_strike', ENEMY_TYPES.WRAITH, 'Overhead Strike', {
      windupRatio: 0.56,
      followRatio: 0.3,
      strikePower: 2.35,
      windup: {
        uYOffset: 0.055,
        uRx: 0.12,
        uRz: 0.02,
        lowerRobeRx: 0.04,
        nRx: 0.06,
        hRx: -0.06,
        hRz: -0.1,
        lArmRx: 2.08,
        lArmRz: -0.22,
        rArmRx: 2.12,
        rArmRz: 0.22,
        lElbRx: 0.72,
        rElbRx: 0.74,
        lWrRx: -0.26,
        rWrRx: -0.26,
        lLegRx: -0.02,
        rLegRx: -0.04,
      },
      impact: {
        uYOffset: -0.045,
        uRx: -0.44,
        uRz: 0,
        lowerRobeRx: -0.32,
        nRx: -0.26,
        hRx: 0.26,
        hRz: 0.08,
        lArmRx: 0.66,
        lArmRz: 0.06,
        rArmRx: 0.68,
        rArmRz: -0.06,
        lElbRx: 0.2,
        rElbRx: 0.2,
        lWrRx: 0.44,
        rWrRx: 0.44,
        lLegRx: -0.36,
        rLegRx: -0.32,
      },
      follow: {
        uYOffset: -0.065,
        uRx: -0.36,
        lowerRobeRx: -0.26,
        nRx: -0.22,
        hRx: 0.2,
        lArmRx: 0.18,
        lArmRz: -0.08,
        rArmRx: 0.2,
        rArmRz: 0.08,
        lElbRx: 0.3,
        rElbRx: 0.3,
        lWrRx: 0.3,
        rWrRx: 0.3,
        lLegRx: -0.26,
        rLegRx: -0.24,
      },
    }),
    buildVariation('wraith_reaching_lunge', ENEMY_TYPES.WRAITH, 'Reaching Lunge', {
      windupRatio: 0.52,
      followRatio: 0.28,
      strikePower: 2.6,
      windup: {
        uYOffset: -0.06,
        uRx: -0.22,
        uRy: -0.36,
        uRz: -0.06,
        lowerRobeRx: -0.1,
        nRx: -0.12,
        nRy: 0.18,
        hRx: 0.2,
        hRy: 0.18,
        lArmRx: 0.16,
        lArmRz: -0.2,
        rArmRx: -0.46,
        rArmRz: 0.22,
        lElbRx: 0.78,
        rElbRx: 1.32,
        lWrRx: -0.1,
        rWrRx: -0.24,
        lLegRx: -0.14,
        rLegRx: -0.18,
      },
      impact: {
        uYOffset: 0.02,
        uRx: -0.5,
        uRy: 0.42,
        uRz: 0.08,
        lowerRobeRx: -0.34,
        nRx: -0.24,
        nRy: -0.22,
        hRx: 0.34,
        hRy: -0.2,
        hRz: -0.08,
        lArmRx: -0.52,
        lArmRz: -0.28,
        rArmRx: 1.56,
        rArmRz: -0.04,
        lElbRx: 0.48,
        rElbRx: 0.08,
        lWrRx: -0.2,
        rWrRx: 0.16,
        lLegRx: -0.42,
        rLegRx: -0.36,
      },
      follow: {
        uYOffset: 0.03,
        uRx: -0.38,
        uRy: 0.26,
        uRz: 0.04,
        lowerRobeRx: -0.24,
        nRx: -0.18,
        nRy: -0.12,
        hRx: 0.24,
        hRy: -0.12,
        lArmRx: -0.28,
        lArmRz: -0.18,
        rArmRx: 1.24,
        rArmRz: 0.12,
        lElbRx: 0.44,
        rElbRx: 0.26,
        rWrRx: 0.36,
        lLegRx: -0.28,
        rLegRx: -0.26,
      },
    }),
  ]),
  [ENEMY_TYPES.PHANTOM]: Object.freeze([
    buildVariation('phantom_single_hand_rake', ENEMY_TYPES.PHANTOM, 'Single-Hand Rake', {
      windupRatio: 0.52,
      followRatio: 0.3,
      strikePower: 2.35,
      windup: {
        uYOffset: -0.015,
        uRx: -0.08,
        uRy: 0.38,
        uRz: 0.12,
        nRx: -0.06,
        nRy: -0.16,
        nRz: 0.12,
        hRx: 0.08,
        hRy: -0.18,
        hRz: -0.18,
        lArmRx: -0.22,
        lArmRy: -0.36,
        lArmRz: -0.82,
        rArmRx: 0.22,
        rArmRz: 0.1,
        lElbRx: 0.92,
        rElbRx: 0.86,
        lWrRx: -0.26,
        rWrRx: 0.12,
        lLegRx: 0.2,
        rLegRx: -0.18,
        lKneeRx: -0.32,
        rKneeRx: -0.18,
      },
      impact: {
        uYOffset: -0.032,
        uRx: -0.36,
        uRy: -0.36,
        uRz: -0.16,
        nRx: -0.22,
        nRy: 0.18,
        nRz: 0.04,
        hRx: 0.22,
        hRy: 0.16,
        hRz: 0.12,
        lArmRx: 1.38,
        lArmRy: -0.3,
        lArmRz: 0.18,
        rArmRx: -0.18,
        rArmRz: 0.2,
        lElbRx: 0.2,
        rElbRx: 0.74,
        lWrRx: 0.42,
        lWrRz: 0.18,
        rWrRx: 0.05,
        lLegRx: -0.12,
        rLegRx: 0.22,
        lKneeRx: -0.2,
        rKneeRx: -0.34,
      },
      follow: {
        uYOffset: -0.02,
        uRx: -0.28,
        uRy: -0.48,
        uRz: -0.12,
        nRx: -0.18,
        nRy: 0.22,
        hRx: 0.16,
        hRy: 0.2,
        lArmRx: 0.82,
        lArmRy: -0.18,
        lArmRz: 0.62,
        rArmRx: 0.02,
        rArmRz: 0.14,
        lElbRx: 0.34,
        rElbRx: 0.64,
        lWrRx: 0.32,
        lWrRz: 0.24,
        lLegRx: -0.08,
        rLegRx: 0.16,
        lKneeRx: -0.18,
        rKneeRx: -0.26,
      },
    }),
    buildVariation('phantom_dual_hand_lunge', ENEMY_TYPES.PHANTOM, 'Dual-Hand Lunge', {
      windupRatio: 0.54,
      followRatio: 0.3,
      strikePower: 2.5,
      windup: {
        uYOffset: -0.042,
        uRx: -0.24,
        uRy: 0.02,
        uRz: -0.04,
        nRx: -0.1,
        nRy: -0.03,
        hRx: 0.22,
        hRz: -0.14,
        lArmRx: -0.78,
        lArmRz: -0.28,
        rArmRx: -0.72,
        rArmRz: 0.28,
        lElbRx: 0.96,
        rElbRx: 1.04,
        lWrRx: -0.28,
        rWrRx: -0.28,
        lLegRx: 0.34,
        rLegRx: 0.26,
        lKneeRx: -0.5,
        rKneeRx: -0.44,
      },
      impact: {
        uYOffset: -0.01,
        uRx: -0.46,
        uRy: -0.06,
        uRz: 0.04,
        nRx: -0.24,
        nRy: -0.03,
        hRx: 0.32,
        hRz: 0.06,
        lArmRx: 1.48,
        lArmRz: 0.08,
        rArmRx: 1.52,
        rArmRz: -0.08,
        lElbRx: 0.14,
        rElbRx: 0.14,
        lWrRx: 0.44,
        rWrRx: 0.44,
        lLegRx: 0.16,
        rLegRx: -0.28,
        lKneeRx: -0.28,
        rKneeRx: -0.12,
      },
      follow: {
        uYOffset: -0.028,
        uRx: -0.34,
        uRy: 0.04,
        nRx: -0.18,
        hRx: 0.2,
        lArmRx: 1.02,
        lArmRz: -0.12,
        rArmRx: 1.06,
        rArmRz: 0.12,
        lElbRx: 0.42,
        rElbRx: 0.48,
        lWrRx: 0.22,
        rWrRx: 0.24,
        lLegRx: 0.12,
        rLegRx: -0.18,
        lKneeRx: -0.22,
        rKneeRx: -0.14,
      },
    }),
    buildVariation('phantom_overhead_rake', ENEMY_TYPES.PHANTOM, 'Overhead Rake', {
      windupRatio: 0.56,
      followRatio: 0.3,
      strikePower: 2.3,
      windup: {
        uYOffset: 0.02,
        uRx: 0.1,
        uRy: -0.12,
        uRz: -0.16,
        nRx: 0.04,
        nRy: 0.04,
        nRz: 0.14,
        hRx: -0.06,
        hRz: -0.24,
        lArmRx: 2.16,
        lArmRz: -0.28,
        rArmRx: 2.32,
        rArmRz: 0.24,
        lElbRx: 0.68,
        rElbRx: 0.72,
        lWrRx: -0.26,
        rWrRx: -0.24,
        lLegRx: 0.1,
        rLegRx: -0.08,
        lKneeRx: -0.18,
        rKneeRx: -0.12,
      },
      impact: {
        uYOffset: -0.04,
        uRx: -0.44,
        uRy: 0.08,
        uRz: 0.08,
        nRx: -0.24,
        hRx: 0.28,
        hRz: 0.06,
        lArmRx: 0.8,
        lArmRz: 0.04,
        rArmRx: 0.84,
        rArmRz: -0.04,
        lElbRx: 0.28,
        rElbRx: 0.3,
        lWrRx: 0.46,
        rWrRx: 0.46,
        lLegRx: 0.22,
        rLegRx: -0.2,
        lKneeRx: -0.34,
        rKneeRx: -0.24,
      },
      follow: {
        uYOffset: -0.045,
        uRx: -0.36,
        uRy: 0.06,
        nRx: -0.2,
        hRx: 0.18,
        lArmRx: 0.2,
        lArmRz: -0.1,
        rArmRx: 0.26,
        rArmRz: 0.1,
        lElbRx: 0.38,
        rElbRx: 0.44,
        lWrRx: 0.3,
        rWrRx: 0.32,
        lLegRx: 0.16,
        rLegRx: -0.14,
        lKneeRx: -0.26,
        rKneeRx: -0.18,
      },
    }),
    buildVariation('phantom_cross_body_swipe', ENEMY_TYPES.PHANTOM, 'Cross-Body Swipe', {
      windupRatio: 0.5,
      followRatio: 0.32,
      strikePower: 2.45,
      windup: {
        uYOffset: -0.018,
        uRx: -0.16,
        uRy: 0.44,
        uRz: -0.12,
        nRx: -0.1,
        nRy: -0.2,
        hRx: 0.14,
        hRy: -0.2,
        hRz: 0.1,
        lArmRx: -0.42,
        lArmRz: -0.22,
        rArmRx: 0.86,
        rArmRy: -0.38,
        rArmRz: -0.62,
        lElbRx: 0.72,
        rElbRx: 0.92,
        lWrRx: -0.18,
        rWrRx: 0.08,
        rWrRy: -0.32,
        lLegRx: -0.12,
        rLegRx: 0.22,
        lKneeRx: -0.2,
        rKneeRx: -0.34,
      },
      impact: {
        uYOffset: -0.025,
        uRx: -0.34,
        uRy: -0.28,
        uRz: 0.12,
        nRx: -0.2,
        nRy: 0.14,
        hRx: 0.24,
        hRy: 0.14,
        hRz: -0.18,
        lArmRx: -0.22,
        lArmRz: -0.16,
        rArmRx: 1.38,
        rArmRy: 0.36,
        rArmRz: 0.14,
        lElbRx: 0.62,
        rElbRx: 0.18,
        rWrRx: 0.38,
        rWrRy: 0.28,
        rWrRz: 0.22,
        lLegRx: 0.18,
        rLegRx: -0.18,
        lKneeRx: -0.28,
        rKneeRx: -0.2,
      },
      follow: {
        uYOffset: -0.012,
        uRx: -0.24,
        uRy: -0.48,
        uRz: 0.14,
        nRx: -0.16,
        nRy: 0.22,
        hRx: 0.18,
        hRy: 0.22,
        lArmRx: -0.1,
        lArmRz: -0.12,
        rArmRx: 1.04,
        rArmRy: 0.42,
        rArmRz: 0.86,
        lElbRx: 0.54,
        rElbRx: 0.16,
        rWrRx: 0.24,
        rWrRz: 0.28,
        lLegRx: 0.12,
        rLegRx: -0.12,
        lKneeRx: -0.22,
        rKneeRx: -0.16,
      },
    }),
  ]),
  [ENEMY_TYPES.REVENANT]: Object.freeze([
    buildVariation('revenant_heavy_overhead_smash', ENEMY_TYPES.REVENANT, 'Heavy Overhead Smash', {
      windupRatio: 0.56,
      followRatio: 0.3,
      strikePower: 2.25,
      windup: {
        uYOffset: 0.03,
        uRx: -0.03,
        uRz: 0.06,
        nRx: -0.06,
        hRx: 0.16,
        hRz: 0.22,
        lArmRx: 1.72,
        lArmRz: -0.32,
        rArmRx: 1.72,
        rArmRz: 0.32,
        lElbRx: 0.54,
        rElbRx: 0.54,
        lWrRx: -0.26,
        rWrRx: -0.26,
        lLegRx: -0.1,
        rLegRx: -0.09,
      },
      impact: {
        uYOffset: -0.05,
        uRx: -0.42,
        uRz: 0,
        nRx: -0.3,
        hRx: 0.24,
        hRz: -0.02,
        lArmRx: 0.44,
        lArmRz: -0.06,
        rArmRx: 0.44,
        rArmRz: 0.07,
        lElbRx: 0.24,
        rElbRx: 0.24,
        lWrRx: 0.38,
        rWrRx: 0.38,
        lLegRx: -0.34,
        rLegRx: -0.3,
      },
      follow: {
        uYOffset: -0.07,
        uRx: -0.46,
        uRz: 0.015,
        nRx: -0.26,
        hRx: 0.2,
        lArmRx: 0.18,
        lArmRz: -0.09,
        rArmRx: 0.18,
        rArmRz: 0.1,
        lElbRx: 0.36,
        rElbRx: 0.36,
        lWrRx: 0.28,
        rWrRx: 0.28,
        lLegRx: -0.26,
        rLegRx: -0.24,
      },
    }),
    buildVariation('revenant_one_arm_hammer_strike', ENEMY_TYPES.REVENANT, 'One-Arm Hammer Strike', {
      windupRatio: 0.56,
      followRatio: 0.3,
      strikePower: 2.4,
      windup: {
        uYOffset: 0.035,
        uRx: 0.02,
        uRy: -0.34,
        uRz: 0.11,
        nRx: -0.08,
        nRy: 0.18,
        nRz: -0.12,
        hRx: 0.12,
        hRy: 0.16,
        hRz: 0.18,
        lArmRx: -0.42,
        lArmRz: -0.34,
        rArmRx: 1.82,
        rArmRy: -0.12,
        rArmRz: 0.42,
        lElbRx: 0.62,
        rElbRx: 0.68,
        lWrRx: -0.12,
        rWrRx: -0.24,
        lLegRx: -0.12,
        rLegRx: -0.18,
      },
      impact: {
        uYOffset: -0.055,
        uRx: -0.42,
        uRy: 0.26,
        uRz: -0.12,
        nRx: -0.28,
        nRy: -0.14,
        nRz: -0.04,
        hRx: 0.26,
        hRy: -0.12,
        hRz: -0.04,
        lArmRx: -0.14,
        lArmRz: -0.22,
        rArmRx: 0.44,
        rArmRz: -0.06,
        lElbRx: 0.56,
        rElbRx: 0.26,
        rWrRx: 0.42,
        lLegRx: -0.32,
        rLegRx: -0.24,
      },
      follow: {
        uYOffset: -0.065,
        uRx: -0.44,
        uRy: 0.34,
        uRz: -0.1,
        nRx: -0.24,
        nRy: -0.18,
        hRx: 0.2,
        hRy: -0.16,
        lArmRx: 0.02,
        lArmRz: -0.16,
        rArmRx: 0.14,
        rArmRz: -0.14,
        lElbRx: 0.48,
        rElbRx: 0.38,
        rWrRx: 0.3,
        lLegRx: -0.24,
        rLegRx: -0.2,
      },
    }),
    buildVariation('revenant_wide_horizontal_sweep', ENEMY_TYPES.REVENANT, 'Wide Horizontal Sweep', {
      windupRatio: 0.52,
      followRatio: 0.32,
      strikePower: 2.45,
      windup: {
        uYOffset: -0.015,
        uRx: -0.14,
        uRy: 0.52,
        uRz: 0.1,
        nRx: -0.12,
        nRy: -0.26,
        hRx: 0.12,
        hRy: -0.24,
        hRz: 0.18,
        lArmRx: 1.04,
        lArmRy: -0.58,
        lArmRz: -0.94,
        rArmRx: -0.32,
        rArmRz: 0.26,
        lElbRx: 0.42,
        rElbRx: 0.84,
        lWrRx: 0.18,
        lWrRy: -0.36,
        lLegRx: -0.18,
        rLegRx: -0.12,
      },
      impact: {
        uYOffset: -0.03,
        uRx: -0.32,
        uRy: -0.16,
        uRz: -0.06,
        nRx: -0.22,
        nRy: 0.08,
        hRx: 0.2,
        hRy: 0.08,
        hRz: 0.06,
        lArmRx: 1.36,
        lArmRy: -0.44,
        lArmRz: 0.08,
        rArmRx: -0.42,
        rArmRz: 0.32,
        lElbRx: 0.16,
        lElbRy: -0.22,
        rElbRx: 0.68,
        lWrRx: 0.34,
        lWrRy: -0.32,
        lWrRz: 0.2,
        lLegRx: -0.3,
        rLegRx: -0.34,
      },
      follow: {
        uYOffset: -0.02,
        uRx: -0.26,
        uRy: -0.56,
        uRz: -0.1,
        nRx: -0.18,
        nRy: 0.28,
        hRx: 0.16,
        hRy: 0.26,
        lArmRx: 1.1,
        lArmRy: -0.34,
        lArmRz: 0.76,
        rArmRx: -0.22,
        rArmRz: 0.22,
        lElbRx: 0.26,
        rElbRx: 0.56,
        lWrRx: 0.22,
        lWrRz: 0.26,
        lLegRx: -0.22,
        rLegRx: -0.26,
      },
    }),
    buildVariation('revenant_two_hand_forward_smash', ENEMY_TYPES.REVENANT, 'Two-Hand Forward Smash', {
      windupRatio: 0.54,
      followRatio: 0.3,
      strikePower: 2.5,
      windup: {
        uYOffset: -0.04,
        uRx: 0.14,
        uRz: 0.02,
        nRx: -0.24,
        hRx: 0.18,
        hRz: 0.08,
        lArmRx: -0.56,
        lArmRz: -0.58,
        rArmRx: -0.56,
        rArmRz: 0.58,
        lElbRx: 0.9,
        rElbRx: 0.9,
        lWrRx: -0.24,
        rWrRx: -0.24,
        lLegRx: -0.08,
        rLegRx: -0.08,
      },
      impact: {
        uYOffset: -0.015,
        uRx: -0.38,
        uRz: 0,
        nRx: -0.26,
        hRx: 0.28,
        hRz: 0,
        lArmRx: 1.48,
        lArmRz: 0.16,
        rArmRx: 1.48,
        rArmRz: -0.16,
        lElbRx: 0.22,
        rElbRx: 0.22,
        lWrRx: 0.3,
        lWrRz: 0.16,
        rWrRx: 0.3,
        rWrRz: -0.16,
        lLegRx: -0.36,
        rLegRx: -0.34,
      },
      follow: {
        uYOffset: -0.035,
        uRx: -0.3,
        uRz: 0.02,
        nRx: -0.22,
        hRx: 0.18,
        lArmRx: 1.18,
        lArmRz: 0.26,
        rArmRx: 1.18,
        rArmRz: -0.26,
        lElbRx: 0.42,
        rElbRx: 0.42,
        lWrRx: 0.22,
        rWrRx: 0.22,
        lLegRx: -0.24,
        rLegRx: -0.22,
      },
    }),
  ]),
});

export function getAttackVariationsForEnemyType(rawType) {
  const normType = normalizeEnemyType(rawType);
  return ENEMY_ATTACK_VARIATIONS[normType] || ENEMY_ATTACK_VARIATIONS[ENEMY_TYPES.WRAITH];
}

function interpolatePoseInto(outPose, poseA, poseB, t) {
  for (let i = 0; i < POSE_KEYS.length; i += 1) {
    const key = POSE_KEYS[i];
    const a = poseA[key] || 0;
    const b = poseB[key] || 0;
    outPose[key] = a + (b - a) * t;
  }
}

function evaluateAttackVariationPose(outPose, basePose, variation, progress, hitProgress) {
  const p = clampUnit(progress);
  const tImpact = Math.min(0.72, Math.max(0.28, hitProgress));
  const tWindupEnd = Math.max(0.16, tImpact * (variation?.windupRatio ?? 0.54));
  const tFollowEnd = Math.min(0.84, tImpact + (1 - tImpact) * (variation?.followRatio ?? 0.3));
  const poses = variation.poses;

  if (p < tWindupEnd) {
    const localT = smoothstep01(p / Math.max(0.001, tWindupEnd));
    interpolatePoseInto(outPose, basePose, poses.windup, localT);
  } else if (p < tImpact) {
    const localT = snapOut01(
      (p - tWindupEnd) / Math.max(0.001, tImpact - tWindupEnd),
      variation.strikePower || 2.2
    );
    interpolatePoseInto(outPose, poses.windup, poses.impact, localT);
  } else if (p < tFollowEnd) {
    const localT = snapOut01((p - tImpact) / Math.max(0.001, tFollowEnd - tImpact), 1.65);
    interpolatePoseInto(outPose, poses.impact, poses.follow, localT);
  } else {
    const localT = smoothstep01((p - tFollowEnd) / Math.max(0.001, 1 - tFollowEnd));
    interpolatePoseInto(outPose, poses.follow, poses.recover, localT);
  }
}

/**
 * Validates whether a straight-line segment is clear of maze walls and prop colliders
 * at the specified horizontal radius.
 */
export function checkCorridorLineOfSight(fromPos, toPos, maze, clearanceRadius = 0.45) {
  if (!fromPos || !toPos || !maze?.grid) return false;
  return isSegmentClearInMaze(fromPos, toPos, maze, clearanceRadius, {
    step: 0.24,
    includeEnemyOnly: true,
    actorType: 'enemy',
  });
}

/**
 * Checks straight-line visibility between two world positions through maze wall cells (2D DDA).
 */
export function checkLineOfSight(fromPos, toPos, maze) {
  if (!fromPos || !toPos || !maze?.grid) return false;
  return hasLineOfSightInMaze(fromPos.x, fromPos.z, toPos.x, toPos.z, maze);
}

function generateDefaultPatrolRoute(maze, startCell) {
  if (!maze?.grid || !startCell) return startCell ? [{ ...startCell }] : [];
  const route = [{ row: startCell.row, col: startCell.col }];
  const seen = new Set([`${startCell.row},${startCell.col}`]);
  const dirs = [
    [-3, 0],
    [3, 0],
    [0, -3],
    [0, 3],
    [-2, -2],
    [2, 2],
    [-2, 2],
    [2, -2],
  ];
  for (let i = 0; i < dirs.length && route.length < 4; i += 1) {
    const nr = startCell.row + dirs[i][0];
    const nc = startCell.col + dirs[i][1];
    const key = `${nr},${nc}`;
    if (seen.has(key) || !isCellWalkable(nr, nc, maze)) continue;
    const prev = route[route.length - 1];
    const res = findShortestPath(maze.grid, prev, { row: nr, col: nc });
    if (res.found) {
      route.push({ row: nr, col: nc });
      seen.add(key);
    }
  }
  if (route.length === 1) {
    const adj = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (let i = 0; i < adj.length; i += 1) {
      const nr = startCell.row + adj[i][0];
      const nc = startCell.col + adj[i][1];
      if (isCellWalkable(nr, nc, maze)) {
        route.push({ row: nr, col: nc });
        break;
      }
    }
  }
  return route;
}

export class EnemyAgent {
  constructor(options = {}) {
    this.id = options.id || `enemy-${Math.random().toString(36).slice(2, 8)}`;
    this.type = normalizeEnemyType(options.type || ENEMY_TYPES.WRAITH);
    this.maze = options.maze || null;
    this.isDisposed = false;

    const level = Number(options.level ?? this.maze?.level ?? 1);
    const enemyConfig = options.enemyConfig ?? this.maze?.enemyConfig ?? null;
    this._configOverrides = options.config && typeof options.config === 'object' ? { ...options.config } : null;
    this.config = {
      ...getEnemyArchetypeConfig(this.type, level, enemyConfig),
      ...(this._configOverrides || {}),
    };

    this.spawnCell = options.spawnCell ? { row: options.spawnCell.row, col: options.spawnCell.col } : null;
    let initPos = options.position ? { x: options.position.x, y: options.position.y || 0, z: options.position.z } : null;
    if (!initPos && this.maze && this.spawnCell) {
      const wp = gridToWorld(this.spawnCell.row, this.spawnCell.col, this.maze);
      if (wp) initPos = { x: wp.x, y: 0, z: wp.z };
    }
    if (!initPos) {
      initPos = { x: 0, y: 0, z: 0 };
    }

    this.worldPos = { x: initPos.x, y: initPos.y || 0, z: initPos.z };
    this.yaw = Number.isFinite(options.yaw) ? options.yaw : 0;
    this._initialSpawnPos = { ...this.worldPos };
    this._initialYaw = this.yaw;

    this.patrolRoute =
      Array.isArray(options.patrolRoute) && options.patrolRoute.length > 0
        ? options.patrolRoute.map((c) => ({ row: c.row, col: c.col }))
        : generateDefaultPatrolRoute(this.maze, this.getGridCell());
    this.currentPatrolIndex = 0;

    this.state = ENEMY_STATES.PATROL;
    this.awareness = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.loseSightTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this._lastInvestigatedSoundEvent = null;
    this._lastInvestigatedSoundKey = null;

    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._repathSlot = 0;
    this._repathSlotCount = 1;
    this._failedNavAttempts = 0;
    this._chaseStuckCount = 0;

    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckTimer = 0;
    this._stuckAnchorTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._avoidanceSide = 0;
    this._avoidanceSideTimer = 0;
    this._avoidanceBlockedTimer = 0;
    this._hadChaseSightLastFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this.isMovingThisFrame = false;

    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this._lastAttackVariation = null;
    this._attackStartPose = createEmptyPose();
    this._attackPoseScratch = createEmptyPose();
    this._steerAnglesScratch = new Float64Array(10);

    this.stunTimer = 0;
    this.isStunned = false;
    this._preStunState = null;
    this._lastStunEventId = 0;

    this.timeSlowTimer = 0;
    this.isTimeSlowed = false;
    this.speedMultiplier = 1.0;
    this._effectiveSpeedMultiplier = 1.0;

    this.incapacitationTimer = 0;
    this.incapacitationDuration = 0;
    this._incapElapsed = 0;
    this._incapStartPose = createEmptyPose();

    this.isWatchersEyeRevealed = false;
    this._sensorLightEnabled = options.sensorLightEnabled !== false;
    this._qualityPreset = options.qualityPreset || 'balanced';
    this._reducedMotion = Boolean(options.reducedMotion);
    this._particlesEnabled = options.particlesEnabled !== false;
    this._highContrast = Boolean(options.highContrast);

    this.stridePhase = 0;
    this.hoverPhase = Math.random() * Math.PI * 2;
    this._spectralTime = 0;
    this._alertBoost = 0;
    this._lastStepMoveDist = 0;
    this._lastStepPlannedDist = 0;
    this._skipFarVisualArticulation = false;
    this._hasLiveUpdate = false;

    this.mesh = buildEnemy({
      id: this.id,
      type: this.type,
      maze: this.maze,
      spawnCell: this.spawnCell,
      position: this.worldPos,
      yaw: this.yaw,
      sensorLightEnabled: this._sensorLightEnabled,
      qualityPreset: this._qualityPreset,
      config: this.config,
    });
    if (this._highContrast) {
      syncEnemyHighContrast(this.mesh, true);
    }
    this._applyRuntimeVisualSettings();
    if (this.type === ENEMY_TYPES.REVENANT) {
      this._updateRevenantSpectralEffects(false, false, 0, 1.0, false);
    }
    updateEnemyVisualState(this.mesh, this.state, {
      incapacitated: false,
      stunned: false,
      slowed: false,
    });
  }

  getType() {
    return this.type;
  }

  getMesh() {
    return this.mesh;
  }

  getWorldPosition() {
    return this.worldPos;
  }

  getGridCell() {
    if (!this.maze) return this.spawnCell ? { ...this.spawnCell } : null;
    return worldToGrid(this.worldPos.x, this.worldPos.z, this.maze) || (this.spawnCell ? { ...this.spawnCell } : null);
  }

  isIncapacitated() {
    return (
      !this.isDisposed &&
      this.state === ENEMY_STATES.INCAPACITATED &&
      this.incapacitationTimer > 0
    );
  }

  setRepathStagger(slot = 0, slotCount = 1) {
    this._repathSlot = Number.isInteger(slot) ? Math.max(0, slot) : 0;
    this._repathSlotCount = Number.isInteger(slotCount) ? Math.max(1, slotCount) : 1;
  }

  _getChaseRepathInterval() {
    if (this._repathSlotCount <= 1) return 0.35;
    return 0.29 + (this._repathSlot % 8) * 0.0175;
  }

  setSensorLightEnabled(enabled) {
    this._sensorLightEnabled = Boolean(enabled);
    if (this.mesh) {
      setEnemySensorLightEnabled(this.mesh, this._sensorLightEnabled);
    }
  }

  setQualityPreset(qualityPreset) {
    this._qualityPreset = qualityPreset || 'balanced';
    if (this.mesh) {
      setEnemyQualityPreset(this.mesh, this._qualityPreset);
    }
  }

  _isPerformancePreset() {
    return normalizeQualityPreset(this._qualityPreset) === 'performance';
  }

  setParticlesEnabled(enabled) {
    this._particlesEnabled = Boolean(enabled);
    this._applyRuntimeVisualSettings();
  }

  setReducedMotion(reduced) {
    this._reducedMotion = Boolean(reduced);
    this._applyRuntimeVisualSettings();
  }

  setHighContrast(enabled) {
    this._highContrast = Boolean(enabled);
    if (this.mesh) {
      syncEnemyHighContrast(this.mesh, this._highContrast);
    }
  }

  setWatchersEyeReveal(revealed, elapsedSec = 0) {
    this.isWatchersEyeRevealed = Boolean(revealed);
    if (this.mesh) {
      setEnemyWatchersEyeReveal(this.mesh, this.isWatchersEyeRevealed, elapsedSec);
    }
  }

  _applyRuntimeVisualSettings() {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const showParticles = Boolean(this._particlesEnabled && !this.isIncapacitated());
    if (rig.particleInner) rig.particleInner.visible = showParticles;
    if (rig.particleOuter) rig.particleOuter.visible = showParticles;
    if (rig.particleUniforms?.uMotionScale) {
      rig.particleUniforms.uMotionScale.value = this._reducedMotion ? 0.3 : 1.0;
    }
  }

  setPosition(x, y = 0, z = 0, yaw = undefined) {
    if (this.isDisposed) return;
    if (Number.isFinite(x)) this.worldPos.x = x;
    if (Number.isFinite(y)) this.worldPos.y = y;
    if (Number.isFinite(z)) this.worldPos.z = z;
    if (Number.isFinite(yaw)) this.yaw = yaw;
    if (this.mesh) {
      this.mesh.position.set(this.worldPos.x, this.worldPos.y, this.worldPos.z);
      this.mesh.rotation.y = this.yaw;
    }
  }

  setGridPosition(row, col, options = {}) {
    if (!this.maze) return;
    const wp = gridToWorld(row, col, this.maze);
    if (wp) {
      this.setPosition(wp.x, 0, wp.z, options?.yaw);
    }
  }

  setPatrolRoute(route) {
    if (Array.isArray(route) && route.length > 0) {
      this.patrolRoute = route.map((c) => ({ row: c.row, col: c.col }));
      this.currentPatrolIndex = 0;
      this.currentPathWaypoints = [];
      this.currentPathIndex = 0;
    }
  }

  setMaze(maze, options = {}) {
    this.maze = maze || null;
    if (options?.config && typeof options.config === 'object') {
      this._configOverrides = { ...options.config };
    }
    const level = Number(options?.level ?? maze?.level ?? 1);
    const enemyConfig = options?.enemyConfig ?? maze?.enemyConfig ?? null;
    this.config = {
      ...getEnemyArchetypeConfig(this.type, level, enemyConfig),
      ...(this._configOverrides || {}),
    };
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._chaseStuckCount = 0;
    this.awareness = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.loseSightTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this.resetAttackState();
    this.state = ENEMY_STATES.PATROL;

    if (maze) {
      if (options?.spawnCell) {
        this.spawnCell = { row: options.spawnCell.row, col: options.spawnCell.col };
        this.setGridPosition(options.spawnCell.row, options.spawnCell.col);
      } else {
        const curCell = this.getGridCell();
        if (curCell) this.spawnCell = { ...curCell };
      }
      this._initialSpawnPos = { ...this.worldPos };
      this._initialYaw = this.yaw;
      this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
      this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
      this.patrolRoute = options?.patrolRoute || generateDefaultPatrolRoute(maze, this.getGridCell());
      this.currentPatrolIndex = 0;
    }
  }

  applyStun(durationSec = ECHO_PULSE_STUN_DURATION_SEC) {
    if (this.isDisposed || this.isIncapacitated()) return false;
    const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : ECHO_PULSE_STUN_DURATION_SEC;
    if (this.stunTimer <= 0 && this.state !== ENEMY_STATES.ATTACK) {
      this._preStunState = this.state;
    } else if (!this._preStunState) {
      this._preStunState = ENEMY_STATES.CHASE;
    }
    this.stunTimer = Math.max(this.stunTimer, safeDur);
    this.isStunned = true;
    this._lastStunEventId = (this._lastStunEventId || 0) + 1;
    this.attackTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this.isMovingThisFrame = false;
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        stunned: true,
        slowed: this.isTimeSlowed,
      });
    }
    return true;
  }

  applyTimeSlow(durationSec = 6.0, speedMultiplier = TIME_FRAGMENT_SPEED_MULTIPLIER) {
    if (this.isDisposed || this.isIncapacitated()) return false;
    const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 6.0;
    const mult = Number.isFinite(speedMultiplier) && speedMultiplier > 0 && speedMultiplier <= 1 ? speedMultiplier : TIME_FRAGMENT_SPEED_MULTIPLIER;
    this.timeSlowTimer = Math.max(this.timeSlowTimer, safeDur);
    this.isTimeSlowed = true;
    this.speedMultiplier = Math.min(this.speedMultiplier, mult);
    return true;
  }

  clearTemporaryEffects() {
    this.stunTimer = 0;
    this.isStunned = false;
    this._preStunState = null;
    this.timeSlowTimer = 0;
    this.isTimeSlowed = false;
    this.speedMultiplier = 1.0;
    this.setWatchersEyeReveal(false, 0);
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: this.isIncapacitated(),
        stunned: false,
        slowed: false,
      });
    }
  }

  _getIncapacitationTimings(totalSec = BASE_INCAPACITATION_DURATION_SECONDS) {
    const total = Math.max(1.5, Number(totalSec) || BASE_INCAPACITATION_DURATION_SECONDS);
    const collapseDur = Math.min(0.85, total * 0.14);
    const recoverDur = Math.min(1.05, total * 0.18);
    const recoverStart = Math.max(collapseDur, total - recoverDur);
    return { total, collapseDur, recoverDur, recoverStart };
  }

  _captureCurrentRigPose(target) {
    const rig = this.mesh?.userData?.rig;
    if (!rig || !target) return;
    const hipY = rig.restPose?.hipHeight ?? 1.0;
    target.upperY = rig.upperBodyPivot ? rig.upperBodyPivot.position.y : hipY;
    target.uRx = rig.upperBodyPivot?.rotation.x || 0;
    target.uRy = rig.upperBodyPivot?.rotation.y || 0;
    target.uRz = rig.upperBodyPivot?.rotation.z || 0;
    target.lowerRobeRx = rig.lowerRobePivot?.rotation.x || 0;
    target.lowerRobeRz = rig.lowerRobePivot?.rotation.z || 0;
    target.nRx = rig.neckPivot?.rotation.x || 0;
    target.nRy = rig.neckPivot?.rotation.y || 0;
    target.nRz = rig.neckPivot?.rotation.z || 0;
    target.hRx = rig.headPivot?.rotation.x || 0;
    target.hRy = rig.headPivot?.rotation.y || 0;
    target.hRz = rig.headPivot?.rotation.z || 0;
    target.lArmRx = rig.leftArmPivot?.rotation.x || 0;
    target.lArmRy = rig.leftArmPivot?.rotation.y || 0;
    target.lArmRz = rig.leftArmPivot?.rotation.z || 0;
    target.rArmRx = rig.rightArmPivot?.rotation.x || 0;
    target.rArmRy = rig.rightArmPivot?.rotation.y || 0;
    target.rArmRz = rig.rightArmPivot?.rotation.z || 0;
    target.lElbRx = rig.leftElbowPivot?.rotation.x || 0;
    target.lElbRy = rig.leftElbowPivot?.rotation.y || 0;
    target.lElbRz = rig.leftElbowPivot?.rotation.z || 0;
    target.rElbRx = rig.rightElbowPivot?.rotation.x || 0;
    target.rElbRy = rig.rightElbowPivot?.rotation.y || 0;
    target.rElbRz = rig.rightElbowPivot?.rotation.z || 0;
    target.lWrRx = rig.leftWristPivot?.rotation.x || 0;
    target.lWrRy = rig.leftWristPivot?.rotation.y || 0;
    target.lWrRz = rig.leftWristPivot?.rotation.z || 0;
    target.rWrRx = rig.rightWristPivot?.rotation.x || 0;
    target.rWrRy = rig.rightWristPivot?.rotation.y || 0;
    target.rWrRz = rig.rightWristPivot?.rotation.z || 0;
    target.lLegY = rig.leftLegPivot ? rig.leftLegPivot.position.y : hipY;
    target.rLegY = rig.rightLegPivot ? rig.rightLegPivot.position.y : hipY;
    target.lLegRx = rig.leftLegPivot?.rotation.x || 0;
    target.lLegRz = rig.leftLegPivot?.rotation.z || 0;
    target.rLegRx = rig.rightLegPivot?.rotation.x || 0;
    target.rLegRz = rig.rightLegPivot?.rotation.z || 0;
    target.lKneeRx = rig.leftKneePivot?.rotation.x || 0;
    target.rKneeRx = rig.rightKneePivot?.rotation.x || 0;
  }

  _restoreRigRestHeightAndStance() {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const hipY = rig.restPose?.hipHeight ?? 1.0;
    const rest =
      ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
    if (this.mesh) {
      this.mesh.position.set(this.worldPos.x, 0, this.worldPos.z);
    }
    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y = hipY;
      rig.upperBodyPivot.rotation.set(rest.uRx, rest.uRy, rest.uRz);
    }
    if (rig.lowerRobePivot) {
      rig.lowerRobePivot.rotation.set(rest.lowerRobeRx, 0, rest.lowerRobeRz);
      rig.lowerRobePivot.scale.set(1, 1, 1);
    }
    if (rig.shroudPivot) {
      rig.shroudPivot.rotation.set(0, 0, 0);
      rig.shroudPivot.scale.set(1, 1, 1);
    }
    if (rig.leftLegPivot) {
      if (this.type === ENEMY_TYPES.PHANTOM) {
        rig.leftLegPivot.position.y = hipY;
      } else if (this.type === ENEMY_TYPES.WRAITH) {
        rig.leftLegPivot.position.y = 0.02;
      } else {
        rig.leftLegPivot.position.y = 0;
      }
      rig.leftLegPivot.rotation.set(rest.lLegRx, 0, rest.lLegRz);
    }
    if (rig.rightLegPivot) {
      if (this.type === ENEMY_TYPES.PHANTOM) {
        rig.rightLegPivot.position.y = hipY;
      } else if (this.type === ENEMY_TYPES.WRAITH) {
        rig.rightLegPivot.position.y = 0.02;
      } else {
        rig.rightLegPivot.position.y = 0;
      }
      rig.rightLegPivot.rotation.set(rest.rLegRx, 0, rest.rLegRz);
    }
    if (rig.leftKneePivot) rig.leftKneePivot.rotation.set(Math.min(0, rest.lKneeRx), 0, 0);
    if (rig.rightKneePivot) rig.rightKneePivot.rotation.set(Math.min(0, rest.rKneeRx), 0, 0);
    if (rig.leftArmPivot) rig.leftArmPivot.rotation.set(rest.lArmRx, rest.lArmRy, rest.lArmRz);
    if (rig.rightArmPivot) rig.rightArmPivot.rotation.set(rest.rArmRx, rest.rArmRy, rest.rArmRz);
    if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.set(rest.lElbRx, rest.lElbRy, rest.lElbRz);
    if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.set(rest.rElbRx, rest.rElbRy, rest.rElbRz);
    if (rig.leftWristPivot) rig.leftWristPivot.rotation.set(rest.lWrRx, rest.lWrRy, rest.lWrRz);
    if (rig.rightWristPivot) rig.rightWristPivot.rotation.set(rest.rWrRx, rest.rWrRy, rest.rWrRz);
    if (rig.neckPivot) rig.neckPivot.rotation.set(rest.nRx, rest.nRy, rest.nRz);
    if (rig.headPivot) rig.headPivot.rotation.set(rest.hRx, rest.hRy, rest.hRz);
  }

  applyIncapacitation(durationSec = null, options = {}) {
    if (this.isDisposed) return false;
    const level = Number(options?.level ?? this.maze?.level ?? 1);
    const resolvedDur =
      Number.isFinite(durationSec) && durationSec > 0
        ? durationSec
        : resolveEnemyIncapacitationDuration(this.type, level);
    const wasAlreadyIncap = this.isIncapacitated();
    const shouldRefresh = options?.refresh !== false;

    if (wasAlreadyIncap && !shouldRefresh) {
      return false;
    }

    if (!wasAlreadyIncap) {
      this._captureCurrentRigPose(this._incapStartPose);
      this._incapElapsed = 0;
    }

    this.state = ENEMY_STATES.INCAPACITATED;
    this.incapacitationDuration = resolvedDur;
    this.incapacitationTimer = resolvedDur;
    this.isStunned = false;
    this.stunTimer = 0;
    this._preStunState = null;
    this._alertBoost = 0;
    this.attackTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this.awareness = 0;
    this.loseSightTimer = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._hadChaseSightLastFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this._stuckTimer = 0;
    this._stuckAnchorTimer = 0;
    this._stuckRecoveryTimer = 0;
    this.isMovingThisFrame = false;

    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      this.mesh.position.y = 0;
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: true,
        stunned: false,
        slowed: this.isTimeSlowed,
      });
      this._animateIncapacitated();
    }
    return true;
  }

  restoreIncapacitation(remainingSec, durationSec = null, level = null) {
    if (this.isDisposed) return false;
    const safeRemaining = Number(remainingSec);
    if (!Number.isFinite(safeRemaining) || safeRemaining <= 0) {
      return false;
    }
    const resolvedLevel =
      Number.isFinite(Number(level)) && Number(level) >= 1
        ? Number(level)
        : Number(this.maze?.level ?? 1);
    const defaultTotal = resolveEnemyIncapacitationDuration(this.type, resolvedLevel);
    const safeTotal =
      Number.isFinite(durationSec) && durationSec > 0
        ? Math.max(safeRemaining, durationSec)
        : Math.max(safeRemaining, defaultTotal);

    this.isStunned = false;
    this.stunTimer = 0;
    this._preStunState = null;
    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this.awareness = 0;
    this.loseSightTimer = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._hadChaseSightLastFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this._stuckTimer = 0;
    this._stuckAnchorTimer = 0;
    this._stuckRecoveryTimer = 0;
    this.isMovingThisFrame = false;

    this._captureCurrentRigPose(this._incapStartPose);
    this.state = ENEMY_STATES.INCAPACITATED;
    this.incapacitationDuration = safeTotal;
    this.incapacitationTimer = safeRemaining;
    const { collapseDur } = this._getIncapacitationTimings(safeTotal);
    this._incapElapsed = Math.max(collapseDur, safeTotal - safeRemaining);

    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      this.mesh.position.y = 0;
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: true,
        stunned: false,
        slowed: this.isTimeSlowed,
      });
      this._animateIncapacitated();
    }
    return true;
  }

  getIncapacitationState() {
    const active = this.isIncapacitated();
    return {
      id: this.id,
      type: this.type,
      incapacitated: active,
      remainingSec: active ? Math.max(0, this.incapacitationTimer) : 0,
      durationSec: active ? Math.max(this.incapacitationTimer, this.incapacitationDuration || 0) : 0,
    };
  }

  _recoverFromIncapacitation() {
    this.incapacitationTimer = 0;
    this.incapacitationDuration = 0;
    this._incapElapsed = 0;
    this.isStunned = false;
    this.stunTimer = 0;
    this._preStunState = null;
    this.awareness = 0;
    this.loseSightTimer = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = true;
    this.isMovingThisFrame = false;
    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    this.state = ENEMY_STATES.PATROL;

    this._restoreRigRestHeightAndStance();
    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: false,
        stunned: false,
        slowed: this.isTimeSlowed,
      });
    }
    this._captureCurrentRigPose(this._attackStartPose);
  }

  _animateIncapacitated() {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    this.mesh.position.y = 0;

    const { total, collapseDur, recoverDur, recoverStart } = this._getIncapacitationTimings(
      this.incapacitationDuration || BASE_INCAPACITATION_DURATION_SECONDS
    );
    const elapsed = clampUnit(this._incapElapsed / total) * total;
    const motionScale = this._reducedMotion ? 0.25 : 1.0;
    const sp = this._incapStartPose || createEmptyPose();
    const hipY = rig.restPose?.hipHeight ?? 1.0;

    const holdElapsed = Math.max(0, elapsed - collapseDur);
    const holdBreath = Math.sin(holdElapsed * 1.35) * motionScale;
    const holdDrift = Math.sin(holdElapsed * 0.68 + 0.9) * motionScale;

    const rest = ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
    const proneUpperY = this.type === ENEMY_TYPES.WRAITH ? 0.145 : this.type === ENEMY_TYPES.PHANTOM ? 0.245 : 0.255;
    const proneLegY = this.type === ENEMY_TYPES.PHANTOM ? 0.23 : hipY;

    const collapseNorm = collapseDur > 0 ? clampUnit(elapsed / collapseDur) : 1;
    const recoverNorm = elapsed > recoverStart && recoverDur > 0 ? clampUnit((elapsed - recoverStart) / recoverDur) : 0;

    const blendTrack = (startVal, staggerVal, proneVal, braceVal, restVal) => {
      if (elapsed < collapseDur) {
        if (collapseNorm <= 0.36) {
          return startVal + (staggerVal - startVal) * smoothstep01(collapseNorm / 0.36);
        }
        const dropT = smoothstep01((collapseNorm - 0.36) / 0.64);
        return staggerVal + (proneVal - staggerVal) * dropT;
      }
      if (elapsed >= recoverStart) {
        if (recoverNorm <= 0.46) {
          return proneVal + (braceVal - proneVal) * smoothstep01(recoverNorm / 0.46);
        }
        return braceVal + (restVal - braceVal) * smoothstep01((recoverNorm - 0.46) / 0.54);
      }
      return proneVal;
    };

    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y = blendTrack(
        sp.upperY ?? hipY,
        hipY * 0.85,
        proneUpperY,
        hipY * 0.78,
        hipY
      );
      rig.upperBodyPivot.rotation.x = blendTrack(sp.uRx ?? rest.uRx, -0.6, -1.5 + holdBreath * 0.012, -0.7, rest.uRx);
      rig.upperBodyPivot.rotation.y = blendTrack(sp.uRy ?? rest.uRy, 0.08, 0.06, 0.05, rest.uRy);
      rig.upperBodyPivot.rotation.z = blendTrack(sp.uRz ?? rest.uRz, 0.1, 0.1 + holdDrift * 0.01, 0.06, rest.uRz);
    }
    if (rig.lowerRobePivot) {
      rig.lowerRobePivot.rotation.x = blendTrack(sp.lowerRobeRx ?? 0, -0.4, -0.18, -0.42, rest.lowerRobeRx);
      rig.lowerRobePivot.scale.set(
        blendTrack(1, 1.04, 1.08, 1.04, 1),
        blendTrack(1, 0.94, 0.92, 0.95, 1),
        blendTrack(1, 0.65, 0.32, 0.65, 1)
      );
    }
    if (rig.shroudPivot) {
      rig.shroudPivot.rotation.x = blendTrack(0, -0.22, -0.08, -0.24, 0);
      rig.shroudPivot.scale.set(
        blendTrack(1, 1.06, 1.1, 1.06, 1),
        blendTrack(1, 0.94, 0.94, 0.96, 1),
        blendTrack(1, 0.74, 0.4, 0.7, 1)
      );
    }
    if (rig.neckPivot) {
      rig.neckPivot.rotation.x = blendTrack(sp.nRx ?? 0, 0.18, 0.2 + holdBreath * 0.012, 0.14, rest.nRx);
      rig.neckPivot.rotation.z = blendTrack(sp.nRz ?? 0, -0.08, -0.08, -0.04, rest.nRz);
    }
    if (rig.headPivot) {
      rig.headPivot.rotation.x = blendTrack(sp.hRx ?? 0, 0.2, 0.16 + holdBreath * 0.012, 0.12, rest.hRx);
      rig.headPivot.rotation.y = blendTrack(sp.hRy ?? 0, 0.16, 0.44 + holdDrift * 0.02, 0.12, rest.hRy);
      rig.headPivot.rotation.z = blendTrack(sp.hRz ?? 0, -0.1, -0.1, -0.04, rest.hRz);
    }
    if (rig.leftArmPivot) {
      rig.leftArmPivot.rotation.x = blendTrack(sp.lArmRx ?? 0, 0.56, 0.08, 0.46, rest.lArmRx);
      rig.leftArmPivot.rotation.z = blendTrack(sp.lArmRz ?? 0, -0.5, -1.08 + holdDrift * 0.012, -0.3, rest.lArmRz);
    }
    if (rig.rightArmPivot) {
      rig.rightArmPivot.rotation.x = blendTrack(sp.rArmRx ?? 0, 0.48, 0.08, 0.42, rest.rArmRx);
      rig.rightArmPivot.rotation.z = blendTrack(sp.rArmRz ?? 0, 0.5, 1.04 - holdDrift * 0.012, 0.3, rest.rArmRz);
    }
    if (rig.leftElbowPivot) {
      rig.leftElbowPivot.rotation.x = blendTrack(sp.lElbRx ?? 0, -0.46, -0.18, -0.38, rest.lElbRx);
    }
    if (rig.rightElbowPivot) {
      rig.rightElbowPivot.rotation.x = blendTrack(sp.rElbRx ?? 0, -0.42, -0.2, -0.36, rest.rElbRx);
    }
    if (rig.leftLegPivot) {
      if (this.type === ENEMY_TYPES.PHANTOM) {
        rig.leftLegPivot.position.y = blendTrack(sp.lLegY ?? hipY, hipY * 0.72, proneLegY, hipY * 0.64, hipY);
      }
      rig.leftLegPivot.rotation.x = blendTrack(sp.lLegRx ?? 0, -0.46, this.type === ENEMY_TYPES.PHANTOM ? -1.48 : -0.1, -0.56, rest.lLegRx);
      rig.leftLegPivot.rotation.z = blendTrack(sp.lLegRz ?? 0, -0.08, -0.1, -0.05, rest.lLegRz);
    }
    if (rig.rightLegPivot) {
      if (this.type === ENEMY_TYPES.PHANTOM) {
        rig.rightLegPivot.position.y = blendTrack(sp.rLegY ?? hipY, hipY * 0.72, proneLegY, hipY * 0.64, hipY);
      }
      rig.rightLegPivot.rotation.x = blendTrack(sp.rLegRx ?? 0, -0.4, this.type === ENEMY_TYPES.PHANTOM ? -1.46 : -0.08, -0.52, rest.rLegRx);
      rig.rightLegPivot.rotation.z = blendTrack(sp.rLegRz ?? 0, 0.08, 0.12, 0.06, rest.rLegRz);
    }
    if (rig.leftKneePivot) {
      rig.leftKneePivot.rotation.x = Math.min(0, blendTrack(sp.lKneeRx ?? 0, -0.8, -0.16, -0.95, rest.lKneeRx));
    }
    if (rig.rightKneePivot) {
      rig.rightKneePivot.rotation.x = Math.min(0, blendTrack(sp.rKneeRx ?? 0, -0.75, -0.22, -0.9, rest.rKneeRx));
    }
    if (rig.particleUniforms) {
      rig.particleUniforms.uAlertBoost.value = 0;
    }
  }

  resetAttackState() {
    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this._lastAttackVariation = null;
    this._skipFarVisualArticulation = false;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._chaseStuckCount = 0;
    this._stuckTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._failedNavAttempts = 0;
    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorTimer = 0;
    this._avoidanceSide = 0;
    this._avoidanceSideTimer = 0;
    this._avoidanceBlockedTimer = 0;
    this._hadChaseSightLastFrame = false;
    this.isMovingThisFrame = false;
    this._lastStepMoveDist = 0;
    this._lastStepPlannedDist = 0;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this._lastHeardWorldPos = null;
    this._lastInvestigatedSoundEvent = null;
    this._lastInvestigatedSoundKey = null;
    this._spectralTime = 0;
    this._alertBoost = 0;
    this.incapacitationTimer = 0;
    this.incapacitationDuration = 0;
    this._incapElapsed = 0;
    if (this.state === ENEMY_STATES.ATTACK || this.state === ENEMY_STATES.INCAPACITATED) {
      this.state = ENEMY_STATES.PATROL;
    }
    this.clearTemporaryEffects();
    const rig = this.mesh?.userData?.rig;
    if (rig?.particleInner) {
      rig.particleInner.rotation.set(0, 0, 0);
      rig.particleInner.position.set(0, 0, 0);
      resetRevenantVortexGeometry(rig.particleInner.geometry);
    }
    if (rig?.particleOuter) {
      rig.particleOuter.rotation.set(0, 0, 0);
      rig.particleOuter.position.set(0, 0, 0);
      resetRevenantVortexGeometry(rig.particleOuter.geometry);
    }
    if (rig?.particleUniforms) {
      rig.particleUniforms.uTime.value = 0;
      rig.particleUniforms.uAlertBoost.value = 0;
      rig.particleUniforms.uMotionScale.value = this._reducedMotion ? 0.3 : 1.0;
    }
    this._restoreRigRestHeightAndStance();
    this._applyRuntimeVisualSettings();
    if (this.type === ENEMY_TYPES.REVENANT) {
      this._updateRevenantSpectralEffects(false, false, 0, 1.0, false);
    }
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: false,
        stunned: false,
        slowed: false,
      });
    }
    this._captureCurrentRigPose(this._attackStartPose);
  }

  resetState() {
    if (this.isDisposed) return;
    const targetYaw = Number.isFinite(this._initialYaw) ? this._initialYaw : 0;
    if (
      this.maze &&
      this.spawnCell &&
      Number.isInteger(this.spawnCell.row) &&
      Number.isInteger(this.spawnCell.col)
    ) {
      this.setGridPosition(this.spawnCell.row, this.spawnCell.col, { yaw: targetYaw });
    } else if (this._initialSpawnPos) {
      this.setPosition(
        this._initialSpawnPos.x,
        this._initialSpawnPos.y,
        this._initialSpawnPos.z,
        targetYaw
      );
    } else {
      this.yaw = targetYaw;
      if (this.mesh) this.mesh.rotation.y = this.yaw;
    }

    this.state = ENEMY_STATES.PATROL;
    this.awareness = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.loseSightTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.currentPatrolIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this.stridePhase = 0;
    this.hoverPhase = 0;
    this.resetAttackState();
    this.state = ENEMY_STATES.PATROL;
    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, { stunned: false, slowed: false });
    }
  }

  _rotateTowardWorldPos(targetX, targetZ, turnRate, delta) {
    const dx = targetX - this.worldPos.x;
    const dz = targetZ - this.worldPos.z;
    if (Math.hypot(dx, dz) <= 1e-4) return 0;
    const targetYaw = Math.atan2(-dx, -dz);
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnAlpha = 1 - Math.exp(-Math.max(0.5, turnRate) * Math.max(0, delta));
    this.yaw += diff * turnAlpha;
    if (this.mesh) this.mesh.rotation.y = this.yaw;
    return diff;
  }

  onPlayerExitedHiding(playerWorldPos, playerGridCell = null, options = {}) {
    if (this.isDisposed || !this.maze || !playerWorldPos || this.isIncapacitated()) return false;
    const dx = playerWorldPos.x - this.worldPos.x;
    const dz = playerWorldPos.z - this.worldPos.z;
    const dist = Math.hypot(dx, dz);
    const maxSenseRange = Math.max(this.config.visionRange || 10.5, this.config.hearingSprintRange || 8.5);
    const wasTracking =
      this.state === ENEMY_STATES.CHASE ||
      this.state === ENEMY_STATES.ATTACK ||
      this.state === ENEMY_STATES.INVESTIGATE ||
      this.state === ENEMY_STATES.SEARCH ||
      this.awareness >= 0.35 ||
      this.loseSightTimer > 0;

    if (!wasTracking && !options?.forced && dist > maxSenseRange) return false;
    if (this.type === ENEMY_TYPES.PHANTOM && !wasTracking && dist > maxSenseRange) return false;

    const isWithinVertical = this._isWithinVerticalAwareness(playerWorldPos);
    const hasLOS =
      isWithinVertical &&
      checkLineOfSight(this.worldPos, playerWorldPos, this.maze) &&
      (!this.maze?.propColliders ||
        hasUnobstructedPropVisionLineOfSight(
          this.worldPos.x,
          this.worldPos.z,
          playerWorldPos.x,
          playerWorldPos.z,
          this.maze.propColliders,
          options?.spot?.id
            ? { ignoreOwnerId: options.spot.id, includeEnemyOnly: true }
            : { includeEnemyOnly: true }
        ));
    const closeExitRange =
      this.type === ENEMY_TYPES.REVENANT
        ? this.config.closeProximityRange || 1.5
        : this.config.closeProximityRange || 2.0;

    let isVisualSpot = false;
    if (hasLOS && dist <= (this.config.visionRange || 10.5)) {
      if (dist <= closeExitRange) {
        isVisualSpot = true;
      } else {
        const lookYaw = this._getPerceptionLookYaw();
        const forwardX = -Math.sin(lookYaw);
        const forwardZ = -Math.cos(lookYaw);
        const dot = (forwardX * dx + forwardZ * dz) / Math.max(1e-5, dist);
        isVisualSpot = dot >= Math.cos((this.config.visionFov || Math.PI * 0.65) / 2);
      }
    }

    const phantomHeardExit = Boolean(
      this.type === ENEMY_TYPES.PHANTOM && dist <= (this.config.hearingWalkRange || 9.0)
    );

    if (!wasTracking && !options?.forced && !isVisualSpot && !phantomHeardExit) {
      return false;
    }

    const targetCell =
      playerGridCell ||
      worldToGrid(playerWorldPos.x, playerWorldPos.z, this.maze) ||
      this.getGridCell();

    this._stuckTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._chaseStuckCount = 0;
    this._avoidanceSide = 0;
    this._avoidanceSideTimer = 0;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;

    if (hasLOS && (wasTracking || isVisualSpot || options?.forced)) {
      this._postExitThreatTimer = Math.max(this._postExitThreatTimer, 3.0);
      this.awareness = 1.0;
      this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration);
      this.lastKnownPlayerPos = { x: playerWorldPos.x, y: playerWorldPos.y || 0, z: playerWorldPos.z };
      if (targetCell) {
        this.lastKnownPlayerCell = { ...targetCell };
        this.investigateTarget = { ...targetCell };
      }
      if (!this.isStunned && this.stunTimer <= 0 && this.state !== ENEMY_STATES.ATTACK) {
        this.state = ENEMY_STATES.CHASE;
        this.repathCooldown = 0;
        this._needsImmediateRepath = true;
      }
      return true;
    }

    if (wasTracking || options?.forced || phantomHeardExit) {
      this._postExitThreatTimer = Math.max(this._postExitThreatTimer, 2.2);
      this._lastHeardWorldPos = { x: playerWorldPos.x, y: 0, z: playerWorldPos.z };
      if (targetCell) {
        this.lastKnownPlayerCell = { ...targetCell };
        this.investigateTarget = { ...targetCell };
      }
      if (
        !this.isStunned &&
        this.stunTimer <= 0 &&
        this.state !== ENEMY_STATES.ATTACK &&
        this.state !== ENEMY_STATES.CHASE
      ) {
        this.state = ENEMY_STATES.INVESTIGATE;
        this.repathCooldown = 0;
        this._needsImmediateRepath = true;
        if (targetCell) {
          this._navigateToCell(targetCell, null, this._lastHeardWorldPos);
        }
      }
      return true;
    }

    return false;
  }

  _usesCollisionAwareNavigation() {
    return this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM;
  }

  _getHeardSoundKey(playerContext, perception) {
    if (!perception?.canHear) return null;
    const se = playerContext?.soundEvent;
    if (se?.position) {
      const sDist = Math.hypot(se.position.x - this.worldPos.x, se.position.z - this.worldPos.z);
      const baseRange = Number.isFinite(se.range) ? se.range : this.config.hearingWalkRange;
      if (sDist <= baseRange * 1.05) {
        if (se.id !== undefined && se.id !== null) return `evt:id:${se.id}`;
        if (Number.isFinite(se.timestamp)) {
          return `evt:ts:${se.timestamp}:${Math.round(se.position.x * 4)},${Math.round(se.position.z * 4)}`;
        }
        return `evt:pos:${Math.round(se.position.x * 4)},${Math.round(se.position.z * 4)}:${Math.round(baseRange * 2)}`;
      }
    }
    const cell = perception.heardCell;
    if (cell) {
      const isSprint = Boolean(playerContext?.playerMotion?.isSprinting);
      return `motion:${isSprint ? 'sprint' : 'walk'}:${cell.row},${cell.col}`;
    }
    return null;
  }

  _isFreshHeardSound(playerContext, perception) {
    if (!perception?.canHear || !perception?.heardCell) return false;
    const se = playerContext?.soundEvent;
    const key = this._getHeardSoundKey(playerContext, perception);
    if (!key) return false;
    if (se && se === this._lastInvestigatedSoundEvent && key === this._lastInvestigatedSoundKey) {
      return false;
    }
    if (key.startsWith('evt:') && key === this._lastInvestigatedSoundKey) return false;
    if (key.startsWith('motion:')) {
      const pPos = playerContext?.playerWorldPos;
      const curCell = this.getGridCell();
      const sameAsSelfCell =
        curCell &&
        curCell.row === perception.heardCell.row &&
        curCell.col === perception.heardCell.col;
      if (sameAsSelfCell && pPos && Math.hypot(pPos.x - this.worldPos.x, pPos.z - this.worldPos.z) < 0.75) {
        return false;
      }
    }
    return true;
  }

  _recordInvestigatedSound(playerContext, perception) {
    const key = this._getHeardSoundKey(playerContext, perception);
    this._lastInvestigatedSoundKey = key;
    this._lastInvestigatedSoundEvent = playerContext?.soundEvent || null;
  }

  _isWithinVerticalAwareness(targetWorldPos, threshold = VERTICAL_AWARENESS_THRESHOLD) {
    if (!targetWorldPos) return true;
    const targetY = Number.isFinite(targetWorldPos.y) ? targetWorldPos.y : 0;
    const selfY = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0;
    return Math.abs(targetY - selfY) < threshold;
  }

  _hasClearRevenantVisionLOS(targetWorldPos, ignoreOwnerId = null) {
    if (!this.maze || !targetWorldPos) return false;
    if (!checkLineOfSight(this.worldPos, targetWorldPos, this.maze)) return false;
    if (!this.maze.propColliders) return true;
    return hasUnobstructedPropVisionLineOfSight(
      this.worldPos.x,
      this.worldPos.z,
      targetWorldPos.x,
      targetWorldPos.z,
      this.maze.propColliders,
      ignoreOwnerId ? { ignoreOwnerId, includeEnemyOnly: true } : { includeEnemyOnly: true }
    );
  }

  _canRevenantCloseSense(playerContext, dist = null, isHidden = false) {
    if (this.type !== ENEMY_TYPES.REVENANT || isHidden) return false;
    const targetPos = playerContext?.playerWorldPos;
    if (!targetPos) return false;
    const maxRange = Number.isFinite(this.config?.closeProximityRange)
      ? Math.max(0, this.config.closeProximityRange)
      : 1.5;
    const measuredDist = Number.isFinite(dist)
      ? dist
      : Math.hypot(targetPos.x - this.worldPos.x, targetPos.z - this.worldPos.z);
    if (measuredDist > maxRange) return false;
    const ey = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0;
    const py = Number.isFinite(targetPos.y) ? targetPos.y : 0;
    if (Math.abs(py - ey) >= VERTICAL_AWARENESS_THRESHOLD) return false;
    const hidingSpot = playerContext?.hidingSpot;
    if (
      Boolean(hidingSpot?.active) &&
      Number.isFinite(hidingSpot?.verticalElevation) &&
      Math.abs(hidingSpot.verticalElevation - ey) >= VERTICAL_AWARENESS_THRESHOLD
    ) {
      return false;
    }
    const ignoreOwnerId =
      hidingSpot?.active && hidingSpot?.compromised && hidingSpot?.spotId ? hidingSpot.spotId : null;
    return this._hasClearRevenantVisionLOS(targetPos, ignoreOwnerId);
  }

  _getNavigationClearanceRadius() {
    const physicalRadius = Number.isFinite(this.config?.radius)
      ? Math.max(0.05, this.config.radius)
      : 0.64;
    return getNavigationClearanceRadius(physicalRadius, NAV_CLEARANCE_MARGIN);
  }

  _isPointClear(px, pz, radius = this._getNavigationClearanceRadius()) {
    if (!this.maze || !Number.isFinite(px) || !Number.isFinite(pz)) return false;
    const safeRadius = Number.isFinite(radius)
      ? Math.max(0.05, radius)
      : this._getNavigationClearanceRadius();
    return isPointClearInMaze(px, pz, this.maze, safeRadius, {
      includeEnemyOnly: true,
      actorType: 'enemy',
    });
  }

  _resolveSafeTargetWorldPos(targetWorldPos, targetCell) {
    if (!this.maze) return null;
    const clearanceRadius = this._getNavigationClearanceRadius();
    const physRadius = this.config?.radius || 0.64;
    const fallbackCenter = targetCell ? gridToWorld(targetCell.row, targetCell.col, this.maze) : null;
    if (!targetWorldPos || !Number.isFinite(targetWorldPos.x) || !Number.isFinite(targetWorldPos.z)) {
      return fallbackCenter;
    }
    const rawCell = worldToGrid(targetWorldPos.x, targetWorldPos.z, this.maze);
    if (!rawCell || !isCellWalkable(rawCell.row, rawCell.col, this.maze)) {
      return fallbackCenter;
    }
    if (this._isPointClear(targetWorldPos.x, targetWorldPos.z, clearanceRadius)) {
      return { x: targetWorldPos.x, z: targetWorldPos.z };
    }
    const col = resolveGridCollision(targetWorldPos.x, targetWorldPos.z, this.maze, {
      radius: clearanceRadius,
      propColliders: this.maze.propColliders || null,
      passes: 3,
      includeEnemyOnly: true,
    });
    if (Number.isFinite(col?.x) && Number.isFinite(col?.z) && this._isPointClear(col.x, col.z, physRadius)) {
      return { x: col.x, z: col.z };
    }
    const detour = this._findClearDetourWaypoint(
      Number.isFinite(col?.x) && Number.isFinite(col?.z) ? col : targetWorldPos,
      1,
      0,
      this._avoidanceSide,
      clearanceRadius
    );
    if (detour) {
      return detour;
    }
    if (Number.isFinite(col?.x) && Number.isFinite(col?.z)) {
      return { x: col.x, z: col.z };
    }
    return fallbackCenter;
  }

  _findClearDetourWaypoint(
    basePos,
    dirX,
    dirZ,
    preferSide = 0,
    radius = this._getNavigationClearanceRadius()
  ) {
    if (!basePos || !this.maze) return null;
    const len = Math.hypot(dirX, dirZ);
    const ux = len > 1e-4 ? dirX / len : 1;
    const uz = len > 1e-4 ? dirZ / len : 0;
    const nx = -uz;
    const nz = ux;
    const signs = preferSide < 0 ? [-1, 1] : [1, -1];
    const offsets = [0.45, 0.72, 1.0, 1.28, 1.56];
    for (let o = 0; o < offsets.length; o += 1) {
      const off = offsets[o];
      for (let s = 0; s < signs.length; s += 1) {
        const cx = basePos.x + nx * off * signs[s];
        const cz = basePos.z + nz * off * signs[s];
        if (this._isPointClear(cx, cz, radius)) {
          return { x: cx, z: cz };
        }
      }
    }
    const diagOffsets = [
      [0.65, 0.65],
      [-0.65, 0.65],
      [0.65, -0.65],
      [-0.65, -0.65],
      [0.95, 0.95],
      [-0.95, 0.95],
      [0.95, -0.95],
      [-0.95, -0.95],
      [1.28, 1.28],
      [-1.28, 1.28],
      [1.28, -1.28],
      [-1.28, -1.28],
    ];
    for (let i = 0; i < diagOffsets.length; i += 1) {
      const cx = basePos.x + diagOffsets[i][0];
      const cz = basePos.z + diagOffsets[i][1];
      if (this._isPointClear(cx, cz, radius)) {
        return { x: cx, z: cz };
      }
    }
    return null;
  }

  _findBestMeleeApproachPos(
    playerWorldPos,
    radius = this._getNavigationClearanceRadius(),
    ignoreOwnerId = null
  ) {
    if (!playerWorldPos || !this.maze) return null;
    const propColliders = this.maze.propColliders || null;
    const navClearance = this._getNavigationClearanceRadius();
    const physClearance = this.config?.radius || Math.max(0.05, radius);
    const reachRange =
      this.type === ENEMY_TYPES.REVENANT && ignoreOwnerId
        ? (this.config.attackRange || 2.15) + 0.65
        : this.config.attackRange || 2.05;
    const maxReach = Math.max(1.2, reachRange * 0.84);
    const strikePropClear = (px, pz) =>
      !propColliders ||
      hasUnobstructedPropLineOfSight(
        px,
        pz,
        playerWorldPos.x,
        playerWorldPos.z,
        propColliders,
        ignoreOwnerId
          ? { ignoreOwnerId, includeEnemyOnly: true }
          : { includeEnemyOnly: true }
      );

    const directCol = resolveGridCollision(playerWorldPos.x, playerWorldPos.z, this.maze, {
      radius: navClearance,
      propColliders,
      passes: 3,
      includeEnemyOnly: true,
    });
    if (
      Number.isFinite(directCol?.x) &&
      Number.isFinite(directCol?.z) &&
      Math.hypot(directCol.x - playerWorldPos.x, directCol.z - playerWorldPos.z) <= maxReach &&
      this._isPointClear(directCol.x, directCol.z, physClearance) &&
      checkLineOfSight(directCol, playerWorldPos, this.maze) &&
      strikePropClear(directCol.x, directCol.z) &&
      checkCorridorLineOfSight(this.worldPos, directCol, this.maze, navClearance)
    ) {
      return { x: directCol.x, z: directCol.z };
    }

    const ringRadii = [0.95, 1.32, 1.65, maxReach];
    const angleCount = 16;
    let bestCand = null;
    let bestScore = Infinity;

    for (let pass = 0; pass < 2; pass += 1) {
      const testRadius = pass === 0 ? navClearance : physClearance;
      for (let rIdx = 0; rIdx < ringRadii.length; rIdx += 1) {
        const r = ringRadii[rIdx];
        for (let aIdx = 0; aIdx < angleCount; aIdx += 1) {
          const ang = (aIdx / angleCount) * Math.PI * 2;
          const cx = playerWorldPos.x + Math.cos(ang) * r;
          const cz = playerWorldPos.z + Math.sin(ang) * r;
          if (!this._isPointClear(cx, cz, testRadius)) continue;
          const cand = { x: cx, z: cz };
          if (!checkLineOfSight(cand, playerWorldPos, this.maze)) continue;
          if (!strikePropClear(cx, cz)) continue;
          const distFromSelf = Math.hypot(cx - this.worldPos.x, cz - this.worldPos.z);
          const directClear = checkCorridorLineOfSight(this.worldPos, cand, this.maze, testRadius);
          const score = distFromSelf + (directClear ? 0 : 1.8) + r * 0.25;
          if (score < bestScore) {
            bestScore = score;
            bestCand = cand;
          }
        }
      }
      if (bestCand) break;
    }

    if (bestCand) return bestCand;
    if (
      Number.isFinite(directCol?.x) &&
      Number.isFinite(directCol?.z) &&
      this._isPointClear(directCol.x, directCol.z, physClearance)
    ) {
      return { x: directCol.x, z: directCol.z };
    }
    return null;
  }

  _selectClearLaneWaypoint(baseWp, perpX, perpZ, preferredBias, clearanceRadius, dirX, dirZ) {
    if (!baseWp) return null;
    const absBias = Math.abs(preferredBias);
    if (absBias > 0.08) {
      const sign = preferredBias >= 0 ? 1 : -1;
      const primaryMagnitudes = [absBias, 0.44];
      for (let i = 0; i < primaryMagnitudes.length; i += 1) {
        const mag = primaryMagnitudes[i];
        if (i > 0 && mag >= absBias) continue;
        const cx = baseWp.x + perpX * (mag * sign);
        const cz = baseWp.z + perpZ * (mag * sign);
        if (this._isPointClear(cx, cz, clearanceRadius)) {
          return { x: cx, z: cz, laneSide: sign };
        }
      }
      const oppositeMagnitudes = [absBias, 0.56, 0.4];
      for (let i = 0; i < oppositeMagnitudes.length; i += 1) {
        const mag = oppositeMagnitudes[i];
        const cx = baseWp.x + perpX * (mag * -sign);
        const cz = baseWp.z + perpZ * (mag * -sign);
        if (this._isPointClear(cx, cz, clearanceRadius)) {
          return { x: cx, z: cz, laneSide: -sign };
        }
      }
    }
    if (this._isPointClear(baseWp.x, baseWp.z, clearanceRadius)) {
      return { x: baseWp.x, z: baseWp.z, laneSide: 0 };
    }
    const detour = this._findClearDetourWaypoint(
      baseWp,
      dirX,
      dirZ,
      preferredBias,
      clearanceRadius
    );
    if (detour) {
      return { x: detour.x, z: detour.z, laneSide: 0 };
    }
    return null;
  }

  _buildPropDetourSegment(fromPos, toPos, clearanceRadius = this._getNavigationClearanceRadius(), corridorCells = null) {
    if (!fromPos || !toPos || !this.maze) return null;
    const safeClearance = Math.max(this._getNavigationClearanceRadius(), clearanceRadius || 0);
    const physClearance = this.config?.radius || 0.64;
    const isLowPreset = this._isPerformancePreset();
    const hasCorridorCells = Array.isArray(corridorCells) && corridorCells.length > 0;
    const subPathOptions = {
      clearanceRadius: safeClearance,
      physicalRadius: physClearance,
      corridorCells,
      preferredLaneBias: this._avoidanceSide !== 0 ? this._avoidanceSide * 0.68 : 0,
      includeEnemyOnly: true,
    };
    if (isLowPreset) {
      subPathOptions.maxExpansionsScoped = 2500;
      subPathOptions.maxExpansionsFull = 4500;
      subPathOptions.allowFullFallback = !hasCorridorCells;
    }
    const subRes = findCollisionAwarePath(this.maze, fromPos, toPos, subPathOptions);
    if (subRes.found && subRes.waypoints.length > 0) {
      const lastWp = subRes.waypoints[subRes.waypoints.length - 1];
      const endDist = Math.hypot(lastWp.x - toPos.x, lastWp.z - toPos.z);
      if (endDist <= 0.12) return subRes.waypoints;
      if (
        checkCorridorLineOfSight(lastWp, toPos, this.maze, safeClearance) ||
        checkCorridorLineOfSight(lastWp, toPos, this.maze, physClearance) ||
        (endDist <= 0.95 && this._isPointClear(toPos.x, toPos.z, physClearance))
      ) {
        return [...subRes.waypoints, { x: toPos.x, z: toPos.z }];
      }
    }

    const dx = toPos.x - fromPos.x;
    const dz = toPos.z - fromPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25) return null;
    const ux = dx / dist;
    const uz = dz / dist;
    const nx = -uz;
    const nz = ux;

    let startAnchor = fromPos;
    let prefixAnchor = null;
    if (!this._isPointClear(fromPos.x, fromPos.z, safeClearance)) {
      const escapeOffsets = [
        [nx * 0.65, nz * 0.65],
        [-nx * 0.65, -nz * 0.65],
        [-ux * 0.55 + nx * 0.55, -uz * 0.55 + nz * 0.55],
        [-ux * 0.55 - nx * 0.55, -uz * 0.55 - nz * 0.55],
        [-ux * 0.75, -uz * 0.75],
        [nx * 1.05, nz * 1.05],
        [-nx * 1.05, -nz * 1.05],
      ];
      for (let ei = 0; ei < escapeOffsets.length; ei += 1) {
        const ex = fromPos.x + escapeOffsets[ei][0];
        const ez = fromPos.z + escapeOffsets[ei][1];
        if (this._isPointClear(ex, ez, safeClearance)) {
          startAnchor = { x: ex, z: ez };
          prefixAnchor = startAnchor;
          break;
        }
      }
    }

    const adx = toPos.x - startAnchor.x;
    const adz = toPos.z - startAnchor.z;
    const adist = Math.hypot(adx, adz);
    if (adist < 0.2) {
      return prefixAnchor ? [prefixAnchor, toPos] : [toPos];
    }
    const aux = adx / adist;
    const auz = adz / adist;
    const anx = -auz;
    const anz = aux;
    const midX = (startAnchor.x + toPos.x) * 0.5;
    const midZ = (startAnchor.z + toPos.z) * 0.5;

    if (prefixAnchor && checkCorridorLineOfSight(startAnchor, toPos, this.maze, safeClearance)) {
      return [prefixAnchor, toPos];
    }

    const preferSign = this._avoidanceSide !== 0 ? this._avoidanceSide : 1;
    const rawLat = [0.68, 1.02, 1.32];
    const lateralSteps = [];
    for (let i = 0; i < rawLat.length; i += 1) {
      lateralSteps.push(rawLat[i] * preferSign);
      lateralSteps.push(-rawLat[i] * preferSign);
    }
    const alongFracs = [0.5, 0.35, 0.65];
    for (let li = 0; li < lateralSteps.length; li += 1) {
      const lat = lateralSteps[li];
      for (let fi = 0; fi < alongFracs.length; fi += 1) {
        const f = alongFracs[fi];
        const px = startAnchor.x + adx * f + anx * lat;
        const pz = startAnchor.z + adz * f + anz * lat;
        if (!this._isPointClear(px, pz, safeClearance)) continue;
        const pt = { x: px, z: pz };
        if (
          checkCorridorLineOfSight(startAnchor, pt, this.maze, safeClearance) &&
          checkCorridorLineOfSight(pt, toPos, this.maze, safeClearance)
        ) {
          return prefixAnchor ? [prefixAnchor, pt, toPos] : [pt, toPos];
        }
      }
    }

    const rawBox = [0.85, 1.18, 1.32];
    const boxLateral = [];
    for (let i = 0; i < rawBox.length; i += 1) {
      boxLateral.push(rawBox[i] * preferSign);
      boxLateral.push(-rawBox[i] * preferSign);
    }
    for (let li = 0; li < boxLateral.length; li += 1) {
      const lat = boxLateral[li];
      const p1 = { x: startAnchor.x + anx * lat, z: startAnchor.z + anz * lat };
      const p2 = { x: toPos.x + anx * lat, z: toPos.z + anz * lat };
      if (
        this._isPointClear(p1.x, p1.z, safeClearance) &&
        this._isPointClear(p2.x, p2.z, safeClearance) &&
        checkCorridorLineOfSight(startAnchor, p1, this.maze, safeClearance) &&
        checkCorridorLineOfSight(p1, p2, this.maze, safeClearance) &&
        checkCorridorLineOfSight(p2, toPos, this.maze, safeClearance)
      ) {
        return prefixAnchor ? [prefixAnchor, p1, p2, toPos] : [p1, p2, toPos];
      }
      const m1 = { x: midX - aux * 0.75 + anx * lat, z: midZ - auz * 0.75 + anz * lat };
      const m2 = { x: midX + aux * 0.75 + anx * lat, z: midZ + auz * 0.75 + anz * lat };
      if (
        this._isPointClear(m1.x, m1.z, safeClearance) &&
        this._isPointClear(m2.x, m2.z, safeClearance) &&
        checkCorridorLineOfSight(startAnchor, m1, this.maze, safeClearance) &&
        checkCorridorLineOfSight(m1, m2, this.maze, safeClearance) &&
        checkCorridorLineOfSight(m2, toPos, this.maze, safeClearance)
      ) {
        return prefixAnchor ? [prefixAnchor, m1, m2, toPos] : [m1, m2, toPos];
      }
    }
    return null;
  }

  _tryNavigateToCell(targetCell, options = {}) {
    if (!this.maze || !targetCell) return false;
    const currentCell = this.getGridCell();
    if (!currentCell) return false;

    const resolvedWorldTarget =
      options?.targetWorldPos ||
      (this.state === ENEMY_STATES.CHASE
        ? this.lastKnownPlayerPos
        : this.state === ENEMY_STATES.INVESTIGATE
          ? this._lastHeardWorldPos || this.lastKnownPlayerPos
          : null);

    if (currentCell.row === targetCell.row && currentCell.col === targetCell.col) {
      this._deferredRepathFrames = 0;
      if (
        this._usesCollisionAwareNavigation() &&
        resolvedWorldTarget &&
        Number.isFinite(resolvedWorldTarget.x) &&
        Number.isFinite(resolvedWorldTarget.z)
      ) {
        const safeWp = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell);
        if (safeWp) {
          const clearanceRadius = this._getNavigationClearanceRadius();
          if (
            this.maze.propColliders &&
            !checkCorridorLineOfSight(this.worldPos, safeWp, this.maze, clearanceRadius)
          ) {
            const detour = this._buildPropDetourSegment(this.worldPos, safeWp, clearanceRadius, [currentCell]);
            this.currentPathWaypoints = detour && detour.length > 0 ? detour : [{ x: safeWp.x, z: safeWp.z }];
          } else {
            this.currentPathWaypoints = [{ x: safeWp.x, z: safeWp.z }];
          }
        } else {
          this.currentPathWaypoints = [];
        }
      } else {
        this.currentPathWaypoints = [];
      }
      this.currentPathIndex = 0;
      this.targetGridCell = targetCell;
      return true;
    }

    const budget = options?.runtimeOptions?.repathBudget || null;
    const urgent = Boolean(options?.urgent);
    if (!urgent && budget) {
      const maxDeferFrames = Math.max(2, Math.min(8, this._repathSlotCount));
      if (budget.remaining > 0) {
        budget.remaining -= 1;
        this._deferredRepathFrames = 0;
      } else if (this._deferredRepathFrames >= maxDeferFrames) {
        this._deferredRepathFrames = 0;
      } else {
        this._deferredRepathFrames += 1;
        return false;
      }
    } else {
      this._deferredRepathFrames = 0;
      if (budget && budget.remaining > 0) budget.remaining -= 1;
    }

    return this._navigateToCell(targetCell, currentCell, resolvedWorldTarget);
  }

  _navigateToCell(targetCell, precomputedCurrentCell = null, targetWorldPos = null) {
    if (!this.maze || !targetCell) return false;
    const currentCell = precomputedCurrentCell || this.getGridCell();
    if (!currentCell) return false;

    const resolvedWorldTarget =
      targetWorldPos ||
      (this.state === ENEMY_STATES.CHASE
        ? this.lastKnownPlayerPos
        : this.state === ENEMY_STATES.INVESTIGATE
          ? this._lastHeardWorldPos || this.lastKnownPlayerPos
          : null);

    if (currentCell.row === targetCell.row && currentCell.col === targetCell.col) {
      if (
        this._usesCollisionAwareNavigation() &&
        resolvedWorldTarget &&
        Number.isFinite(resolvedWorldTarget.x) &&
        Number.isFinite(resolvedWorldTarget.z)
      ) {
        const safeWp = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell);
        if (safeWp) {
          const clearanceRadius = this._getNavigationClearanceRadius();
          if (
            this.maze.propColliders &&
            !checkCorridorLineOfSight(this.worldPos, safeWp, this.maze, clearanceRadius)
          ) {
            const detour = this._buildPropDetourSegment(this.worldPos, safeWp, clearanceRadius, [currentCell]);
            this.currentPathWaypoints = detour && detour.length > 0 ? detour : [{ x: safeWp.x, z: safeWp.z }];
          } else {
            this.currentPathWaypoints = [{ x: safeWp.x, z: safeWp.z }];
          }
        } else {
          this.currentPathWaypoints = [];
        }
      } else {
        this.currentPathWaypoints = [];
      }
      this.currentPathIndex = 0;
      this.targetGridCell = targetCell;
      return true;
    }

    let pathResult = findShortestPath(this.maze.grid, currentCell, targetCell);
    let fallbackTargetCell = targetCell;
    if (!pathResult.found || pathResult.path.length <= 1) {
      const neighbors = [
        { row: targetCell.row - 1, col: targetCell.col },
        { row: targetCell.row + 1, col: targetCell.col },
        { row: targetCell.row, col: targetCell.col - 1 },
        { row: targetCell.row, col: targetCell.col + 1 },
      ];
      let foundFallback = false;
      for (let i = 0; i < neighbors.length; i += 1) {
        const n = neighbors[i];
        if (isCellWalkable(n.row, n.col, this.maze)) {
          const subRes = findShortestPath(this.maze.grid, currentCell, n);
          if (subRes.found && subRes.path.length > 1) {
            pathResult = subRes;
            fallbackTargetCell = n;
            foundFallback = true;
            break;
          }
        }
      }
      if (!foundFallback || !pathResult.found || pathResult.path.length <= 1) {
        this._failedNavAttempts += 1;
        return false;
      }
    }
    this._failedNavAttempts = 0;

    const pathCells = pathResult.path;
    const rawWaypoints = [];
    for (let i = 1; i < pathCells.length; i += 1) {
      const cell = pathCells[i];
      const isLast = i === pathCells.length - 1;
      let wp = gridToWorld(cell.row, cell.col, this.maze);
      if (
        this._usesCollisionAwareNavigation() &&
        isLast &&
        resolvedWorldTarget &&
        fallbackTargetCell === targetCell
      ) {
        const safeEnd = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell);
        if (safeEnd) wp = safeEnd;
      }
      if (wp) rawWaypoints.push(wp);
    }

    if (this._usesCollisionAwareNavigation() && rawWaypoints.length >= 1) {
      const clearanceRadius = this._getNavigationClearanceRadius();
      const startPos = { x: this.worldPos.x, z: this.worldPos.z };
      const startCellCenter = gridToWorld(pathCells[0].row, pathCells[0].col, this.maze);

      let currentLateralOffset = 0;
      if (startCellCenter && pathCells.length >= 2) {
        const fdc = pathCells[1].col - pathCells[0].col;
        const fdr = pathCells[1].row - pathCells[0].row;
        const flen = Math.hypot(fdc, fdr) || 1;
        const fPerpX = -fdr / flen;
        const fPerpZ = fdc / flen;
        currentLateralOffset = Math.max(
          -0.85,
          Math.min(
            0.85,
            (startPos.x - startCellCenter.x) * fPerpX + (startPos.z - startCellCenter.z) * fPerpZ
          )
        );
      }

      const rawFinalTarget = rawWaypoints[rawWaypoints.length - 1];
      let targetLaneBias = 0;
      if (resolvedWorldTarget && pathCells.length >= 2) {
        const endCellCenter = gridToWorld(
          fallbackTargetCell.row,
          fallbackTargetCell.col,
          this.maze
        );
        const prevEndCell = pathCells[pathCells.length - 2];
        const ldc = fallbackTargetCell.col - prevEndCell.col;
        const ldr = fallbackTargetCell.row - prevEndCell.row;
        const llen = Math.hypot(ldc, ldr) || 1;
        if (endCellCenter) {
          const lPerpX = -ldr / llen;
          const lPerpZ = ldc / llen;
          targetLaneBias = Math.max(
            -0.88,
            Math.min(
              0.88,
              (rawFinalTarget.x - endCellCenter.x) * lPerpX +
                (rawFinalTarget.z - endCellCenter.z) * lPerpZ
            )
          );
        }
      } else {
        const lanePattern = [-0.62, 0.58, -0.48, 0.64, -0.54, 0.5];
        const laneIdx =
          ((this.currentPatrolIndex || 0) +
            fallbackTargetCell.row * 3 +
            fallbackTargetCell.col * 5) %
          lanePattern.length;
        targetLaneBias = lanePattern[Math.abs(laneIdx)];
      }

      const desiredLaneBias =
        Math.abs(targetLaneBias) > 0.12
          ? targetLaneBias
          : Math.abs(currentLateralOffset) > 0.16
            ? currentLateralOffset
            : -0.52;

      const preserveOffCenterLane = !resolvedWorldTarget;
      let activeLaneBias = desiredLaneBias;

      const shapedNodes = [];
      for (let i = 0; i < rawWaypoints.length; i += 1) {
        const cellIdx = i + 1;
        const cell = pathCells[cellIdx];
        const prevCell = pathCells[cellIdx - 1];
        const nextCell = cellIdx + 1 < pathCells.length ? pathCells[cellIdx + 1] : null;
        const baseWp = rawWaypoints[i];
        const isLast = i === rawWaypoints.length - 1;

        const dPrevCol = cell.col - prevCell.col;
        const dPrevRow = cell.row - prevCell.row;
        const segLen = Math.hypot(dPrevCol, dPrevRow) || 1;
        const perpX = -dPrevRow / segLen;
        const perpZ = dPrevCol / segLen;
        let chosen = baseWp;

        if (!isLast && nextCell) {
          const dNextCol = nextCell.col - cell.col;
          const dNextRow = nextCell.row - cell.row;
          const isTurn = dPrevCol !== dNextCol || dPrevRow !== dNextRow;

          if (isTurn) {
            const inX = dNextCol - dPrevCol;
            const inZ = dNextRow - dPrevRow;
            const inLen = Math.hypot(inX, inZ) || 1;
            const cornerRadii = [0.76, 0.54, 0.34];
            let foundCornerArc = false;
            for (let cr = 0; cr < cornerRadii.length; cr += 1) {
              const candX = baseWp.x + (inX / inLen) * cornerRadii[cr];
              const candZ = baseWp.z + (inZ / inLen) * cornerRadii[cr];
              if (this._isPointClear(candX, candZ, clearanceRadius)) {
                chosen = { x: candX, z: candZ };
                foundCornerArc = true;
                break;
              }
            }
            if (!foundCornerArc) {
              const laneCand = this._selectClearLaneWaypoint(
                baseWp,
                perpX,
                perpZ,
                activeLaneBias,
                clearanceRadius,
                dPrevCol,
                dPrevRow
              );
              if (laneCand) chosen = { x: laneCand.x, z: laneCand.z };
            }
          } else {
            const segBias =
              i === 0 &&
              Math.abs(currentLateralOffset) > 0.16 &&
              Math.sign(currentLateralOffset) === Math.sign(activeLaneBias)
                ? currentLateralOffset * 0.65 + activeLaneBias * 0.35
                : activeLaneBias;
            const laneCand = this._selectClearLaneWaypoint(
              baseWp,
              perpX,
              perpZ,
              segBias,
              clearanceRadius,
              dPrevCol,
              dPrevRow
            );
            if (laneCand) {
              chosen = { x: laneCand.x, z: laneCand.z };
              if (laneCand.laneSide !== 0) {
                activeLaneBias = Math.abs(desiredLaneBias) * laneCand.laneSide;
              }
            }
          }
        } else if (isLast && !resolvedWorldTarget) {
          const laneCand = this._selectClearLaneWaypoint(
            baseWp,
            perpX,
            perpZ,
            activeLaneBias,
            clearanceRadius,
            dPrevCol,
            dPrevRow
          );
          if (laneCand) chosen = { x: laneCand.x, z: laneCand.z };
        }

        if (!this._isPointClear(chosen.x, chosen.z, clearanceRadius)) {
          const detour = this._findClearDetourWaypoint(
            baseWp,
            dPrevCol,
            dPrevRow,
            activeLaneBias,
            clearanceRadius
          );
          if (detour) {
            chosen = detour;
          } else {
            const safeFallback = this._resolveSafeTargetWorldPos(baseWp, cell);
            if (safeFallback) chosen = safeFallback;
          }
        }

        shapedNodes.push({
          x: chosen.x,
          z: chosen.z,
          ...(preserveOffCenterLane ? { preserveLane: true } : {}),
        });
      }

      const finalTarget = shapedNodes[shapedNodes.length - 1];
      const startToFinalMid = {
        x: (startPos.x + finalTarget.x) * 0.5,
        z: (startPos.z + finalTarget.z) * 0.5,
      };
      const crossesCenterOnPatrol =
        preserveOffCenterLane &&
        Math.abs(currentLateralOffset) > 0.22 &&
        Math.abs(activeLaneBias) > 0.22 &&
        Math.sign(currentLateralOffset) !== Math.sign(activeLaneBias);
      if (
        !crossesCenterOnPatrol &&
        this._isPointClear(finalTarget.x, finalTarget.z, clearanceRadius) &&
        this._isPointClear(startToFinalMid.x, startToFinalMid.z, clearanceRadius) &&
        checkCorridorLineOfSight(startPos, finalTarget, this.maze, clearanceRadius)
      ) {
        if (
          preserveOffCenterLane &&
          shapedNodes.length >= 2 &&
          Math.abs(currentLateralOffset) < 0.22 &&
          checkCorridorLineOfSight(startPos, shapedNodes[0], this.maze, clearanceRadius) &&
          checkCorridorLineOfSight(shapedNodes[0], finalTarget, this.maze, clearanceRadius)
        ) {
          this.currentPathWaypoints = [shapedNodes[0], finalTarget];
        } else {
          this.currentPathWaypoints = [finalTarget];
        }
        this.currentPathIndex = 0;
        this.targetGridCell = targetCell;
        return true;
      }

      if (shapedNodes.length >= 2) {
        const n0 = shapedNodes[0];
        const n1 = shapedNodes[1];
        const to0X = n0.x - startPos.x;
        const to0Z = n0.z - startPos.z;
        const to1X = n1.x - startPos.x;
        const to1Z = n1.z - startPos.z;
        const segX = n1.x - n0.x;
        const segZ = n1.z - n0.z;
        const dotForward = to0X * segX + to0Z * segZ;
        const d0 = Math.hypot(to0X, to0Z);
        const d1 = Math.hypot(to1X, to1Z);
        if (
          (dotForward < -0.15 || (d0 < 0.75 && d1 < Math.hypot(segX, segZ))) &&
          checkCorridorLineOfSight(startPos, n1, this.maze, clearanceRadius)
        ) {
          shapedNodes.shift();
        }
      }

      let shapedChainClear = true;
      let prevCheckPt = startPos;
      for (let i = 0; i < shapedNodes.length; i += 1) {
        const node = shapedNodes[i];
        if (
          !this._isPointClear(node.x, node.z, clearanceRadius) ||
          !checkCorridorLineOfSight(prevCheckPt, node, this.maze, clearanceRadius)
        ) {
          shapedChainClear = false;
          break;
        }
        prevCheckPt = node;
      }

      if (!shapedChainClear) {
        const isLowPreset = this._isPerformancePreset();
        const hasPathCells = Array.isArray(pathCells) && pathCells.length > 0;
        const globalSubPathOptions = {
          clearanceRadius,
          physicalRadius: this.config?.radius || 0.64,
          corridorCells: pathCells,
          preferredLaneBias: activeLaneBias,
          preserveOffCenterLane,
          includeEnemyOnly: true,
        };
        if (isLowPreset) {
          globalSubPathOptions.maxExpansionsScoped = 3500;
          globalSubPathOptions.maxExpansionsFull = 7000;
          globalSubPathOptions.allowFullFallback = !hasPathCells;
        }
        const globalSubPath = findCollisionAwarePath(
          this.maze,
          startPos,
          finalTarget,
          globalSubPathOptions
        );
        if (globalSubPath.found && globalSubPath.waypoints.length > 0) {
          this.currentPathWaypoints = globalSubPath.waypoints;
          this.currentPathIndex = 0;
          this.targetGridCell = targetCell;
          return true;
        }
      }

      const denseCandidates = [];
      for (let i = 0; i < shapedNodes.length; i += 1) {
        if (i > 0) {
          const prev = shapedNodes[i - 1];
          const curr = shapedNodes[i];
          const mid = {
            x: (prev.x + curr.x) * 0.5,
            z: (prev.z + curr.z) * 0.5,
            ...(preserveOffCenterLane ? { preserveLane: true } : {}),
          };
          if (this._isPointClear(mid.x, mid.z, clearanceRadius)) {
            denseCandidates.push(mid);
          }
        }
        denseCandidates.push(shapedNodes[i]);
      }

      const smoothed = [];
      let curPos = startPos;
      let candIdx = -1;
      let detourSearchCount = 0;
      const maxDetourSearchesPerRepath = this._isPerformancePreset() ? 2 : Infinity;
      const maxPasses = denseCandidates.length + 2;

      for (let pass = 0; pass < maxPasses && candIdx < denseCandidates.length - 1; pass += 1) {
        let bestNextIdx = candIdx + 1;
        const maxJump = preserveOffCenterLane
          ? Math.min(denseCandidates.length - 1, candIdx + 3)
          : denseCandidates.length - 1;
        for (let j = maxJump; j > candIdx + 1; j -= 1) {
          if (checkCorridorLineOfSight(curPos, denseCandidates[j], this.maze, clearanceRadius)) {
            bestNextIdx = j;
            break;
          }
        }

        const chosen = denseCandidates[bestNextIdx];
        if (!checkCorridorLineOfSight(curPos, chosen, this.maze, clearanceRadius)) {
          const detourSeg =
            detourSearchCount < maxDetourSearchesPerRepath
              ? this._buildPropDetourSegment(
                  curPos,
                  chosen,
                  clearanceRadius,
                  pathCells
                )
              : null;
          if (detourSearchCount < maxDetourSearchesPerRepath) {
            detourSearchCount += 1;
          }
          if (detourSeg && detourSeg.length > 0) {
            for (let d = 0; d < detourSeg.length; d += 1) {
              smoothed.push(detourSeg[d]);
            }
            curPos = detourSeg[detourSeg.length - 1];
            candIdx = bestNextIdx;
            continue;
          }
          if (!this._isPointClear(chosen.x, chosen.z, clearanceRadius)) {
            candIdx = bestNextIdx;
            continue;
          }
        }

        smoothed.push(chosen);
        curPos = chosen;
        candIdx = bestNextIdx;
      }

      this.currentPathWaypoints = smoothed.length > 0 ? smoothed : shapedNodes;
    } else {
      this.currentPathWaypoints = rawWaypoints;
    }

    this.currentPathIndex = 0;
    this.targetGridCell = targetCell;
    return true;
  }

  _getPerceptionLookYaw() {
    if (this.type !== ENEMY_TYPES.PHANTOM) return this.yaw;
    const rawHeadYaw = this.mesh?.userData?.rig?.headPivot?.rotation?.y;
    if (!Number.isFinite(rawHeadYaw)) return this.yaw;
    return this.yaw + Math.max(-1.05, Math.min(1.05, rawHeadYaw));
  }

  _checkPerception(playerContext) {
    if (!playerContext?.playerWorldPos || !this.maze) {
      return {
        canSee: false,
        canHear: false,
        heardCell: null,
        isHidden: false,
        isHidingSpotConcealed: false,
        spotCompromised: false,
        isElevatedAboveEnemy: false,
        verticalDelta: 0,
        dist: Infinity,
      };
    }

    const isPhantomVeil = Boolean(
      playerContext.phantomVeilActive ||
        (playerContext.activeEffects?.phantomVeilRemainingMs || 0) > 0
    );
    const hidingSpot = playerContext.hidingSpot;
    const px = playerContext.playerWorldPos.x;
    const py = Number.isFinite(playerContext.playerWorldPos.y) ? playerContext.playerWorldPos.y : 0;
    const pz = playerContext.playerWorldPos.z;
    const ex = this.worldPos.x;
    const ey = Number.isFinite(this.worldPos.y) ? this.worldPos.y : 0;
    const ez = this.worldPos.z;

    const dx = px - ex;
    const dz = pz - ez;
    const dist = Math.hypot(dx, dz);
    const verticalDelta = py - ey;
    const spotVerticalElevation = Math.max(
      py,
      Boolean(hidingSpot?.active) && Number.isFinite(hidingSpot?.verticalElevation)
        ? hidingSpot.verticalElevation
        : 0
    );
    const effectiveVerticalSeparation = spotVerticalElevation - ey;
    const isElevatedAboveEnemy = Boolean(hidingSpot?.active) && effectiveVerticalSeparation >= 1.15;

    const hasClearVisionLOS = (ignoreHidingSpotId = null) => {
      if (!checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)) {
        return false;
      }
      if (this.maze?.propColliders) {
        return hasUnobstructedPropVisionLineOfSight(
          ex,
          ez,
          px,
          pz,
          this.maze.propColliders,
          ignoreHidingSpotId
            ? { ignoreOwnerId: ignoreHidingSpotId, includeEnemyOnly: true }
            : { includeEnemyOnly: true }
        );
      }
      return true;
    };

    const lookYaw = this._getPerceptionLookYaw();
    const isInVisionConeAndLOS = (ignoreHidingSpotId = null) => {
      if (dist > this.config.visionRange) return false;
      if (dist <= 1e-5) return hasClearVisionLOS(ignoreHidingSpotId);
      const forwardX = -Math.sin(lookYaw);
      const forwardZ = -Math.cos(lookYaw);
      const dot = (forwardX * dx + forwardZ * dz) / dist;
      return dot >= Math.cos(this.config.visionFov / 2) && hasClearVisionLOS(ignoreHidingSpotId);
    };

    const noiseDamping =
      !isPhantomVeil && hidingSpot?.active && Number.isFinite(hidingSpot.noiseDamping)
        ? Math.max(0.1, hidingSpot.noiseDamping)
        : 1.0;

    let canHear = false;
    let heardCell = null;

    if (playerContext.soundEvent?.position) {
      const sPos = playerContext.soundEvent.position;
      const sDist = Math.hypot(sPos.x - ex, sPos.z - ez);
      const baseRange = Number.isFinite(playerContext.soundEvent.range)
        ? playerContext.soundEvent.range
        : this.config.hearingWalkRange;
      if (sDist <= baseRange * noiseDamping) {
        canHear = true;
        heardCell = playerContext.soundEvent.cell || worldToGrid(sPos.x, sPos.z, this.maze);
      }
    }

    const isSprinting = Boolean(playerContext.playerMotion?.isSprinting);
    const isMoving = Boolean(playerContext.playerMotion?.moved);
    if (!canHear) {
      if (isSprinting && dist <= this.config.hearingSprintRange * noiseDamping) {
        canHear = true;
        heardCell = playerContext.playerGridCell || worldToGrid(px, pz, this.maze);
      } else if (isMoving && dist <= this.config.hearingWalkRange * noiseDamping) {
        canHear = true;
        heardCell = playerContext.playerGridCell || worldToGrid(px, pz, this.maze);
      }
    }

    let spotCompromised = false;
    let discoveredCompromisedSpotId = null;
    if (!isPhantomVeil && hidingSpot?.active) {
      const spottedOrTimedOut = Boolean(
        hidingSpot.compromised || hidingSpot.spottedEntering || (hidingSpot.exposure ?? 0) >= 1.0
      );
      const hidingSpotId = hidingSpot.spotId || null;
      const flashlightDetected = Boolean(
        hidingSpot.flashlightExposed &&
          dist <= (hidingSpot.flashlightDetectRange ?? 8.0) &&
          hasClearVisionLOS(hidingSpotId)
      );
      const closeDiscoveryDetected = Boolean(
        !isElevatedAboveEnemy &&
          (hidingSpot.closeDiscoveryRadius || 0) > 0 &&
          dist <= hidingSpot.closeDiscoveryRadius &&
          hasClearVisionLOS(hidingSpotId)
      );
      const elevatedSightlineDetected = Boolean(
        !isElevatedAboveEnemy &&
          (hidingSpot.verticalElevation || 0) >= 1.45 &&
          isInVisionConeAndLOS()
      );
      const enemyDiscoveredSpot =
        flashlightDetected || closeDiscoveryDetected || elevatedSightlineDetected;
      spotCompromised = spottedOrTimedOut || enemyDiscoveredSpot;
      if (enemyDiscoveredSpot && !hidingSpot.compromised && hidingSpotId) {
        discoveredCompromisedSpotId = hidingSpotId;
      }
    }

    const isHidden = Boolean(
      isPhantomVeil ||
        playerContext.playerHidden ||
        playerContext.isHidden ||
        (hidingSpot?.active && !spotCompromised)
    );
    const isHidingSpotConcealed = Boolean(
      !isPhantomVeil && hidingSpot?.active && !spotCompromised && isHidden
    );

    let canSee = false;
    if (!isHidden) {
      const ignoreCompromisedSpotId =
        spotCompromised && hidingSpot?.active && hidingSpot?.spotId ? hidingSpot.spotId : null;
      const withinVerticalEnvelope =
        Math.abs(verticalDelta) < VERTICAL_AWARENESS_THRESHOLD && !isElevatedAboveEnemy;
      const isBlockedByVerticalDeckOrFloor =
        !spotCompromised &&
        (verticalDelta <= -VERTICAL_AWARENESS_THRESHOLD ||
          (verticalDelta >= VERTICAL_AWARENESS_THRESHOLD &&
            (isElevatedAboveEnemy || dist <= 2.4)));
      const canOmniSenseClose =
        (dist <= this.config.closeProximityRange && withinVerticalEnvelope) || spotCompromised;
      if (canOmniSenseClose) {
        canSee = hasClearVisionLOS(ignoreCompromisedSpotId);
      } else if (!isBlockedByVerticalDeckOrFloor && isInVisionConeAndLOS(ignoreCompromisedSpotId)) {
        canSee = true;
      }
    }

    return {
      canSee,
      canHear,
      heardCell,
      isHidden,
      isHidingSpotConcealed,
      spotCompromised,
      discoveredCompromisedSpotId,
      isElevatedAboveEnemy,
      verticalDelta,
      dist,
    };
  }

  _moveAlongPath(speed, delta, options = {}) {
    this.isMovingThisFrame = false;
    this._lastStepMoveDist = 0;
    this._lastStepPlannedDist = 0;
    if (
      !this.maze ||
      this.currentPathWaypoints.length === 0 ||
      this.currentPathIndex >= this.currentPathWaypoints.length
    ) {
      this._needsImmediateRepath = true;
      return { arrived: true, moved: false };
    }

    let targetWp = this.currentPathWaypoints[this.currentPathIndex];
    while (
      this.currentPathIndex < this.currentPathWaypoints.length &&
      (!targetWp || !Number.isFinite(targetWp.x) || !Number.isFinite(targetWp.z))
    ) {
      this.currentPathIndex += 1;
      targetWp = this.currentPathWaypoints[this.currentPathIndex];
    }
    if (this.currentPathIndex >= this.currentPathWaypoints.length || !targetWp) {
      this._needsImmediateRepath = true;
      return { arrived: true, moved: false };
    }

    let dx = targetWp.x - this.worldPos.x;
    let dz = targetWp.z - this.worldPos.z;
    let dist = Math.hypot(dx, dz);
    const arriveDist = this.currentPathIndex === this.currentPathWaypoints.length - 1 ? 0.24 : 0.34;
    if (dist <= arriveDist) {
      this.currentPathIndex += 1;
      const arrivedAll = this.currentPathIndex >= this.currentPathWaypoints.length;
      if (arrivedAll) {
        this.currentPathWaypoints = [];
        return { arrived: true, moved: false };
      }
      targetWp = this.currentPathWaypoints[this.currentPathIndex];
      if (!targetWp || !Number.isFinite(targetWp.x) || !Number.isFinite(targetWp.z)) {
        this.currentPathWaypoints = [];
        this._needsImmediateRepath = true;
        return { arrived: true, moved: false };
      }
      dx = targetWp.x - this.worldPos.x;
      dz = targetWp.z - this.worldPos.z;
      dist = Math.hypot(dx, dz);
      if (dist <= 1e-4) {
        return { arrived: false, moved: false };
      }
    }

    const baseDirX = dx / dist;
    const baseDirZ = dz / dist;
    const stepDist = Math.min(dist, Math.max(0, speed) * Math.max(0, delta));
    let dirX = baseDirX;
    let dirZ = baseDirZ;

    // Predictive peer avoidance + tangent flanking when active enemies share a passage
    const peers = options?.enemyPeers;
    if (Array.isArray(peers) && peers.length > 1 && dist > 0.25 && speed > 0.05) {
      const selfRadius = Number.isFinite(this.config?.radius) ? this.config.radius : 0.55;
      const selfY = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0;
      const goalScale = Math.min(1, Math.max(0.25, (dist - 0.25) / 0.85));
      let repX = 0;
      let repZ = 0;
      for (let i = 0; i < peers.length; i += 1) {
        const peer = peers[i];
        if (!peer || peer === this || peer.isDisposed || !peer.worldPos) continue;
        const peerY = Number.isFinite(peer.worldPos.y) ? peer.worldPos.y : 0;
        if (Math.abs(peerY - selfY) > 1.5) continue;
        const peerRadius = Number.isFinite(peer.config?.radius) ? peer.config.radius : 0.55;
        const desiredBuffer = selfRadius + peerRadius + 0.28;
        const awayX = this.worldPos.x - peer.worldPos.x;
        const awayZ = this.worldPos.z - peer.worldPos.z;
        const pDist = Math.hypot(awayX, awayZ);
        if (pDist >= desiredBuffer) continue;

        const urgency = (desiredBuffer - pDist) / Math.max(0.1, desiredBuffer);
        let nx;
        let nz;
        if (pDist > 1e-4) {
          nx = awayX / pDist;
          nz = awayZ / pDist;
        } else {
          const tieAngle = String(this.id) < String(peer.id) ? 0 : Math.PI;
          nx = Math.cos(tieAngle);
          nz = Math.sin(tieAngle);
        }
        const aheadDot = -(nx * baseDirX + nz * baseDirZ);
        repX += nx * (0.45 + urgency * 0.95) * goalScale;
        repZ += nz * (0.45 + urgency * 0.95) * goalScale;
        if (aheadDot > -0.25) {
          const perpX = -nz;
          const perpZ = nx;
          const flankStrength = (0.35 + urgency * 0.85) * goalScale;
          repX += perpX * flankStrength;
          repZ += perpZ * flankStrength;
        }
      }
      const repMag = Math.hypot(repX, repZ);
      if (repMag > 1e-4) {
        const clampedScale = Math.min(1.15, repMag) / repMag;
        const combX = baseDirX + repX * clampedScale;
        const combZ = baseDirZ + repZ * clampedScale;
        const combMag = Math.hypot(combX, combZ);
        if (combMag > 1e-4) {
          dirX = combX / combMag;
          dirZ = combZ / combMag;
        }
      }
    }

    const collisionOpts = {
      radius: this.config.radius || 0.5,
      propColliders: this.maze.propColliders || null,
      passes: 3,
      includeEnemyOnly: true,
    };
    const nextX = this.worldPos.x + dirX * stepDist;
    const nextZ = this.worldPos.z + dirZ * stepDist;
    let col = resolveGridCollision(nextX, nextZ, this.maze, collisionOpts);
    let actualMoveDist = Math.hypot(col.x - this.worldPos.x, col.z - this.worldPos.z);
    let usedAvoidanceSteer = false;

    const isImpededByObstacle =
      delta > 0 &&
      speed > 0.05 &&
      stepDist > 1e-6 &&
      (col.collided || col.hitProp || actualMoveDist < stepDist * 0.55) &&
      actualMoveDist < stepDist * 0.78;

    if (isImpededByObstacle) {
      const preferSign = this._avoidanceSide !== 0 ? this._avoidanceSide : 1;
      const steerAngles = this._steerAnglesScratch;
      const mag0 = Math.PI / 8;
      steerAngles[0] = mag0 * preferSign;
      steerAngles[1] = -mag0 * preferSign;
      steerAngles[2] = mag0 * 2 * preferSign;
      steerAngles[3] = -mag0 * 2 * preferSign;
      steerAngles[4] = mag0 * 3 * preferSign;
      steerAngles[5] = -mag0 * 3 * preferSign;
      steerAngles[6] = mag0 * 4 * preferSign;
      steerAngles[7] = -mag0 * 4 * preferSign;
      steerAngles[8] = mag0 * 5 * preferSign;
      steerAngles[9] = -mag0 * 5 * preferSign;

      const normActual = actualMoveDist / Math.max(1e-6, stepDist);
      let bestScore = normActual * (col.collided ? 0.45 : 0.85);
      let bestCol = col;
      let bestDist = actualMoveDist;
      let bestAngle = 0;
      const probeLookahead = Math.max(speed * 0.28, 0.55);

      for (let i = 0; i < steerAngles.length; i += 1) {
        const ang = steerAngles[i];
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const sx = dirX * cosA - dirZ * sinA;
        const sz = dirX * sinA + dirZ * cosA;
        const tryDist = stepDist * (Math.abs(ang) >= Math.PI * 0.5 ? 0.86 : 0.96);
        const candCol = resolveGridCollision(
          this.worldPos.x + sx * tryDist,
          this.worldPos.z + sz * tryDist,
          this.maze,
          collisionOpts
        );
        const candDist = Math.hypot(candCol.x - this.worldPos.x, candCol.z - this.worldPos.z);
        if (candDist <= 1e-6) continue;

        const probeCol = resolveGridCollision(
          this.worldPos.x + sx * probeLookahead,
          this.worldPos.z + sz * probeLookahead,
          this.maze,
          collisionOpts
        );
        const probeDist = Math.hypot(probeCol.x - this.worldPos.x, probeCol.z - this.worldPos.z);
        const probeClearRatio = Math.min(1, probeDist / Math.max(1e-4, probeLookahead));

        const normCand = candDist / Math.max(1e-6, stepDist);
        const normProgress =
          ((candCol.x - this.worldPos.x) * dirX + (candCol.z - this.worldPos.z) * dirZ) /
          Math.max(1e-6, stepDist);
        const clearanceBonus = (candCol.collided ? 0 : 0.24) + probeClearRatio * 0.42;
        const sideContinuityBonus =
          this._avoidanceSide !== 0 && Math.sign(ang) === this._avoidanceSide ? 0.55 : 0;
        const score = normCand * 0.52 + normProgress * 0.52 + clearanceBonus + sideContinuityBonus;
        if (score > bestScore && candDist > actualMoveDist * 1.02) {
          bestScore = score;
          bestCol = candCol;
          bestDist = candDist;
          bestAngle = ang;
        }
      }

      if (bestAngle !== 0) {
        usedAvoidanceSteer = true;
        this._avoidanceSide = Math.sign(bestAngle);
        this._avoidanceSideTimer = 0.75;
      }
      col = bestCol;
      actualMoveDist = bestDist;

      if (actualMoveDist < stepDist * 0.32) {
        this._avoidanceBlockedTimer = (this._avoidanceBlockedTimer || 0) + delta;
        if (this._usesCollisionAwareNavigation() && this._avoidanceBlockedTimer >= 0.26) {
          this._needsImmediateRepath = true;
          this._avoidanceBlockedTimer = 0;
        }
      } else {
        this._avoidanceBlockedTimer = Math.max(0, (this._avoidanceBlockedTimer || 0) - delta * 1.5);
      }
    } else if (!col.collided && actualMoveDist >= stepDist * 0.8) {
      this._avoidanceBlockedTimer = 0;
      this._avoidanceSideTimer = Math.max(0, this._avoidanceSideTimer - delta * 2.5);
      if (this._avoidanceSideTimer === 0) {
        this._avoidanceSide = 0;
      }
    }

    const moveDx = col.x - this.worldPos.x;
    const moveDz = col.z - this.worldPos.z;
    this.worldPos.x = col.x;
    this.worldPos.z = col.z;
    const minActiveMove = Math.min(1e-4, stepDist * 0.1);
    const moved = actualMoveDist > minActiveMove && stepDist > 1e-6;
    this.isMovingThisFrame = moved;
    this._lastStepMoveDist = moved ? actualMoveDist : 0;
    this._lastStepPlannedDist = stepDist;

    if (options?.faceTargetPos) {
      this._rotateTowardWorldPos(
        options.faceTargetPos.x,
        options.faceTargetPos.z,
        options.combatTurnRate || this.config.turnSpeed,
        delta
      );
    } else if (usedAvoidanceSteer && actualMoveDist > stepDist * 0.15) {
      this._rotateTowardWorldPos(
        this.worldPos.x + moveDx,
        this.worldPos.z + moveDz,
        this.config.turnSpeed,
        delta
      );
    } else if (dist > 0.05) {
      this._rotateTowardWorldPos(targetWp.x, targetWp.z, this.config.turnSpeed, delta);
    }

    if (this.mesh) {
      this.mesh.position.set(this.worldPos.x, this.worldPos.y, this.worldPos.z);
      this.mesh.rotation.y = this.yaw;
    }

    return { arrived: false, moved };
  }

  _pickPatrolDestination() {
    if (!Array.isArray(this.patrolRoute) || this.patrolRoute.length === 0) {
      return this.getGridCell();
    }
    const curCell = this.getGridCell();
    let wp = this.patrolRoute[this.currentPatrolIndex % this.patrolRoute.length];
    if (
      curCell &&
      wp &&
      curCell.row === wp.row &&
      curCell.col === wp.col &&
      this.patrolRoute.length > 1
    ) {
      this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
      wp = this.patrolRoute[this.currentPatrolIndex];
    }
    return wp;
  }

  _updateRevenantSpectralEffects(
    isChase = false,
    isAlert = false,
    delta = 0,
    attackTimeScale = 1.0,
    isStunned = false
  ) {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;

    const motionScale = this._reducedMotion ? 0.3 : 1.0;
    const timeScale = Number.isFinite(attackTimeScale) ? Math.max(0, attackTimeScale) : 1.0;
    if (delta > 0) {
      this._spectralTime = (this._spectralTime + delta * timeScale * motionScale) % 1000;
    }

    const targetAlertBoost = isStunned
      ? isChase
        ? 0.35
        : isAlert
          ? 0.2
          : 0.0
      : isChase
        ? 1.0
        : isAlert
          ? 0.45
          : 0.0;
    if (delta > 0) {
      const rate = targetAlertBoost > this._alertBoost ? 8.5 : 3.2;
      const alpha = 1 - Math.exp(-rate * delta);
      this._alertBoost += (targetAlertBoost - this._alertBoost) * alpha;
    } else if (this._alertBoost === 0 && targetAlertBoost > 0 && !this._hasLiveUpdate) {
      this._alertBoost = targetAlertBoost;
    }
    const boost = Math.max(0, Math.min(1, this._alertBoost));

    const amp = (0.042 + boost * 0.033) * motionScale;
    const shroudSwingAmp = (0.045 + boost * 0.025) * motionScale;
    const innerRotSpeed = 1.35 + boost * 0.7;
    const innerBobAmp = (0.045 + boost * 0.025) * motionScale;
    const outerRotSpeed = 0.72 + boost * 0.43;
    const outerBobAmp = (0.05 + boost * 0.02) * motionScale;
    const wavePhase = this._spectralTime * 2.1;

    if (rig.shroudPivot) {
      const sx = 1 + Math.sin(wavePhase * 2.15) * amp;
      const sy = 1 + Math.cos(wavePhase * 1.55) * (amp * 0.6);
      const sz = 1 - Math.sin(wavePhase * 2.15) * amp;
      rig.shroudPivot.scale.set(sx, sy, sz);
      rig.shroudPivot.rotation.z = Math.sin(wavePhase * 1.35) * shroudSwingAmp;
    }

    if (rig.particleUniforms) {
      rig.particleUniforms.uTime.value = this._spectralTime;
      rig.particleUniforms.uMotionScale.value = motionScale;
      rig.particleUniforms.uAlertBoost.value = boost;
    }

    const showParticles = Boolean(
      this._particlesEnabled && !this.isIncapacitated()
    );
    const shouldUpdateVortex =
      showParticles &&
      this.mesh?.visible !== false &&
      !this._skipFarVisualArticulation &&
      !this._reducedMotion;

    if (rig.particleInner) {
      rig.particleInner.visible = showParticles;
      if (showParticles) {
        if (delta > 0) {
          rig.particleInner.rotation.y =
            (rig.particleInner.rotation.y +
              delta * timeScale * 2.1 * innerRotSpeed * motionScale) %
            (Math.PI * 2);
        }
        rig.particleInner.position.y = Math.sin(wavePhase * 1.75) * innerBobAmp;
        if (
          shouldUpdateVortex &&
          (delta > 0 || rig.particleInner.geometry?.userData?.vortexDirty)
        ) {
          updateRevenantVortexGeometry(
            rig.particleInner.geometry,
            this._spectralTime,
            boost,
            motionScale
          );
        }
      }
    }

    if (rig.particleOuter) {
      rig.particleOuter.visible = showParticles;
      if (showParticles) {
        if (delta > 0) {
          rig.particleOuter.rotation.y =
            (rig.particleOuter.rotation.y -
              delta * timeScale * 2.1 * outerRotSpeed * motionScale) %
            (Math.PI * 2);
        }
        rig.particleOuter.rotation.x = Math.sin(wavePhase * 0.8) * 0.05 * motionScale;
        rig.particleOuter.position.y = Math.cos(wavePhase * 1.2) * outerBobAmp;
        if (
          shouldUpdateVortex &&
          (delta > 0 || rig.particleOuter.geometry?.userData?.vortexDirty)
        ) {
          updateRevenantVortexGeometry(
            rig.particleOuter.geometry,
            this._spectralTime,
            boost,
            motionScale
          );
        }
      }
    }
  }

  _animateLimbs(phase, amplitude, delta = null) {
    if (this._skipFarVisualArticulation) return;
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const motionScale = this._reducedMotion ? 0.35 : 1.0;
    const hasDelta = Number.isFinite(delta) && delta > 0;
    const blend = hasDelta ? 1 - Math.exp(-12 * delta) : 1;
    const step = (current, target) => (hasDelta ? current + (target - current) * blend : target);

    if (this.type === ENEMY_TYPES.WRAITH) {
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);
      const isChase = this.state === ENEMY_STATES.CHASE;
      const isAlert =
        this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH;
      const hipY = rig.restPose?.hipHeight ?? 1.08;

      if (rig.upperBodyPivot) {
        const targetY =
          hipY +
          Math.sin(this.hoverPhase * (isChase ? 2.4 : 1.25)) *
            (isChase ? 0.042 : 0.028) *
            motionScale;
        rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, targetY);
        rig.upperBodyPivot.rotation.x = step(
          rig.upperBodyPivot.rotation.x,
          isChase ? -0.3 : isAlert ? -0.22 : -0.14
        );
        rig.upperBodyPivot.rotation.y = step(rig.upperBodyPivot.rotation.y, 0);
        rig.upperBodyPivot.rotation.z = step(
          rig.upperBodyPivot.rotation.z,
          Math.sin(phase * 0.5) * (isChase ? 0.055 : 0.032) * motionScale
        );
      }

      if (rig.neckPivot) {
        rig.neckPivot.rotation.x = step(
          rig.neckPivot.rotation.x,
          isChase ? -0.16 : isAlert ? -0.2 : -0.12
        );
        rig.neckPivot.rotation.y = step(rig.neckPivot.rotation.y, 0);
        rig.neckPivot.rotation.z = step(
          rig.neckPivot.rotation.z,
          Math.sin(this.hoverPhase * 0.7) * 0.07 * motionScale
        );
      }
      if (rig.headPivot) {
        rig.headPivot.rotation.x = step(
          rig.headPivot.rotation.x,
          isChase ? 0.18 : isAlert ? 0.12 : 0.08
        );
        if (this.state !== ENEMY_STATES.SEARCH) {
          rig.headPivot.rotation.y = step(rig.headPivot.rotation.y, 0);
        }
        rig.headPivot.rotation.z = step(
          rig.headPivot.rotation.z,
          Math.sin(this.hoverPhase * (isChase ? 2.6 : 0.95) + 0.7) *
            (isChase ? 0.08 : 0.12) *
            motionScale
        );
      }

      const trailX = isChase ? -0.32 : isAlert ? -0.24 : -0.2;
      if (rig.leftLegPivot) {
        rig.leftLegPivot.rotation.x = step(
          rig.leftLegPivot.rotation.x,
          trailX + sinP * (amplitude * 0.26)
        );
        rig.leftLegPivot.rotation.z = step(
          rig.leftLegPivot.rotation.z,
          Math.cos(this.hoverPhase * 1.1) * 0.06 * motionScale
        );
      }
      if (rig.rightLegPivot) {
        rig.rightLegPivot.rotation.x = step(
          rig.rightLegPivot.rotation.x,
          trailX - sinP * (amplitude * 0.3)
        );
        rig.rightLegPivot.rotation.z = step(
          rig.rightLegPivot.rotation.z,
          -Math.cos(this.hoverPhase * 1.1) * 0.06 * motionScale
        );
      }
      if (rig.lowerRobePivot) {
        rig.lowerRobePivot.rotation.x = step(
          rig.lowerRobePivot.rotation.x,
          isChase ? -0.2 : isAlert ? -0.14 : -0.1
        );
        rig.lowerRobePivot.rotation.z = step(rig.lowerRobePivot.rotation.z, -sinP * 0.06);
      }

      if (isChase) {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.76 + sinP * 0.22);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.84 - sinP * 0.24);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.08);
        }
        if (rig.leftElbowPivot) {
          rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.42 + cosP * 0.12);
        }
        if (rig.rightElbowPivot) {
          rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.46 - cosP * 0.1);
        }
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(
            rig.leftWristPivot.rotation.x,
            0.24 + Math.sin(phase * 1.15 + 0.35) * 0.09 * motionScale
          );
          rig.leftWristPivot.rotation.z = step(
            rig.leftWristPivot.rotation.z,
            Math.cos(this.hoverPhase * 1.45) * 0.065 * motionScale
          );
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(
            rig.rightWristPivot.rotation.x,
            0.28 - Math.cos(phase * 1.25 + 0.8) * 0.1 * motionScale
          );
          rig.rightWristPivot.rotation.z = step(
            rig.rightWristPivot.rotation.z,
            -Math.sin(this.hoverPhase * 1.6 + 0.5) * 0.07 * motionScale
          );
        }
      } else if (isAlert) {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.34 - sinP * 0.15);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.06);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.38 + sinP * 0.17);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06);
        }
        if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.56);
        if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.62);
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(
            rig.leftWristPivot.rotation.x,
            0.18 + Math.sin(phase + 0.4) * 0.065 * motionScale
          );
          rig.leftWristPivot.rotation.z = step(
            rig.leftWristPivot.rotation.z,
            Math.cos(this.hoverPhase * 1.2) * 0.055 * motionScale
          );
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(
            rig.rightWristPivot.rotation.x,
            0.22 - Math.cos(phase + 0.9) * 0.07 * motionScale
          );
          rig.rightWristPivot.rotation.z = step(
            rig.rightWristPivot.rotation.z,
            -Math.sin(this.hoverPhase * 1.35 + 0.4) * 0.055 * motionScale
          );
        }
      } else {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, -0.06 + sinP * 0.16);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.06);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, -0.03 - sinP * 0.18);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06);
        }
        if (rig.leftElbowPivot) {
          rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.34 + cosP * 0.08);
        }
        if (rig.rightElbowPivot) {
          rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.38 - cosP * 0.09);
        }
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(
            rig.leftWristPivot.rotation.x,
            -0.14 + Math.sin(phase + 0.25) * 0.06 * motionScale
          );
          rig.leftWristPivot.rotation.z = step(
            rig.leftWristPivot.rotation.z,
            Math.cos(this.hoverPhase * 1.05) * 0.048 * motionScale
          );
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(
            rig.rightWristPivot.rotation.x,
            -0.18 - Math.cos(phase + 0.75) * 0.07 * motionScale
          );
          rig.rightWristPivot.rotation.z = step(
            rig.rightWristPivot.rotation.z,
            -Math.sin(this.hoverPhase * 1.2 + 0.5) * 0.052 * motionScale
          );
        }
      }
      if (rig.leftArmPivot) rig.leftArmPivot.rotation.y = step(rig.leftArmPivot.rotation.y, 0);
      if (rig.rightArmPivot) rig.rightArmPivot.rotation.y = step(rig.rightArmPivot.rotation.y, 0);
      if (rig.leftElbowPivot) {
        rig.leftElbowPivot.rotation.y = step(rig.leftElbowPivot.rotation.y, 0);
        rig.leftElbowPivot.rotation.z = step(rig.leftElbowPivot.rotation.z, 0);
      }
      if (rig.rightElbowPivot) {
        rig.rightElbowPivot.rotation.y = step(rig.rightElbowPivot.rotation.y, 0);
        rig.rightElbowPivot.rotation.z = step(rig.rightElbowPivot.rotation.z, 0);
      }
      if (rig.leftWristPivot) rig.leftWristPivot.rotation.y = step(rig.leftWristPivot.rotation.y, 0);
      if (rig.rightWristPivot) rig.rightWristPivot.rotation.y = step(rig.rightWristPivot.rotation.y, 0);
      return;
    }

    if (this.type === ENEMY_TYPES.PHANTOM) {
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);
      const isChase = this.state === ENEMY_STATES.CHASE;
      const isAlert =
        this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH;
      const hipY = rig.restPose?.hipHeight ?? 0.948;

      if (rig.leftLegPivot) {
        rig.leftLegPivot.rotation.x = step(
          rig.leftLegPivot.rotation.x,
          sinP * (amplitude * 0.66) - 0.06
        );
        rig.leftLegPivot.rotation.z = step(rig.leftLegPivot.rotation.z, -0.045);
      }
      if (rig.rightLegPivot) {
        rig.rightLegPivot.rotation.x = step(
          rig.rightLegPivot.rotation.x,
          -sinP * (amplitude * 1.06) + 0.04
        );
        rig.rightLegPivot.rotation.z = step(rig.rightLegPivot.rotation.z, 0.03);
      }
      if (rig.leftKneePivot) {
        rig.leftKneePivot.rotation.x = step(
          rig.leftKneePivot.rotation.x,
          -Math.max(0.08, cosP * 0.22 + 0.22)
        );
      }
      if (rig.rightKneePivot) {
        rig.rightKneePivot.rotation.x = step(
          rig.rightKneePivot.rotation.x,
          -Math.max(0.06, -cosP * (isChase ? 0.56 : 0.44) + 0.16)
        );
      }

      if (rig.upperBodyPivot) {
        const targetY =
          hipY - Math.max(0, Math.sin(phase + 0.6)) * (isChase ? 0.028 : 0.018);
        rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, targetY);
        rig.upperBodyPivot.rotation.x = step(
          rig.upperBodyPivot.rotation.x,
          isChase ? -0.34 : isAlert ? -0.24 : -0.15
        );
        rig.upperBodyPivot.rotation.y = step(
          rig.upperBodyPivot.rotation.y,
          0.05 + cosP * (isChase ? 0.09 : 0.06)
        );
        rig.upperBodyPivot.rotation.z = step(
          rig.upperBodyPivot.rotation.z,
          -0.06 + sinP * (isChase ? 0.06 : 0.045)
        );
      }

      if (rig.neckPivot) {
        rig.neckPivot.rotation.x = step(
          rig.neckPivot.rotation.x,
          isChase ? -0.14 : isAlert ? -0.18 : -0.12
        );
        rig.neckPivot.rotation.y = step(rig.neckPivot.rotation.y, -0.03);
        rig.neckPivot.rotation.z = step(
          rig.neckPivot.rotation.z,
          0.085 + Math.sin(this.hoverPhase * 0.85) * 0.04 * motionScale
        );
      }
      if (rig.headPivot) {
        rig.headPivot.rotation.x = step(
          rig.headPivot.rotation.x,
          isChase ? 0.22 : isAlert ? 0.15 : 0.1
        );
        rig.headPivot.rotation.z = step(
          rig.headPivot.rotation.z,
          -0.11 + Math.sin(this.hoverPhase * 1.15) * 0.065 * motionScale
        );
      }

      if (isChase) {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.74 + sinP * 0.26);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.06);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.88 - sinP * 0.28);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.08);
        }
        if (rig.leftElbowPivot) {
          rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.52 + cosP * 0.14);
        }
        if (rig.rightElbowPivot) {
          rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.38 - cosP * 0.14);
        }
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.26);
          rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0);
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.22);
          rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0);
        }
      } else if (isAlert) {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.24 + sinP * 0.18);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.07);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.44 - sinP * 0.18);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06);
        }
        if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.48);
        if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.72);
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.14);
          rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0);
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.22);
          rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0);
        }
      } else {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(
            rig.leftArmPivot.rotation.x,
            -0.04 + sinP * (amplitude * 0.52)
          );
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.07);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(
            rig.rightArmPivot.rotation.x,
            0.14 - sinP * (amplitude * 0.72)
          );
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06);
        }
        if (rig.leftElbowPivot) {
          rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.26 + cosP * 0.1);
        }
        if (rig.rightElbowPivot) {
          rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.62 - cosP * 0.12);
        }
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, -0.14);
          rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0);
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.16);
          rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0);
        }
      }
      if (rig.leftArmPivot) rig.leftArmPivot.rotation.y = step(rig.leftArmPivot.rotation.y, 0);
      if (rig.rightArmPivot) rig.rightArmPivot.rotation.y = step(rig.rightArmPivot.rotation.y, 0);
      if (rig.leftElbowPivot) {
        rig.leftElbowPivot.rotation.y = step(rig.leftElbowPivot.rotation.y, 0);
        rig.leftElbowPivot.rotation.z = step(rig.leftElbowPivot.rotation.z, 0);
      }
      if (rig.rightElbowPivot) {
        rig.rightElbowPivot.rotation.y = step(rig.rightElbowPivot.rotation.y, 0);
        rig.rightElbowPivot.rotation.z = step(rig.rightElbowPivot.rotation.z, 0);
      }
      if (rig.leftWristPivot) rig.leftWristPivot.rotation.y = step(rig.leftWristPivot.rotation.y, 0);
      if (rig.rightWristPivot) rig.rightWristPivot.rotation.y = step(rig.rightWristPivot.rotation.y, 0);
      return;
    }

    if (this.type === ENEMY_TYPES.REVENANT) {
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);
      const isChase = this.state === ENEMY_STATES.CHASE;
      const isAlert =
        this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH;
      const hipY = rig.restPose?.hipHeight ?? 1.05;

      if (rig.upperBodyPivot) {
        const targetY =
          hipY +
          Math.sin(this.hoverPhase * (isChase ? 2.2 : 1.35)) *
            (isChase ? 0.048 : 0.032) *
            motionScale;
        rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, targetY);
        rig.upperBodyPivot.rotation.x = step(
          rig.upperBodyPivot.rotation.x,
          isChase ? -0.26 : isAlert ? -0.19 : -0.11
        );
        rig.upperBodyPivot.rotation.y = step(
          rig.upperBodyPivot.rotation.y,
          cosP * (isChase ? 0.075 : 0.045)
        );
        rig.upperBodyPivot.rotation.z = step(
          rig.upperBodyPivot.rotation.z,
          0.035 + sinP * (isChase ? 0.055 : 0.035) * motionScale
        );
      }

      if (rig.neckPivot) {
        rig.neckPivot.rotation.x = step(
          rig.neckPivot.rotation.x,
          isChase ? -0.22 : isAlert ? -0.2 : -0.16
        );
        rig.neckPivot.rotation.y = step(rig.neckPivot.rotation.y, 0);
        rig.neckPivot.rotation.z = step(
          rig.neckPivot.rotation.z,
          -0.095 + Math.sin(this.hoverPhase * 0.9) * 0.04 * motionScale
        );
      }
      if (rig.headPivot) {
        rig.headPivot.rotation.x = step(
          rig.headPivot.rotation.x,
          isChase ? 0.2 : isAlert ? 0.14 : 0.1
        );
        if (this.state !== ENEMY_STATES.SEARCH) {
          rig.headPivot.rotation.y = step(rig.headPivot.rotation.y, 0);
        }
        rig.headPivot.rotation.z = step(
          rig.headPivot.rotation.z,
          0.135 + Math.sin(this.hoverPhase * 1.3 + 0.4) * 0.08 * motionScale
        );
      }

      const legTrail = isChase ? -0.34 : isAlert ? -0.26 : -0.22;
      if (rig.leftLegPivot) {
        rig.leftLegPivot.rotation.x = step(
          rig.leftLegPivot.rotation.x,
          legTrail + sinP * (amplitude * 0.32)
        );
        rig.leftLegPivot.rotation.z = step(rig.leftLegPivot.rotation.z, -0.04 + cosP * 0.035);
      }
      if (rig.rightLegPivot) {
        rig.rightLegPivot.rotation.x = step(
          rig.rightLegPivot.rotation.x,
          legTrail - sinP * (amplitude * 0.38)
        );
        rig.rightLegPivot.rotation.z = step(rig.rightLegPivot.rotation.z, 0.035 - cosP * 0.035);
      }

      if (isChase) {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.74 + sinP * 0.22);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.1);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.78 - sinP * 0.2);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.1);
        }
        if (rig.leftElbowPivot) {
          rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.38 + cosP * 0.1);
        }
        if (rig.rightElbowPivot) {
          rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.42 - cosP * 0.1);
        }
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.22);
          rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0);
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.26);
          rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0);
        }
      } else if (isAlert) {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.34 - sinP * 0.15);
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.38 + sinP * 0.16);
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.09);
        }
        if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.48);
        if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.52);
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.14);
          rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0);
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.18);
          rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0);
        }
      } else {
        if (rig.leftArmPivot) {
          rig.leftArmPivot.rotation.x = step(
            rig.leftArmPivot.rotation.x,
            -0.05 + sinP * (amplitude * 0.4)
          );
          rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08);
        }
        if (rig.rightArmPivot) {
          rig.rightArmPivot.rotation.x = step(
            rig.rightArmPivot.rotation.x,
            -0.03 - sinP * (amplitude * 0.44)
          );
          rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.09);
        }
        if (rig.leftElbowPivot) {
          rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.32 + cosP * 0.08);
        }
        if (rig.rightElbowPivot) {
          rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.36 - cosP * 0.08);
        }
        if (rig.leftWristPivot) {
          rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, -0.14);
          rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0);
        }
        if (rig.rightWristPivot) {
          rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, -0.16);
          rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0);
        }
      }
      if (rig.leftArmPivot) rig.leftArmPivot.rotation.y = step(rig.leftArmPivot.rotation.y, 0);
      if (rig.rightArmPivot) rig.rightArmPivot.rotation.y = step(rig.rightArmPivot.rotation.y, 0);
      if (rig.leftElbowPivot) {
        rig.leftElbowPivot.rotation.y = step(rig.leftElbowPivot.rotation.y, 0);
        rig.leftElbowPivot.rotation.z = step(rig.leftElbowPivot.rotation.z, 0);
      }
      if (rig.rightElbowPivot) {
        rig.rightElbowPivot.rotation.y = step(rig.rightElbowPivot.rotation.y, 0);
        rig.rightElbowPivot.rotation.z = step(rig.rightElbowPivot.rotation.z, 0);
      }
      if (rig.leftWristPivot) rig.leftWristPivot.rotation.y = step(rig.leftWristPivot.rotation.y, 0);
      if (rig.rightWristPivot) rig.rightWristPivot.rotation.y = step(rig.rightWristPivot.rotation.y, 0);
      return;
    }

    const sinP = Math.sin(phase);
    if (rig.leftLegPivot) rig.leftLegPivot.rotation.x = step(rig.leftLegPivot.rotation.x, sinP * amplitude);
    if (rig.rightLegPivot) rig.rightLegPivot.rotation.x = step(rig.rightLegPivot.rotation.x, -sinP * amplitude);
    if (rig.leftArmPivot) {
      rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, -sinP * (amplitude * 0.8) + 0.15);
    }
    if (rig.rightArmPivot) {
      rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, sinP * (amplitude * 0.8) + 0.15);
    }
  }

  _dampLimbs(delta) {
    if (this._skipFarVisualArticulation) return;
    if (!Number.isFinite(delta) || delta <= 0) return;
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const decay = Math.exp(-12 * delta);
    const blend = 1 - Math.exp(-8 * delta);
    const motionScale = this._reducedMotion ? 0.35 : 1.0;

    if (this.type === ENEMY_TYPES.WRAITH) {
      const hipY = rig.restPose?.hipHeight ?? 1.08;
      const idleWave = Math.sin(this.hoverPhase * 1.1);

      if (rig.upperBodyPivot) {
        const targetY = hipY + idleWave * 0.028 * motionScale;
        rig.upperBodyPivot.position.y += (targetY - rig.upperBodyPivot.position.y) * blend;
        rig.upperBodyPivot.rotation.x += (-0.08 - rig.upperBodyPivot.rotation.x) * blend;
        rig.upperBodyPivot.rotation.y += (0 - rig.upperBodyPivot.rotation.y) * blend;
        rig.upperBodyPivot.rotation.z +=
          (Math.sin(this.hoverPhase * 0.5) * 0.025 * motionScale - rig.upperBodyPivot.rotation.z) *
          blend;
      }
      if (rig.lowerRobePivot) {
        rig.lowerRobePivot.rotation.x += (-0.06 - rig.lowerRobePivot.rotation.x) * blend;
        rig.lowerRobePivot.rotation.z *= decay;
      }
      if (rig.neckPivot) {
        rig.neckPivot.rotation.x += (-0.1 - rig.neckPivot.rotation.x) * blend;
        rig.neckPivot.rotation.y *= decay;
        rig.neckPivot.rotation.z +=
          (Math.sin(this.hoverPhase * 0.6) * 0.08 * motionScale - rig.neckPivot.rotation.z) * blend;
      }
      if (rig.headPivot) {
        rig.headPivot.rotation.x +=
          (0.06 + Math.sin(this.hoverPhase * 0.8) * 0.03 * motionScale - rig.headPivot.rotation.x) *
          blend;
        rig.headPivot.rotation.z +=
          (Math.sin(this.hoverPhase * 1.05 + 0.6) * 0.11 * motionScale - rig.headPivot.rotation.z) *
          blend;
        if (this.state === ENEMY_STATES.IDLE) {
          rig.headPivot.rotation.y +=
            (Math.sin(this.hoverPhase * 0.45) * 0.14 * motionScale - rig.headPivot.rotation.y) *
            blend;
        } else if (this.state !== ENEMY_STATES.SEARCH) {
          rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * blend;
        }
      }
      if (rig.leftLegPivot) {
        rig.leftLegPivot.rotation.x +=
          (-0.04 + idleWave * 0.05 * motionScale - rig.leftLegPivot.rotation.x) * blend;
        rig.leftLegPivot.rotation.z *= decay;
      }
      if (rig.rightLegPivot) {
        rig.rightLegPivot.rotation.x +=
          (-0.04 - idleWave * 0.05 * motionScale - rig.rightLegPivot.rotation.x) * blend;
        rig.rightLegPivot.rotation.z *= decay;
      }
      const targetArmX = 0.08 + Math.sin(this.hoverPhase * 0.8) * 0.04 * motionScale;
      if (rig.leftArmPivot) {
        rig.leftArmPivot.rotation.x += (targetArmX - rig.leftArmPivot.rotation.x) * blend;
        rig.leftArmPivot.rotation.y *= decay;
        rig.leftArmPivot.rotation.z += (-0.06 - rig.leftArmPivot.rotation.z) * blend;
      }
      if (rig.rightArmPivot) {
        rig.rightArmPivot.rotation.x += (targetArmX - rig.rightArmPivot.rotation.x) * blend;
        rig.rightArmPivot.rotation.y *= decay;
        rig.rightArmPivot.rotation.z += (0.06 - rig.rightArmPivot.rotation.z) * blend;
      }
      if (rig.leftElbowPivot) {
        rig.leftElbowPivot.rotation.x += (0.36 - rig.leftElbowPivot.rotation.x) * blend;
        rig.leftElbowPivot.rotation.y *= decay;
        rig.leftElbowPivot.rotation.z *= decay;
      }
      if (rig.rightElbowPivot) {
        rig.rightElbowPivot.rotation.x += (0.38 - rig.rightElbowPivot.rotation.x) * blend;
        rig.rightElbowPivot.rotation.y *= decay;
        rig.rightElbowPivot.rotation.z *= decay;
      }
      if (rig.leftWristPivot) {
        const lWrTargetX = -0.16 + Math.sin(this.hoverPhase * 1.3 + 0.4) * 0.055 * motionScale;
        const lWrTargetZ = Math.cos(this.hoverPhase * 0.95) * 0.048 * motionScale;
        rig.leftWristPivot.rotation.x += (lWrTargetX - rig.leftWristPivot.rotation.x) * blend;
        rig.leftWristPivot.rotation.y *= decay;
        rig.leftWristPivot.rotation.z += (lWrTargetZ - rig.leftWristPivot.rotation.z) * blend;
      }
      if (rig.rightWristPivot) {
        const rWrTargetX = -0.2 + Math.cos(this.hoverPhase * 1.55 + 1.1) * 0.065 * motionScale;
        const rWrTargetZ = -Math.sin(this.hoverPhase * 1.15 + 0.6) * 0.055 * motionScale;
        rig.rightWristPivot.rotation.x += (rWrTargetX - rig.rightWristPivot.rotation.x) * blend;
        rig.rightWristPivot.rotation.y *= decay;
        rig.rightWristPivot.rotation.z += (rWrTargetZ - rig.rightWristPivot.rotation.z) * blend;
      }
      return;
    }

    if (this.type === ENEMY_TYPES.PHANTOM) {
      const hipY = rig.restPose?.hipHeight ?? 0.948;
      const twitch = Math.sin(this.hoverPhase * 1.15) * motionScale;

      if (rig.upperBodyPivot) {
        const targetY = hipY + Math.sin(this.hoverPhase * 0.7) * 0.008 * motionScale;
        rig.upperBodyPivot.position.y += (targetY - rig.upperBodyPivot.position.y) * blend;
        rig.upperBodyPivot.rotation.x += (-0.14 - rig.upperBodyPivot.rotation.x) * blend;
        rig.upperBodyPivot.rotation.y += (0.05 - rig.upperBodyPivot.rotation.y) * blend;
        rig.upperBodyPivot.rotation.z +=
          (-0.055 + Math.sin(this.hoverPhase * 0.65) * 0.015 * motionScale - rig.upperBodyPivot.rotation.z) *
          blend;
      }
      if (rig.neckPivot) {
        rig.neckPivot.rotation.x += (-0.12 - rig.neckPivot.rotation.x) * blend;
        rig.neckPivot.rotation.y += (-0.03 - rig.neckPivot.rotation.y) * blend;
        rig.neckPivot.rotation.z += (0.085 - rig.neckPivot.rotation.z) * blend;
      }
      if (rig.headPivot) {
        rig.headPivot.rotation.x += (0.1 + twitch * 0.03 - rig.headPivot.rotation.x) * blend;
        rig.headPivot.rotation.z +=
          (-0.11 + Math.sin(this.hoverPhase * 0.75 + 0.5) * 0.05 * motionScale - rig.headPivot.rotation.z) *
          blend;
        if (this.state === ENEMY_STATES.IDLE) {
          rig.headPivot.rotation.y +=
            (Math.sin(this.hoverPhase * 0.52) * 0.18 * motionScale - rig.headPivot.rotation.y) *
            blend;
        } else if (this.state !== ENEMY_STATES.SEARCH) {
          rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * blend;
        }
      }
      if (rig.leftLegPivot) {
        rig.leftLegPivot.rotation.x += (-0.06 - rig.leftLegPivot.rotation.x) * blend;
        rig.leftLegPivot.rotation.z += (-0.04 - rig.leftLegPivot.rotation.z) * blend;
      }
      if (rig.rightLegPivot) {
        rig.rightLegPivot.rotation.x += (0.04 - rig.rightLegPivot.rotation.x) * blend;
        rig.rightLegPivot.rotation.z += (0.025 - rig.rightLegPivot.rotation.z) * blend;
      }
      if (rig.leftKneePivot) {
        rig.leftKneePivot.rotation.x += (-0.14 - rig.leftKneePivot.rotation.x) * blend;
      }
      if (rig.rightKneePivot) {
        rig.rightKneePivot.rotation.x += (-0.08 - rig.rightKneePivot.rotation.x) * blend;
      }
      if (rig.leftArmPivot) {
        rig.leftArmPivot.rotation.x += (-0.06 + twitch * 0.03 - rig.leftArmPivot.rotation.x) * blend;
        rig.leftArmPivot.rotation.y *= decay;
        rig.leftArmPivot.rotation.z += (-0.06 - rig.leftArmPivot.rotation.z) * blend;
      }
      if (rig.rightArmPivot) {
        rig.rightArmPivot.rotation.x += (0.14 - twitch * 0.03 - rig.rightArmPivot.rotation.x) * blend;
        rig.rightArmPivot.rotation.y *= decay;
        rig.rightArmPivot.rotation.z += (0.06 - rig.rightArmPivot.rotation.z) * blend;
      }
      if (rig.leftElbowPivot) {
        rig.leftElbowPivot.rotation.x += (0.24 - rig.leftElbowPivot.rotation.x) * blend;
        rig.leftElbowPivot.rotation.y *= decay;
        rig.leftElbowPivot.rotation.z *= decay;
      }
      if (rig.rightElbowPivot) {
        rig.rightElbowPivot.rotation.x += (0.58 - rig.rightElbowPivot.rotation.x) * blend;
        rig.rightElbowPivot.rotation.y *= decay;
        rig.rightElbowPivot.rotation.z *= decay;
      }
      if (rig.leftWristPivot) {
        rig.leftWristPivot.rotation.x += (-0.14 - rig.leftWristPivot.rotation.x) * blend;
        rig.leftWristPivot.rotation.y *= decay;
        rig.leftWristPivot.rotation.z *= decay;
      }
      if (rig.rightWristPivot) {
        rig.rightWristPivot.rotation.x += (0.12 - rig.rightWristPivot.rotation.x) * blend;
        rig.rightWristPivot.rotation.y *= decay;
        rig.rightWristPivot.rotation.z *= decay;
      }
      return;
    }

    if (this.type === ENEMY_TYPES.REVENANT) {
      const hipY = rig.restPose?.hipHeight ?? 1.05;
      const hoverWave = Math.sin(this.hoverPhase * 1.15) * motionScale;

      if (rig.upperBodyPivot) {
        const targetY = hipY + hoverWave * 0.032;
        rig.upperBodyPivot.position.y += (targetY - rig.upperBodyPivot.position.y) * blend;
        rig.upperBodyPivot.rotation.x += (-0.11 - rig.upperBodyPivot.rotation.x) * blend;
        rig.upperBodyPivot.rotation.y += (0 - rig.upperBodyPivot.rotation.y) * blend;
        rig.upperBodyPivot.rotation.z +=
          (0.035 + Math.sin(this.hoverPhase * 0.65) * 0.025 * motionScale - rig.upperBodyPivot.rotation.z) *
          blend;
      }
      if (rig.neckPivot) {
        rig.neckPivot.rotation.x += (-0.16 - rig.neckPivot.rotation.x) * blend;
        rig.neckPivot.rotation.y *= decay;
        rig.neckPivot.rotation.z +=
          (-0.095 + Math.sin(this.hoverPhase * 0.75) * 0.035 * motionScale - rig.neckPivot.rotation.z) *
          blend;
      }
      if (rig.headPivot) {
        rig.headPivot.rotation.x +=
          (0.1 + Math.sin(this.hoverPhase * 0.85) * 0.035 * motionScale - rig.headPivot.rotation.x) *
          blend;
        rig.headPivot.rotation.z +=
          (0.135 + Math.sin(this.hoverPhase * 1.1 + 0.5) * 0.07 * motionScale - rig.headPivot.rotation.z) *
          blend;
        if (this.state === ENEMY_STATES.IDLE) {
          rig.headPivot.rotation.y +=
            (Math.sin(this.hoverPhase * 0.42) * 0.15 * motionScale - rig.headPivot.rotation.y) *
            blend;
        } else if (this.state !== ENEMY_STATES.SEARCH) {
          rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * blend;
        }
      }
      if (rig.leftLegPivot) {
        rig.leftLegPivot.rotation.x += (-0.04 + hoverWave * 0.05 - rig.leftLegPivot.rotation.x) * blend;
        rig.leftLegPivot.rotation.z += (-0.04 - rig.leftLegPivot.rotation.z) * blend;
      }
      if (rig.rightLegPivot) {
        rig.rightLegPivot.rotation.x += (-0.04 - hoverWave * 0.05 - rig.rightLegPivot.rotation.x) * blend;
        rig.rightLegPivot.rotation.z += (0.035 - rig.rightLegPivot.rotation.z) * blend;
      }
      const idleArmX = 0.08 + Math.sin(this.hoverPhase * 0.75) * 0.04 * motionScale;
      if (rig.leftArmPivot) {
        rig.leftArmPivot.rotation.x += (idleArmX - rig.leftArmPivot.rotation.x) * blend;
        rig.leftArmPivot.rotation.y *= decay;
        rig.leftArmPivot.rotation.z += (-0.08 - rig.leftArmPivot.rotation.z) * blend;
      }
      if (rig.rightArmPivot) {
        rig.rightArmPivot.rotation.x += (idleArmX - rig.rightArmPivot.rotation.x) * blend;
        rig.rightArmPivot.rotation.y *= decay;
        rig.rightArmPivot.rotation.z += (0.09 - rig.rightArmPivot.rotation.z) * blend;
      }
      if (rig.leftElbowPivot) {
        rig.leftElbowPivot.rotation.x += (0.3 - rig.leftElbowPivot.rotation.x) * blend;
        rig.leftElbowPivot.rotation.y *= decay;
        rig.leftElbowPivot.rotation.z *= decay;
      }
      if (rig.rightElbowPivot) {
        rig.rightElbowPivot.rotation.x += (0.32 - rig.rightElbowPivot.rotation.x) * blend;
        rig.rightElbowPivot.rotation.y *= decay;
        rig.rightElbowPivot.rotation.z *= decay;
      }
      if (rig.leftWristPivot) {
        rig.leftWristPivot.rotation.x += (-0.14 - rig.leftWristPivot.rotation.x) * blend;
        rig.leftWristPivot.rotation.y *= decay;
        rig.leftWristPivot.rotation.z *= decay;
      }
      if (rig.rightWristPivot) {
        rig.rightWristPivot.rotation.x += (-0.16 - rig.rightWristPivot.rotation.x) * blend;
        rig.rightWristPivot.rotation.y *= decay;
        rig.rightWristPivot.rotation.z *= decay;
      }
      return;
    }

    if (rig.leftLegPivot) rig.leftLegPivot.rotation.x *= decay;
    if (rig.rightLegPivot) rig.rightLegPivot.rotation.x *= decay;
    if (rig.leftArmPivot) rig.leftArmPivot.rotation.x *= decay;
    if (rig.rightArmPivot) rig.rightArmPivot.rotation.x *= decay;
  }

  _enterAttackState(playerContext) {
    this.state = ENEMY_STATES.ATTACK;
    this.attackTimer = 0;
    this.hasDealtDamageInAttack = false;
    this.isMovingThisFrame = false;
    this._stuckTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._captureCurrentRigPose(this._attackStartPose);

    const pool = ENEMY_ATTACK_VARIATIONS[this.type] || ENEMY_ATTACK_VARIATIONS[ENEMY_TYPES.WRAITH];
    let picked = pool[0];
    if (pool.length > 1) {
      const idx = Math.floor(Math.random() * pool.length);
      picked = pool[idx];
      if (picked === this._lastAttackVariation) {
        picked = pool[(idx + 1) % pool.length];
      }
    }
    this._activeAttackVariation = picked;
    this._lastAttackVariation = picked;

    if (playerContext?.playerWorldPos) {
      this._rotateTowardWorldPos(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, 24, 0.05);
    }
  }

  _animateAttack(progress) {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;

    const sp = this._attackStartPose;
    const variations = getAttackVariationsForEnemyType(this.type);
    const variation =
      this._activeAttackVariation && this._activeAttackVariation.enemyType === this.type
        ? this._activeAttackVariation
        : variations[0];
    const basePose =
      ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
    const duration = Math.max(0.05, Number(this.config?.attackDuration) || 0.8);
    const hitDelay = Math.max(0, Number(this.config?.attackHitDelay) || duration * 0.5);
    const hitProgress = hitDelay / duration;

    const pose = this._attackPoseScratch;
    evaluateAttackVariationPose(pose, basePose, variation, progress, hitProgress);

    const motionScale = this._reducedMotion ? 0.45 : 1.0;
    const defaultHipY =
      this.type === ENEMY_TYPES.PHANTOM
        ? 0.948
        : this.type === ENEMY_TYPES.REVENANT
          ? 1.05
          : 1.08;
    const hipY = rig.restPose?.hipHeight ?? defaultHipY;
    const targetUpperY = hipY + pose.uYOffset * motionScale;

    const entryRatio = Math.min(1, Math.max(0, progress / 0.14));
    const entryBlend = entryRatio * entryRatio * (3 - 2 * entryRatio);
    const mixStart = (startVal, poseKey) => {
      const restVal = basePose[poseKey] || 0;
      const targetVal = restVal + ((pose[poseKey] || 0) - restVal) * motionScale;
      return progress < 0.14 ? startVal + (targetVal - startVal) * entryBlend : targetVal;
    };

    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y =
        progress < 0.14 ? sp.upperY + (targetUpperY - sp.upperY) * entryBlend : targetUpperY;
      rig.upperBodyPivot.rotation.set(
        mixStart(sp.uRx, 'uRx'),
        mixStart(sp.uRy, 'uRy'),
        mixStart(sp.uRz, 'uRz')
      );
    }
    if (rig.lowerRobePivot) {
      rig.lowerRobePivot.rotation.x = mixStart(sp.lowerRobeRx, 'lowerRobeRx');
      rig.lowerRobePivot.rotation.z = mixStart(sp.lowerRobeRz, 'lowerRobeRz');
    }
    if (rig.neckPivot) {
      rig.neckPivot.rotation.set(mixStart(sp.nRx, 'nRx'), mixStart(sp.nRy, 'nRy'), mixStart(sp.nRz, 'nRz'));
    }
    if (rig.headPivot) {
      rig.headPivot.rotation.set(mixStart(sp.hRx, 'hRx'), mixStart(sp.hRy, 'hRy'), mixStart(sp.hRz, 'hRz'));
    }
    if (rig.leftArmPivot) {
      rig.leftArmPivot.rotation.set(
        mixStart(sp.lArmRx, 'lArmRx'),
        mixStart(sp.lArmRy, 'lArmRy'),
        mixStart(sp.lArmRz, 'lArmRz')
      );
    }
    if (rig.rightArmPivot) {
      rig.rightArmPivot.rotation.set(
        mixStart(sp.rArmRx, 'rArmRx'),
        mixStart(sp.rArmRy, 'rArmRy'),
        mixStart(sp.rArmRz, 'rArmRz')
      );
    }
    if (rig.leftElbowPivot) {
      rig.leftElbowPivot.rotation.set(
        mixStart(sp.lElbRx, 'lElbRx'),
        mixStart(sp.lElbRy, 'lElbRy'),
        mixStart(sp.lElbRz, 'lElbRz')
      );
    }
    if (rig.rightElbowPivot) {
      rig.rightElbowPivot.rotation.set(
        mixStart(sp.rElbRx, 'rElbRx'),
        mixStart(sp.rElbRy, 'rElbRy'),
        mixStart(sp.rElbRz, 'rElbRz')
      );
    }
    if (rig.leftWristPivot) {
      rig.leftWristPivot.rotation.set(
        mixStart(sp.lWrRx, 'lWrRx'),
        mixStart(sp.lWrRy, 'lWrRy'),
        mixStart(sp.lWrRz, 'lWrRz')
      );
    }
    if (rig.rightWristPivot) {
      rig.rightWristPivot.rotation.set(
        mixStart(sp.rWrRx, 'rWrRx'),
        mixStart(sp.rWrRy, 'rWrRy'),
        mixStart(sp.rWrRz, 'rWrRz')
      );
    }
    if (rig.leftLegPivot) {
      rig.leftLegPivot.rotation.x = mixStart(sp.lLegRx, 'lLegRx');
      rig.leftLegPivot.rotation.z = mixStart(sp.lLegRz, 'lLegRz');
    }
    if (rig.rightLegPivot) {
      rig.rightLegPivot.rotation.x = mixStart(sp.rLegRx, 'rLegRx');
      rig.rightLegPivot.rotation.z = mixStart(sp.rLegRz, 'rLegRz');
    }
    if (rig.leftKneePivot) {
      rig.leftKneePivot.rotation.x = Math.min(0, mixStart(sp.lKneeRx, 'lKneeRx'));
    }
    if (rig.rightKneePivot) {
      rig.rightKneePivot.rotation.x = Math.min(0, mixStart(sp.rKneeRx, 'rKneeRx'));
    }
  }

  _stepMovementAndAnimate(speed, delta, runtimeOptions) {
    const moveRes = this._moveAlongPath(speed, delta, runtimeOptions);
    if (this.isMovingThisFrame) {
      const actualMoveDist = this._lastStepMoveDist || 0;
      this.stridePhase = (this.stridePhase + (actualMoveDist / 1.5) * (Math.PI * 2)) % (Math.PI * 2);
      const strideAmplitude =
        this.type === ENEMY_TYPES.REVENANT
          ? this.state === ENEMY_STATES.CHASE
            ? 0.7
            : 0.45
          : speed > 4
            ? 0.7
            : 0.45;
      this._animateLimbs(this.stridePhase, strideAmplitude, delta);
    } else {
      this._dampLimbs(delta);
    }
    return moveRes;
  }

  update(delta, playerContext = {}, runtimeOptions = {}) {
    if (this.isDisposed || !this.maze) return null;
    this._hasLiveUpdate = true;
    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.1) : 0;

    if (runtimeOptions?.reducedMotion !== undefined) {
      const rm = Boolean(runtimeOptions.reducedMotion);
      if (rm !== this._reducedMotion) this.setReducedMotion(rm);
    }
    if (runtimeOptions?.particlesEnabled !== undefined) {
      const pe = Boolean(runtimeOptions.particlesEnabled);
      if (pe !== this._particlesEnabled) this.setParticlesEnabled(pe);
    }
    if (runtimeOptions?.highContrast !== undefined) {
      const hc = Boolean(runtimeOptions.highContrast);
      if (hc !== this._highContrast) this.setHighContrast(hc);
    }

    const activeEffects = playerContext?.activeEffects || null;
    if (this.timeSlowTimer > 0) {
      this.timeSlowTimer = Math.max(0, this.timeSlowTimer - dt);
      if (this.timeSlowTimer <= 0) {
        this.isTimeSlowed = false;
        this.speedMultiplier = 1.0;
      }
    }

    const distToPlayer = playerContext?.playerWorldPos
      ? Math.hypot(playerContext.playerWorldPos.x - this.worldPos.x, playerContext.playerWorldPos.z - this.worldPos.z)
      : Infinity;
    const withinTimeFragment =
      Boolean(playerContext?.playerWorldPos) &&
      (activeEffects?.timeFragmentRemainingMs || 0) > 0 &&
      distToPlayer <= TIME_FRAGMENT_RADIUS_TILES * CELL_SIZE;
    const effectiveSpeedMult = Math.min(
      this.speedMultiplier,
      withinTimeFragment ? TIME_FRAGMENT_SPEED_MULTIPLIER : 1.0
    );
    this._effectiveSpeedMultiplier = effectiveSpeedMult;
    const timeSlowedFlag = Boolean(this.isTimeSlowed || withinTimeFragment);
    const scaledDelta = dt * effectiveSpeedMult;

    if (this.state === ENEMY_STATES.INCAPACITATED && this.incapacitationTimer > 0) {
      this.incapacitationTimer = Math.max(0, this.incapacitationTimer - dt);
      this._incapElapsed += dt;
      this.isMovingThisFrame = false;
      this.setWatchersEyeReveal(
        Boolean(playerContext?.playerWorldPos) &&
          (activeEffects?.watchersEyeRemainingMs || 0) > 0 &&
          distToPlayer <= WATCHERS_EYE_RADIUS_TILES * CELL_SIZE,
        this._spectralTime
      );
      if (this.incapacitationTimer <= 0) {
        this._recoverFromIncapacitation();
        return {
          attackHit: null,
          recoveredFromIncapacitation: true,
          enemyId: this.id,
          state: this.state,
          enemyType: this.type,
          worldPos: { ...this.worldPos },
          isStunned: this.isStunned,
          isTimeSlowed: timeSlowedFlag,
          speedMultiplier: effectiveSpeedMult,
          isWatchersEyeRevealed: this.isWatchersEyeRevealed,
        };
      }
      this._animateIncapacitated();
      return {
        attackHit: null,
        recoveredFromIncapacitation: false,
        enemyId: this.id,
        state: this.state,
        enemyType: this.type,
        worldPos: { ...this.worldPos },
        isStunned: false,
        isTimeSlowed: timeSlowedFlag,
        speedMultiplier: effectiveSpeedMult,
        isWatchersEyeRevealed: this.isWatchersEyeRevealed,
      };
    }

    const motionScale = this._reducedMotion ? 0.35 : 1.0;
    const attackTimeScale = timeSlowedFlag ? Math.max(0.25, effectiveSpeedMult) : 1.0;
    if (dt > 0) {
      this.hoverPhase =
        (this.hoverPhase + dt * 2.1 * motionScale * attackTimeScale) % (Math.PI * 2);
    }
    if (this.attackCooldownTimer > 0) this.attackCooldownTimer = Math.max(0, this.attackCooldownTimer - dt);
    if (this.repathCooldown > 0) this.repathCooldown = Math.max(0, this.repathCooldown - scaledDelta);
    if (this._avoidanceSideTimer > 0) {
      this._avoidanceSideTimer = Math.max(0, this._avoidanceSideTimer - scaledDelta);
      if (this._avoidanceSideTimer <= 0) this._avoidanceSide = 0;
    }
    if (this._stuckRecoveryTimer > 0) this._stuckRecoveryTimer = Math.max(0, this._stuckRecoveryTimer - scaledDelta);
    if (this._postAttackThreatTimer > 0) this._postAttackThreatTimer = Math.max(0, this._postAttackThreatTimer - scaledDelta);
    if (this._postExitThreatTimer > 0) this._postExitThreatTimer = Math.max(0, this._postExitThreatTimer - scaledDelta);

    const perception = this._checkPerception(playerContext);
    const isHidden = perception.isHidden;
    const hidingSpot = playerContext?.hidingSpot || null;
    const ignoreCompromisedSpotId =
      perception.spotCompromised && hidingSpot?.active && hidingSpot?.spotId ? hidingSpot.spotId : null;
    const effectiveAttackRange =
      this.type === ENEMY_TYPES.REVENANT
        ? this.config.attackRange || 2.15
        : this.config.attackRange || 1.85;

    const disp = Math.hypot(this.worldPos.x - this._lastWorldPos.x, this.worldPos.z - this._lastWorldPos.z);
    const isMovingState =
      this.state === ENEMY_STATES.PATROL ||
      this.state === ENEMY_STATES.INVESTIGATE ||
      this.state === ENEMY_STATES.CHASE;
    const isCloseCombatEngagement =
      this.state === ENEMY_STATES.CHASE && !isHidden && distToPlayer <= effectiveAttackRange * 1.12;
    const hasActivePath =
      Array.isArray(this.currentPathWaypoints) && this.currentPathIndex < this.currentPathWaypoints.length;

    if (isCloseCombatEngagement) {
      this._stuckTimer = 0;
      this._stuckAnchorTimer = 0;
      this._stuckAnchorPos.x = this.worldPos.x;
      this._stuckAnchorPos.z = this.worldPos.z;
    } else if (isMovingState) {
      let oscillating = false;
      if (hasActivePath) {
        this._stuckAnchorTimer += scaledDelta;
        if (this._stuckAnchorTimer >= 0.45) {
          const netDisp = Math.hypot(
            this.worldPos.x - this._stuckAnchorPos.x,
            this.worldPos.z - this._stuckAnchorPos.z
          );
          if (netDisp < 0.22) {
            oscillating = true;
            this._stuckTimer += this._stuckAnchorTimer;
            this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1;
            this._avoidanceSideTimer = 0.75;
            this.currentPathWaypoints = [];
            this.currentPathIndex = 0;
            this._needsImmediateRepath = true;
            this.repathCooldown = 0;
          }
          this._stuckAnchorPos.x = this.worldPos.x;
          this._stuckAnchorPos.z = this.worldPos.z;
          this._stuckAnchorTimer = 0;
        }
      } else {
        this._stuckAnchorTimer = 0;
        this._stuckAnchorPos.x = this.worldPos.x;
        this._stuckAnchorPos.z = this.worldPos.z;
      }

      if (disp < 0.04 * scaledDelta || oscillating) {
        const isLowPreset = this._isPerformancePreset();
        const prevStuckTimer = this._stuckTimer;
        if (!oscillating) this._stuckTimer += scaledDelta;
        if (isLowPreset) {
          if (prevStuckTimer < 0.5 && this._stuckTimer >= 0.5) {
            this._needsImmediateRepath = true;
            this.repathCooldown = Math.min(this.repathCooldown, 0.15);
          } else if (prevStuckTimer < 1.0 && this._stuckTimer >= 1.0) {
            this.currentPathWaypoints = [];
            this.currentPathIndex = 0;
            this._needsImmediateRepath = true;
            this.repathCooldown = Math.min(this.repathCooldown, 0.2);
          } else if (this._stuckTimer >= 1.8) {
            this._stuckTimer = 0;
            this.currentPathWaypoints = [];
            this.currentPathIndex = 0;
            this._needsImmediateRepath = true;
            this.repathCooldown = Math.min(this.repathCooldown, 0.25);
            this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1;
            this._avoidanceSideTimer = 0.85;
            if (this.state === ENEMY_STATES.CHASE && !perception.canSee) {
              this.state = ENEMY_STATES.INVESTIGATE;
              this.investigateTarget = this.lastKnownPlayerCell || this.getGridCell();
              this._stuckRecoveryTimer = 2.0;
            } else if (this.state === ENEMY_STATES.INVESTIGATE) {
              this.state = ENEMY_STATES.SEARCH;
              this.searchTimer = this.config.searchDuration;
            } else if (this.state === ENEMY_STATES.PATROL && this.patrolRoute.length > 0) {
              this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
            }
          }
        } else if (this._stuckTimer >= 0.5 && this._stuckTimer < 1.0) {
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        } else if (this._stuckTimer >= 1.0 && this._stuckTimer < 1.8) {
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        } else if (this._stuckTimer >= 1.8) {
          this._stuckTimer = 0;
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
          this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1;
          this._avoidanceSideTimer = 0.85;
          if (this.state === ENEMY_STATES.CHASE && !perception.canSee) {
            this.state = ENEMY_STATES.INVESTIGATE;
            this.investigateTarget = this.lastKnownPlayerCell || this.getGridCell();
            this._stuckRecoveryTimer = 2.0;
          } else if (this.state === ENEMY_STATES.INVESTIGATE) {
            this.state = ENEMY_STATES.SEARCH;
            this.searchTimer = this.config.searchDuration;
          } else if (this.state === ENEMY_STATES.PATROL && this.patrolRoute.length > 0) {
            this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
          }
        }
      } else {
        this._stuckTimer = Math.max(0, this._stuckTimer - scaledDelta * 1.5);
      }
    } else {
      this._stuckTimer = 0;
      this._stuckAnchorTimer = 0;
      this._stuckAnchorPos.x = this.worldPos.x;
      this._stuckAnchorPos.z = this.worldPos.z;
    }
    this._lastWorldPos.x = this.worldPos.x;
    this._lastWorldPos.z = this.worldPos.z;

    this._skipFarVisualArticulation =
      Boolean(playerContext?.playerWorldPos) &&
      distToPlayer > 34 &&
      this.state !== ENEMY_STATES.ATTACK &&
      this.state !== ENEMY_STATES.CHASE;

    if (this.type === ENEMY_TYPES.REVENANT) {
      const isChaseState = this.state === ENEMY_STATES.CHASE || this.state === ENEMY_STATES.ATTACK;
      const isAlertState = this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH;
      if (!this._skipFarVisualArticulation) {
        this._updateRevenantSpectralEffects(
          isChaseState,
          isAlertState,
          dt,
          attackTimeScale,
          this.stunTimer > 0
        );
      } else if (dt > 0) {
        this._spectralTime =
          (this._spectralTime + dt * attackTimeScale * (this._reducedMotion ? 0.3 : 1.0)) % 1000;
      }
    } else if (dt > 0) {
      this._spectralTime = (this._spectralTime + dt * attackTimeScale) % 1000;
    }

    const watchersEyeRevealed =
      Boolean(playerContext?.playerWorldPos) &&
      (activeEffects?.watchersEyeRemainingMs || 0) > 0 &&
      distToPlayer <= WATCHERS_EYE_RADIUS_TILES * CELL_SIZE;
    this.setWatchersEyeReveal(watchersEyeRevealed, this._spectralTime);

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - scaledDelta);
      this._dampLimbs(scaledDelta * 0.45);
      if (!this._reducedMotion && scaledDelta > 0 && this.mesh?.userData?.rig?.headPivot) {
        const rig = this.mesh.userData.rig;
        rig.headPivot.rotation.x +=
          (0.28 - rig.headPivot.rotation.x) * (1 - Math.exp(-8 * scaledDelta));
      }
      if (this.stunTimer <= 0) {
        this.isStunned = false;
        const targetState = this._preStunState || ENEMY_STATES.PATROL;
        this._preStunState = null;
        if (targetState === ENEMY_STATES.CHASE && perception.isHidden) {
          this.state = ENEMY_STATES.INVESTIGATE;
          this.investigateTarget = this.lastKnownPlayerCell || playerContext?.playerGridCell || this.getGridCell();
        } else {
          this.state = targetState;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        }
      }
      updateEnemyVisualState(this.mesh, this.state, {
        stunned: this.isStunned,
        slowed: timeSlowedFlag,
      });
      return {
        attackHit: null,
        compromisedSpotId: perception.discoveredCompromisedSpotId || null,
        state: this.state,
        enemyType: this.type,
        worldPos: { ...this.worldPos },
        isStunned: this.isStunned,
        isTimeSlowed: timeSlowedFlag,
        speedMultiplier: effectiveSpeedMult,
        isWatchersEyeRevealed: this.isWatchersEyeRevealed,
      };
    }

    const verticalAttackDelta = playerContext?.playerWorldPos
      ? Math.abs((playerContext.playerWorldPos.y || 0) - (this.worldPos.y || 0))
      : 0;
    const maxVerticalAttackReach = Number.isFinite(this.config?.verticalAttackReach)
      ? Math.max(0.1, this.config.verticalAttackReach)
      : 1.1;
    const withinVerticalAttackReach = verticalAttackDelta <= maxVerticalAttackReach;
    const hasDirectPlayerLOS = Boolean(
      playerContext?.playerWorldPos && checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)
    );
    const hasClearVisualAttackLOS = Boolean(
      withinVerticalAttackReach &&
        playerContext?.playerWorldPos &&
        hasDirectPlayerLOS &&
        (!this.maze?.propColliders ||
          hasUnobstructedPropVisionLineOfSight(
            this.worldPos.x,
            this.worldPos.z,
            playerContext.playerWorldPos.x,
            playerContext.playerWorldPos.z,
            this.maze.propColliders,
            ignoreCompromisedSpotId
              ? { ignoreOwnerId: ignoreCompromisedSpotId, includeEnemyOnly: true }
              : { includeEnemyOnly: true }
          ))
    );
    const hasClearMeleeStrikeLOS = Boolean(
      hasDirectPlayerLOS &&
        withinVerticalAttackReach &&
        (!this.maze?.propColliders ||
          !playerContext?.playerWorldPos ||
          hasUnobstructedPropLineOfSight(
            this.worldPos.x,
            this.worldPos.z,
            playerContext.playerWorldPos.x,
            playerContext.playerWorldPos.z,
            this.maze.propColliders,
            ignoreCompromisedSpotId
              ? { ignoreOwnerId: ignoreCompromisedSpotId, includeEnemyOnly: true }
              : { includeEnemyOnly: true }
          ))
    );

    let attackHit = null;

    switch (this.state) {
      case ENEMY_STATES.ATTACK: {
        this.isMovingThisFrame = false;
        this._hadChaseSightLastFrame = false;
        const attackProgressPre = Math.min(1, this.attackTimer / Math.max(0.05, this.config.attackDuration));
        if (playerContext?.playerWorldPos) {
          if (!isHidden && hasClearVisualAttackLOS) {
            this.awareness = 1.0;
            this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration);
            this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
            this.lastKnownPlayerCell = playerContext.playerGridCell
              ? { ...playerContext.playerGridCell }
              : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          }

          if (this.type === ENEMY_TYPES.REVENANT) {
            const isWindup = this.attackTimer < this.config.attackHitDelay;
            const isRecovery = attackProgressPre >= 0.72;
            if (!isHidden && hasClearVisualAttackLOS) {
              const turnRate = isWindup
                ? this.config.turnSpeed * 1.7
                : isRecovery
                  ? this.config.turnSpeed * 1.15
                  : this.config.turnSpeed * 0.48;
              this._rotateTowardWorldPos(
                playerContext.playerWorldPos.x,
                playerContext.playerWorldPos.z,
                turnRate,
                scaledDelta
              );
            }

            if (
              isWindup &&
              !isHidden &&
              hasClearMeleeStrikeLOS &&
              distToPlayer > 1.15 &&
              distToPlayer <= effectiveAttackRange * 1.35
            ) {
              const ldx = playerContext.playerWorldPos.x - this.worldPos.x;
              const ldz = playerContext.playerWorldPos.z - this.worldPos.z;
              const ldist = Math.hypot(ldx, ldz) || 1;
              const lungeStep = Math.min(distToPlayer - 1.05, 0.75 * scaledDelta);
              if (lungeStep > 0) {
                const lCol = resolveGridCollision(
                  this.worldPos.x + (ldx / ldist) * lungeStep,
                  this.worldPos.z + (ldz / ldist) * lungeStep,
                  this.maze,
                  {
                    radius: this.config.radius || 0.64,
                    propColliders: this.maze?.propColliders || null,
                    passes: 3,
                    includeEnemyOnly: true,
                  }
                );
                this.worldPos.x = lCol.x;
                this.worldPos.z = lCol.z;
                if (this.mesh) {
                  this.mesh.position.x = lCol.x;
                  this.mesh.position.z = lCol.z;
                }
              }
            }
          } else if (!isHidden && hasClearVisualAttackLOS) {
            this._rotateTowardWorldPos(
              playerContext.playerWorldPos.x,
              playerContext.playerWorldPos.z,
              this.type === ENEMY_TYPES.PHANTOM ? this.config.turnSpeed * 1.35 : 14,
              scaledDelta
            );
          }
        }

        this.attackTimer += scaledDelta;
        const attackProgress = Math.min(1, this.attackTimer / Math.max(0.05, this.config.attackDuration));
        this._animateAttack(attackProgress);

        if (this.attackTimer >= this.config.attackHitDelay && !this.hasDealtDamageInAttack) {
          this.hasDealtDamageInAttack = true;
          const liveDist = playerContext?.playerWorldPos
            ? Math.hypot(playerContext.playerWorldPos.x - this.worldPos.x, playerContext.playerWorldPos.z - this.worldPos.z)
            : distToPlayer;
          let withinStrikeArc = true;
          if (
            (this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM) &&
            playerContext?.playerWorldPos &&
            liveDist > 0.35
          ) {
            const fx = -Math.sin(this.yaw);
            const fz = -Math.cos(this.yaw);
            const dot =
              (fx * (playerContext.playerWorldPos.x - this.worldPos.x) +
                fz * (playerContext.playerWorldPos.z - this.worldPos.z)) /
              liveDist;
            const minArcDot = this.type === ENEMY_TYPES.PHANTOM ? Math.cos(Math.PI * 0.56) : Math.cos(Math.PI * 0.65);
            withinStrikeArc = dot >= minArcDot;
          }
          if (
            !isHidden &&
            withinVerticalAttackReach &&
            liveDist <= effectiveAttackRange * 1.25 &&
            hasClearMeleeStrikeLOS &&
            withinStrikeArc
          ) {
            attackHit = {
              enemyId: this.id,
              enemyType: this.type,
              damage: this.config.attackDamage,
              position: { ...this.worldPos },
              playerPos: playerContext.playerWorldPos ? { ...playerContext.playerWorldPos } : null,
            };
          }
        }

        if (this.attackTimer >= this.config.attackDuration) {
          this.attackCooldownTimer = this.config.attackCooldown;
          this.attackTimer = 0;
          this.hasDealtDamageInAttack = false;
          this._activeAttackVariation = null;
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._stuckTimer = 0;
          this._stuckRecoveryTimer = 0;
          this._chaseStuckCount = 0;
          this._postAttackThreatTimer = 3.0;

          const hasPostAttackCloseSense =
            this.type === ENEMY_TYPES.REVENANT
              ? this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
              : distToPlayer <= this.config.closeProximityRange && hasClearVisualAttackLOS;

          if (!isHidden && (perception.canSee || hasPostAttackCloseSense || this.loseSightTimer > 0)) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            if (hasClearVisualAttackLOS && playerContext?.playerWorldPos) {
              this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration);
              this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
              this.lastKnownPlayerCell = playerContext.playerGridCell
                ? { ...playerContext.playerGridCell }
                : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
            }
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
          } else {
            this.state = ENEMY_STATES.INVESTIGATE;
            this.investigateTarget = this.lastKnownPlayerCell || playerContext?.playerGridCell || this.getGridCell();
            if (this.investigateTarget) {
              this._tryNavigateToCell(this.investigateTarget, {
                runtimeOptions,
                urgent: true,
                targetWorldPos: this.lastKnownPlayerPos,
              });
            }
          }
        }
        break;
      }

      case ENEMY_STATES.CHASE: {
        const closeCombatFaceRange = Math.max(effectiveAttackRange * 1.85, this.config.closeProximityRange || 2.0);
        const hasLiveCombatVisual = Boolean(
          !isHidden &&
            playerContext?.playerWorldPos &&
            (this.type === ENEMY_TYPES.REVENANT
              ? perception.canSee || this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
              : perception.canSee || (distToPlayer <= closeCombatFaceRange && hasClearVisualAttackLOS))
        );

        let combatYawDiff = 0;
        if (hasLiveCombatVisual) {
          combatYawDiff = this._rotateTowardWorldPos(
            playerContext.playerWorldPos.x,
            playerContext.playerWorldPos.z,
            this.type === ENEMY_TYPES.REVENANT ? this.config.turnSpeed * 1.25 : this.config.turnSpeed,
            scaledDelta
          );
        }

        if (
          !isHidden &&
          distToPlayer <= effectiveAttackRange &&
          this.attackCooldownTimer <= 0 &&
          (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
        ) {
          this._enterAttackState(playerContext);
          break;
        }

        if (
          !isHidden &&
          distToPlayer <= effectiveAttackRange &&
          (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
        ) {
          const prevKnownPos = this.lastKnownPlayerPos;
          const playerMovedInMelee = Boolean(
            prevKnownPos &&
              playerContext?.playerWorldPos &&
              Math.hypot(
                playerContext.playerWorldPos.x - prevKnownPos.x,
                playerContext.playerWorldPos.z - prevKnownPos.z
              ) > 0.012
          );
          this.awareness = 1.0;
          this.loseSightTimer = this.config.loseSightDuration;
          this._hadChaseSightLastFrame = true;
          if (playerContext?.playerWorldPos) {
            this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
            this.lastKnownPlayerCell = playerContext.playerGridCell
              ? { ...playerContext.playerGridCell }
              : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          }

          let repositionMoved = false;
          if (
            this.type === ENEMY_TYPES.REVENANT &&
            playerContext?.playerWorldPos &&
            playerMovedInMelee &&
            (Math.abs(combatYawDiff) > 0.22 || distToPlayer > 1.35)
          ) {
            const pDx = playerContext.playerWorldPos.x - this.worldPos.x;
            const pDz = playerContext.playerWorldPos.z - this.worldPos.z;
            const pDist = Math.hypot(pDx, pDz) || 1;
            const desiredStandoff = 1.18;
            const stalkSpeed = this.config.chaseSpeed * effectiveSpeedMult * 0.46;
            const approachGap = Math.max(0, pDist - desiredStandoff);
            const moveStep = Math.min(stalkSpeed * dt, Math.max(approachGap, stalkSpeed * dt * 0.55));
            if (moveStep > 1e-4) {
              const ux = pDx / pDist;
              const uz = pDz / pDist;
              const col = resolveGridCollision(
                this.worldPos.x + ux * moveStep,
                this.worldPos.z + uz * moveStep,
                this.maze,
                {
                  radius: this.config.radius || 0.64,
                  propColliders: this.maze?.propColliders || null,
                  passes: 3,
                  includeEnemyOnly: true,
                }
              );
              const movedDist = Math.hypot(col.x - this.worldPos.x, col.z - this.worldPos.z);
              if (movedDist > 1e-4) {
                this.worldPos.x = col.x;
                this.worldPos.z = col.z;
                if (this.mesh) {
                  this.mesh.position.x = col.x;
                  this.mesh.position.z = col.z;
                  this.mesh.rotation.y = this.yaw;
                }
                this.isMovingThisFrame = true;
                this.stridePhase = (this.stridePhase + (movedDist / 1.5) * (Math.PI * 2)) % (Math.PI * 2);
                this._animateLimbs(this.stridePhase, 0.32, scaledDelta);
                repositionMoved = true;
              }
            }
          }

          if (!repositionMoved) {
            this.isMovingThisFrame = false;
            this._dampLimbs(scaledDelta);
          }
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._stuckTimer = 0;
          this._needsImmediateRepath = true;
          break;
        }

        const revenantCloseCombatVisible = this._canRevenantCloseSense(
          playerContext,
          distToPlayer,
          isHidden
        );

        if (!isHidden && (perception.canSee || revenantCloseCombatVisible) && playerContext?.playerWorldPos) {
          this.awareness = 1.0;
          this.loseSightTimer = this.config.loseSightDuration;
          this._hadChaseSightLastFrame = true;
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);

          const curCell = this.getGridCell();
          const pCell = this.lastKnownPlayerCell;
          const inSameCell = Boolean(curCell && pCell && curCell.row === pCell.row && curCell.col === pCell.col);
          const usesCollisionAwareNav = this._usesCollisionAwareNavigation();
          const safeDirect =
            usesCollisionAwareNav && playerContext?.playerWorldPos
              ? this._resolveSafeTargetWorldPos(playerContext.playerWorldPos, pCell)
              : null;
          const directTargetPos = safeDirect || playerContext.playerWorldPos;
          const clearanceRadius = this._getNavigationClearanceRadius();
          const hasCorridorSight = Boolean(
            directTargetPos &&
              (usesCollisionAwareNav
                ? checkCorridorLineOfSight(this.worldPos, directTargetPos, this.maze, clearanceRadius)
                : hasDirectPlayerLOS)
          );
          const directSteerCap =
            this.type === ENEMY_TYPES.REVENANT
              ? Math.max(18.0, (this.config.visionRange || 10.5) * 1.6)
              : Math.max(14.0, (this.config.visionRange || 12.5) * 1.25);
          const canCollisionAwareSteerDirect =
            usesCollisionAwareNav &&
            ((hasCorridorSight && distToPlayer <= directSteerCap) ||
              (inSameCell && !this.maze?.propColliders));

          if (canCollisionAwareSteerDirect || (this.type === ENEMY_TYPES.WRAITH && inSameCell)) {
            if (distToPlayer > effectiveAttackRange) {
              this.currentPathWaypoints = [{ x: directTargetPos.x, z: directTargetPos.z }];
              this.currentPathIndex = 0;
              this.targetGridCell = pCell;
              this._needsImmediateRepath = false;
              this._chaseStuckCount = 0;
              this.repathCooldown =
                usesCollisionAwareNav && distToPlayer <= 5.0 ? 0.14 : this._getChaseRepathInterval();
            }
          } else if (
            usesCollisionAwareNav &&
            hasDirectPlayerLOS &&
            distToPlayer <= 6.5 &&
            (this._needsImmediateRepath ||
              this.repathCooldown <= 0 ||
              this.currentPathWaypoints.length === 0 ||
              this.currentPathIndex >= this.currentPathWaypoints.length)
          ) {
            const approachPos =
              this._findBestMeleeApproachPos(
                playerContext.playerWorldPos,
                this.config.radius || 0.64,
                ignoreCompromisedSpotId
              ) || directTargetPos;
            if (approachPos) {
              if (checkCorridorLineOfSight(this.worldPos, approachPos, this.maze, clearanceRadius)) {
                this.currentPathWaypoints = [{ x: approachPos.x, z: approachPos.z }];
                this.currentPathIndex = 0;
                this.targetGridCell = pCell;
                this._needsImmediateRepath = false;
                this._chaseStuckCount = 0;
                this.repathCooldown = 0.14;
              } else {
                const detour = this._buildPropDetourSegment(this.worldPos, approachPos, clearanceRadius);
                if (detour && detour.length > 0) {
                  this.currentPathWaypoints = detour;
                  this.currentPathIndex = 0;
                  this.targetGridCell = pCell;
                  this._needsImmediateRepath = false;
                  this._chaseStuckCount = 0;
                  this.repathCooldown = 0.18;
                } else if (this.lastKnownPlayerCell) {
                  const planned = this._tryNavigateToCell(this.lastKnownPlayerCell, {
                    runtimeOptions,
                    urgent: true,
                    targetWorldPos: approachPos,
                  });
                  if (planned) {
                    this._needsImmediateRepath = false;
                    this._chaseStuckCount = 0;
                    this.repathCooldown = 0.18;
                  }
                }
              }
            }
          } else if (
            this.lastKnownPlayerCell &&
            (this._needsImmediateRepath ||
              this.repathCooldown <= 0 ||
              this.currentPathWaypoints.length === 0 ||
              !this.targetGridCell ||
              this.targetGridCell.row !== this.lastKnownPlayerCell.row ||
              this.targetGridCell.col !== this.lastKnownPlayerCell.col)
          ) {
            const didRepath = this._tryNavigateToCell(this.lastKnownPlayerCell, {
              runtimeOptions,
              urgent: this._needsImmediateRepath,
              targetWorldPos: this.lastKnownPlayerPos,
            });
            if (didRepath) {
              this.repathCooldown = this._getChaseRepathInterval();
              this._needsImmediateRepath = false;
            }
          }
        } else {
          if (this._hadChaseSightLastFrame) {
            this._hadChaseSightLastFrame = false;
            this.currentPathWaypoints = [];
            this.currentPathIndex = 0;
            this._needsImmediateRepath = true;
            this.repathCooldown = 0;
          }
          const decayMultiplier = perception.isHidingSpotConcealed || isHidden ? 1.85 : 1.0;
          this.loseSightTimer = Math.max(0, this.loseSightTimer - scaledDelta * decayMultiplier);
          if (this.loseSightTimer <= 0) {
            this.loseSightTimer = 0;
            this.state = ENEMY_STATES.INVESTIGATE;
            this.investigateTarget = this.lastKnownPlayerCell || this.getGridCell();
            this._chaseStuckCount = 0;
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
            if (this.investigateTarget) {
              this._tryNavigateToCell(this.investigateTarget, {
                runtimeOptions,
                urgent: true,
                targetWorldPos: this.lastKnownPlayerPos,
              });
            }
            break;
          }

          const needsCornerPath =
            this._needsImmediateRepath ||
            this.currentPathWaypoints.length === 0 ||
            this.currentPathIndex >= this.currentPathWaypoints.length;
          if (needsCornerPath && this.lastKnownPlayerCell) {
            const planned = this._tryNavigateToCell(this.lastKnownPlayerCell, {
              runtimeOptions,
              urgent: true,
              targetWorldPos: this.lastKnownPlayerPos,
            });
            if (planned) {
              this._needsImmediateRepath = false;
              this._chaseStuckCount = 0;
              this.repathCooldown = this._getChaseRepathInterval();
            }
          }
        }

        const chaseRig = this.mesh?.userData?.rig;
        if (chaseRig?.headPivot && scaledDelta > 0) {
          chaseRig.headPivot.rotation.y +=
            (0 - chaseRig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta));
        }

        this._stepMovementAndAnimate(this.config.chaseSpeed, scaledDelta, runtimeOptions);
        break;
      }

      case ENEMY_STATES.INVESTIGATE: {
        if (!isHidden && perception.canSee) {
          const gainRate = this.config.detectionDelay > 0 ? 1 / this.config.detectionDelay : 10;
          this.awareness = Math.min(1, this.awareness + gainRate * scaledDelta);
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          if (this.awareness >= 0.45 || perception.spotCompromised) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.loseSightTimer = this.config.loseSightDuration;
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
            break;
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.16 * scaledDelta);
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : playerContext.playerWorldPos
              ? { ...playerContext.playerWorldPos }
              : null;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        }

        if (!this.investigateTarget) {
          this.state = ENEMY_STATES.SEARCH;
          this.searchTimer = this.config.searchDuration;
          break;
        }

        if (
          this._needsImmediateRepath ||
          this.currentPathWaypoints.length === 0 ||
          this.repathCooldown <= 0
        ) {
          const didRepath = this._tryNavigateToCell(this.investigateTarget, {
            runtimeOptions,
            urgent: this._needsImmediateRepath,
            targetWorldPos: this._lastHeardWorldPos || this.lastKnownPlayerPos,
          });
          if (didRepath) {
            this.repathCooldown = 0.65;
            this._needsImmediateRepath = false;
          }
        }

        const invRig = this.mesh?.userData?.rig;
        if (invRig?.headPivot && scaledDelta > 0) {
          invRig.headPivot.rotation.y +=
            (0 - invRig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta));
        }

        const moveRes = this._stepMovementAndAnimate(
          this.config.investigateSpeed,
          scaledDelta,
          runtimeOptions
        );
        if (moveRes.arrived) {
          this.state = ENEMY_STATES.SEARCH;
          this.searchTimer = this.config.searchDuration;
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
        }
        break;
      }

      case ENEMY_STATES.SEARCH: {
        this.isMovingThisFrame = false;
        this.searchTimer = Math.max(0, this.searchTimer - scaledDelta);

        if (!isHidden && perception.canSee) {
          this.awareness = 1.0;
          this.loseSightTimer = this.config.loseSightDuration;
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          this.state = ENEMY_STATES.CHASE;
          this.repathCooldown = 0;
          this._needsImmediateRepath = true;
          break;
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : null;
          this.state = ENEMY_STATES.INVESTIGATE;
          this._needsImmediateRepath = true;
          break;
        }

        // Active sweep scan while searching
        const sweepDir = Math.sin(this.hoverPhase * 1.45);
        this.yaw += sweepDir * (this.config.turnSpeed * 0.32) * scaledDelta;
        if (this.mesh) {
          this.mesh.rotation.y = this.yaw;
        }
        this._dampLimbs(scaledDelta);
        const searchRig = this.mesh?.userData?.rig;
        if (searchRig?.headPivot && scaledDelta > 0) {
          const sweepSpeed = this.type === ENEMY_TYPES.PHANTOM ? 5.6 : 3.8;
          const sweepAmp = (this.type === ENEMY_TYPES.PHANTOM ? 0.92 : 0.65) * motionScale;
          const targetHeadY = Math.sin(this.searchTimer * sweepSpeed) * sweepAmp;
          searchRig.headPivot.rotation.y +=
            (targetHeadY - searchRig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta));
        }

        if (this.searchTimer <= 0) {
          this.awareness = 0;
          this.lastKnownPlayerPos = null;
          this.lastKnownPlayerCell = null;
          this.investigateTarget = null;
          this.state = ENEMY_STATES.PATROL;
          this._needsImmediateRepath = true;
        }
        break;
      }

      case ENEMY_STATES.IDLE: {
        this.isMovingThisFrame = false;
        this.idleTimer = Math.max(0, this.idleTimer - scaledDelta);
        this._dampLimbs(scaledDelta);

        if (!isHidden && perception.canSee) {
          const gainRate = this.config.detectionDelay > 0 ? 1 / this.config.detectionDelay : 10;
          this.awareness = Math.min(1, this.awareness + gainRate * scaledDelta);
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          if (this.awareness >= 0.75 || perception.spotCompromised) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.loseSightTimer = this.config.loseSightDuration;
            this._needsImmediateRepath = true;
            break;
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.25 * scaledDelta);
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : null;
          this.state = ENEMY_STATES.INVESTIGATE;
          this._needsImmediateRepath = true;
          break;
        }

        if (this.idleTimer <= 0) {
          if (this.patrolRoute.length > 0) {
            this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
          }
          this.state = ENEMY_STATES.PATROL;
          this._needsImmediateRepath = true;
        }
        break;
      }

      case ENEMY_STATES.PATROL:
      default: {
        if (!isHidden && perception.canSee) {
          const gainRate = this.config.detectionDelay > 0 ? 1 / this.config.detectionDelay : 10;
          this.awareness = Math.min(1, this.awareness + gainRate * scaledDelta);
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          if (
            this.awareness >= 1.0 ||
            perception.spotCompromised ||
            distToPlayer <= (this.config.closeProximityRange || 1.65)
          ) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.loseSightTimer = this.config.loseSightDuration;
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
            break;
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.22 * scaledDelta);
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : null;
          this.state = ENEMY_STATES.INVESTIGATE;
          this._needsImmediateRepath = true;
          break;
        }

        const patrolGoal = this._pickPatrolDestination();
        if (
          patrolGoal &&
          (this._needsImmediateRepath ||
            this.currentPathWaypoints.length === 0 ||
            this.repathCooldown <= 0)
        ) {
          const didRepath = this._tryNavigateToCell(patrolGoal, {
            runtimeOptions,
            urgent: this._needsImmediateRepath,
          });
          if (didRepath) {
            this.repathCooldown = 0.85;
            this._needsImmediateRepath = false;
          }
        }

        const patrolRig = this.mesh?.userData?.rig;
        if (patrolRig?.headPivot && scaledDelta > 0) {
          const targetHeadY =
            this.type === ENEMY_TYPES.PHANTOM
              ? Math.sin(this.stridePhase * 0.5) * 0.35 * motionScale
              : 0;
          patrolRig.headPivot.rotation.y +=
            (targetHeadY - patrolRig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta));
        }

        const moveRes = this._stepMovementAndAnimate(
          this.config.patrolSpeed,
          scaledDelta,
          runtimeOptions
        );
        if (moveRes.arrived) {
          this.state = ENEMY_STATES.IDLE;
          this.idleTimer = this.config.idleDuration || 1.5;
        }
        break;
      }
    }

    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: false,
        stunned: this.isStunned,
        slowed: timeSlowedFlag,
      });
    }

    return {
      attackHit,
      recoveredFromIncapacitation: false,
      compromisedSpotId: perception.discoveredCompromisedSpotId || null,
      enemyId: this.id,
      state: this.state,
      enemyType: this.type,
      worldPos: { ...this.worldPos },
      isStunned: this.isStunned,
      isTimeSlowed: timeSlowedFlag,
      speedMultiplier: effectiveSpeedMult,
      isWatchersEyeRevealed: this.isWatchersEyeRevealed,
    };
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this.mesh) {
      disposeEnemy(this.mesh);
      this.mesh = null;
    }
    this.currentPathWaypoints = [];
    this.maze = null;
  }
}

export default EnemyAgent;
