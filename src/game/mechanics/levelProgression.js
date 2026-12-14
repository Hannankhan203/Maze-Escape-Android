/**
 * Pure level-based maze & collectible progression helpers for THE ABYSS Android.
 *
 * Ported from `reference/web-collectibles/source/src/game/mechanics/levelProgression.js`
 * with full deterministic level sizing, braid factor, and 4-of-8 optional
 * collectible selection + area-scaled collectible quantity allocation.
 */

import { createRng, hashSeed, shuffleWithRng } from '../../utils/rng';
import {
  DEFAULT_BASE_MAZE_DIMENSION,
  MAX_BRAID_FACTOR,
  MAX_MAZE_DIMENSION,
  MIN_BRAID_FACTOR,
  MIN_MAZE_DIMENSION,
  normalizeBraidFactor,
  normalizeDimension,
} from '../generation/mazeConfig';
import {
  COLLECTIBLE_TYPES,
  KEYCARD_COLLECTIBLE_TYPE,
  OPTIONAL_COLLECTIBLE_CATEGORIES,
  OPTIONAL_COLLECTIBLE_PICK_COUNT,
  PERMANENT_COLLECTIBLE_CATEGORIES,
} from './collectiblesConfig';

export const DEFAULT_INITIAL_LEVEL = 1;
export const INITIAL_BASE_SEED = 409217;

export const DEFAULT_MAZE_PROGRESSION_CONFIG = Object.freeze({
  baseDimension: DEFAULT_BASE_MAZE_DIMENSION,
  dimensionStep: 2,
  dimensionExponent: 0.75,
  minDimension: MIN_MAZE_DIMENSION,
  maxDimension: MAX_MAZE_DIMENSION,
  baseBraidFactor: 0.0,
  maxBraidFactor: 0.34,
  braidHalfSaturationLevels: 18,
  braidPrecision: 10000,
});

export const DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS = Object.freeze({
  [COLLECTIBLE_TYPES.SOUL_SHARDS]: Object.freeze({
    base: 6,
    growth: 4.5,
    min: 5,
    max: 32,
  }),
  [COLLECTIBLE_TYPES.HEALTH_CAPSULE]: Object.freeze({
    base: 2,
    growth: 2.0,
    min: 2,
    max: 11,
  }),
  [KEYCARD_COLLECTIBLE_TYPE]: Object.freeze({
    base: 2,
    growth: 1.5,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: Object.freeze({
    base: 2,
    growth: 1.5,
    min: 2,
    max: 8,
  }),
  [COLLECTIBLE_TYPES.ENERGY_CELL]: Object.freeze({
    base: 2,
    growth: 1.6,
    min: 2,
    max: 8,
  }),
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: Object.freeze({
    base: 2,
    growth: 1.2,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: Object.freeze({
    base: 2,
    growth: 1.2,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.WARDING_CHARM]: Object.freeze({
    base: 2,
    growth: 1.1,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: Object.freeze({
    base: 2,
    growth: 1.1,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: Object.freeze({
    base: 2,
    growth: 1.2,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.ECHO_PULSE]: Object.freeze({
    base: 2,
    growth: 1.2,
    min: 2,
    max: 6,
  }),
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: Object.freeze({
    base: 2,
    growth: 1.2,
    min: 2,
    max: 6,
  }),
});

export const DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG = Object.freeze({
  optionalPickCount: OPTIONAL_COLLECTIBLE_PICK_COUNT,
  soulShardsBase:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.SOUL_SHARDS].base,
  soulShardsGrowth:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.SOUL_SHARDS].growth,
  soulShardsMin:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.SOUL_SHARDS].min,
  soulShardsMax:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.SOUL_SHARDS].max,
  healthCapsuleBase:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.HEALTH_CAPSULE]
      .base,
  healthCapsuleGrowth:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.HEALTH_CAPSULE]
      .growth,
  healthCapsuleMin:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.HEALTH_CAPSULE].min,
  healthCapsuleMax:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.HEALTH_CAPSULE].max,
  keycardBase: DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[KEYCARD_COLLECTIBLE_TYPE].base,
  keycardGrowth:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[KEYCARD_COLLECTIBLE_TYPE].growth,
  keycardMin: DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[KEYCARD_COLLECTIBLE_TYPE].min,
  keycardMax: DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[KEYCARD_COLLECTIBLE_TYPE].max,
  echoRevealBase:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.ECHO_REVEAL].base,
  echoRevealGrowth:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.ECHO_REVEAL].growth,
  echoRevealMin:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.ECHO_REVEAL].min,
  echoRevealMax:
    DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[COLLECTIBLE_TYPES.ECHO_REVEAL].max,
  optionalDefaultBase: 2,
  optionalDefaultGrowth: 1.2,
  optionalDefaultMin: 2,
  optionalDefaultMax: 6,
  areaExponent: 0.72,
  maxAreaScale: 7.5,
  quantityVariance: 0.14,
});

export function resolveMazeProgressionConfig(overrides = {}) {
  const src = overrides && typeof overrides === 'object' ? overrides : {};

  const minDimension = normalizeDimension(
    src.minDimension,
    DEFAULT_MAZE_PROGRESSION_CONFIG.minDimension,
    { min: MIN_MAZE_DIMENSION, max: MAX_MAZE_DIMENSION }
  );
  const rawMax =
    Number.isFinite(src.maxDimension) && src.maxDimension >= minDimension
      ? Math.floor(src.maxDimension)
      : DEFAULT_MAZE_PROGRESSION_CONFIG.maxDimension;
  const maxOddRaw =
    rawMax % 2 === 0 ? Math.max(minDimension, rawMax - 1) : rawMax;
  const maxDimension = Math.max(
    minDimension,
    Math.min(MAX_MAZE_DIMENSION, maxOddRaw)
  );

  const baseDimension = normalizeDimension(
    src.baseDimension,
    DEFAULT_MAZE_PROGRESSION_CONFIG.baseDimension,
    { min: minDimension, max: maxDimension }
  );

  const rawStep =
    Number.isFinite(src.dimensionStep) && src.dimensionStep >= 2
      ? Math.floor(src.dimensionStep)
      : DEFAULT_MAZE_PROGRESSION_CONFIG.dimensionStep;
  const dimensionStep = rawStep % 2 === 0 ? rawStep : rawStep + 1;

  const dimensionExponent =
    typeof src.dimensionExponent === 'number' &&
    Number.isFinite(src.dimensionExponent) &&
    src.dimensionExponent > 0
      ? src.dimensionExponent
      : DEFAULT_MAZE_PROGRESSION_CONFIG.dimensionExponent;

  const baseBraidFactor = normalizeBraidFactor(
    src.baseBraidFactor,
    DEFAULT_MAZE_PROGRESSION_CONFIG.baseBraidFactor,
    { min: MIN_BRAID_FACTOR, max: MAX_BRAID_FACTOR }
  );

  const maxBraidFactor = normalizeBraidFactor(
    src.maxBraidFactor,
    DEFAULT_MAZE_PROGRESSION_CONFIG.maxBraidFactor,
    { min: baseBraidFactor, max: MAX_BRAID_FACTOR }
  );

  const braidHalfSaturationLevels =
    typeof src.braidHalfSaturationLevels === 'number' &&
    Number.isFinite(src.braidHalfSaturationLevels) &&
    src.braidHalfSaturationLevels > 0
      ? src.braidHalfSaturationLevels
      : DEFAULT_MAZE_PROGRESSION_CONFIG.braidHalfSaturationLevels;

  const braidPrecision =
    Number.isInteger(src.braidPrecision) && src.braidPrecision >= 10
      ? src.braidPrecision
      : DEFAULT_MAZE_PROGRESSION_CONFIG.braidPrecision;

  return {
    baseDimension,
    dimensionStep,
    dimensionExponent,
    minDimension,
    maxDimension,
    baseBraidFactor,
    maxBraidFactor,
    braidHalfSaturationLevels,
    braidPrecision,
  };
}

export function resolveCollectibleProgressionConfig(overrides = {}) {
  const base = DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG;
  if (!overrides || typeof overrides !== 'object') {
    return base;
  }

  const pickInt = (key, fallback, minVal = 0, maxVal = 50) => {
    const num = Number(overrides[key]);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(minVal, Math.min(maxVal, Math.floor(num)));
  };
  const pickFloat = (key, fallback, minVal = 0, maxVal = 20) => {
    const num = Number(overrides[key]);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(minVal, Math.min(maxVal, num));
  };

  return {
    ...base,
    optionalPickCount: pickInt(
      'optionalPickCount',
      base.optionalPickCount,
      0,
      OPTIONAL_COLLECTIBLE_CATEGORIES.length
    ),
    soulShardsBase: pickFloat('soulShardsBase', base.soulShardsBase, 1, 20),
    soulShardsGrowth: pickFloat(
      'soulShardsGrowth',
      base.soulShardsGrowth,
      0,
      20
    ),
    soulShardsMin: pickInt('soulShardsMin', base.soulShardsMin, 1, 30),
    soulShardsMax: pickInt('soulShardsMax', base.soulShardsMax, 1, 60),
    healthCapsuleBase: pickFloat(
      'healthCapsuleBase',
      base.healthCapsuleBase,
      1,
      15
    ),
    healthCapsuleGrowth: pickFloat(
      'healthCapsuleGrowth',
      base.healthCapsuleGrowth,
      0,
      15
    ),
    healthCapsuleMin: pickInt('healthCapsuleMin', base.healthCapsuleMin, 1, 20),
    healthCapsuleMax: pickInt('healthCapsuleMax', base.healthCapsuleMax, 1, 40),
    keycardBase: pickFloat('keycardBase', base.keycardBase, 1, 10),
    keycardGrowth: pickFloat('keycardGrowth', base.keycardGrowth, 0, 10),
    keycardMin: pickInt('keycardMin', base.keycardMin, 1, 12),
    keycardMax: pickInt('keycardMax', base.keycardMax, 1, 16),
    echoRevealBase: pickFloat('echoRevealBase', base.echoRevealBase, 1, 12),
    echoRevealGrowth: pickFloat(
      'echoRevealGrowth',
      base.echoRevealGrowth,
      0,
      12
    ),
    echoRevealMin: pickInt('echoRevealMin', base.echoRevealMin, 1, 12),
    echoRevealMax: pickInt('echoRevealMax', base.echoRevealMax, 1, 24),
    optionalDefaultBase: pickFloat(
      'optionalDefaultBase',
      base.optionalDefaultBase,
      1,
      10
    ),
    optionalDefaultGrowth: pickFloat(
      'optionalDefaultGrowth',
      base.optionalDefaultGrowth,
      0,
      10
    ),
    optionalDefaultMin: pickInt(
      'optionalDefaultMin',
      base.optionalDefaultMin,
      1,
      12
    ),
    optionalDefaultMax: pickInt(
      'optionalDefaultMax',
      base.optionalDefaultMax,
      1,
      24
    ),
    areaExponent: pickFloat('areaExponent', base.areaExponent, 0.25, 1.5),
    maxAreaScale: pickFloat('maxAreaScale', base.maxAreaScale, 1, 20),
    quantityVariance: pickFloat('quantityVariance', base.quantityVariance, 0, 0.5),
  };
}

export function isValidLevel(level) {
  if (typeof level === 'number') {
    return Number.isInteger(level) && level >= 1;
  }
  if (typeof level === 'string' && level.trim() !== '') {
    const num = Number(level);
    return Number.isInteger(num) && num >= 1;
  }
  return false;
}

export function normalizeLevel(level, fallback = DEFAULT_INITIAL_LEVEL) {
  const num = Number(level);
  if (!Number.isFinite(num) || num < 1) {
    return fallback;
  }
  return Math.floor(num);
}

export function normalizeBaseSeed(seed) {
  if (seed === undefined || seed === null || seed === '') {
    return INITIAL_BASE_SEED;
  }
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed >>> 0 || 1;
  }
  return hashSeed(seed);
}

export function getNextLevel(level) {
  return normalizeLevel(level) + 1;
}

export function getLevelSeed(
  level = DEFAULT_INITIAL_LEVEL,
  baseSeed = INITIAL_BASE_SEED
) {
  const normLevel = normalizeLevel(level);
  const normBase = normalizeBaseSeed(baseSeed);

  if (normLevel === 1) {
    return normBase;
  }

  return hashSeed(`level:${normLevel}:base:${normBase}`);
}

export function calculateMazeDimensionsForLevel(
  level = DEFAULT_INITIAL_LEVEL,
  progressionConfig = DEFAULT_MAZE_PROGRESSION_CONFIG
) {
  const normLevel = normalizeLevel(level);
  const cfg = resolveMazeProgressionConfig(progressionConfig);
  const delta = Math.max(0, normLevel - 1);
  const growth = Math.floor(Math.pow(delta, cfg.dimensionExponent));
  const rawDim = Number.isFinite(growth)
    ? cfg.baseDimension + cfg.dimensionStep * growth
    : cfg.maxDimension;
  const capped = Math.min(cfg.maxDimension, Math.floor(rawDim));

  const dim = normalizeDimension(capped, cfg.baseDimension, {
    min: cfg.minDimension,
    max: cfg.maxDimension,
  });

  return {
    rows: dim,
    cols: dim,
  };
}

export function calculateBraidFactorForLevel(
  level = DEFAULT_INITIAL_LEVEL,
  progressionConfig = DEFAULT_MAZE_PROGRESSION_CONFIG
) {
  const normLevel = normalizeLevel(level);
  const cfg = resolveMazeProgressionConfig(progressionConfig);
  const delta = Math.max(0, normLevel - 1);
  if (delta === 0) {
    return cfg.baseBraidFactor;
  }

  const saturation = delta / (delta + cfg.braidHalfSaturationLevels);
  const rawBraid =
    cfg.baseBraidFactor +
    (cfg.maxBraidFactor - cfg.baseBraidFactor) * saturation;
  const rounded =
    Math.round(rawBraid * cfg.braidPrecision) / cfg.braidPrecision;

  return normalizeBraidFactor(rounded, cfg.baseBraidFactor, {
    min: cfg.baseBraidFactor,
    max: cfg.maxBraidFactor,
  });
}

function getCollectibleCategoryBounds(type, cfg) {
  if (type === COLLECTIBLE_TYPES.SOUL_SHARDS) {
    return {
      base: cfg.soulShardsBase,
      growth: cfg.soulShardsGrowth,
      min: cfg.soulShardsMin,
      max: cfg.soulShardsMax,
    };
  }
  if (type === COLLECTIBLE_TYPES.HEALTH_CAPSULE) {
    return {
      base: cfg.healthCapsuleBase,
      growth: cfg.healthCapsuleGrowth,
      min: cfg.healthCapsuleMin,
      max: cfg.healthCapsuleMax,
    };
  }
  if (type === KEYCARD_COLLECTIBLE_TYPE) {
    return {
      base: cfg.keycardBase,
      growth: cfg.keycardGrowth,
      min: cfg.keycardMin,
      max: cfg.keycardMax,
    };
  }
  if (type === COLLECTIBLE_TYPES.ECHO_REVEAL) {
    return {
      base: cfg.echoRevealBase,
      growth: cfg.echoRevealGrowth,
      min: cfg.echoRevealMin,
      max: cfg.echoRevealMax,
    };
  }
  const preset = DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS[type];
  if (preset) {
    return {
      base: preset.base,
      growth: preset.growth,
      min: preset.min,
      max: preset.max,
    };
  }
  return {
    base: cfg.optionalDefaultBase,
    growth: cfg.optionalDefaultGrowth,
    min: cfg.optionalDefaultMin,
    max: cfg.optionalDefaultMax,
  };
}

function computeScaledMazeAreaRatio(
  dimensions,
  cfg = DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG,
  mazeCfg = DEFAULT_MAZE_PROGRESSION_CONFIG
) {
  const rows = Number.isInteger(dimensions?.rows)
    ? dimensions.rows
    : mazeCfg.baseDimension;
  const cols = Number.isInteger(dimensions?.cols)
    ? dimensions.cols
    : mazeCfg.baseDimension;
  const baseArea = mazeCfg.baseDimension * mazeCfg.baseDimension;
  const rawAreaRatio = (rows * cols) / Math.max(1, baseArea);
  return Math.min(
    cfg.maxAreaScale,
    Math.max(1, Math.pow(Math.max(1, rawAreaRatio), cfg.areaExponent))
  );
}

/**
 * Deterministically selects the active collectible categories for a level:
 *   - All 4 permanent categories (`soul_shards`, `health_capsule`, `resonance_keycard`, `echo_reveal`)
 *   - 4 unique optional categories sampled without replacement from the 8 optional pool
 */
export function selectCollectibleCategoriesForLevel({
  level = DEFAULT_INITIAL_LEVEL,
  seed = INITIAL_BASE_SEED,
  progressionConfig = DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG,
} = {}) {
  const normLevel = normalizeLevel(level);
  const cfg = resolveCollectibleProgressionConfig(progressionConfig);
  const pickCount = Math.max(
    0,
    Math.min(OPTIONAL_COLLECTIBLE_CATEGORIES.length, cfg.optionalPickCount)
  );
  const selectionSeed = `collectible-selection:level:${normLevel}:seed:${String(seed)}`;
  const rng = createRng(selectionSeed);

  const shuffledOptional = shuffleWithRng(
    [...OPTIONAL_COLLECTIBLE_CATEGORIES],
    rng
  );
  const selectedOptional = shuffledOptional.slice(0, pickCount);
  const permanentCategories = [...PERMANENT_COLLECTIBLE_CATEGORIES];
  const activeCategories = [...permanentCategories, ...selectedOptional];

  return {
    level: normLevel,
    selectionSeed,
    permanentCategories,
    optionalPool: [...OPTIONAL_COLLECTIBLE_CATEGORIES],
    selectedOptional,
    activeCategories,
  };
}

/**
 * Computes deterministic, area-scaled collectible spawn quantities for each
 * active category on the given level.
 */
export function allocateCollectibleQuantitiesForLevel({
  level = DEFAULT_INITIAL_LEVEL,
  seed = INITIAL_BASE_SEED,
  dimensions = null,
  activeCategories = null,
  objectivesEnabled = true,
  progressionConfig = DEFAULT_MAZE_PROGRESSION_CONFIG,
  collectibleConfig = DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG,
} = {}) {
  const normLevel = normalizeLevel(level);
  const mazeCfg = resolveMazeProgressionConfig(progressionConfig);
  const colCfg = resolveCollectibleProgressionConfig(collectibleConfig);
  const dims =
    dimensions && dimensions.rows && dimensions.cols
      ? dimensions
      : calculateMazeDimensionsForLevel(normLevel, mazeCfg);

  const selection =
    Array.isArray(activeCategories) && activeCategories.length > 0
      ? {
          level: normLevel,
          selectionSeed: `collectible-selection:level:${normLevel}:seed:${String(seed)}`,
          permanentCategories: [...PERMANENT_COLLECTIBLE_CATEGORIES],
          optionalPool: [...OPTIONAL_COLLECTIBLE_CATEGORIES],
          selectedOptional: activeCategories.filter((c) =>
            OPTIONAL_COLLECTIBLE_CATEGORIES.includes(c)
          ),
          activeCategories: [...activeCategories],
        }
      : selectCollectibleCategoriesForLevel({
          level: normLevel,
          seed,
          progressionConfig: colCfg,
        });

  const areaScale = computeScaledMazeAreaRatio(dims, colCfg, mazeCfg);
  const levelProgress = Math.max(0, areaScale - 1);
  const rng = createRng(
    `collectible-allocation:level:${normLevel}:seed:${String(seed)}`
  );

  const byCategory = {};
  for (let i = 0; i < selection.activeCategories.length; i += 1) {
    const category = selection.activeCategories[i];
    if (category === KEYCARD_COLLECTIBLE_TYPE && !objectivesEnabled) {
      byCategory[category] = 0;
      continue;
    }

    const bounds = getCollectibleCategoryBounds(category, colCfg);
    const variance =
      colCfg.quantityVariance > 0
        ? 1 + (rng() * 2 - 1) * colCfg.quantityVariance
        : 1;
    const rawCount =
      (bounds.base + levelProgress * bounds.growth) * variance;
    const clamped = Math.max(
      bounds.min,
      Math.min(bounds.max, Math.round(rawCount))
    );
    byCategory[category] = clamped;
  }

  let totalNonKeycardItems = 0;
  let totalAllCollectibles = 0;
  for (let i = 0; i < selection.activeCategories.length; i += 1) {
    const category = selection.activeCategories[i];
    const count = byCategory[category] || 0;
    totalAllCollectibles += count;
    if (category !== KEYCARD_COLLECTIBLE_TYPE) {
      totalNonKeycardItems += count;
    }
  }

  return {
    level: normLevel,
    dimensions: dims,
    areaScale: Math.round(areaScale * 1000) / 1000,
    objectivesEnabled: Boolean(objectivesEnabled),
    selection,
    byCategory,
    keycardCount: byCategory[KEYCARD_COLLECTIBLE_TYPE] || 0,
    totalNonKeycardItems,
    totalAllCollectibles,
  };
}

/**
 * Returns the complete level configuration descriptor including maze dimensions,
 * braiding, and deterministic collectible selection/allocation budgets.
 */
export function getLevelConfig(
  level = DEFAULT_INITIAL_LEVEL,
  baseSeed = INITIAL_BASE_SEED,
  progressionConfig = DEFAULT_MAZE_PROGRESSION_CONFIG
) {
  const normalizedLevel = normalizeLevel(level);
  const normalizedBase = normalizeBaseSeed(baseSeed);
  const resolvedConfig = resolveMazeProgressionConfig(progressionConfig);
  const seed = getLevelSeed(normalizedLevel, normalizedBase);
  const dimensions = calculateMazeDimensionsForLevel(
    normalizedLevel,
    resolvedConfig
  );
  const braidFactor = calculateBraidFactorForLevel(
    normalizedLevel,
    resolvedConfig
  );

  const collectibleConfigOverrides =
    progressionConfig?.collectibles &&
    typeof progressionConfig.collectibles === 'object'
      ? progressionConfig.collectibles
      : progressionConfig;
  const collectibles = allocateCollectibleQuantitiesForLevel({
    level: normalizedLevel,
    seed,
    dimensions,
    objectivesEnabled: progressionConfig?.objectivesEnabled !== false,
    progressionConfig: resolvedConfig,
    collectibleConfig: collectibleConfigOverrides,
  });

  return {
    level: normalizedLevel,
    currentLevel: normalizedLevel,
    seed,
    baseSeed: normalizedBase,
    rows: dimensions.rows,
    cols: dimensions.cols,
    dimensions,
    braidFactor,
    maxDimension: resolvedConfig.maxDimension,
    mazeAreaScale: collectibles.areaScale,
    collectibles,
  };
}
