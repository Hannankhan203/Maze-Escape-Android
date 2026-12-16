/**
 * Configuration, constants, camera framing, and stealth rules for all 8
 * procedural industrial hiding spot types.
 * Ported for THE ABYSS Android from reference/web-first-person-mode/src/game/mechanics/hidingConfig.js.
 */

export const HIDING_SPOT_TYPES = Object.freeze({
  METAL_CUPBOARD: 'metal_cupboard',
  ELEVATED_PLATFORM: 'elevated_platform',
  PIPE_CRAWLSPACE: 'pipe_crawlspace',
  MACHINERY_HIDING: 'machinery_hiding',
  WALL_ALCOVE: 'wall_alcove',
  HEAVY_INDUSTRIAL_CURTAINS: 'heavy_industrial_curtains',
  FLOOR_HATCH: 'floor_hatch',
  STORAGE_SHELVES: 'storage_shelves',
});

export const ALL_HIDING_SPOT_TYPES = Object.freeze([
  HIDING_SPOT_TYPES.METAL_CUPBOARD,
  HIDING_SPOT_TYPES.ELEVATED_PLATFORM,
  HIDING_SPOT_TYPES.PIPE_CRAWLSPACE,
  HIDING_SPOT_TYPES.MACHINERY_HIDING,
  HIDING_SPOT_TYPES.WALL_ALCOVE,
  HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS,
  HIDING_SPOT_TYPES.FLOOR_HATCH,
  HIDING_SPOT_TYPES.STORAGE_SHELVES,
]);

export const HIDING_SPOT_SELECTION_COUNT = 4;
export const MIN_HIDING_SPOT_INSTANCES_PER_TYPE = 2;
export const DEFAULT_HIDING_INTERACT_RANGE = 2.35;
export const PIPE_CRAWLSPACE_CONCEALED_BODY_YAW_OFFSET = 0.28;
export const MACHINERY_CONCEALED_BODY_YAW_OFFSET = -0.26;
export const STORAGE_SHELVES_CONCEALED_BODY_YAW_OFFSET = 0.16;

/**
 * Balanced stealth, geometry, camera, audio, and placement specs per hiding type.
 * All local offsets use local -Z facing the backing wall and +Z facing into
 * the open corridor.
 */
export const HIDING_SPOT_CONFIG = Object.freeze({
  [HIDING_SPOT_TYPES.METAL_CUPBOARD]: {
    type: HIDING_SPOT_TYPES.METAL_CUPBOARD,
    label: 'Metal Cupboard',
    shortLabel: 'Locker',
    interactPrompt: 'Hide in Metal Locker',
    exitPrompt: 'Exit Metal Locker',
    enclosure: 'enclosed',
    hidePlayerMesh: false,
    concealment: 1.0,
    maxDurationSec: 22,
    warningRatio: 0.72,
    entrySoundRange: 4.2,
    exitSoundRange: 4.6,
    ejectSoundRange: 8.5,
    noiseDamping: 0.75,
    closeDiscoveryRadius: 0,
    flashlightExposureRate: 0.45,
    flashlightDetectRange: 7.5,
    triggerRadius: 2.35,
    subtitles: {
      enter: 'Locker door shuts',
      exit: 'Locker door creaks open',
      warning: 'Stale air inside locker',
      eject: 'Locker door bursts open',
    },
    cameraPose: {
      eyeHeight: 1.34,
      playerOffsetY: 0.08,
      tpFollowDistance: 1.52,
      tpFollowHeight: 1.32,
      freeLookTargetHeight: 0.88,
      yawHalfArc: Math.PI * 0.38,
      minPitch: -0.45,
      maxPitch: 0.38,
      tpInteriorFrontView: true,
      tpViewDistance: 1.52,
      tpViewHeight: 1.32,
      tpViewSideOffset: 0.36,
      tpViewTargetHeight: 0.88,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 'corner', 'dead_end'],
      halfWidth: 0.64,
      halfDepthBack: 0.34,
      halfDepthFront: 0.34,
      wallGap: 0.04,
      interiorLocal: { x: 0.08, y: 0.08, z: 0.006 },
      entryLocal: { x: 0, z: 0.85 },
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: -0.02,
        halfW: 0.62,
        halfD: 0.32,
        blocksWhenEmpty: true,
      },
    },
  },

  [HIDING_SPOT_TYPES.ELEVATED_PLATFORM]: {
    type: HIDING_SPOT_TYPES.ELEVATED_PLATFORM,
    label: 'Elevated Platform',
    shortLabel: 'Platform',
    interactPrompt: 'Climb Elevated Platform',
    exitPrompt: 'Climb Down Platform',
    enclosure: 'elevated',
    hidePlayerMesh: false,
    concealment: 0.94,
    maxDurationSec: 25,
    warningRatio: 0.75,
    entrySoundRange: 4.8,
    exitSoundRange: 4.8,
    ejectSoundRange: 8.0,
    noiseDamping: 0.85,
    closeDiscoveryRadius: 0,
    verticalElevation: 1.88,
    ledgeGrabHeight: 1.86,
    flashlightExposureRate: 0.52,
    flashlightDetectRange: 9.5,
    triggerRadius: 2.45,
    subtitles: {
      enter: 'Hauling up onto elevated platform',
      exit: 'Dropping down from steel platform',
      warning: 'Platform grating groans underfoot',
      eject: 'Losing grip on elevated platform!',
    },
    cameraPose: {
      eyeHeight: 0.76,
      playerOffsetY: 1.88,
      tpFollowDistance: 1.85,
      tpFollowHeight: 0.72,
      freeLookTargetHeight: 0.56,
      yawHalfArc: null,
      minPitch: -0.95,
      maxPitch: 0.42,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 't_junction', 'corner'],
      halfWidth: 0.82,
      halfDepthBack: 0.52,
      halfDepthFront: 0.52,
      wallGap: 0.04,
      interiorLocal: { x: 0, y: 1.88, z: -0.06 },
      climbEdgeLocal: { x: 0, y: 1.86, z: 0.76 },
      grabEdgeLocal: { x: 0, y: 1.86, z: 0.505 },
      entryLocal: { x: 0, z: 0.98 },
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: -0.02,
        halfW: 0.78,
        halfD: 0.48,
        blocksWhenEmpty: true,
      },
    },
  },

  [HIDING_SPOT_TYPES.PIPE_CRAWLSPACE]: {
    type: HIDING_SPOT_TYPES.PIPE_CRAWLSPACE,
    label: 'Pipe Crawlspace',
    shortLabel: 'Crawl',
    interactPrompt: 'Crawl Under Pipes',
    exitPrompt: 'Exit Pipe Crawlspace',
    enclosure: 'crouched',
    hidePlayerMesh: false,
    concealment: 0.96,
    maxDurationSec: 20,
    warningRatio: 0.72,
    entrySoundRange: 2.9,
    exitSoundRange: 3.3,
    ejectSoundRange: 7.5,
    noiseDamping: 0.65,
    closeDiscoveryRadius: 0,
    flashlightExposureRate: 0.42,
    flashlightDetectRange: 7.2,
    triggerRadius: 2.35,
    subtitles: {
      enter: 'Crouching beneath pipes behind curtain',
      exit: 'Parting curtain and crawling clear',
      warning: 'Steam pressure rising in pipes',
      eject: 'Pipe valve hisses sharply',
    },
    cameraPose: {
      eyeHeight: 0.72,
      playerOffsetY: 0,
      tpFollowDistance: 1.5,
      tpFollowHeight: 0.98,
      freeLookTargetHeight: 0.54,
      yawHalfArc: Math.PI * 0.52,
      minPitch: -0.35,
      maxPitch: 0.34,
      tpCrawlspaceFrontView: true,
      tpViewDistance: 1.56,
      tpViewHeight: 0.96,
      tpViewSideOffset: 0.44,
      tpViewTargetHeight: 0.54,
      tpFreeLookOrbitArc: Math.PI * 0.34,
      tpFreeLookMinFloorY: 0.42,
      tpFreeLookMinOutwardZ: 0.62,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 'corner', 'dead_end'],
      halfWidth: 0.84,
      halfDepthBack: 0.42,
      halfDepthFront: 0.42,
      wallGap: 0.04,
      interiorLocal: { x: 0, y: 0, z: -0.175 },
      entryLocal: { x: 0, y: 0, z: 0.95 },
      exitLocal: { x: 0, y: 0, z: 0.95 },
      approachLocal: { x: 0, y: 0, z: 0.86 },
      thresholdLocal: { x: 0, y: 0, z: 0.28 },
      curtainPlaneLocal: { x: 0, y: 1.335, z: 0.375 },
      verticalElevation: 0,
      deckY: 0,
      suppressVerticalGrounding: false,
      overheadClearance: 1.1014,
      lowestObstacleHeight: 1.1014,
      lowestPipeUndersideY: 1.13,
      curtainRailY: 1.335,
      clearSpanWidth: 1.34,
      concealedYawOffset: 0.28,
      crouchWeight: 1.0,
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: 0,
        halfW: 0.8,
        halfD: 0.38,
        blocksWhenEmpty: true,
      },
    },
  },

  [HIDING_SPOT_TYPES.MACHINERY_HIDING]: {
    type: HIDING_SPOT_TYPES.MACHINERY_HIDING,
    label: 'Compressor Housing',
    shortLabel: 'Machinery',
    interactPrompt: 'Hide Inside Machinery Bay',
    exitPrompt: 'Exit Machinery Bay',
    enclosure: 'enclosed',
    hidePlayerMesh: true,
    concealment: 0.98,
    maxDurationSec: 18,
    warningRatio: 0.7,
    entrySoundRange: 2.8,
    exitSoundRange: 3.4,
    ejectSoundRange: 8.8,
    noiseDamping: 0.52,
    closeDiscoveryRadius: 0,
    verticalElevation: 0.12,
    flashlightExposureRate: 0.46,
    flashlightDetectRange: 8.0,
    triggerRadius: 2.45,
    subtitles: {
      enter: 'Slipping into compressor bay',
      exit: 'Stepping clear of turbine',
      warning: 'Turbine housing overheating',
      eject: 'Compressor vents hot steam!',
    },
    cameraPose: {
      eyeHeight: 1.145,
      playerOffsetY: 0.12,
      tpFollowDistance: 1.64,
      tpFollowHeight: 1.1,
      freeLookTargetHeight: 0.68,
      yawHalfArc: Math.PI * 0.4,
      minPitch: -0.38,
      maxPitch: 0.32,
      tpMachineryFrontView: true,
      tpViewDistance: 1.64,
      tpViewHeight: 1.1,
      tpViewSideOffset: -0.28,
      tpViewTargetHeight: 0.68,
      tpFreeLookOrbitArc: Math.PI * 0.36,
      tpFreeLookMinFloorY: 0.42,
      tpFreeLookMinOutwardZ: 0.66,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 't_junction', 'corner'],
      halfWidth: 0.8,
      halfDepthBack: 0.48,
      halfDepthFront: 0.48,
      wallGap: 0.04,
      interiorLocal: { x: 0.38, y: 0.12, z: -0.09 },
      entryLocal: { x: -0.04, y: 0, z: 0.92 },
      exitLocal: { x: -0.04, y: 0, z: 0.92 },
      approachLocal: { x: -0.04, y: 0, z: 0.92 },
      thresholdLocal: { x: 0.36, y: 0.06, z: 0.45 },
      latchLocal: { x: 0.12, y: 0.93, z: 0.405 },
      hingeLocal: { x: 0.7, y: 0.87, z: 0.38 },
      interiorHandleLocal: { x: -0.56, y: 0.06, z: -0.032 },
      deckY: 0.12,
      verticalElevation: 0.12,
      suppressVerticalGrounding: true,
      lintelHeight: 1.58,
      sillHeight: 0.14,
      interiorHeight: 1.6,
      interiorWidth: 0.7,
      interiorDepth: 0.76,
      doorwayWidth: 0.64,
      louverEyeSlotWorldY: 1.265,
      concealedYawOffset: -0.26,
      crouchWeight: 0.52,
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: 0,
        halfW: 0.76,
        halfD: 0.44,
        blocksWhenEmpty: true,
      },
    },
  },

  [HIDING_SPOT_TYPES.WALL_ALCOVE]: {
    type: HIDING_SPOT_TYPES.WALL_ALCOVE,
    label: 'Wall Alcove',
    shortLabel: 'Alcove',
    interactPrompt: 'Hide in Wall Alcove',
    exitPrompt: 'Leave Wall Alcove',
    enclosure: 'recessed',
    hidePlayerMesh: false,
    concealment: 0.89,
    maxDurationSec: 26,
    warningRatio: 0.78,
    entrySoundRange: 1.8,
    exitSoundRange: 2.0,
    ejectSoundRange: 6.2,
    noiseDamping: 0.88,
    closeDiscoveryRadius: 2.15,
    flashlightExposureRate: 0.56,
    flashlightDetectRange: 9.8,
    triggerRadius: 2.25,
    subtitles: {
      enter: 'Pressing into dark wall alcove',
      exit: 'Stepping out of wall alcove',
      warning: 'Shallow alcove offers thin cover',
      eject: 'Foot scrapes concrete alcove',
    },
    cameraPose: {
      eyeHeight: 1.24,
      fpForwardOffset: 0.11,
      playerOffsetY: 0,
      tpFollowDistance: 1.6,
      tpFollowHeight: 1.5,
      freeLookTargetHeight: 0.96,
      yawHalfArc: Math.PI * 0.34,
      minPitch: -0.55,
      maxPitch: 0.48,
      tpInteriorFrontView: true,
      tpViewDistance: 1.6,
      tpViewHeight: 1.44,
      tpViewSideOffset: 0.34,
      tpViewTargetHeight: 0.96,
      tpFreeLookOrbitArc: Math.PI * 0.38,
      tpFreeLookMinFloorY: 0.42,
      tpFreeLookMinOutwardZ: 0.58,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 'corner', 't_junction'],
      halfWidth: 0.72,
      halfDepthBack: 0.38,
      halfDepthFront: 0.38,
      wallGap: 0.02,
      interiorLocal: { x: 0, y: 0, z: -0.12 },
      entryLocal: { x: 0, y: 0, z: 0.92 },
      exitLocal: { x: 0, y: 0, z: 0.92 },
      approachLocal: { x: 0, y: 0, z: 0.92 },
      thresholdLocal: { x: 0, y: 0, z: 0.22 },
      deckY: 0,
      verticalElevation: 0,
      suppressVerticalGrounding: false,
      concealedYawOffset: 0,
      crouchWeight: 0.25,
      recessDepth: 0.32,
      backWallLocalZ: -0.29,
      openingWidth: 1.07,
      pillarSpanWidth: 1.16,
      lintelHeight: 2.15,
      thresholdHeight: 0.04,
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: -0.12,
        halfW: 0.68,
        halfD: 0.24,
        blocksWhenEmpty: false,
      },
    },
  },

  [HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS]: {
    type: HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS,
    label: 'Heavy Curtains',
    shortLabel: 'Curtains',
    interactPrompt: 'Slip Behind Curtains',
    exitPrompt: 'Part Curtains & Exit',
    enclosure: 'semi_enclosed',
    hidePlayerMesh: false,
    concealment: 0.9,
    maxDurationSec: 24,
    warningRatio: 0.76,
    entrySoundRange: 1.6,
    exitSoundRange: 1.9,
    ejectSoundRange: 5.5,
    noiseDamping: 0.72,
    closeDiscoveryRadius: 1.85,
    flashlightExposureRate: 0.54,
    flashlightDetectRange: 9.2,
    triggerRadius: 2.35,
    subtitles: {
      enter: 'Heavy vinyl curtains rustle',
      exit: 'Parting heavy curtains',
      warning: 'Curtains sway in draft',
      eject: 'Curtain rail clatters',
    },
    cameraPose: {
      eyeHeight: 1.32,
      playerOffsetY: 0,
      tpFollowDistance: 1.65,
      tpFollowHeight: 1.58,
      freeLookTargetHeight: 1.0,
      yawHalfArc: Math.PI * 0.36,
      minPitch: -0.65,
      maxPitch: 0.5,
      tpInteriorFrontView: true,
      tpViewDistance: 1.65,
      tpViewHeight: 1.52,
      tpViewSideOffset: 0.36,
      tpViewTargetHeight: 1.0,
      tpFreeLookOrbitArc: Math.PI * 0.38,
      tpFreeLookMinFloorY: 0.42,
      tpFreeLookMinOutwardZ: 0.58,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 'corner', 't_junction'],
      halfWidth: 0.94,
      halfDepthBack: 0.52,
      halfDepthFront: 0.52,
      wallGap: 0.04,
      interiorLocal: { x: 0, y: 0, z: -0.16 },
      entryLocal: { x: 0, y: 0, z: 0.98 },
      exitLocal: { x: 0, y: 0, z: 0.98 },
      approachLocal: { x: 0, y: 0, z: 0.98 },
      thresholdLocal: { x: 0, y: 0, z: 0.24 },
      curtainPlaneLocal: { x: 0, y: 2.22, z: 0.18 },
      deckY: 0,
      verticalElevation: 0,
      suppressVerticalGrounding: false,
      concealedYawOffset: 0,
      crouchWeight: 0.15,
      curtainRailY: 2.24,
      clearSpanWidth: 1.44,
      stripCount: 6,
      stripSpan: 1.44,
      stripWidth: 0.2,
      concealedPeepSweep: 0.14,
      tpCutawayOpacity: 0.35,
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: -0.16,
        halfW: 0.88,
        halfD: 0.36,
        blocksWhenEmpty: false,
      },
    },
  },

  [HIDING_SPOT_TYPES.FLOOR_HATCH]: {
    type: HIDING_SPOT_TYPES.FLOOR_HATCH,
    label: 'Floor Hatch Pit',
    shortLabel: 'Hatch',
    interactPrompt: 'Descend Floor Hatch',
    exitPrompt: 'Climb Out of Hatch',
    enclosure: 'enclosed',
    hidePlayerMesh: false,
    concealment: 1.0,
    maxDurationSec: 21,
    warningRatio: 0.72,
    entrySoundRange: 4.5,
    exitSoundRange: 4.8,
    ejectSoundRange: 8.6,
    noiseDamping: 0.65,
    closeDiscoveryRadius: 0,
    flashlightExposureRate: 0.42,
    flashlightDetectRange: 6.5,
    triggerRadius: 2.4,
    subtitles: {
      enter: 'Heavy floor hatch clanks shut',
      exit: 'Lifting floor hatch lid',
      warning: 'Damp fumes filling maintenance pit',
      eject: 'Hatch lid slams upward',
    },
    cameraPose: {
      eyeHeight: 1.14,
      fpEyeHeight: 1.39,
      fpForwardOffset: 0.08,
      playerOffsetY: -1.24,
      tpFollowDistance: 1.28,
      tpFollowHeight: 1.98,
      freeLookTargetHeight: 0.72,
      yawHalfArc: null,
      minPitch: -0.35,
      maxPitch: 0.85,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 'dead_end', 'corner'],
      halfWidth: 0.64,
      halfDepthBack: 0.64,
      halfDepthFront: 0.64,
      wallGap: 0.22,
      pitHalfW: 0.56,
      pitHalfD: 0.56,
      interiorLocal: { x: 0, y: -1.24, z: -0.08 },
      entryLocal: { x: 0, y: 0, z: 1.05 },
      exitLocal: { x: 0, y: 0, z: 1.05 },
      approachLocal: { x: 0, y: 0, z: 0.76 },
      thresholdLocal: { x: 0, y: 0, z: 0.42 },
      ladderTopLocal: { x: 0, y: -0.2, z: 0.08 },
      ladderBottomLocal: { x: 0, y: -1.24, z: 0.08 },
      deckY: -1.24,
      verticalElevation: -1.24,
      suppressVerticalGrounding: true,
      concealedYawOffset: 0,
      crouchWeight: 1.0,
      pitDepth: 1.24,
      pitWidth: 1.12,
      pitDepthSpan: 1.12,
      collarHeight: 0.12,
      collarClearPeakY: 0.14,
      fpPeepOpenProgress: 0.18,
      tpCutawayOpacity: 0.28,
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: 0,
        halfW: 0.6,
        halfD: 0.6,
        blocksWhenEmpty: false,
      },
    },
  },

  [HIDING_SPOT_TYPES.STORAGE_SHELVES]: {
    type: HIDING_SPOT_TYPES.STORAGE_SHELVES,
    label: 'Storage Racks',
    shortLabel: 'Shelves',
    interactPrompt: 'Duck Behind Storage Racks',
    exitPrompt: 'Step Out From Racks',
    enclosure: 'crouched',
    hidePlayerMesh: false,
    concealment: 0.91,
    maxDurationSec: 24,
    warningRatio: 0.75,
    entrySoundRange: 2.5,
    exitSoundRange: 2.8,
    ejectSoundRange: 6.8,
    noiseDamping: 0.8,
    closeDiscoveryRadius: 1.95,
    flashlightExposureRate: 0.5,
    flashlightDetectRange: 8.8,
    triggerRadius: 2.35,
    subtitles: {
      enter: 'Slipping behind storage crates',
      exit: 'Emerging from storage racks',
      warning: 'Loose crate shifts on rack',
      eject: 'Metal shelf rattles loudly',
    },
    cameraPose: {
      eyeHeight: 0.88,
      playerOffsetY: 0,
      tpFollowDistance: 1.58,
      tpFollowHeight: 1.12,
      freeLookTargetHeight: 0.64,
      yawHalfArc: Math.PI * 0.56,
      minPitch: -0.38,
      maxPitch: 0.38,
      tpStorageShelvesFrontView: true,
      tpViewDistance: 1.66,
      tpViewHeight: 1.14,
      tpViewSideOffset: 0.4,
      tpViewTargetHeight: 0.64,
      tpFreeLookOrbitArc: Math.PI * 0.36,
      tpFreeLookMinFloorY: 0.42,
      tpFreeLookMinOutwardZ: 0.62,
    },
    placement: {
      requiresWall: true,
      preferredTopologies: ['straight', 'corner', 'dead_end'],
      halfWidth: 0.84,
      halfDepthBack: 0.4,
      halfDepthFront: 0.4,
      wallGap: 0.04,
      interiorLocal: { x: -0.02, y: 0, z: -0.06 },
      entryLocal: { x: 0, y: 0, z: 0.94 },
      exitLocal: { x: 0, y: 0, z: 0.94 },
      approachLocal: { x: 0, y: 0, z: 0.88 },
      thresholdLocal: { x: -0.02, y: 0, z: 0.34 },
      tarpPivotLocal: { x: 0, y: 1.36, z: 0.38 },
      deckY: 0,
      verticalElevation: 0,
      suppressVerticalGrounding: false,
      concealedYawOffset: STORAGE_SHELVES_CONCEALED_BODY_YAW_OFFSET,
      crouchWeight: 1.0,
      midShelfClearance: 1.355,
      topShelfHeight: 2.08,
      bayWidth: 1.46,
      bayDepth: 0.8075,
      tpCutawayOpacity: 0.28,
      colliderSpec: {
        kind: 'obb',
        localX: 0,
        localZ: -0.04,
        halfW: 0.8,
        halfD: 0.34,
        blocksWhenEmpty: true,
      },
    },
  },
});

const TWO_PI = Math.PI * 2;

function normalizeAngleSigned(angle) {
  if (!Number.isFinite(angle)) return 0;
  let a = (angle + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

export function isValidHidingSpotType(type) {
  return Boolean(
    type && Object.prototype.hasOwnProperty.call(HIDING_SPOT_CONFIG, type)
  );
}

export function getHidingSpotConfig(type) {
  return isValidHidingSpotType(type) ? HIDING_SPOT_CONFIG[type] : null;
}

export function isCrouchedHidingSpot(spotOrType) {
  const type =
    typeof spotOrType === 'string'
      ? spotOrType
      : spotOrType?.spotType || spotOrType?.type || null;
  const cfg = getHidingSpotConfig(type);
  return Boolean(cfg && cfg.enclosure === 'crouched');
}

/**
 * Converts local `(lx, lz)` coordinates relative to a hiding spot center/yaw
 * into world-space `{ x, z }`.
 */
export function localToWorldSpotOffset(arg1, arg2, arg3, arg4, arg5) {
  let centerX, centerZ, yaw, lx, lz;
  if (arg4 !== undefined && arg5 !== undefined) {
    // 5-argument form: (centerX, centerZ, yaw, lx, lz)
    centerX = Number(arg1) || 0;
    centerZ = Number(arg2) || 0;
    yaw = Number(arg3) || 0;
    lx = Number(arg4) || 0;
    lz = Number(arg5) || 0;
  } else {
    // 3-argument form: (lx, lz, yaw)
    centerX = 0;
    centerZ = 0;
    lx = Number(arg1) || 0;
    lz = Number(arg2) || 0;
    yaw = Number(arg3) || 0;
  }
  const cos = Math.cos(yaw || 0);
  const sin = Math.sin(yaw || 0);
  return {
    x: centerX + lx * cos + lz * sin,
    z: centerZ - lx * sin + lz * cos,
  };
}

/**
 * Normalizes a hiding spot type, descriptor, or pose override object into a
 * canonical camera/presentation hiding pose consumable by CameraRig and
 * NativeSceneSession.
 */
export function resolveHidingCameraPose(spotOrType = null, overrides = null) {
  const source =
    typeof spotOrType === 'string'
      ? { spotType: spotOrType }
      : spotOrType && typeof spotOrType === 'object'
        ? spotOrType
        : {};
  const extra =
    overrides && typeof overrides === 'object' ? overrides : {};

  const spotType =
    extra.spotType ||
    extra.type ||
    source.spotType ||
    source.type ||
    null;
  const cfg = getHidingSpotConfig(spotType);
  const cfgPose = cfg?.cameraPose || null;
  const srcPose =
    source.cameraPose && typeof source.cameraPose === 'object'
      ? source.cameraPose
      : null;

  const merged = {
    ...(cfgPose || {}),
    ...(srcPose || {}),
    ...source,
    ...extra,
  };

  if (merged.active === false) {
    return null;
  }

  const rawWallYaw = Number.isFinite(merged.wallYaw)
    ? merged.wallYaw
    : Number.isFinite(merged.yaw)
      ? merged.yaw
      : null;
  const wallYaw =
    rawWallYaw !== null ? normalizeAngleSigned(rawWallYaw) : null;
  const rawCenterYaw = Number.isFinite(merged.centerYaw)
    ? merged.centerYaw
    : wallYaw !== null
      ? normalizeAngleSigned(wallYaw + Math.PI)
      : null;
  const centerYaw =
    rawCenterYaw !== null ? normalizeAngleSigned(rawCenterYaw) : null;

  const tpInteriorFrontView = Boolean(
    merged.tpInteriorFrontView ||
      merged.tpCrawlspaceFrontView ||
      merged.tpMachineryFrontView ||
      merged.tpStorageShelvesFrontView
  );

  const followDistance = Number.isFinite(merged.followDistance)
    ? merged.followDistance
    : Number.isFinite(merged.tpFollowDistance)
      ? merged.tpFollowDistance
      : null;
  const followHeight = Number.isFinite(merged.followHeight)
    ? merged.followHeight
    : Number.isFinite(merged.tpFollowHeight)
      ? merged.tpFollowHeight
      : null;

  const spotCenterX = Number.isFinite(merged.spotCenterX)
    ? merged.spotCenterX
    : Number.isFinite(merged.centerX)
      ? merged.centerX
      : Number.isFinite(merged.worldX)
        ? merged.worldX
        : Number.isFinite(merged.x)
          ? merged.x
          : null;
  const spotCenterZ = Number.isFinite(merged.spotCenterZ)
    ? merged.spotCenterZ
    : Number.isFinite(merged.centerZ)
      ? merged.centerZ
      : Number.isFinite(merged.worldZ)
        ? merged.worldZ
        : Number.isFinite(merged.z)
          ? merged.z
          : null;

  const hidePlayerMesh =
    typeof merged.hidePlayerMesh === 'boolean'
      ? merged.hidePlayerMesh
      : Boolean(cfg?.hidePlayerMesh);

  const crouchWeight = Number.isFinite(merged.crouchWeight)
    ? Math.max(0, Math.min(1, merged.crouchWeight))
    : cfg?.enclosure === 'crouched'
      ? 1
      : 0;

  return {
    active: true,
    spotType,
    transitionOnly: Boolean(merged.transitionOnly),
    isConcealed:
      typeof merged.isConcealed === 'boolean'
        ? merged.isConcealed
        : !merged.transitionOnly,
    hidePlayerMesh,
    disallowWeapon:
      typeof merged.disallowWeapon === 'boolean'
        ? merged.disallowWeapon
        : true,
    disallowCameraToggle: Boolean(merged.disallowCameraToggle),
    lockMovement:
      typeof merged.lockMovement === 'boolean' ? merged.lockMovement : true,
    useInteractionArms: Boolean(merged.useInteractionArms),
    crouchWeight,
    wallYaw,
    centerYaw,
    spotCenterX,
    spotCenterZ,
    eyeHeight: Number.isFinite(merged.eyeHeight) ? merged.eyeHeight : null,
    fpEyeHeight: Number.isFinite(merged.fpEyeHeight)
      ? merged.fpEyeHeight
      : null,
    fpForwardOffset: Number.isFinite(merged.fpForwardOffset)
      ? merged.fpForwardOffset
      : 0,
    followDistance,
    followHeight,
    freeLookTargetHeight: Number.isFinite(merged.freeLookTargetHeight)
      ? merged.freeLookTargetHeight
      : null,
    yawHalfArc: Number.isFinite(merged.yawHalfArc) ? merged.yawHalfArc : null,
    minPitch: Number.isFinite(merged.minPitch) ? merged.minPitch : null,
    maxPitch: Number.isFinite(merged.maxPitch) ? merged.maxPitch : null,
    tpInteriorFrontView,
    tpViewDistance: Number.isFinite(merged.tpViewDistance)
      ? merged.tpViewDistance
      : null,
    tpViewHeight: Number.isFinite(merged.tpViewHeight)
      ? merged.tpViewHeight
      : null,
    tpViewSideOffset: Number.isFinite(merged.tpViewSideOffset)
      ? merged.tpViewSideOffset
      : null,
    tpViewTargetHeight: Number.isFinite(merged.tpViewTargetHeight)
      ? merged.tpViewTargetHeight
      : null,
    tpFreeLookOrbitArc: Number.isFinite(merged.tpFreeLookOrbitArc)
      ? merged.tpFreeLookOrbitArc
      : null,
    tpFreeLookMinFloorY: Number.isFinite(merged.tpFreeLookMinFloorY)
      ? merged.tpFreeLookMinFloorY
      : null,
    playerOffsetY: Number.isFinite(merged.playerOffsetY)
      ? merged.playerOffsetY
      : 0,
    suppressVerticalGrounding: Boolean(merged.suppressVerticalGrounding),
    tpFreeLookMinOutwardZ: Number.isFinite(merged.tpFreeLookMinOutwardZ)
      ? merged.tpFreeLookMinOutwardZ
      : null,
    playerPosition:
      merged.playerPosition && typeof merged.playerPosition === 'object'
        ? {
            x: merged.playerPosition.x,
            y: merged.playerPosition.y,
            z: merged.playerPosition.z,
          }
        : null,
    playerYaw: Number.isFinite(merged.playerYaw)
      ? normalizeAngleSigned(merged.playerYaw)
      : null,
    snapPlayerToAnchor: Boolean(merged.snapPlayerToAnchor),
  };
}
