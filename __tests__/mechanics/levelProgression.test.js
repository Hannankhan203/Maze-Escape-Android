import {
  DEFAULT_BASE_MAZE_DIMENSION,
  MAX_BRAID_FACTOR,
  MAX_MAZE_DIMENSION,
  MIN_BRAID_FACTOR,
  MIN_MAZE_DIMENSION,
} from '../../src/game/generation/mazeConfig';
import {
  ALL_COLLECTIBLE_CATEGORIES,
  KEYCARD_COLLECTIBLE_TYPE,
  OPTIONAL_COLLECTIBLE_PICK_COUNT,
  PERMANENT_COLLECTIBLE_CATEGORIES,
} from '../../src/game/mechanics/collectiblesConfig';
import {
  ALL_HIDING_SPOT_TYPES,
  HIDING_SPOT_SELECTION_COUNT,
  MIN_HIDING_SPOT_INSTANCES_PER_TYPE,
} from '../../src/game/mechanics/hidingConfig';
import {
  DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG,
  DEFAULT_ENEMY_PROGRESSION_CONFIG,
  DEFAULT_HAZARD_PROGRESSION_CONFIG,
  DEFAULT_HIDING_PROGRESSION_CONFIG,
  DEFAULT_INITIAL_LEVEL,
  DEFAULT_MAZE_PROGRESSION_CONFIG,
  INITIAL_BASE_SEED,
  allocateCollectibleQuantitiesForLevel,
  allocateEnemyQuantitiesForLevel,
  allocateHidingSpotQuantitiesForLevel,
  calculateBraidFactorForLevel,
  calculateMazeDimensionsForLevel,
  coordinateHazardAndHidingCapacity,
  getHazardBudgetForLevel,
  getLevelConfig,
  getLevelSeed,
  getNextLevel,
  isValidLevel,
  normalizeBaseSeed,
  normalizeLevel,
  selectCollectibleCategoriesForLevel,
  selectEnemiesForLevel,
  selectHazardsForLevel,
  selectHidingSpotTypesForLevel,
} from '../../src/game/mechanics/levelProgression';

const REPRESENTATIVE_LEVELS = [1, 3, 4, 10, 15, 31, 50];

describe('level validation and normalization', () => {
  it('accepts valid positive integer levels and numeric integer strings', () => {
    expect(isValidLevel(1)).toBe(true);
    expect(isValidLevel(10)).toBe(true);
    expect(isValidLevel(50)).toBe(true);
    expect(isValidLevel('1')).toBe(true);
    expect(isValidLevel(' 24 ')).toBe(true);
  });

  it('rejects zero, negative values, decimals, invalid strings, null, undefined, NaN, and Infinity', () => {
    expect(isValidLevel(0)).toBe(false);
    expect(isValidLevel(-1)).toBe(false);
    expect(isValidLevel(-99)).toBe(false);
    expect(isValidLevel(1.5)).toBe(false);
    expect(isValidLevel('2.3')).toBe(false);
    expect(isValidLevel('')).toBe(false);
    expect(isValidLevel('   ')).toBe(false);
    expect(isValidLevel('abc')).toBe(false);
    expect(isValidLevel(null)).toBe(false);
    expect(isValidLevel(undefined)).toBe(false);
    expect(isValidLevel(NaN)).toBe(false);
    expect(isValidLevel(Infinity)).toBe(false);
    expect(isValidLevel(-Infinity)).toBe(false);
    expect(isValidLevel({})).toBe(false);
  });

  it('normalizes invalid levels to fallback and floors valid finite values >= 1', () => {
    expect(normalizeLevel(1)).toBe(1);
    expect(normalizeLevel(4.9)).toBe(4);
    expect(normalizeLevel('7')).toBe(7);
    expect(normalizeLevel(0)).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel(-5)).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel('nope')).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel(null)).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel(undefined)).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel(NaN)).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel(Infinity)).toBe(DEFAULT_INITIAL_LEVEL);
    expect(normalizeLevel(0, 3)).toBe(3);
  });

  it('advances levels cleanly via getNextLevel', () => {
    expect(getNextLevel(1)).toBe(2);
    expect(getNextLevel(4.8)).toBe(5);
    expect(getNextLevel(-3)).toBe(2);
  });

  it('normalizes base seeds deterministically and rejects empty defaults to INITIAL_BASE_SEED', () => {
    expect(normalizeBaseSeed(undefined)).toBe(INITIAL_BASE_SEED);
    expect(normalizeBaseSeed(null)).toBe(INITIAL_BASE_SEED);
    expect(normalizeBaseSeed('')).toBe(INITIAL_BASE_SEED);
    expect(normalizeBaseSeed(0)).toBe(1);
    expect(normalizeBaseSeed(409217)).toBe(409217);
    expect(normalizeBaseSeed('alpha-seed')).toBe(normalizeBaseSeed('alpha-seed'));
    expect(normalizeBaseSeed('alpha-seed')).not.toBe(normalizeBaseSeed('beta-seed'));
  });
});

describe('deterministic seeds, dimensions, and braid progression', () => {
  it('generates stable level seeds for repeated calls with the same level and baseSeed', () => {
    expect(getLevelSeed(1, 123456)).toBe(123456);
    for (const level of REPRESENTATIVE_LEVELS) {
      const seedA = getLevelSeed(level, 987654);
      const seedB = getLevelSeed(level, 987654);
      expect(seedA).toBe(seedB);
    }

    expect(getLevelSeed(2, 987654)).not.toBe(getLevelSeed(3, 987654));
    expect(getLevelSeed(5, 111111)).not.toBe(getLevelSeed(5, 222222));
  });

  it('keeps maze dimensions odd, monotonic, within bounds, and capped at MAX_MAZE_DIMENSION', () => {
    let prevDim = 0;
    for (const level of REPRESENTATIVE_LEVELS) {
      const dims = calculateMazeDimensionsForLevel(level);
      expect(dims.rows).toBe(dims.cols);
      expect(dims.rows % 2).toBe(1);
      expect(dims.rows).toBeGreaterThanOrEqual(MIN_MAZE_DIMENSION);
      expect(dims.rows).toBeLessThanOrEqual(MAX_MAZE_DIMENSION);
      expect(dims.rows).toBeGreaterThanOrEqual(prevDim);
      prevDim = dims.rows;
    }

    expect(calculateMazeDimensionsForLevel(1)).toEqual({
      rows: DEFAULT_BASE_MAZE_DIMENSION,
      cols: DEFAULT_BASE_MAZE_DIMENSION,
    });
    expect(calculateMazeDimensionsForLevel(500)).toEqual({
      rows: MAX_MAZE_DIMENSION,
      cols: MAX_MAZE_DIMENSION,
    });
  });

  it('increases braid factor monotonically within configured min/max bounds', () => {
    let prevBraid = -1;
    for (const level of REPRESENTATIVE_LEVELS) {
      const braid = calculateBraidFactorForLevel(level);
      expect(braid).toBeGreaterThanOrEqual(MIN_BRAID_FACTOR);
      expect(braid).toBeLessThanOrEqual(DEFAULT_MAZE_PROGRESSION_CONFIG.maxBraidFactor);
      expect(braid).toBeLessThanOrEqual(MAX_BRAID_FACTOR);
      expect(braid).toBeGreaterThanOrEqual(prevBraid);
      prevBraid = braid;
    }

    expect(calculateBraidFactorForLevel(1)).toBe(0);
    expect(calculateBraidFactorForLevel(1000)).toBeLessThanOrEqual(
      DEFAULT_MAZE_PROGRESSION_CONFIG.maxBraidFactor
    );
  });
});

describe('difficulty progression schedules across representative levels', () => {
  it('scales hazard distinct-type and instance budgets across levels 1, 3, 4, 10, 15, 31, and 50', () => {
    const expectedDistinct = {
      1: 2,
      3: 2,
      4: 3,
      10: 4,
      15: 6,
      31: 10,
      50: 10,
    };
    const expectedInstancesPerType = {
      1: 2,
      3: 2,
      4: 2,
      10: 3,
      15: 3,
      31: 5,
      50: 6,
    };

    for (const level of REPRESENTATIVE_LEVELS) {
      const budget = getHazardBudgetForLevel(level);
      expect(budget.level).toBe(level);
      expect(budget.distinctTypeCount).toBe(expectedDistinct[level]);
      expect(budget.targetInstancesPerType).toBe(expectedInstancesPerType[level]);
      expect(budget.maxTotalHazards).toBe(
        DEFAULT_HAZARD_PROGRESSION_CONFIG.maxTotalHazards
      );

      const selected = selectHazardsForLevel({ level, baseSeed: 409217 });
      expect(selected.selectedTypes).toHaveLength(budget.distinctTypeCount);
      expect(new Set(selected.selectedTypes).size).toBe(budget.distinctTypeCount);
      expect(selected.totalTargetCount).toBe(selected.requestedHazardTypes.length);
      expect(selected.totalTargetCount).toBeLessThanOrEqual(
        DEFAULT_HAZARD_PROGRESSION_CONFIG.maxTotalHazards
      );
      for (const type of selected.selectedTypes) {
        expect(selected.typeQuantities[type]).toBeGreaterThanOrEqual(
          DEFAULT_HAZARD_PROGRESSION_CONFIG.minInstancesPerType
        );
        expect(selected.typeQuantities[type]).toBeLessThanOrEqual(
          DEFAULT_HAZARD_PROGRESSION_CONFIG.maxInstancesPerType
        );
      }
    }
  });

  it('selects and allocates enemies deterministically within schedule tiers and caps', () => {
    const expectedEnemyCountBounds = {
      1: [2, 3],
      3: [2, 3],
      4: [3, 4],
      10: [4, 5],
      15: [6, 9],
      31: [12, 18],
      50: [12, 18],
    };

    for (const level of REPRESENTATIVE_LEVELS) {
      const dims = calculateMazeDimensionsForLevel(level);
      const selection = selectEnemiesForLevel({ level, baseSeed: 409217 });
      const allocation = allocateEnemyQuantitiesForLevel({
        level,
        baseSeed: 409217,
        rows: dims.rows,
        cols: dims.cols,
        selection,
      });

      const [minCount, maxCount] = expectedEnemyCountBounds[level];
      expect(allocation.targetCount).toBeGreaterThanOrEqual(
        selection.archetypes.length
      );
      expect(allocation.targetCount).toBeLessThanOrEqual(
        Math.min(maxCount, DEFAULT_ENEMY_PROGRESSION_CONFIG.maxTotalEnemies)
      );
      if (!allocation.wasCapacityCapped) {
        expect(allocation.targetCount).toBeGreaterThanOrEqual(minCount);
      }
      expect(allocation.roster).toHaveLength(allocation.targetCount);

      if (level <= 3) {
        expect(selection.archetypes).toHaveLength(1);
        expect(selection.hasRevenant).toBe(false);
      } else if (level >= 15) {
        expect(selection.hasRevenant).toBe(true);
        expect(allocation.archetypeCounts.revenant).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('always selects 4 permanent + 4 optional collectibles and respects quantity caps', () => {
    for (const level of REPRESENTATIVE_LEVELS) {
      const dims = calculateMazeDimensionsForLevel(level);
      const selection = selectCollectibleCategoriesForLevel({
        level,
        baseSeed: 409217,
      });

      expect(selection.permanentCategories).toEqual(PERMANENT_COLLECTIBLE_CATEGORIES);
      expect(selection.selectedOptionalCategories).toHaveLength(
        OPTIONAL_COLLECTIBLE_PICK_COUNT
      );
      expect(selection.selectedCategories).toHaveLength(
        PERMANENT_COLLECTIBLE_CATEGORIES.length + OPTIONAL_COLLECTIBLE_PICK_COUNT
      );
      expect(selection.keycardSelected).toBe(true);
      for (const category of selection.selectedCategories) {
        expect(ALL_COLLECTIBLE_CATEGORIES).toContain(category);
      }

      const allocation = allocateCollectibleQuantitiesForLevel({
        level,
        baseSeed: 409217,
        rows: dims.rows,
        cols: dims.cols,
        selection,
      });
      expect(allocation.keycardCount).toBeGreaterThanOrEqual(1);
      expect(allocation.keycardCount).toBeLessThanOrEqual(
        DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.maxKeycards
      );
      expect(allocation.totalTargetItems).toBeLessThanOrEqual(
        DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG.maxTotalCollectibleItems
      );
      expect(allocation.totalTargetCollectibles).toBe(
        allocation.totalTargetItems + allocation.keycardCount
      );

      const noObjAllocation = allocateCollectibleQuantitiesForLevel({
        level,
        baseSeed: 409217,
        rows: dims.rows,
        cols: dims.cols,
        selection,
        objectivesEnabled: false,
      });
      expect(noObjAllocation.keycardCount).toBe(0);
      expect(noObjAllocation.categoryQuantities[KEYCARD_COLLECTIBLE_TYPE]).toBe(0);
    }
  });

  it('selects 4 distinct hiding spot types and respects per-type and total caps', () => {
    for (const level of REPRESENTATIVE_LEVELS) {
      const dims = calculateMazeDimensionsForLevel(level);
      const selection = selectHidingSpotTypesForLevel({
        level,
        baseSeed: 409217,
      });

      expect(selection.selectedTypes).toHaveLength(HIDING_SPOT_SELECTION_COUNT);
      expect(new Set(selection.selectedTypes).size).toBe(HIDING_SPOT_SELECTION_COUNT);
      for (const type of selection.selectedTypes) {
        expect(ALL_HIDING_SPOT_TYPES).toContain(type);
      }

      const allocation = allocateHidingSpotQuantitiesForLevel({
        level,
        baseSeed: 409217,
        rows: dims.rows,
        cols: dims.cols,
        selection,
      });
      expect(allocation.totalTargetSpots).toBeLessThanOrEqual(
        DEFAULT_HIDING_PROGRESSION_CONFIG.maxTotalHidingSpots
      );
      for (const type of allocation.selectedTypes) {
        expect(allocation.typeQuantities[type]).toBeGreaterThanOrEqual(
          MIN_HIDING_SPOT_INSTANCES_PER_TYPE
        );
        expect(allocation.typeQuantities[type]).toBeLessThanOrEqual(
          DEFAULT_HIDING_PROGRESSION_CONFIG.maxInstancesPerType
        );
      }
    }
  });

  it('coordinates shared hazard and hiding capacity without dropping required minimums', () => {
    const tightPlan = coordinateHazardAndHidingCapacity({
      rows: 13,
      cols: 13,
      walkableCount: 28,
      reservedOtherCount: 8,
      startExitBuffer: 6,
      hazardSelection: {
        selectedTypes: ['steam_pipe', 'electrical_wiring'],
        minInstancesPerType: 2,
        typeQuantities: { steam_pipe: 5, electrical_wiring: 5 },
        requestedHazardTypes: [
          'steam_pipe',
          'electrical_wiring',
          'steam_pipe',
          'electrical_wiring',
          'steam_pipe',
          'electrical_wiring',
          'steam_pipe',
          'electrical_wiring',
          'steam_pipe',
          'electrical_wiring',
        ],
      },
      hidingSpotAllocation: {
        selectedTypes: ['locker', 'crate', 'alcove', 'duct'],
        minInstancesPerType: 2,
        typeQuantities: { locker: 4, crate: 4, alcove: 3, duct: 3 },
      },
    });

    expect(tightPlan.capacityConstrained).toBe(true);
    expect(tightPlan.availableSharedCells).toBe(14);
    expect(tightPlan.hazardCoordinatedTotal).toBeGreaterThanOrEqual(
      tightPlan.hazardMinRequired
    );
    expect(tightPlan.hidingCoordinatedTotal).toBeGreaterThanOrEqual(
      tightPlan.hidingMinRequired
    );
    expect(tightPlan.hazardCoordinatedTotal + tightPlan.hidingCoordinatedTotal).toBe(
      14
    );
    expect(tightPlan.coordinatedHazardRequestedTypes).toHaveLength(
      tightPlan.hazardCoordinatedTotal
    );
    expect(tightPlan.reason).toBe('bonus_instances_trimmed_for_shared_capacity');
  });

  it('flags insufficient shared capacity when combined minimums exceed available cells', () => {
    const impossiblePlan = coordinateHazardAndHidingCapacity({
      rows: 9,
      cols: 9,
      walkableCount: 16,
      reservedOtherCount: 4,
      startExitBuffer: 6,
      hazardSelection: {
        selectedTypes: ['steam_pipe', 'electrical_wiring'],
        minInstancesPerType: 2,
        typeQuantities: { steam_pipe: 2, electrical_wiring: 2 },
      },
      hidingSpotAllocation: {
        selectedTypes: ['locker', 'crate', 'alcove', 'duct'],
        minInstancesPerType: 2,
        typeQuantities: { locker: 2, crate: 2, alcove: 2, duct: 2 },
      },
    });

    expect(impossiblePlan.insufficientForCombinedMinimums).toBe(true);
    expect(impossiblePlan.capacityConstrained).toBe(true);
    expect(impossiblePlan.reason).toBe(
      'insufficient_shared_maze_capacity_for_combined_minimums'
    );
  });
});

describe('getLevelConfig deterministic contract and invariants', () => {
  it('returns identical configuration objects for repeated calls with the same level and seed', () => {
    for (const level of REPRESENTATIVE_LEVELS) {
      const cfgA = getLevelConfig(level, 409217);
      const cfgB = getLevelConfig(level, 409217);

      expect(cfgA).toEqual(cfgB);
      expect(cfgA.level).toBe(level);
      expect(cfgA.currentLevel).toBe(level);
      expect(cfgA.rows % 2).toBe(1);
      expect(cfgA.cols % 2).toBe(1);
      expect(cfgA.rows).toBeLessThanOrEqual(MAX_MAZE_DIMENSION);
      expect(cfgA.cols).toBeLessThanOrEqual(MAX_MAZE_DIMENSION);
      expect(cfgA.braidFactor).toBeGreaterThanOrEqual(MIN_BRAID_FACTOR);
      expect(cfgA.braidFactor).toBeLessThanOrEqual(MAX_BRAID_FACTOR);
      expect(cfgA.keycardAllocation.allocatedCount).toBe(
        cfgA.collectibleAllocation.keycardCount
      );
      expect(cfgA.enemyAllocationSummary.allocatedCount).toBe(
        cfgA.enemyAllocation.targetCount
      );
      expect(cfgA.hidingSpotAllocationSummary.totalTargetSpots).toBe(
        cfgA.hidingSpotAllocation.totalTargetSpots
      );
      expect(cfgA.hazardHidingCapacityPlan).toBeDefined();
    }
  });
});
