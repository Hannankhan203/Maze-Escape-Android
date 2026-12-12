/**
 * Canonical maze grid cell constants, dimension constraints, and odd-dimension
 * / braid-factor normalization helpers for THE ABYSS Android.
 *
 * Ported directly from reference/web-initial-3d-scene/src/game/generation/mazeConfig.js.
 * Grid dimensions are always odd integers so outer perimeter walls seal cleanly
 * and corridors alternate 1-cell walls and 1-cell pathways.
 */

export const CELL_TYPES = Object.freeze({
  PATH: 0,
  WALL: 1,
});

export const MIN_MAZE_DIMENSION = 5;
export const MAX_MAZE_DIMENSION = 51;
export const DEFAULT_BASE_MAZE_DIMENSION = 13;

export const MIN_BRAID_FACTOR = 0;
export const MAX_BRAID_FACTOR = 0.35;

export const MAZE_DIMENSION_CONSTRAINTS = Object.freeze({
  minDimension: MIN_MAZE_DIMENSION,
  maxDimension: MAX_MAZE_DIMENSION,
  baseDimension: DEFAULT_BASE_MAZE_DIMENSION,
  minBraidFactor: MIN_BRAID_FACTOR,
  maxBraidFactor: MAX_BRAID_FACTOR,
});

export const STANDARD_MAZE_CONFIG = Object.freeze({
  rows: DEFAULT_BASE_MAZE_DIMENSION,
  cols: DEFAULT_BASE_MAZE_DIMENSION,
  braidFactor: 0,
  label: 'Labyrinth Vault',
  tierName: 'Braided Vaults',
});

function toOddMinBound(value, fallback = MIN_MAZE_DIMENSION) {
  const num = Number.isFinite(value) ? Math.floor(value) : fallback;
  const bounded = Math.max(MIN_MAZE_DIMENSION, num);
  return bounded % 2 === 0 ? bounded + 1 : bounded;
}

function toOddMaxBound(value, minOdd, fallback = MAX_MAZE_DIMENSION) {
  const num = Number.isFinite(value) ? Math.floor(value) : fallback;
  const bounded = Math.max(minOdd, num);
  return bounded % 2 === 0 ? Math.max(minOdd, bounded - 1) : bounded;
}

export function normalizeDimension(
  value,
  fallback = DEFAULT_BASE_MAZE_DIMENSION,
  options = {}
) {
  const minOdd = toOddMinBound(options?.min, MIN_MAZE_DIMENSION);
  const maxOdd = toOddMaxBound(options?.max, minOdd, MAX_MAZE_DIMENSION);

  const parsedFallback = Number.isInteger(fallback)
    ? fallback
    : DEFAULT_BASE_MAZE_DIMENSION;
  const parsed = Number.isInteger(value) ? value : parsedFallback;
  const clamped = Math.max(minOdd, Math.min(parsed, maxOdd));
  const odd = clamped % 2 === 0 ? clamped + 1 : clamped;
  return odd > maxOdd ? maxOdd : odd;
}

export function normalizeBraidFactor(
  value,
  fallback = MIN_BRAID_FACTOR,
  options = {}
) {
  const minBraid =
    typeof options?.min === 'number' && Number.isFinite(options.min)
      ? Math.max(0, Math.min(1, options.min))
      : MIN_BRAID_FACTOR;
  const maxBraid =
    typeof options?.max === 'number' && Number.isFinite(options.max)
      ? Math.max(minBraid, Math.min(1, options.max))
      : 1;
  const numericFallback =
    typeof fallback === 'number' && Number.isFinite(fallback)
      ? fallback
      : MIN_BRAID_FACTOR;
  const numeric =
    typeof value === 'number' && Number.isFinite(value) ? value : numericFallback;
  return Math.max(minBraid, Math.min(maxBraid, numeric));
}
