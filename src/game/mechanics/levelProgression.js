/**
 * Pure level-based maze & collectible progression helpers for THE ABYSS Android.
 *
 * Ported from `reference/web-collectibles/source/src/game/mechanics/levelProgression.js`
 * with exact parity for deterministic level sizing, braiding factor,
 * 4-permanent + 4-of-8-optional collectible category selection, and tiered
 * capacity-capped collectible quantity allocation.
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

/**
 * Level-aware and maze-size-aware quantity ranges for all 12 collectible categories.
 * Exact parity with `reference/web-collectibles/source/src/game/mechanics/levelProgression.js`.
 */
export const DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS = Object.freeze({
  [COLLECTIBLE_TYPES.SOUL_SHARDS]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 5, min: 6, max: 10 }),
    Object.freeze({ minLevel: 6, maxLevel: 10, min: 8, max: 14 }),
    Object.freeze({ minLevel: 11, maxLevel: 20, min: 10, max: 16 }),
    Object.freeze({ minLevel: 21, maxLevel: Infinity, min: 12, max: 22 }),
  ]),
  [COLLECTIBLE_TYPES.HEALTH_CAPSULE]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 10, min: 1, max: 2 }),
    Object.freeze({ minLevel: 11, maxLevel: 25, min: 2, max: 3 }),
    Object.freeze({ minLevel: 26, maxLevel: Infinity, min: 2, max: 4 }),
  ]),
  [KEYCARD_COLLECTIBLE_TYPE]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 4, min: 2, max: 2 }),
    Object.freeze({ minLevel: 5, maxLevel: 9, min: 2, max: 3 }),
    Object.freeze({ minLevel: 10, maxLevel: 14, min: 3, max: 3 }),
    Object.freeze({ minLevel: 15, maxLevel: 19, min: 3, max: 4 }),
    Object.freeze({ minLevel: 20, maxLevel: 24, min: 4, max: 4 }),
    Object.freeze({ minLevel: 25, maxLevel: 49, min: 4, max: 5 }),
    Object.freeze({ minLevel: 50, maxLevel: Infinity, min: 5, max: 6 }),
  ]),
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 10, min: 1, max: 2 }),
    Object.freeze({ minLevel: 11, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.ENERGY_CELL]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 10, min: 1, max: 2 }),
    Object.freeze({ minLevel: 11, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 15, min: 1, max: 2 }),
    Object.freeze({ minLevel: 16, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 10, min: 1, max: 2 }),
    Object.freeze({ minLevel: 11, maxLevel: Infinity, min: 2, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.WARDING_CHARM]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 12, min: 1, max: 2 }),
    Object.freeze({ minLevel: 13, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 12, min: 1, max: 2 }),
    Object.freeze({ minLevel: 13, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 12, min: 1, max: 2 }),
    Object.freeze({ minLevel: 13, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.ECHO_PULSE]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 12, min: 1, max: 2 }),
    Object.freeze({ minLevel: 13, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: Object.freeze([
    Object.freeze({ minLevel: 1, maxLevel: 15, min: 1, max: 2 }),
    Object.freeze({ minLevel: 16, maxLevel: Infinity, min: 1, max: 3 }),
  ]),
});

export const DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG = Object.freeze({
  permanentCategories: PERMANENT_COLLECTIBLE_CATEGORIES,
  optionalCategories: OPTIONAL_COLLECTIBLE_CATEGORIES,
  optionalSelectionCount: OPTIONAL_COLLECTIBLE_PICK_COUNT,
  forcedOptionalCategories: null,
  quantitySettings: DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS,
  perCategoryQuantities: null,
  maxTotalCollectibleItems: 64,
  maxWalkableOccupancyRatio: 0.44,
  maxKeycards: 8,
  maxKeycardWalkableRatio: 0.25,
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
  const src = overrides && typeof overrides === 'object' ? overrides : {};
  const allowEmpty = Boolean(src.allowEmpty);

  const rawPermanent =
    Array.isArray(src.permanentCategories) &&
    (allowEmpty || src.permanentCategories.length > 0)
      ? src.permanentCategories
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.permanentCategories;
  const permanentCategories = Array.from(
    new Set(
      rawPermanent.filter((c) => typeof c === 'string' && c.trim().length > 0)
    )
  );
  const permanentSet = new Set(permanentCategories);

  const rawOptional =
    Array.isArray(src.optionalCategories) &&
    (allowEmpty || src.optionalCategories.length > 0)
      ? src.optionalCategories
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.optionalCategories;
  const optionalCategories = Array.from(
    new Set(
      rawOptional.filter(
        (c) => typeof c === 'string' && c.trim().length > 0 && !permanentSet.has(c)
      )
    )
  );

  const requestedCount = Number.isFinite(src.optionalSelectionCount)
    ? Math.floor(src.optionalSelectionCount)
    : Number.isFinite(src.optionalPickCount)
      ? Math.floor(src.optionalPickCount)
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.optionalSelectionCount;
  const optionalSelectionCount = Math.max(
    0,
    Math.min(optionalCategories.length, requestedCount)
  );

  const optionalSet = new Set(optionalCategories);
  const forcedOptionalCategories = Array.isArray(src.forcedOptionalCategories)
    ? Array.from(
        new Set(
          src.forcedOptionalCategories.filter(
            (c) => typeof c === 'string' && optionalSet.has(c)
          )
        )
      )
    : null;

  const quantitySettings =
    src.quantitySettings && typeof src.quantitySettings === 'object'
      ? { ...DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS, ...src.quantitySettings }
      : DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS;

  const perCategoryQuantities =
    src.perCategoryQuantities &&
    (typeof src.perCategoryQuantities === 'object' ||
      typeof src.perCategoryQuantities === 'function')
      ? src.perCategoryQuantities
      : null;

  const maxTotalCollectibleItems =
    Number.isFinite(src.maxTotalCollectibleItems) &&
    src.maxTotalCollectibleItems >= 1
      ? Math.floor(src.maxTotalCollectibleItems)
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.maxTotalCollectibleItems;

  const maxWalkableOccupancyRatio =
    typeof src.maxWalkableOccupancyRatio === 'number' &&
    Number.isFinite(src.maxWalkableOccupancyRatio) &&
    src.maxWalkableOccupancyRatio > 0 &&
    src.maxWalkableOccupancyRatio <= 1
      ? src.maxWalkableOccupancyRatio
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.maxWalkableOccupancyRatio;

  const maxKeycards =
    Number.isFinite(src.maxKeycards) && src.maxKeycards >= 1
      ? Math.floor(src.maxKeycards)
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.maxKeycards;

  const maxKeycardWalkableRatio =
    typeof src.maxKeycardWalkableRatio === 'number' &&
    Number.isFinite(src.maxKeycardWalkableRatio) &&
    src.maxKeycardWalkableRatio > 0 &&
    src.maxKeycardWalkableRatio <= 1
      ? src.maxKeycardWalkableRatio
      : DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.maxKeycardWalkableRatio;

  return {
    allowEmpty,
    permanentCategories,
    optionalCategories,
    optionalSelectionCount,
    forcedOptionalCategories,
    quantitySettings,
    perCategoryQuantities,
    maxTotalCollectibleItems,
    maxWalkableOccupancyRatio,
    maxKeycards,
    maxKeycardWalkableRatio,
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

function estimateMazeWalkableCells(rows, cols, explicitWalkableCount = null) {
  if (Number.isFinite(explicitWalkableCount) && explicitWalkableCount > 0) {
    return Math.floor(explicitWalkableCount);
  }
  const safeRows =
    Number.isFinite(rows) && rows >= 3 ? rows : DEFAULT_BASE_MAZE_DIMENSION;
  const safeCols =
    Number.isFinite(cols) && cols >= 3 ? cols : DEFAULT_BASE_MAZE_DIMENSION;
  return Math.max(1, Math.floor(((safeRows - 1) * (safeCols - 1)) / 2));
}

function resolveSeedAndLevel(params = {}) {
  const safeParams = params && typeof params === 'object' ? params : {};
  const normLevel = normalizeLevel(safeParams.level ?? DEFAULT_INITIAL_LEVEL);
  const normBaseSeed =
    safeParams.baseSeed !== undefined &&
    safeParams.baseSeed !== null &&
    safeParams.baseSeed !== ''
      ? normalizeBaseSeed(safeParams.baseSeed)
      : INITIAL_BASE_SEED;
  const hasExplicitSeed =
    safeParams.seed !== undefined &&
    safeParams.seed !== null &&
    safeParams.seed !== '';
  const resolvedSeed = hasExplicitSeed
    ? safeParams.seed
    : getLevelSeed(normLevel, normBaseSeed);

  return { safeParams, normLevel, normBaseSeed, resolvedSeed };
}

/**
 * Stage 1: Deterministically selects collectible categories for a level using an
 * isolated collectible-selection PRNG stream.
 *
 * Always includes all 4 permanent categories (`soul_shards`, `health_capsule`,
 * `resonance_keycard`, `echo_reveal`) and randomly selects 4 of 8 optional
 * categories without replacement. No unlock schedules are applied.
 */
export function selectCollectibleCategoriesForLevel(params = {}) {
  const { safeParams, normLevel, resolvedSeed } = resolveSeedAndLevel(params);
  const cfg = resolveCollectibleProgressionConfig(
    safeParams.collectibleConfig ?? safeParams.progressionConfig
  );

  const selectionSeed = `collectible-selection:level:${normLevel}:seed:${resolvedSeed}`;
  const selectionRng = createRng(selectionSeed);
  const shuffledOptionals = shuffleWithRng(cfg.optionalCategories, selectionRng);

  let selectedOptionalCategories;
  if (
    cfg.forcedOptionalCategories &&
    cfg.forcedOptionalCategories.length > 0
  ) {
    const forced = cfg.forcedOptionalCategories.slice(
      0,
      cfg.optionalSelectionCount
    );
    const forcedSet = new Set(forced);
    const remainder = shuffledOptionals.filter((c) => !forcedSet.has(c));
    selectedOptionalCategories = [...forced, ...remainder].slice(
      0,
      cfg.optionalSelectionCount
    );
  } else {
    selectedOptionalCategories = shuffledOptionals.slice(
      0,
      cfg.optionalSelectionCount
    );
  }

  const selectedOptionalSet = new Set(selectedOptionalCategories);
  const unselectedOptionalCategories = cfg.optionalCategories.filter(
    (c) => !selectedOptionalSet.has(c)
  );

  const selectedCategories = [
    ...cfg.permanentCategories,
    ...selectedOptionalCategories,
  ];
  const selectedItemCategories = selectedCategories.filter(
    (c) => c !== KEYCARD_COLLECTIBLE_TYPE
  );

  return {
    level: normLevel,
    seed: resolvedSeed,
    selectionSeed,
    permanentCategories: [...cfg.permanentCategories],
    optionalCategoriesPool: [...cfg.optionalCategories],
    selectedOptionalCategories,
    unselectedOptionalCategories,
    selectedCategories,
    selectedItemCategories,
    keycardSelected: cfg.permanentCategories.includes(KEYCARD_COLLECTIBLE_TYPE),
    totalAvailableCategories:
      cfg.permanentCategories.length + cfg.optionalCategories.length,
    activeCategoryCount: selectedCategories.length,
  };
}

function normalizeQuantityRange(rawRange, fallbackMin = 1, fallbackMax = 2) {
  if (Number.isFinite(rawRange)) {
    const val = Math.max(0, Math.floor(rawRange));
    return { min: val, max: val };
  }
  if (rawRange && typeof rawRange === 'object') {
    const min = Number.isFinite(rawRange.min)
      ? Math.max(0, Math.floor(rawRange.min))
      : fallbackMin;
    const rawMax = Number.isFinite(rawRange.max)
      ? Math.max(min, Math.floor(rawRange.max))
      : Math.max(min, fallbackMax);
    return { min, max: rawMax };
  }
  return { min: fallbackMin, max: Math.max(fallbackMin, fallbackMax) };
}

function getEffectiveScaleLevel(normLevel, rows, cols) {
  if (!Number.isFinite(rows) || !Number.isFinite(cols)) {
    return normLevel;
  }
  const area = rows * cols;
  if (area <= DEFAULT_BASE_MAZE_DIMENSION * DEFAULT_BASE_MAZE_DIMENSION) {
    return Math.min(normLevel, 5);
  }
  if (area <= 289) return Math.min(normLevel, 10);
  if (area <= 625) return Math.min(normLevel, 20);
  return normLevel;
}

function resolveCategoryRangeForLevel(category, effectiveLevel, cfg, context) {
  if (cfg.perCategoryQuantities) {
    const rawOverride =
      typeof cfg.perCategoryQuantities === 'function'
        ? cfg.perCategoryQuantities(category, context)
        : cfg.perCategoryQuantities[category];
    if (rawOverride !== undefined && rawOverride !== null) {
      return normalizeQuantityRange(rawOverride, 1, 2);
    }
  }

  const schedule = cfg.quantitySettings?.[category];
  if (Array.isArray(schedule) && schedule.length > 0) {
    for (let i = 0; i < schedule.length; i += 1) {
      const tier = schedule[i];
      if (!tier) continue;
      const minL = Number.isFinite(tier.minLevel) ? tier.minLevel : 1;
      const maxL =
        tier.maxLevel === Infinity || Number.isFinite(tier.maxLevel)
          ? tier.maxLevel
          : Infinity;
      if (effectiveLevel >= minL && effectiveLevel <= maxL) {
        return normalizeQuantityRange(tier, 1, 2);
      }
    }
    return normalizeQuantityRange(schedule[schedule.length - 1], 1, 2);
  }

  if (schedule && typeof schedule === 'object') {
    return normalizeQuantityRange(schedule, 1, 2);
  }

  return category === COLLECTIBLE_TYPES.SOUL_SHARDS
    ? { min: 6, max: 10 }
    : { min: 1, max: 2 };
}

/**
 * Stage 2: Deterministically allocates level-aware & maze-size-aware quantities
 * for each selected category using an isolated collectible-allocation PRNG stream.
 */
export function allocateCollectibleQuantitiesForLevel(params = {}) {
  const { safeParams, normLevel, resolvedSeed } = resolveSeedAndLevel(params);
  const cfg = resolveCollectibleProgressionConfig(
    safeParams.collectibleConfig ?? safeParams.progressionConfig
  );

  const rows = safeParams.rows ?? safeParams.dimensions?.rows;
  const cols = safeParams.cols ?? safeParams.dimensions?.cols;

  const selection =
    safeParams.selection &&
    Array.isArray(safeParams.selection.selectedCategories) &&
    Array.isArray(safeParams.selection.selectedItemCategories)
      ? safeParams.selection
      : selectCollectibleCategoriesForLevel({
          level: normLevel,
          baseSeed: safeParams.baseSeed,
          seed: resolvedSeed,
          collectibleConfig: cfg,
        });

  const allocationSeed = `collectible-allocation:level:${normLevel}:seed:${resolvedSeed}`;
  const allocationRng = createRng(allocationSeed);

  const effectiveLevel = getEffectiveScaleLevel(normLevel, rows, cols);

  const categoryQuantities = {};
  const categoryRanges = {};
  const itemQuantities = {};
  let keycardCount = 0;

  for (let i = 0; i < selection.selectedCategories.length; i += 1) {
    const category = selection.selectedCategories[i];
    const range = resolveCategoryRangeForLevel(category, effectiveLevel, cfg, {
      level: normLevel,
      effectiveLevel,
      seed: resolvedSeed,
      rows,
      cols,
      walkableCount: safeParams.walkableCount,
    });
    categoryRanges[category] = range;

    const rolled =
      range.max <= range.min
        ? range.min
        : range.min + Math.floor(allocationRng() * (range.max - range.min + 1));

    if (
      category === KEYCARD_COLLECTIBLE_TYPE &&
      safeParams.objectivesEnabled === false
    ) {
      categoryQuantities[category] = 0;
      keycardCount = 0;
      continue;
    }

    categoryQuantities[category] = rolled;
    if (category === KEYCARD_COLLECTIBLE_TYPE) {
      keycardCount = rolled;
    } else {
      itemQuantities[category] = rolled;
    }
  }

  const estimatedWalkable = estimateMazeWalkableCells(
    rows,
    cols,
    safeParams.walkableCount
  );
  const keycardPreCapCount = keycardCount;
  const hasExplicitKeycardOverride = Boolean(
    cfg.perCategoryQuantities &&
      (typeof cfg.perCategoryQuantities === 'function'
        ? cfg.perCategoryQuantities(KEYCARD_COLLECTIBLE_TYPE, {
            level: normLevel,
            effectiveLevel,
            seed: resolvedSeed,
            rows,
            cols,
            walkableCount: safeParams.walkableCount,
          }) !== undefined
        : cfg.perCategoryQuantities[KEYCARD_COLLECTIBLE_TYPE] !== undefined &&
          cfg.perCategoryQuantities[KEYCARD_COLLECTIBLE_TYPE] !== null)
  );
  const keycardCapacityCap = Math.max(
    estimatedWalkable >= 4 ? 1 : 0,
    Math.min(
      cfg.maxKeycards,
      Math.floor(estimatedWalkable * cfg.maxKeycardWalkableRatio)
    )
  );
  let wasKeycardCapacityCapped = false;
  if (
    safeParams.objectivesEnabled !== false &&
    !hasExplicitKeycardOverride &&
    selection.keycardSelected &&
    keycardCount > keycardCapacityCap
  ) {
    keycardCount = keycardCapacityCap;
    categoryQuantities[KEYCARD_COLLECTIBLE_TYPE] = keycardCount;
    wasKeycardCapacityCapped = true;
  }

  if (
    safeParams.objectivesEnabled !== false &&
    hasExplicitKeycardOverride &&
    selection.keycardSelected &&
    keycardCount > Math.max(0, estimatedWalkable - 2)
  ) {
    keycardCount = Math.max(0, estimatedWalkable - 2);
    categoryQuantities[KEYCARD_COLLECTIBLE_TYPE] = keycardCount;
    wasKeycardCapacityCapped = true;
  }

  const occupancyCap =
    cfg.allowEmpty && selection.selectedItemCategories.length === 0
      ? 0
      : Math.max(
          selection.selectedItemCategories.length,
          Math.floor(estimatedWalkable * cfg.maxWalkableOccupancyRatio)
        );
  const totalItemCap = Math.min(cfg.maxTotalCollectibleItems, occupancyCap);

  let preCapItemTotal = 0;
  for (let i = 0; i < selection.selectedItemCategories.length; i += 1) {
    preCapItemTotal += itemQuantities[selection.selectedItemCategories[i]] || 0;
  }

  let plannedItemTotal = preCapItemTotal;
  let wasCapacityCapped = false;

  if (plannedItemTotal > totalItemCap) {
    wasCapacityCapped = true;
    const shardType = COLLECTIBLE_TYPES.SOUL_SHARDS;
    const shardMinFloor = Math.min(
      itemQuantities[shardType] || 0,
      Math.max(1, Math.min(6, Math.floor(totalItemCap * 0.35)))
    );

    while (
      plannedItemTotal > totalItemCap &&
      (itemQuantities[shardType] || 0) > shardMinFloor
    ) {
      itemQuantities[shardType] -= 1;
      categoryQuantities[shardType] = itemQuantities[shardType];
      plannedItemTotal -= 1;
    }

    const nonShardTypes = selection.selectedItemCategories.filter(
      (c) => c !== shardType
    );
    let guard = plannedItemTotal;
    while (plannedItemTotal > totalItemCap && guard > 0) {
      let trimmed = false;
      for (
        let i = nonShardTypes.length - 1;
        i >= 0 && plannedItemTotal > totalItemCap;
        i -= 1
      ) {
        const type = nonShardTypes[i];
        if ((itemQuantities[type] || 0) > 1) {
          itemQuantities[type] -= 1;
          categoryQuantities[type] = itemQuantities[type];
          plannedItemTotal -= 1;
          trimmed = true;
        }
      }
      if (!trimmed && (itemQuantities[shardType] || 0) > 1) {
        itemQuantities[shardType] -= 1;
        categoryQuantities[shardType] = itemQuantities[shardType];
        plannedItemTotal -= 1;
        trimmed = true;
      }
      if (!trimmed) break;
      guard -= 1;
    }
  }

  return {
    level: normLevel,
    effectiveLevel,
    seed: resolvedSeed,
    allocationSeed,
    selectedCategories: [...selection.selectedCategories],
    selectedItemCategories: [...selection.selectedItemCategories],
    selectedOptionalCategories: [...selection.selectedOptionalCategories],
    unselectedOptionalCategories: [...selection.unselectedOptionalCategories],
    categoryRanges,
    categoryQuantities,
    itemQuantities,
    keycardCount,
    keycardPreCapCount,
    keycardCapacityCap,
    wasKeycardCapacityCapped,
    totalTargetItems: plannedItemTotal,
    totalTargetCollectibles: plannedItemTotal + keycardCount,
    totalItemCap,
    preCapItemTotal,
    wasCapacityCapped,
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
    progressionConfig?.collectibles ??
    progressionConfig?.collectibleConfig ??
    progressionConfig?.collectibleProgression ??
    undefined;

  const collectibleSelection = selectCollectibleCategoriesForLevel({
    level: normalizedLevel,
    baseSeed: normalizedBase,
    seed,
    collectibleConfig: collectibleConfigOverrides,
  });
  const collectibleAllocation = allocateCollectibleQuantitiesForLevel({
    level: normalizedLevel,
    baseSeed: normalizedBase,
    seed,
    rows: dimensions.rows,
    cols: dimensions.cols,
    selection: collectibleSelection,
    objectivesEnabled: progressionConfig?.objectivesEnabled !== false,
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
    collectibleSelection,
    collectibleAllocation,
    collectibles: collectibleAllocation,
    keycardAllocation: {
      category: KEYCARD_COLLECTIBLE_TYPE,
      allocatedCount: collectibleAllocation.keycardCount,
      preCapCount: collectibleAllocation.keycardPreCapCount,
      capacityCap: collectibleAllocation.keycardCapacityCap,
      wasCapacityCapped: collectibleAllocation.wasKeycardCapacityCapped,
      range:
        collectibleAllocation.categoryRanges[KEYCARD_COLLECTIBLE_TYPE] || null,
    },
  };
}
