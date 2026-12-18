/**
 * Canonical hazard type identifiers, structural constants, and generation
 * metadata for THE ABYSS (Android).
 *
 * Authoritative parity source:
 *   `reference/web-hazards/src/game/generation/hazardTypes.js`
 *
 * Note: The canonical Web and Sandbox Schema v1 identifier for overhead
 * concrete soffit failure is `'ceiling_collapse'`.
 */

export const HAZARD_TYPES = Object.freeze({
  CEILING_COLLAPSE: 'ceiling_collapse',
  ROTTEN_FURNITURE_COLLAPSE: 'rotten_furniture_collapse',
  FALLING_PIPES_FIXTURES: 'falling_pipes_fixtures',
  STEAM_PIPE_BURST: 'steam_pipe_burst',
  EXPOSED_ELECTRICAL_WIRING: 'exposed_electrical_wiring',
  COLLAPSING_FLOOR_GRATE: 'collapsing_floor_grate',
  WALL_COLLAPSE: 'wall_collapse',
  FALLING_WATER_TANK: 'falling_water_tank',
  FALLING_SUSPENDED_MACHINERY: 'falling_suspended_machinery',
  VENTILATION_DUCT_COLLAPSE: 'ventilation_duct_collapse',
});

export const STANDARD_HAZARD_TYPES = Object.freeze([
  HAZARD_TYPES.CEILING_COLLAPSE,
  HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE,
  HAZARD_TYPES.FALLING_PIPES_FIXTURES,
  HAZARD_TYPES.STEAM_PIPE_BURST,
  HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING,
  HAZARD_TYPES.COLLAPSING_FLOOR_GRATE,
  HAZARD_TYPES.WALL_COLLAPSE,
  HAZARD_TYPES.FALLING_WATER_TANK,
  HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY,
  HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE,
]);

export const STANDARD_HAZARD_COUNT = STANDARD_HAZARD_TYPES.length;

const STANDARD_HAZARD_TYPE_SET = new Set(STANDARD_HAZARD_TYPES);

/**
 * Shared geometric and runtime timing constants for the Wall Collapse hazard
 * archetype.
 *
 * Parity source: `reference/web-hazards/src/game/generation/hazardTypes.js`
 */
export const WALL_COLLAPSE_CONSTANTS = Object.freeze({
  sectionHalfWidth: 1.02,
  sectionHeight: 2.38,
  slabWidth: 0.94,
  slabHeight: 1.04,
  slabThickness: 0.044,
  impactLocalZ: -0.92,
  impactLocalY: 0.95,
  dangerHalfW: 1.66,
  dangerMinLocalZ: -2.04,
  dangerMaxLocalZ: 0.24,
  aftermathLocalZ: -1.24,
  aftermathHalfW: 1.64,
  aftermathHalfD: 0.76,
  aftermathClusters: Object.freeze([
    Object.freeze({
      idSuffix: 'aftermath-rubble',
      localX: 0,
      localZ: -1.24,
      halfW: 1.64,
      halfD: 0.76,
      yawOffset: 0,
    }),
    Object.freeze({
      idSuffix: 'aftermath-rubble-front-left',
      localX: -0.58,
      localZ: -0.22,
      halfW: 0.9,
      halfD: 0.44,
      yawOffset: 0,
    }),
    Object.freeze({
      idSuffix: 'aftermath-rubble-front-right',
      localX: 0.58,
      localZ: -0.22,
      halfW: 0.92,
      halfD: 0.44,
      yawOffset: 0,
    }),
  ]),
  decoyLayerName: 'maze-wall-collapse-decoys',
});

/**
 * Canonical hazard categories for generation classification and telemetry.
 */
export const HAZARD_CATEGORIES = Object.freeze({
  STRUCTURAL: 'structural',
  MECHANICAL: 'mechanical',
  THERMAL: 'thermal',
  ELECTRICAL: 'electrical',
  HYDROLOGICAL: 'hydrological',
  FLOOR: 'floor',
});

/**
 * Hazards that seal the corridor passage until cleared/disabled or permanently
 * and therefore require strict connectivity / sealing fairness validation
 * during placement.
 *
 * Parity source: `reference/web-hazards/src/game/generation/placementCoexistence.js`
 */
export const CORRIDOR_SEALING_HAZARD_TYPES = Object.freeze(
  new Set([
    HAZARD_TYPES.CEILING_COLLAPSE,
    HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE,
    HAZARD_TYPES.STEAM_PIPE_BURST,
    HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING,
  ])
);

/**
 * Hazards that leave a navigable lane and do not seal the corridor passage.
 */
export const NON_SEALING_HAZARD_TYPES = Object.freeze(
  STANDARD_HAZARD_TYPES.filter((type) => !CORRIDOR_SEALING_HAZARD_TYPES.has(type))
);

/**
 * Canonical generation-relevant metadata for all 10 facility hazard archetypes.
 */
export const HAZARD_METADATA = Object.freeze({
  [HAZARD_TYPES.CEILING_COLLAPSE]: Object.freeze({
    id: HAZARD_TYPES.CEILING_COLLAPSE,
    label: 'Ceiling Collapse',
    category: HAZARD_CATEGORIES.STRUCTURAL,
    mountSurface: 'ceiling',
    sealsCorridor: true,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'ceilingCollapseDecoys',
  }),
  [HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE]: Object.freeze({
    id: HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE,
    label: 'Rotten Furniture Collapse',
    category: HAZARD_CATEGORIES.STRUCTURAL,
    mountSurface: 'wall_floor',
    sealsCorridor: true,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: null,
  }),
  [HAZARD_TYPES.FALLING_PIPES_FIXTURES]: Object.freeze({
    id: HAZARD_TYPES.FALLING_PIPES_FIXTURES,
    label: 'Falling Pipes & Fixtures',
    category: HAZARD_CATEGORIES.MECHANICAL,
    mountSurface: 'ceiling_wall',
    sealsCorridor: false,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'fallingPipesDecoys',
  }),
  [HAZARD_TYPES.STEAM_PIPE_BURST]: Object.freeze({
    id: HAZARD_TYPES.STEAM_PIPE_BURST,
    label: 'Steam Pipe Burst',
    category: HAZARD_CATEGORIES.THERMAL,
    mountSurface: 'wall',
    sealsCorridor: true,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'steamPipeDecoys',
  }),
  [HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING]: Object.freeze({
    id: HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING,
    label: 'Exposed Electrical Wiring',
    category: HAZARD_CATEGORIES.ELECTRICAL,
    mountSurface: 'wall',
    sealsCorridor: true,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'electricalWiringDecoys',
  }),
  [HAZARD_TYPES.COLLAPSING_FLOOR_GRATE]: Object.freeze({
    id: HAZARD_TYPES.COLLAPSING_FLOOR_GRATE,
    label: 'Collapsing Floor Grate',
    category: HAZARD_CATEGORIES.FLOOR,
    mountSurface: 'floor',
    sealsCorridor: false,
    hasFloorCutout: true,
    hasWaterSurge: false,
    decoyLayerKey: 'floorGrateDecoys',
  }),
  [HAZARD_TYPES.WALL_COLLAPSE]: Object.freeze({
    id: HAZARD_TYPES.WALL_COLLAPSE,
    label: 'Wall Collapse',
    category: HAZARD_CATEGORIES.STRUCTURAL,
    mountSurface: 'wall',
    sealsCorridor: false,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'wallCollapseDecoys',
  }),
  [HAZARD_TYPES.FALLING_WATER_TANK]: Object.freeze({
    id: HAZARD_TYPES.FALLING_WATER_TANK,
    label: 'Falling Water Tank',
    category: HAZARD_CATEGORIES.HYDROLOGICAL,
    mountSurface: 'ceiling_wall',
    sealsCorridor: false,
    hasFloorCutout: false,
    hasWaterSurge: true,
    decoyLayerKey: 'waterTankDecoys',
  }),
  [HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY]: Object.freeze({
    id: HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY,
    label: 'Falling Suspended Machinery',
    category: HAZARD_CATEGORIES.MECHANICAL,
    mountSurface: 'ceiling',
    sealsCorridor: false,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'suspendedMachineryDecoys',
  }),
  [HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE]: Object.freeze({
    id: HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE,
    label: 'Ventilation Duct Collapse',
    category: HAZARD_CATEGORIES.MECHANICAL,
    mountSurface: 'ceiling',
    sealsCorridor: false,
    hasFloorCutout: false,
    hasWaterSurge: false,
    decoyLayerKey: 'ventilationDuctDecoys',
  }),
});

/**
 * Returns true if `type` is one of the 10 canonical facility hazard IDs.
 */
export function isValidHazardType(type) {
  return typeof type === 'string' && STANDARD_HAZARD_TYPE_SET.has(type);
}

/**
 * Returns true if `type` seals corridor passage when active/collapsed.
 */
export function isCorridorSealingHazardType(type) {
  return CORRIDOR_SEALING_HAZARD_TYPES.has(type);
}

/**
 * Returns the frozen canonical metadata record for `type`, or null if unknown.
 */
export function getHazardMetadata(type) {
  if (!isValidHazardType(type)) return null;
  return HAZARD_METADATA[type];
}

export default HAZARD_TYPES;
