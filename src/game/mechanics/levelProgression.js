/**
 * Pure level-based maze progression helpers for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/mechanics/levelProgression.js,
 * retaining only level normalization, deterministic level-seed derivation,
 * progressive odd maze dimension scaling, and braid factor progression.
 * Gameplay entity budgets (hazards, collectibles, enemies, hiding spots) are
 * intentionally excluded in this milestone.
 */

import { hashSeed } from '../../utils/rng';
import {
  DEFAULT_BASE_MAZE_DIMENSION,
  MAX_BRAID_FACTOR,
  MAX_MAZE_DIMENSION,
  MIN_BRAID_FACTOR,
  MIN_MAZE_DIMENSION,
  normalizeBraidFactor,
  normalizeDimension,
} from '../generation/mazeConfig';

export const DEFAULT_INITIAL_LEVEL = 1;
export const INITIAL_BASE_SEED = 409217;

/**
 * Progressive maze sizing and braiding parameters matching the web reference:
 *
 * Dimensions:
 *   dim(level) = normalizeDimension(
 *     baseDimension + dimensionStep * Math.floor(Math.pow(level - 1, dimensionExponent)),
 *     baseDimension,
 *     { min: minDimension, max: maxDimension }
 *   )
 *   - Level 1: 13x13
 *   - Level 6: 19x19
 *   - Level 12: 25x25
 *   - Level 25: 33x33
 *   - Levels 88+: capped at maxDimension = 51 (51x51)
 *
 * Braiding:
 *   braidFactor(level) = round4(
 *     baseBraidFactor + (maxBraidFactor - baseBraidFactor) * ((level - 1) / ((level - 1) + braidHalfSaturationLevels))
 *   )
 *   - Level 1: 0.0000
 *   - Asymptotically approaches maxBraidFactor (0.34 <= MAX_BRAID_FACTOR = 0.35)
 */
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
  const maxOddRaw = rawMax % 2 === 0 ? Math.max(minDimension, rawMax - 1) : rawMax;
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
    return (seed >>> 0) || 1;
  }
  return hashSeed(seed);
}

export function getNextLevel(level) {
  return normalizeLevel(level) + 1;
}

/**
 * Deterministically derives a reproducible generation seed for a given level
 * and base seed. Level 1 preserves the normalized base seed directly.
 */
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

/**
 * Calculates progressive odd maze dimensions `{ rows, cols }` for `level`.
 */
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

/**
 * Calculates progressive `braidFactor` in `[MIN_BRAID_FACTOR, MAX_BRAID_FACTOR]`.
 */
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
    cfg.baseBraidFactor + (cfg.maxBraidFactor - cfg.baseBraidFactor) * saturation;
  const rounded = Math.round(rawBraid * cfg.braidPrecision) / cfg.braidPrecision;

  return normalizeBraidFactor(rounded, cfg.baseBraidFactor, {
    min: cfg.baseBraidFactor,
    max: cfg.maxBraidFactor,
  });
}

/**
 * Returns the pure maze-generation level configuration descriptor.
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
  const dimensions = calculateMazeDimensionsForLevel(normalizedLevel, resolvedConfig);
  const braidFactor = calculateBraidFactorForLevel(normalizedLevel, resolvedConfig);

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
  };
}
