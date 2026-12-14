/**
 * Pure run scoring & star rating engine for THE ABYSS (Android / Expo).
 *
 * Ported directly from `reference/web-collectibles/source/src/game/mechanics/scoring.js`.
 */

import { DEFAULT_BASE_MAZE_DIMENSION } from '../generation/mazeConfig';

export const SCORE_WEIGHTS = Object.freeze({
  baseScore: 1500,
  maxTimeBonus: 1400,
  maxHealthBonus: 700,
  perKeyBonus: 300,
  perShardBonus: 125,
  perCollectibleBonus: 100,
  damagePenaltyPerHp: 4,
  damagePenaltyPerHit: 50,
  maxDamagePenaltyRatio: 0.45,
});

export const SCORE_LIMITS = Object.freeze({
  MAX_SCORE: 1000000000000,
  LEVEL_MULTIPLIER_MAX: 12,
  LEVEL_MULTIPLIER_STEP: 0.16,
  LEVEL_MULTIPLIER_CURVE_SCALE: 2.2,
  TIME_BONUS_MULTIPLIER_MAX: 8,
  TIME_BONUS_MULTIPLIER_STEP: 0.12,
  PAR_MS_PER_STEP_MIN: 900,
  PAR_MS_PER_STEP_MAX: 1550,
  DEFAULT_MAZE_DIMENSION: DEFAULT_BASE_MAZE_DIMENSION,
  MIN_LEVEL_STAR_MULTIPLIER: 1,
});

export function clampSafeScore(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(SCORE_LIMITS.MAX_SCORE, Math.round(num));
}

export function normalizeMazeSizeForScoring(maze) {
  if (!maze) {
    return {
      rows: SCORE_LIMITS.DEFAULT_MAZE_DIMENSION,
      cols: SCORE_LIMITS.DEFAULT_MAZE_DIMENSION,
    };
  }

  const rows = Number.isInteger(maze.rows)
    ? maze.rows
    : Array.isArray(maze.grid)
      ? maze.grid.length
      : SCORE_LIMITS.DEFAULT_MAZE_DIMENSION;

  const cols = Number.isInteger(maze.cols)
    ? maze.cols
    : Array.isArray(maze.grid?.[0])
      ? maze.grid[0].length
      : rows;

  return {
    rows: Math.max(5, rows),
    cols: Math.max(5, cols),
  };
}

export function getLevelScoreMultiplier(level = 1) {
  const lvl = Number.isFinite(Number(level))
    ? Math.max(1, Math.floor(Number(level)))
    : 1;
  const scaled =
    1 +
    Math.pow(lvl - 1, 0.85) * SCORE_LIMITS.LEVEL_MULTIPLIER_STEP +
    Math.log2(lvl) * (SCORE_LIMITS.LEVEL_MULTIPLIER_CURVE_SCALE * 0.08);
  return Math.min(
    SCORE_LIMITS.LEVEL_MULTIPLIER_MAX,
    Math.round(scaled * 100) / 100
  );
}

export function getLevelTimeBonusMultiplier(level = 1) {
  const lvl = Number.isFinite(Number(level))
    ? Math.max(1, Math.floor(Number(level)))
    : 1;
  const scaled = 1 + Math.pow(lvl - 1, 0.8) * SCORE_LIMITS.TIME_BONUS_MULTIPLIER_STEP;
  return Math.min(
    SCORE_LIMITS.TIME_BONUS_MULTIPLIER_MAX,
    Math.round(scaled * 100) / 100
  );
}

export function estimateParTimeMs(maze, options = {}) {
  const { rows, cols } = normalizeMazeSizeForScoring(maze);
  const dim = Math.max(rows, cols);
  const totalCells = rows * cols;
  const shortestDistance = Number.isFinite(Number(maze?.parMoves))
    ? Math.max(8, Number(maze.parMoves))
    : Array.isArray(maze?.shortestPath) && maze.shortestPath.length > 1
      ? maze.shortestPath.length - 1
      : Math.max(10, Math.round(dim * 1.45));

  const level = Number.isFinite(Number(options?.level ?? maze?.level))
    ? Math.max(1, Math.floor(Number(options?.level ?? maze?.level)))
    : 1;
  const totalKeys = Math.max(
    0,
    Number.isFinite(Number(options?.totalKeys))
      ? Number(options.totalKeys)
      : Array.isArray(maze?.keycards)
        ? maze.keycards.length
        : 0
  );
  const objectivesEnabled = options?.objectivesEnabled !== false;

  const parMsPerStep = Math.max(
    SCORE_LIMITS.PAR_MS_PER_STEP_MIN,
    SCORE_LIMITS.PAR_MS_PER_STEP_MAX - Math.min(500, (level - 1) * 18)
  );

  const traversalParMs = shortestDistance * parMsPerStep;
  const explorationBufferMs = Math.round(
    totalCells * 110 +
      (objectivesEnabled && totalKeys > 0 ? totalKeys * 12000 : 0)
  );

  return Math.max(15000, Math.round(traversalParMs + explorationBufferMs));
}

export function computeTimeBonus(completionTimeMs, parTimeMs, maxTimeBonus) {
  const safePar = Math.max(1000, Number(parTimeMs) || 30000);
  const safeMax = Math.max(0, Number(maxTimeBonus) || 0);
  if (safeMax <= 0) return 0;

  const elapsed =
    Number.isFinite(Number(completionTimeMs)) && Number(completionTimeMs) >= 0
      ? Number(completionTimeMs)
      : safePar;

  if (elapsed <= safePar * 0.65) {
    return Math.round(safeMax);
  }
  if (elapsed <= safePar) {
    const ratio = (elapsed - safePar * 0.65) / (safePar * 0.35);
    return Math.round(safeMax * (1 - ratio * 0.28));
  }

  const overtimeRatio = (elapsed - safePar) / safePar;
  const decay = Math.exp(-overtimeRatio * 1.25);
  return Math.max(0, Math.round(safeMax * 0.72 * decay));
}

export function computeHealthBonus(health, maxHealth, maxHealthBonus) {
  const safeMaxHp = Math.max(1, Number(maxHealth) || 100);
  const safeHp = Math.max(
    0,
    Math.min(safeMaxHp, Number.isFinite(Number(health)) ? Number(health) : safeMaxHp)
  );
  const safeMaxBonus = Math.max(0, Number(maxHealthBonus) || 0);
  return Math.round((safeHp / safeMaxHp) * safeMaxBonus);
}

export function computeDamagePenalty(damageTaken, hitsTaken, grossScore, weights = SCORE_WEIGHTS) {
  const safeDamage = Math.max(0, Number(damageTaken) || 0);
  const safeHits = Math.max(0, Number(hitsTaken) || 0);
  const rawPenalty =
    safeDamage * (weights.damagePenaltyPerHp ?? SCORE_WEIGHTS.damagePenaltyPerHp) +
    safeHits * (weights.damagePenaltyPerHit ?? SCORE_WEIGHTS.damagePenaltyPerHit);

  const cap = Math.round(
    Math.max(0, grossScore) *
      (weights.maxDamagePenaltyRatio ?? SCORE_WEIGHTS.maxDamagePenaltyRatio)
  );
  return Math.min(cap, Math.round(rawPenalty));
}

export function getShardBonusValue(weights = SCORE_WEIGHTS) {
  return clampSafeScore(weights?.perShardBonus ?? SCORE_WEIGHTS.perShardBonus);
}

export function getCollectibleBonusValue(weights = SCORE_WEIGHTS) {
  return clampSafeScore(
    weights?.perCollectibleBonus ?? SCORE_WEIGHTS.perCollectibleBonus
  );
}

export function calculateStars(score, levelOrPar = 1, maxPossibleScore = null) {
  const safeScore = Math.max(0, Number(score) || 0);
  const referenceMax = Number.isFinite(Number(maxPossibleScore))
    ? Math.max(1, Number(maxPossibleScore))
    : Math.round(SCORE_WEIGHTS.baseScore * getLevelScoreMultiplier(levelOrPar) * 2.2);

  const ratio = safeScore / referenceMax;
  if (ratio >= 0.78) return 3;
  if (ratio >= 0.52) return 2;
  if (ratio >= 0.25 || safeScore > 0) return 1;
  return 0;
}

export function calculateRunScore({
  level = 1,
  maze = null,
  completionTimeMs = 0,
  shardsCollected = 0,
  totalShards = 0,
  nonShardCollectiblesCollected = 0,
  totalNonShardCollectibles = 0,
  collectibleBonus = null,
  health = 100,
  maxHealth = 100,
  keysCollected = 0,
  totalKeys = 0,
  objectivesEnabled = true,
  damageTaken = 0,
  hitsTaken = 0,
  weights = SCORE_WEIGHTS,
} = {}) {
  const safeLevel = Number.isFinite(Number(level))
    ? Math.max(1, Math.floor(Number(level)))
    : 1;
  const levelMultiplier = getLevelScoreMultiplier(safeLevel);
  const timeBonusMultiplier = getLevelTimeBonusMultiplier(safeLevel);

  const baseScore = Math.round(
    (weights.baseScore ?? SCORE_WEIGHTS.baseScore) * levelMultiplier
  );
  const maxTimeBonus = Math.round(
    (weights.maxTimeBonus ?? SCORE_WEIGHTS.maxTimeBonus) * timeBonusMultiplier
  );
  const maxHealthBonus = Math.round(
    (weights.maxHealthBonus ?? SCORE_WEIGHTS.maxHealthBonus) *
      Math.min(2.5, 1 + (levelMultiplier - 1) * 0.45)
  );

  const parTimeMs = estimateParTimeMs(maze, {
    level: safeLevel,
    totalKeys,
    objectivesEnabled,
  });

  const timeBonus = computeTimeBonus(completionTimeMs, parTimeMs, maxTimeBonus);
  const healthBonus = computeHealthBonus(health, maxHealth, maxHealthBonus);

  const safeKeys = objectivesEnabled ? Math.max(0, Math.floor(Number(keysCollected) || 0)) : 0;
  const safeTotalKeys = objectivesEnabled ? Math.max(safeKeys, Math.floor(Number(totalKeys) || 0)) : 0;
  const keyBonus = safeKeys * (weights.perKeyBonus ?? SCORE_WEIGHTS.perKeyBonus);

  const safeShards = Math.max(0, Math.floor(Number(shardsCollected) || 0));
  const safeTotalShards = Math.max(safeShards, Math.floor(Number(totalShards) || 0));
  const shardBonus = safeShards * (weights.perShardBonus ?? SCORE_WEIGHTS.perShardBonus);

  const safeNonShard = Math.max(0, Math.floor(Number(nonShardCollectiblesCollected) || 0));
  const safeTotalNonShard = Math.max(
    safeNonShard,
    Math.floor(Number(totalNonShardCollectibles) || 0)
  );
  const resolvedCollectibleBonus =
    collectibleBonus !== null && collectibleBonus !== undefined
      ? clampSafeScore(collectibleBonus)
      : safeNonShard * (weights.perCollectibleBonus ?? SCORE_WEIGHTS.perCollectibleBonus);

  const grossScore = clampSafeScore(
    baseScore + timeBonus + healthBonus + keyBonus + shardBonus + resolvedCollectibleBonus
  );
  const damagePenalty = computeDamagePenalty(
    damageTaken,
    hitsTaken,
    grossScore,
    weights
  );
  const netScore = clampSafeScore(grossScore - damagePenalty);

  const maxPossibleScore = clampSafeScore(
    baseScore +
      maxTimeBonus +
      maxHealthBonus +
      safeTotalKeys * (weights.perKeyBonus ?? SCORE_WEIGHTS.perKeyBonus) +
      safeTotalShards * (weights.perShardBonus ?? SCORE_WEIGHTS.perShardBonus) +
      safeTotalNonShard * (weights.perCollectibleBonus ?? SCORE_WEIGHTS.perCollectibleBonus)
  );

  const stars = calculateStars(netScore, safeLevel, maxPossibleScore);

  return {
    level: safeLevel,
    score: netScore,
    grossScore,
    baseScore,
    timeBonus,
    maxTimeBonus,
    healthBonus,
    maxHealthBonus,
    keyBonus,
    shardBonus,
    collectibleBonus: resolvedCollectibleBonus,
    damagePenalty,
    parTimeMs,
    completionTimeMs: Math.max(0, Math.round(Number(completionTimeMs) || 0)),
    levelMultiplier,
    stars,
    maxPossibleScore,
    shardsCollected: safeShards,
    totalShards: safeTotalShards,
    keysCollected: safeKeys,
    totalKeys: safeTotalKeys,
  };
}
