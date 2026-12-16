import {
  ALL_HIDING_SPOT_TYPES,
  DEFAULT_HIDING_INTERACT_RANGE,
  HIDING_SPOT_TYPES,
  getHidingSpotConfig,
  isValidHidingSpotType,
  localToWorldSpotOffset,
} from './hidingConfig';
import { gridToWorld } from '../world/worldCoords';

/**
 * Canonical shared data model and metadata contract for all 8 hiding-spot
 * archetypes in THE ABYSS Android.
 *
 * Cleanly separates:
 *  1. Static archetype configuration & capability metadata (`staticConfig`)
 *  2. Deterministic procedural/manual spawn record (`spawn`)
 *  3. Mutable runtime lifecycle & scene ownership state (`runtime`)
 *
 * Also builds orientation-aware spatial footprints, independent interaction
 * boundaries, floor cutout apertures, and distinguishable collision metadata
 * (`category: 'hiding_spot'`, `propType: 'hiding_<type>'`).
 */

export const HIDING_SPOT_CATEGORY = 'hiding_spot';
export const HIDING_SPOT_COLLIDER_PREFIX = 'hiding_';

function normalizeZero(value) {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

function makeWorldAabbFromObb(cx, cz, halfW, halfD, yaw = 0, label = 'box') {
  const cos = Math.abs(Math.cos(yaw || 0));
  const sin = Math.abs(Math.sin(yaw || 0));
  const hx = normalizeZero(halfW * cos + halfD * sin);
  const hz = normalizeZero(halfW * sin + halfD * cos);
  return {
    label,
    cx: normalizeZero(cx),
    cz: normalizeZero(cz),
    yaw: normalizeZero(yaw || 0),
    localHalfW: normalizeZero(halfW),
    localHalfD: normalizeZero(halfD),
    halfW: hx,
    halfD: hz,
    minX: normalizeZero(cx - hx),
    maxX: normalizeZero(cx + hx),
    minZ: normalizeZero(cz - hz),
    maxZ: normalizeZero(cz + hz),
  };
}

const ARCHETYPE_METADATA_CACHE = new Map();

function buildStaticArchetypeMetadata(type) {
  const cfg = getHidingSpotConfig(type);
  if (!cfg) return null;

  const placement = cfg.placement || {};
  const colliderSpec = placement.colliderSpec || null;
  const isSolidGroundSpot =
    type === HIDING_SPOT_TYPES.METAL_CUPBOARD ||
    type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
    type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE ||
    type === HIDING_SPOT_TYPES.STORAGE_SHELVES;
  const hasDoor =
    type === HIDING_SPOT_TYPES.METAL_CUPBOARD ||
    type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
    type === HIDING_SPOT_TYPES.FLOOR_HATCH ||
    type === HIDING_SPOT_TYPES.STORAGE_SHELVES;
  const hasLatch = type === HIDING_SPOT_TYPES.MACHINERY_HIDING;
  const hasCurtain =
    type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE ||
    type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS;
  const hasFloorCutout = type === HIDING_SPOT_TYPES.FLOOR_HATCH;
  const blocksWhenEmpty = Boolean(colliderSpec?.blocksWhenEmpty);
  const supportsColliderSuppression =
    blocksWhenEmpty || type === HIDING_SPOT_TYPES.FLOOR_HATCH;
  const blocksVision =
    type === HIDING_SPOT_TYPES.METAL_CUPBOARD ||
    type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
    type === HIDING_SPOT_TYPES.STORAGE_SHELVES ||
    type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS;
  const suppressVerticalGrounding =
    type === HIDING_SPOT_TYPES.ELEVATED_PLATFORM ||
    type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
    type === HIDING_SPOT_TYPES.FLOOR_HATCH;
  const deckY = Number.isFinite(placement.deckY)
    ? placement.deckY
    : Number.isFinite(cfg.verticalElevation)
      ? cfg.verticalElevation
      : Number(cfg.cameraPose?.playerOffsetY) || 0;

  const halfWidth = Number.isFinite(placement.halfWidth) ? placement.halfWidth : 0.7;
  const halfDepthBack = Number.isFinite(placement.halfDepthBack)
    ? placement.halfDepthBack
    : 0.4;
  const halfDepthFront = Number.isFinite(placement.halfDepthFront)
    ? placement.halfDepthFront
    : 0.4;
  const halfDepth = Math.max(halfDepthBack, halfDepthFront);

  return Object.freeze({
    type,
    category: HIDING_SPOT_CATEGORY,
    propType: `${HIDING_SPOT_COLLIDER_PREFIX}${type}`,
    label: cfg.label,
    shortLabel: cfg.shortLabel,
    interactPrompt: cfg.interactPrompt,
    exitPrompt: cfg.exitPrompt,
    enclosure: cfg.enclosure,
    capabilities: Object.freeze({
      requiresWall: placement.requiresWall !== false,
      preferredTopologies: Object.freeze([...(placement.preferredTopologies || [])]),
      crouched: cfg.enclosure === 'crouched',
      elevated: cfg.enclosure === 'elevated',
      recessed: cfg.enclosure === 'recessed',
      enclosed: cfg.enclosure === 'enclosed',
      semiEnclosed: cfg.enclosure === 'semi_enclosed',
      hidePlayerMesh: Boolean(cfg.hidePlayerMesh),
      isSolidGroundSpot,
      blocksWhenEmpty,
      enemyOnlyWhenOccupied: isSolidGroundSpot,
      blocksVision,
      supportsColliderSuppression,
      suppressVerticalGrounding,
      requiresGroundingSuppression: suppressVerticalGrounding,
      raisedDeck: type === HIDING_SPOT_TYPES.MACHINERY_HIDING,
      deckY,
      hasDoor,
      hasLatch,
      hasCurtain,
      hasFloorCutout,
      verticalElevation: deckY,
      ledgeGrabHeight: Number.isFinite(cfg.ledgeGrabHeight)
        ? cfg.ledgeGrabHeight
        : null,
    }),
    stealth: Object.freeze({
      concealment: cfg.concealment,
      maxDurationSec: cfg.maxDurationSec,
      warningRatio: cfg.warningRatio,
      entrySoundRange: cfg.entrySoundRange,
      exitSoundRange: cfg.exitSoundRange,
      ejectSoundRange: cfg.ejectSoundRange,
      noiseDamping: cfg.noiseDamping,
      closeDiscoveryRadius: cfg.closeDiscoveryRadius || 0,
      flashlightExposureRate: cfg.flashlightExposureRate,
      flashlightDetectRange: cfg.flashlightDetectRange,
    }),
    interaction: Object.freeze({
      triggerRadius: cfg.triggerRadius || DEFAULT_HIDING_INTERACT_RANGE,
      interactPrompt: cfg.interactPrompt,
      exitPrompt: cfg.exitPrompt,
      entryLocal: Object.freeze({
        x: Number(placement.entryLocal?.x) || 0,
        y: Number(placement.entryLocal?.y) || 0,
        z: Number(placement.entryLocal?.z) || 0.9,
      }),
      exitLocal: Object.freeze({
        x: Number(placement.exitLocal?.x ?? placement.entryLocal?.x) || 0,
        y: Number(placement.exitLocal?.y ?? placement.entryLocal?.y) || 0,
        z: Number(placement.exitLocal?.z ?? placement.entryLocal?.z) || 0.9,
      }),
      approachLocal: placement.approachLocal
        ? Object.freeze({
            x: Number(placement.approachLocal.x) || 0,
            y: Number(placement.approachLocal.y) || 0,
            z: Number(placement.approachLocal.z) || 0,
          })
        : null,
      thresholdLocal: placement.thresholdLocal
        ? Object.freeze({
            x: Number(placement.thresholdLocal.x) || 0,
            y: Number(placement.thresholdLocal.y) || 0,
            z: Number(placement.thresholdLocal.z) || 0,
          })
        : null,
      interiorLocal: Object.freeze({
        x: Number(placement.interiorLocal?.x) || 0,
        y: Number(placement.interiorLocal?.y) || deckY,
        z: Number(placement.interiorLocal?.z) || 0,
      }),
      concealedYawOffset: Number.isFinite(placement.concealedYawOffset)
        ? placement.concealedYawOffset
        : 0,
      deckY,
      suppressVerticalGrounding,
    }),
    dimensions: Object.freeze({
      width: normalizeZero(halfWidth * 2),
      depth: normalizeZero(halfDepthBack + halfDepthFront),
      halfWidth,
      halfDepth,
      halfDepthBack,
      halfDepthFront,
      wallGap: Number.isFinite(placement.wallGap) ? placement.wallGap : 0.04,
      pitHalfW: Number.isFinite(placement.pitHalfW) ? placement.pitHalfW : 0,
      pitHalfD: Number.isFinite(placement.pitHalfD) ? placement.pitHalfD : 0,
    }),
    colliderSpec: colliderSpec
      ? Object.freeze({
          kind: colliderSpec.kind || 'obb',
          localX: Number(colliderSpec.localX) || 0,
          localZ: Number(colliderSpec.localZ) || 0,
          halfW: Number(colliderSpec.halfW) || halfWidth,
          halfD: Number(colliderSpec.halfD) || halfDepth,
          blocksWhenEmpty: Boolean(colliderSpec.blocksWhenEmpty),
          enemyOnlyWhenOccupied: isSolidGroundSpot,
          blocksVision,
        })
      : null,
    visualConfig: Object.freeze({
      cameraPose: cfg.cameraPose,
      subtitles: cfg.subtitles,
    }),
  });
}

for (let i = 0; i < ALL_HIDING_SPOT_TYPES.length; i += 1) {
  const type = ALL_HIDING_SPOT_TYPES[i];
  const built = buildStaticArchetypeMetadata(type);
  if (built) {
    ARCHETYPE_METADATA_CACHE.set(type, built);
  }
}

export function getHidingSpotStaticMetadata(type) {
  if (!isValidHidingSpotType(type)) return null;
  return ARCHETYPE_METADATA_CACHE.get(type) || null;
}

export function resolveHidingSpotId(spec = {}) {
  if (typeof spec?.id === 'string' && spec.id.trim().length > 0) {
    return spec.id.trim();
  }
  const type = isValidHidingSpotType(spec?.type) ? spec.type : 'unknown';
  const row = Number.isInteger(spec?.row) ? spec.row : 0;
  const col = Number.isInteger(spec?.col) ? spec.col : 0;
  return `hiding-${type}-${row}-${col}`;
}

/**
 * Computes orientation-aware world coordinates, interaction anchors,
 * collision footprint, and optional `floor_hatch` cutout bounds without any
 * dependency on Three.js meshes.
 */
export function computeHidingSpotSpatialMetadata(spec = {}, maze = null) {
  if (!spec || !isValidHidingSpotType(spec.type)) {
    return null;
  }

  const staticMeta = getHidingSpotStaticMetadata(spec.type);
  const cfg = getHidingSpotConfig(spec.type);
  const placement = cfg.placement;
  const dims = staticMeta.dimensions;

  const row = Number.isInteger(spec.row) ? spec.row : 0;
  const col = Number.isInteger(spec.col) ? spec.col : 0;

  let x = Number.isFinite(spec.x)
    ? spec.x
    : Number.isFinite(spec.worldPos?.x)
      ? spec.worldPos.x
      : NaN;
  let z = Number.isFinite(spec.z)
    ? spec.z
    : Number.isFinite(spec.worldPos?.z)
      ? spec.worldPos.z
      : NaN;
  const y = Number.isFinite(spec.y)
    ? spec.y
    : Number.isFinite(spec.worldPos?.y)
      ? spec.worldPos.y
      : 0;

  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    const cellWorld = maze ? gridToWorld(row, col, maze) : null;
    x = cellWorld ? cellWorld.x : 0;
    z = cellWorld ? cellWorld.z : 0;
  }

  const wallYaw = normalizeZero(Number.isFinite(spec.wallYaw) ? spec.wallYaw : 0);

  const fallbackEntry = localToWorldSpotOffset(
    x,
    z,
    wallYaw,
    placement.entryLocal.x,
    placement.entryLocal.z
  );
  const entryAnchor = {
    x: normalizeZero(
      Number.isFinite(spec.entryAnchor?.x) ? spec.entryAnchor.x : fallbackEntry.x
    ),
    y: normalizeZero(Number.isFinite(spec.entryAnchor?.y) ? spec.entryAnchor.y : 0),
    z: normalizeZero(
      Number.isFinite(spec.entryAnchor?.z) ? spec.entryAnchor.z : fallbackEntry.z
    ),
  };

  const fallbackInterior = localToWorldSpotOffset(
    x,
    z,
    wallYaw,
    placement.interiorLocal.x,
    placement.interiorLocal.z
  );
  const interiorAnchor = {
    x: normalizeZero(
      Number.isFinite(spec.interiorAnchor?.x)
        ? spec.interiorAnchor.x
        : fallbackInterior.x
    ),
    y: normalizeZero(
      Number.isFinite(spec.interiorAnchor?.y)
        ? spec.interiorAnchor.y
        : Number(cfg.cameraPose?.playerOffsetY) || Number(placement.interiorLocal?.y) || 0
    ),
    z: normalizeZero(
      Number.isFinite(spec.interiorAnchor?.z)
        ? spec.interiorAnchor.z
        : fallbackInterior.z
    ),
  };

  const bodyBox = makeWorldAabbFromObb(
    x,
    z,
    dims.halfWidth,
    dims.halfDepth,
    wallYaw,
    'hiding_body'
  );

  let colliderBox = null;
  if (staticMeta.colliderSpec) {
    const cWorld = localToWorldSpotOffset(
      x,
      z,
      wallYaw,
      staticMeta.colliderSpec.localX,
      staticMeta.colliderSpec.localZ
    );
    colliderBox = makeWorldAabbFromObb(
      cWorld.x,
      cWorld.z,
      staticMeta.colliderSpec.halfW,
      staticMeta.colliderSpec.halfD,
      wallYaw,
      'hiding_collider'
    );
  }

  let floorCutout = null;
  if (staticMeta.capabilities.hasFloorCutout) {
    const pitHalfW = dims.pitHalfW || 0.56;
    const pitHalfD = dims.pitHalfD || 0.56;
    const box = makeWorldAabbFromObb(
      x,
      z,
      pitHalfW,
      pitHalfD,
      wallYaw,
      'floor_hatch_cutout'
    );
    floorCutout = {
      id: resolveHidingSpotId(spec),
      kind: HIDING_SPOT_CATEGORY,
      row,
      col,
      cx: box.cx,
      cz: box.cz,
      halfW: box.halfW,
      halfD: box.halfD,
      minX: box.minX,
      maxX: box.maxX,
      minZ: box.minZ,
      maxZ: box.maxZ,
      yaw: wallYaw,
    };
  }

  return {
    worldPos: {
      x: normalizeZero(x),
      y: normalizeZero(y),
      z: normalizeZero(z),
    },
    wallYaw,
    entryAnchor,
    interiorAnchor,
    bodyBox,
    colliderBox,
    floorCutout,
    triggerRadius: staticMeta.interaction.triggerRadius,
  };
}

/**
 * Builds an independent interaction boundary descriptor decoupled from 3D meshes.
 */
export function buildHidingSpotInteractionBoundary(specOrRecord = {}, maze = null) {
  const type = specOrRecord.type;
  const staticMeta =
    specOrRecord.staticConfig || getHidingSpotStaticMetadata(type);
  if (!staticMeta) return null;

  const spatial =
    specOrRecord.spatial ||
    computeHidingSpotSpatialMetadata(
      specOrRecord.spawn || specOrRecord,
      maze
    );
  if (!spatial) return null;

  const id = specOrRecord.id || resolveHidingSpotId(specOrRecord.spawn || specOrRecord);
  return {
    id,
    type,
    category: HIDING_SPOT_CATEGORY,
    wallSide: specOrRecord.wallSide || specOrRecord.spawn?.wallSide || 'north',
    wallYaw: spatial.wallYaw,
    center: { ...spatial.worldPos },
    entryAnchor: { ...spatial.entryAnchor },
    interiorAnchor: { ...spatial.interiorAnchor },
    triggerRadius: spatial.triggerRadius,
    bounds: spatial.bodyBox ? { ...spatial.bodyBox } : null,
    interactPrompt: staticMeta.interactPrompt,
    exitPrompt: staticMeta.exitPrompt,
  };
}

/**
 * Builds collision & spatial hook metadata distinguishable from ordinary
 * environmental props (`category: 'hiding_spot'`, `propType: 'hiding_<type>'`).
 */
export function buildHidingSpotCollisionMetadata(specOrRecord = {}, maze = null) {
  const type = specOrRecord.type;
  const staticMeta =
    specOrRecord.staticConfig || getHidingSpotStaticMetadata(type);
  if (!staticMeta) return null;

  const spawn = specOrRecord.spawn || specOrRecord;
  const spatial =
    specOrRecord.spatial || computeHidingSpotSpatialMetadata(spawn, maze);
  if (!spatial) return null;

  const id = specOrRecord.id || resolveHidingSpotId(spawn);
  const row = Number.isInteger(spawn.row) ? spawn.row : 0;
  const col = Number.isInteger(spawn.col) ? spawn.col : 0;
  const colSpec = staticMeta.colliderSpec;
  const colliderBox = spatial.colliderBox;

  return {
    id: `${id}:collider`,
    ownerId: id,
    spotId: id,
    spotType: type,
    category: HIDING_SPOT_CATEGORY,
    propType: staticMeta.propType,
    row,
    col,
    kind: colSpec?.kind || 'obb',
    shape: colSpec?.kind || 'obb',
    cx: colliderBox ? colliderBox.cx : spatial.worldPos.x,
    cz: colliderBox ? colliderBox.cz : spatial.worldPos.z,
    yaw: spatial.wallYaw,
    halfW: colSpec ? colSpec.halfW : staticMeta.dimensions.halfWidth,
    halfD: colSpec ? colSpec.halfD : staticMeta.dimensions.halfDepth,
    localHalfW: colSpec ? colSpec.halfW : staticMeta.dimensions.halfWidth,
    localHalfD: colSpec ? colSpec.halfD : staticMeta.dimensions.halfDepth,
    worldBounds: colliderBox ? { ...colliderBox } : { ...spatial.bodyBox },
    bodyBounds: spatial.bodyBox ? { ...spatial.bodyBox } : null,
    blocksWhenEmpty: Boolean(colSpec?.blocksWhenEmpty),
    enemyOnlyWhenOccupied: Boolean(colSpec?.enemyOnlyWhenOccupied),
    blocksVision: Boolean(colSpec?.blocksVision),
    allowCorridorBlock: false,
    traversable: !colSpec?.blocksWhenEmpty,
    stepHeight: 0,
    floorCutout: spatial.floorCutout ? { ...spatial.floorCutout } : null,
  };
}

/**
 * Normalizes a hiding-spot spawn record (deterministic or manual) into the
 * canonical serializable placement payload stored on `maze.hidingSpots`.
 */
export function createHidingSpotSpawnRecord(spec = {}, maze = null, meta = {}) {
  if (!spec || !isValidHidingSpotType(spec.type)) {
    throw new Error(`Unsupported hiding spot type: ${spec?.type}`);
  }

  const staticMeta = getHidingSpotStaticMetadata(spec.type);
  const spatial = computeHidingSpotSpatialMetadata(spec, maze);
  const id = resolveHidingSpotId(spec);
  const row = Number.isInteger(spec.row) ? spec.row : 0;
  const col = Number.isInteger(spec.col) ? spec.col : 0;
  const isManual = Boolean(spec.isManual || spec.placementOrigin === 'manual');

  return {
    id,
    type: spec.type,
    category: HIDING_SPOT_CATEGORY,
    row,
    col,
    wallSide: spec.wallSide || 'north',
    wallRow: Number.isInteger(spec.wallRow) ? spec.wallRow : null,
    wallCol: Number.isInteger(spec.wallCol) ? spec.wallCol : null,
    wallYaw: spatial.wallYaw,
    x: spatial.worldPos.x,
    y: spatial.worldPos.y,
    z: spatial.worldPos.z,
    worldPos: { ...spatial.worldPos },
    entryAnchor: { ...spatial.entryAnchor },
    interiorAnchor: { ...spatial.interiorAnchor },
    dimensions: { ...staticMeta.dimensions },
    bounds: { ...spatial.bodyBox },
    colliderBounds: spatial.colliderBox ? { ...spatial.colliderBox } : null,
    blocksWhenEmpty: staticMeta.capabilities.blocksWhenEmpty,
    floorCutout: spatial.floorCutout ? { ...spatial.floorCutout } : null,
    triggerRadius: spatial.triggerRadius,
    isManual,
    placementOrigin: spec.placementOrigin || (isManual ? 'manual' : 'automatic'),
    manualId: spec.manualId || null,
    placementPreference: spec.placementPreference || 'auto',
    level: Number.isFinite(meta.level ?? spec.level)
      ? Math.floor(meta.level ?? spec.level)
      : Number.isFinite(maze?.level)
        ? maze.level
        : 1,
    seed: meta.seed ?? spec.seed ?? maze?.seed ?? null,
  };
}

/**
 * Allocates isolated mutable runtime state for a hiding-spot instance.
 */
export function createHidingSpotRuntimeState(spec = {}) {
  const row = Number.isInteger(spec?.row) ? spec.row : 0;
  const col = Number.isInteger(spec?.col) ? spec.col : 0;
  return {
    isOccupied: false,
    timeHiddenSec: 0,
    exposure: 0,
    spottedEntering: false,
    compromised: false,
    flashlightLeak: false,
    warning: false,
    reenterCooldownSec: 0,
    compromisedCooldownSec: 0,
    openProgress: 0,
    latchProgress: 0,
    doorPulseTimer: 0,
    externalDoorOpenOverride: null,
    externalLatchOverride: null,
    doorCutawayOpacity: 1,
    externalCurtainState: null,
    curtainCutawayOpacity: 1,
    colliderSuppressed: false,
    colliderVersion: 1,
    swayPhase: ((row * 7 + col * 13) % 10) * 0.6,
    swayAmp: 0,
    flywheelAngle: 0,
    qualityPreset: 'high',
    sceneObject: null,
    ownedResources: new Set(),
    isDisposed: false,
  };
}

/**
 * Creates a complete canonical hiding-spot record combining static config,
 * spawn record, spatial/collision/interaction metadata, and runtime state.
 */
export function createHidingSpotRecord(spec = {}, maze = null, meta = {}) {
  const spawn = createHidingSpotSpawnRecord(spec, maze, meta);
  const staticConfig = getHidingSpotStaticMetadata(spawn.type);
  const spatial = computeHidingSpotSpatialMetadata(spawn, maze);
  const interactionBoundary = buildHidingSpotInteractionBoundary(
    { id: spawn.id, type: spawn.type, wallSide: spawn.wallSide, staticConfig, spatial },
    maze
  );
  const collisionMetadata = buildHidingSpotCollisionMetadata(
    { id: spawn.id, type: spawn.type, staticConfig, spawn, spatial },
    maze
  );
  const runtime = createHidingSpotRuntimeState(spawn);

  return {
    id: spawn.id,
    type: spawn.type,
    category: HIDING_SPOT_CATEGORY,
    staticConfig,
    spawn,
    spatial,
    interactionBoundary,
    collisionMetadata,
    runtime,
  };
}
