import {
  DEFAULT_HIDING_INTERACT_RANGE,
  HIDING_SPOT_CONFIG,
  HIDING_SPOT_TYPES,
  MACHINERY_CONCEALED_BODY_YAW_OFFSET,
  PIPE_CRAWLSPACE_CONCEALED_BODY_YAW_OFFSET,
  STORAGE_SHELVES_CONCEALED_BODY_YAW_OFFSET,
  localToWorldSpotOffset,
} from '../mechanics/hidingConfig';
import {
  HIDING_SPOT_CATEGORY,
  createHidingSpotRecord,
} from '../mechanics/hidingSpotModel';
import { hasLineOfSightInMaze } from '../world/gridCollision';
import { resolveColliderHeight } from '../world/propCollision';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig';
import {
  disposeMaterialWithTierPeer,
  isSharedResource,
} from './sharedResources';

const TWO_PI = Math.PI * 2;

function normalizeZero(value) {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

function normalizeAngleSigned(angle) {
  if (!Number.isFinite(angle)) return 0;
  let a = (angle + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

/**
 * Shared runtime instance wrapper for an individual hiding spot in THE ABYSS Android.
 *
 * Wraps the canonical `createHidingSpotRecord` data model (static archetype
 * metadata, spawn record, spatial bounds/anchors, collision metadata, and
 * mutable runtime lifecycle state) for all 8 hiding-spot archetypes, exposes P07
 * door/latch/curtain/cutaway hooks, and tracks instance-owned resources strictly
 * separated from shared pools via `isSharedResource`.
 */
export class HidingSpotAgent {
  constructor(spec = {}, maze = null, options = {}) {
    this.maze = maze || null;
    this.record = createHidingSpotRecord(spec, this.maze, {
      level: spec?.level ?? maze?.level,
      seed: spec?.seed ?? maze?.seed,
    });

    const { spawn, staticConfig, spatial, interactionBoundary, collisionMetadata, runtime } =
      this.record;

    this.id = spawn.id;
    this.type = spawn.type;
    this.category = HIDING_SPOT_CATEGORY;
    this.row = spawn.row;
    this.col = spawn.col;
    this.wallSide = spawn.wallSide;
    this.wallRow = spawn.wallRow;
    this.wallCol = spawn.wallCol;
    this.wallYaw = spawn.wallYaw;
    this.staticConfig = staticConfig;
    this.config = HIDING_SPOT_CONFIG[this.type];
    this.spawn = spawn;
    this.spatial = spatial;
    this.interactionBoundary = interactionBoundary;
    this.collisionMetadata = collisionMetadata;
    this.runtime = runtime;

    this.isManual = spawn.isManual;
    this.placementOrigin = spawn.placementOrigin;
    this.manualId = spawn.manualId;
    this.placementPreference = spawn.placementPreference;
    this.worldPos = { ...spawn.worldPos };
    this.entryAnchor = { ...spawn.entryAnchor };
    this.interiorAnchor = { ...spawn.interiorAnchor };
    this.bounds = { ...spawn.bounds };
    this.floorCutout = spawn.floorCutout ? { ...spawn.floorCutout } : null;

    this.isDisposed = false;
    this.isOccupied = false;
    this.timeHiddenSec = 0;
    this.exposure = 0;
    this.spottedEntering = false;
    this.compromised = false;
    this.flashlightLeak = false;
    this.warning = false;
    this.reenterCooldownSec = 0;
    this.compromisedCooldownSec = 0;

    this._openProgress = 0;
    this._latchProgress = 0;
    this._doorPulseTimer = 0;
    this._externalDoorOpenOverride = null;
    this._externalLatchOverride = null;
    this._doorCutawayOpacity = 1;
    this._externalCurtainState = null;
    this._curtainCutawayOpacity = 1;
    this._colliderSuppressed = false;
    this._swayPhase = runtime.swayPhase;
    this._swayAmp = 0;
    this._flywheelAngle = 0;
    this._colliderVersion = 1;
    this._qualityPreset = normalizeQualityPreset(
      options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
    );
    this.runtime.qualityPreset = this._qualityPreset;

    this._ownedResources = this.runtime.ownedResources;
    this._qualitySyncer =
      typeof options?.qualitySyncer === 'function' ? options.qualitySyncer : null;
    this._visualUpdater =
      typeof options?.visualUpdater === 'function' ? options.visualUpdater : null;
    this._onAudioEvent =
      typeof options?.onAudioEvent === 'function' ? options.onAudioEvent : null;

    this.mesh = null;
    if (typeof options?.meshFactory === 'function') {
      const builtMesh = options.meshFactory(this.spawn, this);
      if (builtMesh) {
        this.attachSceneObject(builtMesh, options?.ownedResources);
      }
    }
  }

  _syncRuntimeSnapshot() {
    this.runtime.isOccupied = this.isOccupied;
    this.runtime.timeHiddenSec = this.timeHiddenSec;
    this.runtime.exposure = this.exposure;
    this.runtime.spottedEntering = this.spottedEntering;
    this.runtime.compromised = this.compromised;
    this.runtime.flashlightLeak = this.flashlightLeak;
    this.runtime.warning = this.warning;
    this.runtime.reenterCooldownSec = this.reenterCooldownSec;
    this.runtime.compromisedCooldownSec = this.compromisedCooldownSec;
    this.runtime.openProgress = this._openProgress;
    this.runtime.latchProgress = this._latchProgress;
    this.runtime.doorPulseTimer = this._doorPulseTimer;
    this.runtime.externalDoorOpenOverride = this._externalDoorOpenOverride;
    this.runtime.externalLatchOverride = this._externalLatchOverride;
    this.runtime.doorCutawayOpacity = this._doorCutawayOpacity;
    this.runtime.externalCurtainState = this._externalCurtainState;
    this.runtime.curtainCutawayOpacity = this._curtainCutawayOpacity;
    this.runtime.colliderSuppressed = this._colliderSuppressed;
    this.runtime.colliderVersion = this._colliderVersion;
    this.runtime.swayPhase = this._swayPhase;
    this.runtime.swayAmp = this._swayAmp;
    this.runtime.flywheelAngle = this._flywheelAngle;
    this.runtime.qualityPreset = this._qualityPreset;
    this.runtime.sceneObject = this.mesh;
    this.runtime.isDisposed = this.isDisposed;
  }

  getMesh() {
    return this.mesh;
  }

  registerOwnedResource(resource) {
    if (this.isDisposed || !resource || isSharedResource(resource)) {
      return false;
    }
    this._ownedResources.add(resource);
    return true;
  }

  attachSceneObject(mesh, ownedResources = null) {
    if (this.isDisposed) return null;
    if (this.mesh && this.mesh !== mesh) {
      this._detachAndDisposeMesh();
    }
    this.mesh = mesh || null;
    this.runtime.sceneObject = this.mesh;
    if (Array.isArray(ownedResources) || ownedResources instanceof Set) {
      for (const res of ownedResources) {
        this.registerOwnedResource(res);
      }
    }
    return this.mesh;
  }

  getStaticConfig() {
    return this.staticConfig;
  }

  getCapabilities() {
    return this.staticConfig.capabilities;
  }

  getColliderVersion() {
    return this._colliderVersion;
  }

  getCollisionMetadata() {
    return this.collisionMetadata;
  }

  getColliderSpecs() {
    const colSpec = this.staticConfig.colliderSpec;
    if (!colSpec || !colSpec.blocksWhenEmpty || !this.collisionMetadata) {
      return [];
    }
    const isSolidGroundSpot = Boolean(colSpec.enemyOnlyWhenOccupied);
    const enabled = isSolidGroundSpot ? true : !this._colliderSuppressed;
    const enemyOnly = isSolidGroundSpot
      ? Boolean(this.isOccupied || this._colliderSuppressed)
      : false;

    const height = resolveColliderHeight(
      this.collisionMetadata.propType,
      colSpec.height,
      1
    );

    return [
      {
        id: this.collisionMetadata.id,
        ownerId: this.id,
        spotId: this.id,
        spotType: this.type,
        category: HIDING_SPOT_CATEGORY,
        propType: this.collisionMetadata.propType,
        row: this.row,
        col: this.col,
        kind: colSpec.kind || 'obb',
        shape: colSpec.kind || 'obb',
        cx: this.collisionMetadata.cx,
        cz: this.collisionMetadata.cz,
        halfW: this.collisionMetadata.halfW,
        halfD: this.collisionMetadata.halfD,
        localHalfW: this.collisionMetadata.localHalfW,
        localHalfD: this.collisionMetadata.localHalfD,
        yaw: this.wallYaw,
        height,
        enabled,
        enemyOnly,
        blocksVision: Boolean(colSpec.blocksVision),
        allowCorridorBlock: false,
        traversable: false,
        stepHeight: 0,
      },
    ];
  }

  getInteractionBoundary() {
    return this.interactionBoundary;
  }

  getInteractionAnchor() {
    return { ...this.entryAnchor };
  }

  getDistanceToPlayer(playerWorldPos) {
    if (!playerWorldPos) return Infinity;
    const dx = playerWorldPos.x - this.entryAnchor.x;
    const dz = playerWorldPos.z - this.entryAnchor.z;
    const distEntry = Math.hypot(dx, dz);
    const dxCenter = playerWorldPos.x - this.worldPos.x;
    const dzCenter = playerWorldPos.z - this.worldPos.z;
    const distCenter = Math.hypot(dxCenter, dzCenter);
    return Math.min(distEntry, distCenter);
  }

  canPlayerInteract(playerWorldPos, playerGridCell = null, options = null) {
    if (this.isDisposed || !playerWorldPos) return false;
    void playerGridCell;
    if (this.isOccupied) return true;
    if (this.reenterCooldownSec > 0) return false;

    const triggerRadius =
      this.interactionBoundary?.triggerRadius ||
      this.config.triggerRadius ||
      DEFAULT_HIDING_INTERACT_RANGE;
    const dist = this.getDistanceToPlayer(playerWorldPos);
    if (dist > triggerRadius) return false;

    if (!options?.skipLineOfSight && this.maze) {
      const losFn =
        typeof options?.lineOfSightCheck === 'function'
          ? options.lineOfSightCheck
          : hasLineOfSightInMaze;
      if (
        !losFn(
          playerWorldPos.x,
          playerWorldPos.z,
          this.entryAnchor.x,
          this.entryAnchor.z,
          this.maze
        )
      ) {
        return false;
      }
    }
    return true;
  }

  setAudioEventListener(listener) {
    this._onAudioEvent = typeof listener === 'function' ? listener : null;
  }

  _emitAudioEvent(action, extra = null) {
    if (this.isDisposed || !this._onAudioEvent || !action) return;
    try {
      this._onAudioEvent({
        action,
        spotId: this.id,
        spotType: this.type,
        worldPos: this.worldPos,
        ...(extra && typeof extra === 'object' ? extra : {}),
      });
    } catch {
      // Isolate external audio hook errors from frame updates.
    }
  }

  getElevationMetadata() {
    const placement = this.config?.placement || {};
    const ud = this.mesh?.userData || null;
    const deckY = Number.isFinite(ud?.platformDeckY)
      ? ud.platformDeckY
      : Number.isFinite(ud?.deckY)
        ? ud.deckY
        : Number.isFinite(this.config?.verticalElevation)
          ? this.config.verticalElevation
          : Number(this.config?.cameraPose?.playerOffsetY) || 0;
    const grabLocal = ud?.grabEdgeLocal || placement.grabEdgeLocal || null;
    const climbLocal = ud?.climbEdgeLocal || placement.climbEdgeLocal || null;
    const interiorLocal = ud?.interiorLocal || placement.interiorLocal || {
      x: 0,
      y: deckY,
      z: 0,
    };
    const entryLocal = ud?.entryLocal || placement.entryLocal || {
      x: 0,
      y: 0,
      z: 0.9,
    };

    const toWorld = (localPt) => {
      if (!localPt) return null;
      const off = localToWorldSpotOffset(
        this.worldPos.x,
        this.worldPos.z,
        this.wallYaw,
        Number(localPt.x) || 0,
        Number(localPt.z) || 0
      );
      return {
        x: normalizeZero(off.x),
        y: normalizeZero((this.worldPos.y || 0) + (Number(localPt.y) || 0)),
        z: normalizeZero(off.z),
      };
    };

    const suppressVerticalGrounding = Boolean(
      this.type === HIDING_SPOT_TYPES.ELEVATED_PLATFORM ||
      this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
      this.type === HIDING_SPOT_TYPES.FLOOR_HATCH ||
      ud?.suppressVerticalGrounding ||
      this.staticConfig?.capabilities?.suppressVerticalGrounding
    );

    return {
      hasElevation: Math.abs(deckY) > 0.05 || Boolean(this.staticConfig?.capabilities?.elevated),
      hasSubfloorPit: deckY < -0.05,
      verticalDisplacement: deckY,
      deckY,
      playerOffsetY: deckY,
      suppressVerticalGrounding,
      requiresGroundingSuppression: suppressVerticalGrounding,
      ledgeGrabHeight: Number.isFinite(this.config?.ledgeGrabHeight)
        ? this.config.ledgeGrabHeight
        : grabLocal
          ? Number(grabLocal.y) || 0
          : null,
      grabEdgeLocal: grabLocal ? { ...grabLocal } : null,
      grabEdgeWorld: toWorld(grabLocal),
      climbEdgeLocal: climbLocal ? { ...climbLocal } : null,
      climbEdgeWorld: toWorld(climbLocal),
      interiorLocal: interiorLocal ? { ...interiorLocal } : null,
      interiorWorld: toWorld(interiorLocal),
      entryLocal: entryLocal ? { ...entryLocal } : null,
      entryWorld: toWorld(entryLocal),
    };
  }

  getPlayerPositioningMetadata() {
    return this.getPlayerAnchorMetadata();
  }

  getPlayerAnchorMetadata() {
    const staticMeta = this.staticConfig;
    const placement = this.config?.placement || {};
    const pose = this.config?.cameraPose || {};
    const ud = this.mesh?.userData || null;

    const wallYaw = this.wallYaw || 0;
    const facingEntryYaw = normalizeAngleSigned(wallYaw);
    const facingOutwardYaw = normalizeAngleSigned(wallYaw + Math.PI);

    let concealedYawOffset = 0;
    if (Number.isFinite(ud?.concealedYawOffset)) {
      concealedYawOffset = ud.concealedYawOffset;
    } else if (this.type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE) {
      concealedYawOffset = PIPE_CRAWLSPACE_CONCEALED_BODY_YAW_OFFSET;
    } else if (this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING) {
      concealedYawOffset = MACHINERY_CONCEALED_BODY_YAW_OFFSET;
    } else if (this.type === HIDING_SPOT_TYPES.METAL_CUPBOARD) {
      concealedYawOffset = -0.22;
    } else if (this.type === HIDING_SPOT_TYPES.STORAGE_SHELVES) {
      concealedYawOffset = STORAGE_SHELVES_CONCEALED_BODY_YAW_OFFSET;
    } else if (this.type === HIDING_SPOT_TYPES.WALL_ALCOVE) {
      concealedYawOffset = Number.isFinite(placement.concealedYawOffset)
        ? placement.concealedYawOffset
        : 0;
    } else if (this.type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS) {
      concealedYawOffset = Number.isFinite(placement.concealedYawOffset)
        ? placement.concealedYawOffset
        : 0;
    } else if (this.type === HIDING_SPOT_TYPES.FLOOR_HATCH) {
      concealedYawOffset = Number.isFinite(placement.concealedYawOffset)
        ? placement.concealedYawOffset
        : 0;
    }

    const concealedBodyYaw = normalizeAngleSigned(facingOutwardYaw + concealedYawOffset);

    const toWorld = (localPt) => {
      if (!localPt) return null;
      const off = localToWorldSpotOffset(
        this.worldPos.x,
        this.worldPos.z,
        wallYaw,
        Number(localPt.x) || 0,
        Number(localPt.z) || 0
      );
      return {
        x: normalizeZero(off.x),
        y: normalizeZero((this.worldPos.y || 0) + (Number(localPt.y) || 0)),
        z: normalizeZero(off.z),
      };
    };

    const entryLocal = ud?.entryLocal || placement.entryLocal || { x: 0, y: 0, z: 0.95 };
    const entryAnchor = this.entryAnchor ? { ...this.entryAnchor } : toWorld(entryLocal);
    const exitLocal = ud?.exitLocal || placement.exitLocal || entryLocal;
    const exitAnchor = toWorld(exitLocal) || { ...entryAnchor };

    const approachLocal = ud?.approachLocal || placement.approachLocal || entryLocal;
    const approachAnchor = toWorld(approachLocal);

    const thresholdLocal = ud?.thresholdLocal || placement.thresholdLocal || null;
    const thresholdAnchor = toWorld(thresholdLocal);

    const deckY = Number.isFinite(ud?.platformDeckY)
      ? ud.platformDeckY
      : Number.isFinite(ud?.deckY)
        ? ud.deckY
        : Number.isFinite(this.config?.verticalElevation)
          ? this.config.verticalElevation
          : Number(pose.playerOffsetY) || Number(placement.interiorLocal?.y) || 0;

    const interiorLocal = ud?.interiorLocal || placement.interiorLocal || {
      x: 0,
      y: deckY,
      z: 0,
    };
    const interiorAnchor = this.interiorAnchor ? { ...this.interiorAnchor } : toWorld(interiorLocal);

    const hasElevation =
      Math.abs(deckY) > 0.05 || Boolean(staticMeta?.capabilities?.elevated);
    const hasSubfloorPit = deckY < -0.05;
    const playerOffsetY = Number.isFinite(pose.playerOffsetY) ? pose.playerOffsetY : deckY;
    const suppressVerticalGrounding = Boolean(
      this.type === HIDING_SPOT_TYPES.ELEVATED_PLATFORM ||
      this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
      this.type === HIDING_SPOT_TYPES.FLOOR_HATCH ||
      ud?.suppressVerticalGrounding ||
      staticMeta?.capabilities?.suppressVerticalGrounding
    );

    const crouched = Boolean(
      staticMeta?.capabilities?.crouched || this.config?.enclosure === 'crouched'
    );
    const eyeHeight = Number.isFinite(pose.eyeHeight) ? pose.eyeHeight : 1.65;
    const fpEyeHeight = Number.isFinite(pose.fpEyeHeight) ? pose.fpEyeHeight : eyeHeight;
    const fpForwardOffset = Number.isFinite(pose.fpForwardOffset) ? pose.fpForwardOffset : 0;
    const worldEyeY = normalizeZero(interiorAnchor.y + fpEyeHeight);

    const crouchWeight = crouched
      ? 1.0
      : Number.isFinite(placement.crouchWeight)
        ? placement.crouchWeight
        : this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING
          ? 0.52
          : this.type === HIDING_SPOT_TYPES.WALL_ALCOVE
            ? 0.25
            : this.type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS
              ? 0.15
              : 0;

    let clearance = null;
    if (this.type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE) {
      clearance = {
        lowestObstacleHeight: 1.1014,
        lowestPipeUndersideY: 1.13,
        curtainRailY: 1.335,
        clearSpanWidth: 1.34,
        curtainPlaneLocal: ud?.curtainPlaneLocal || placement.curtainPlaneLocal || { x: 0, y: 1.335, z: 0.375 },
        curtainPlaneWorld: toWorld(ud?.curtainPlaneLocal || placement.curtainPlaneLocal || { x: 0, y: 1.335, z: 0.375 }),
        mustCrouchToEnter: true,
        standingAllowed: false,
      };
    } else if (this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING) {
      clearance = {
        lintelHeight: 1.58,
        sillHeight: 0.14,
        deckHeight: 0.12,
        interiorHeight: 1.60,
        interiorWidth: 0.70,
        interiorDepth: 0.76,
        doorwayWidth: 0.64,
        latchLocal: ud?.latchLocal || placement.latchLocal || { x: 0.12, y: 0.93, z: 0.405 },
        latchWorld: toWorld(ud?.latchLocal || placement.latchLocal || { x: 0.12, y: 0.93, z: 0.405 }),
        hingeLocal: ud?.hingeLocal || placement.hingeLocal || { x: 0.70, y: 0.87, z: 0.38 },
        hingeWorld: toWorld(ud?.hingeLocal || placement.hingeLocal || { x: 0.70, y: 0.87, z: 0.38 }),
        interiorHandleLocal: ud?.interiorHandleLocal || { x: -0.56, y: 0.06, z: -0.032 },
        louverEyeSlotWorldY: 1.265,
        mustDuckToEnter: true,
        standingAllowed: false,
      };
    } else if (this.type === HIDING_SPOT_TYPES.ELEVATED_PLATFORM) {
      const grabLocal = ud?.grabEdgeLocal || placement.grabEdgeLocal || { x: 0, y: 1.86, z: 0.505 };
      const climbLocal = ud?.climbEdgeLocal || placement.climbEdgeLocal || { x: 0, y: 1.86, z: 0.76 };
      clearance = {
        deckHeight: 1.88,
        ledgeGrabHeight: Number.isFinite(this.config?.ledgeGrabHeight) ? this.config.ledgeGrabHeight : 1.86,
        grabEdgeLocal: { ...grabLocal },
        grabEdgeWorld: toWorld(grabLocal),
        climbEdgeLocal: { ...climbLocal },
        climbEdgeWorld: toWorld(climbLocal),
        mustClimbToEnter: true,
        standingAllowed: true,
      };
    } else if (this.type === HIDING_SPOT_TYPES.WALL_ALCOVE) {
      const recessDepth = Number.isFinite(ud?.recessDepth)
        ? ud.recessDepth
        : placement.recessDepth || 0.32;
      const openingWidth = Number.isFinite(ud?.alcoveOpeningWidth)
        ? ud.alcoveOpeningWidth
        : placement.openingWidth || 1.07;
      const pillarSpanWidth = Number.isFinite(ud?.pillarSpanWidth)
        ? ud.pillarSpanWidth
        : placement.pillarSpanWidth || 1.16;
      const lintelHeight = Number.isFinite(ud?.lintelHeight)
        ? ud.lintelHeight
        : placement.lintelHeight || 2.15;
      const thresholdHeight = Number.isFinite(ud?.thresholdHeight)
        ? ud.thresholdHeight
        : placement.thresholdHeight || 0.04;
      clearance = {
        recessDepth,
        backWallLocalZ: placement.backWallLocalZ ?? -0.29,
        openingWidth,
        pillarSpanWidth,
        lintelHeight,
        thresholdHeight,
        mustCrouchToEnter: false,
        standingAllowed: true,
      };
    } else if (this.type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS) {
      const curtainPlaneLocal = ud?.curtainPlaneLocal ||
        placement.curtainPlaneLocal || { x: 0, y: 2.22, z: 0.18 };
      clearance = {
        curtainRailY: Number.isFinite(ud?.curtainRailY)
          ? ud.curtainRailY
          : placement.curtainRailY || 2.24,
        clearSpanWidth: Number.isFinite(ud?.clearSpanWidth)
          ? ud.clearSpanWidth
          : placement.clearSpanWidth || 1.44,
        stripCount: placement.stripCount || 6,
        stripWidth: placement.stripWidth || 0.2,
        curtainPlaneLocal: { ...curtainPlaneLocal },
        curtainPlaneWorld: toWorld(curtainPlaneLocal),
        concealedPeepSweep: placement.concealedPeepSweep ?? 0.14,
        tpCutawayOpacity: placement.tpCutawayOpacity ?? 0.35,
        mustCrouchToEnter: false,
        standingAllowed: true,
      };
    } else if (this.type === HIDING_SPOT_TYPES.FLOOR_HATCH) {
      const ladderTopLocal = ud?.ladderTopLocal ||
        placement.ladderTopLocal || { x: 0, y: -0.2, z: 0.08 };
      const ladderBottomLocal = ud?.ladderBottomLocal ||
        placement.ladderBottomLocal || { x: 0, y: -1.24, z: 0.08 };
      clearance = {
        pitDepth: placement.pitDepth ?? 1.24,
        pitWidth: placement.pitWidth ?? 1.12,
        pitDepthSpan: placement.pitDepthSpan ?? 1.12,
        collarHeight: placement.collarHeight ?? 0.12,
        collarClearPeakY: placement.collarClearPeakY ?? 0.14,
        ladderTopLocal: { ...ladderTopLocal },
        ladderTopWorld: toWorld(ladderTopLocal),
        ladderBottomLocal: { ...ladderBottomLocal },
        ladderBottomWorld: toWorld(ladderBottomLocal),
        fpPeepOpenProgress: placement.fpPeepOpenProgress ?? 0.18,
        tpCutawayOpacity: placement.tpCutawayOpacity ?? 0.28,
        mustDescendToEnter: true,
        mustCrouchToEnter: true,
        standingAllowed: false,
      };
    } else if (this.type === HIDING_SPOT_TYPES.STORAGE_SHELVES) {
      const tarpPivotLocal = ud?.tarpPivotLocal ||
        placement.tarpPivotLocal || { x: 0, y: 1.36, z: 0.38 };
      clearance = {
        midShelfClearance: placement.midShelfClearance ?? 1.355,
        topShelfHeight: placement.topShelfHeight ?? 2.08,
        bayWidth: placement.bayWidth ?? 1.46,
        bayDepth: placement.bayDepth ?? 0.8075,
        tarpPivotLocal: { ...tarpPivotLocal },
        tarpPivotWorld: toWorld(tarpPivotLocal),
        tpCutawayOpacity: placement.tpCutawayOpacity ?? 0.28,
        mustCrouchToEnter: true,
        standingAllowed: false,
      };
    }

    return {
      spotId: this.id,
      spotType: this.type,
      wallYaw,
      entryAnchor: { ...entryAnchor },
      exitAnchor: { ...exitAnchor },
      interiorAnchor: { ...interiorAnchor },
      interiorPosition: { ...interiorAnchor },
      approachAnchor: approachAnchor ? { ...approachAnchor } : null,
      thresholdAnchor: thresholdAnchor ? { ...thresholdAnchor } : null,
      entryLocal: { ...entryLocal },
      exitLocal: { ...exitLocal },
      interiorLocal: { ...interiorLocal },
      approachLocal: approachLocal ? { ...approachLocal } : null,
      thresholdLocal: thresholdLocal ? { ...thresholdLocal } : null,
      orientation: {
        facingEntryYaw,
        facingOutwardYaw,
        concealedBodyYaw,
        concealedYawOffset,
        exitFacingYaw: facingOutwardYaw,
      },
      playerOrientation: {
        facingEntryYaw,
        facingOutwardYaw,
        concealedBodyYaw,
        concealedYawOffset,
        exitFacingYaw: facingOutwardYaw,
      },
      elevation: {
        groundY: 0,
        deckY,
        playerOffsetY,
        hasElevation,
        hasSubfloorPit,
        verticalDisplacement: deckY,
        suppressVerticalGrounding,
        requiresGroundingSuppression: suppressVerticalGrounding,
      },
      posture: {
        crouched,
        crouchWeight,
        standingEyeHeight: 1.65,
        eyeHeight,
        fpEyeHeight,
        fpForwardOffset,
        worldEyeY,
      },
      clearance,
      constraints: {
        lockMovement: true,
        disallowWeapon: true,
        suppressCollidersDuringTransition: Boolean(staticMeta?.capabilities?.supportsColliderSuppression),
        enemyOnlyWhenOccupied: Boolean(staticMeta?.capabilities?.enemyOnlyWhenOccupied),
        lookLimits: {
          yawHalfArc: pose.yawHalfArc ?? null,
          minPitch: pose.minPitch ?? null,
          maxPitch: pose.maxPitch ?? null,
        },
      },
    };
  }

  _buildVisualPayload(reducedMotion = false) {
    return {
      openProgress: this._openProgress,
      latchProgress: this._latchProgress,
      occupied: this.isOccupied,
      warning: this.warning,
      compromised: this.compromised,
      swayPhase: this._swayPhase,
      swayAmp: this._swayAmp,
      flywheelAngle: this._flywheelAngle,
      reducedMotion: Boolean(reducedMotion),
      doorCutawayOpacity: this._doorCutawayOpacity,
      curtainSweepRight: this._externalCurtainState?.sweepRight ?? null,
      curtainSweepLeft: this._externalCurtainState?.sweepLeft ?? null,
      curtainForwardPush: this._externalCurtainState?.forwardPush ?? null,
      curtainPendulum: this._externalCurtainState?.pendulum ?? 0,
      curtainCutawayOpacity: this._curtainCutawayOpacity,
    };
  }

  _pushVisualState(reducedMotion = false) {
    if (this._visualUpdater && this.mesh) {
      this._visualUpdater(this.mesh, this._buildVisualPayload(reducedMotion));
    }
  }

  setExternalDoorOpenProgress(progress) {
    if (this.isDisposed) return this._openProgress;
    if (progress === null || progress === undefined) {
      const wasOverridden = this._externalDoorOpenOverride !== null;
      this._externalDoorOpenOverride = null;
      if (wasOverridden && this._openProgress > 0.05) {
        this._emitAudioEvent('door_close', {
          openProgress: this._openProgress,
          soundRange: this.config?.exitSoundRange || 4.0,
        });
      }
      this._syncRuntimeSnapshot();
      return this._openProgress;
    }
    const numeric = Number(progress);
    if (!Number.isFinite(numeric)) return this._openProgress;
    const clamped = Math.max(0, Math.min(1, numeric));
    const prev = this._openProgress;
    const wasNull = this._externalDoorOpenOverride === null;
    this._externalDoorOpenOverride = clamped;
    this._openProgress = clamped;
    this._doorPulseTimer = 0;

    if ((wasNull || prev < 0.08) && clamped >= 0.08) {
      this._emitAudioEvent('door_open', {
        openProgress: clamped,
        soundRange: this.config?.entrySoundRange || 4.0,
      });
    } else if (prev >= 0.12 && clamped < 0.08) {
      this._emitAudioEvent('door_close', {
        openProgress: clamped,
        soundRange: this.config?.exitSoundRange || 4.0,
      });
    }

    this._syncRuntimeSnapshot();
    this._pushVisualState();
    return this._openProgress;
  }

  setDoorOpenOverride(progress) {
    return this.setExternalDoorOpenProgress(progress);
  }

  getDoorOpenProgress() {
    return this._openProgress;
  }

  setExternalLatchProgress(progress) {
    if (this.isDisposed || this.type !== HIDING_SPOT_TYPES.MACHINERY_HIDING) {
      return false;
    }
    if (progress === null || progress === undefined) {
      this._externalLatchOverride = null;
      this._latchProgress = 0;
      this._syncRuntimeSnapshot();
      this._pushVisualState();
      return true;
    }
    const numeric = Number(progress);
    const clamped = Number.isFinite(numeric)
      ? Math.max(0, Math.min(1, numeric))
      : 0;
    const prev = this._latchProgress;
    const wasNull = this._externalLatchOverride === null;
    this._externalLatchOverride = clamped;
    this._latchProgress = clamped;
    if ((wasNull || prev < 0.25) && clamped >= 0.25) {
      this._emitAudioEvent('latch_open', {
        latchProgress: clamped,
        soundRange: 2.8,
      });
    } else if (prev >= 0.25 && clamped < 0.15) {
      this._emitAudioEvent('latch_close', {
        latchProgress: clamped,
        soundRange: 2.8,
      });
    }
    this._syncRuntimeSnapshot();
    this._pushVisualState();
    return true;
  }

  getLatchProgress() {
    return this._latchProgress;
  }

  setDoorCutawayOpacity(opacity = 1) {
    if (this.isDisposed) return this._doorCutawayOpacity;
    const clamped = Number.isFinite(opacity)
      ? Math.max(0.18, Math.min(1, opacity))
      : 1;
    if (Math.abs(this._doorCutawayOpacity - clamped) < 1e-4) {
      return this._doorCutawayOpacity;
    }
    this._doorCutawayOpacity = clamped;
    this._syncRuntimeSnapshot();
    this._pushVisualState();
    return this._doorCutawayOpacity;
  }

  getDoorCutawayOpacity() {
    return this._doorCutawayOpacity;
  }

  setExternalCurtainState(state = null) {
    if (
      this.isDisposed ||
      (this.type !== HIDING_SPOT_TYPES.PIPE_CRAWLSPACE &&
        this.type !== HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS)
    ) {
      return false;
    }
    if (!state) {
      this._externalCurtainState = null;
      this._doorPulseTimer = 0;
      this._swayAmp = 0;
      this._openProgress = 0;
      this._syncRuntimeSnapshot();
      this._pushVisualState();
      return true;
    }
    this._externalCurtainState = {
      sweepRight: Number.isFinite(state.sweepRight) ? state.sweepRight : 0,
      sweepLeft: Number.isFinite(state.sweepLeft) ? state.sweepLeft : 0,
      forwardPush: Number.isFinite(state.forwardPush) ? state.forwardPush : 0,
      pendulum: Number.isFinite(state.pendulum) ? state.pendulum : 0,
    };
    const maxPush = Math.max(
      0,
      this._externalCurtainState.forwardPush,
      Math.abs(this._externalCurtainState.sweepRight) * 0.7,
      Math.abs(this._externalCurtainState.sweepLeft) * 0.7
    );
    this._openProgress = Math.max(0, Math.min(1, maxPush));
    this._doorPulseTimer = 0;
    this._syncRuntimeSnapshot();
    this._pushVisualState();
    return true;
  }

  setCurtainCutawayOpacity(opacity = 1) {
    if (
      this.isDisposed ||
      (this.type !== HIDING_SPOT_TYPES.PIPE_CRAWLSPACE &&
        this.type !== HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS)
    ) {
      return false;
    }
    const clamped = Number.isFinite(opacity)
      ? Math.max(0.18, Math.min(1, opacity))
      : 1;
    if (Math.abs(this._curtainCutawayOpacity - clamped) < 1e-4) {
      return true;
    }
    this._curtainCutawayOpacity = clamped;
    this._syncRuntimeSnapshot();
    this._pushVisualState();
    return true;
  }

  getCurtainCutawayOpacity() {
    return this._curtainCutawayOpacity;
  }

  cancelDoorAnimation({ snapClosed = false } = {}) {
    if (this.isDisposed) return;
    this._externalDoorOpenOverride = null;
    this._externalLatchOverride = null;
    this._externalCurtainState = null;
    this._doorPulseTimer = 0;
    this._doorCutawayOpacity = 1;
    this._curtainCutawayOpacity = 1;
    if (snapClosed) {
      this._openProgress = 0;
      this._latchProgress = 0;
      this._swayAmp = 0;
    }
    if (!this.isOccupied && this._colliderSuppressed) {
      this.setCollidersSuppressed(false);
    }
    this._syncRuntimeSnapshot();
    this._pushVisualState();
  }

  getInteractableDescriptor() {
    return {
      kind: HIDING_SPOT_CATEGORY,
      id: this.id,
      type: this.type,
      label: this.isOccupied
        ? this.config.exitPrompt
        : this.config.interactPrompt,
      shortLabel: this.isOccupied ? 'Exit' : 'Hide',
      isOccupied: this.isOccupied,
      entryAnchor: { ...this.entryAnchor },
      triggerRadius: this.interactionBoundary?.triggerRadius || DEFAULT_HIDING_INTERACT_RANGE,
    };
  }

  getCameraPose() {
    const pose = this.config.cameraPose;
    if (
      this.type === HIDING_SPOT_TYPES.METAL_CUPBOARD ||
      this.type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE ||
      this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
      this.type === HIDING_SPOT_TYPES.WALL_ALCOVE ||
      this.type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS ||
      this.type === HIDING_SPOT_TYPES.STORAGE_SHELVES
    ) {
      const outwardLookYaw = Math.atan2(
        Math.sin(this.wallYaw + Math.PI),
        Math.cos(this.wallYaw + Math.PI)
      );
      return {
        active: true,
        spotId: this.id,
        spotType: this.type,
        eyeHeight: pose.eyeHeight,
        ...(Number.isFinite(pose.fpEyeHeight)
          ? { fpEyeHeight: pose.fpEyeHeight }
          : {}),
        ...(Number.isFinite(pose.fpForwardOffset)
          ? { fpForwardOffset: pose.fpForwardOffset }
          : {}),
        playerOffsetY: pose.playerOffsetY || 0,
        followDistance: pose.tpFollowDistance,
        followHeight: pose.tpFollowHeight,
        freeLookTargetHeight: pose.freeLookTargetHeight,
        centerYaw: this.wallYaw,
        outwardLookYaw,
        wallYaw: this.wallYaw,
        spotCenterX: this.worldPos.x,
        spotCenterZ: this.worldPos.z,
        yawHalfArc: pose.yawHalfArc,
        minPitch: pose.minPitch,
        maxPitch: pose.maxPitch,
        tpInteriorFrontView: Boolean(
          pose.tpInteriorFrontView ||
            pose.tpCrawlspaceFrontView ||
            pose.tpMachineryFrontView ||
            pose.tpStorageShelvesFrontView
        ),
        tpViewDistance: pose.tpViewDistance,
        tpViewHeight: pose.tpViewHeight,
        tpViewSideOffset: pose.tpViewSideOffset,
        tpViewTargetHeight: pose.tpViewTargetHeight,
        tpFreeLookOrbitArc: pose.tpFreeLookOrbitArc,
        tpFreeLookMinFloorY: pose.tpFreeLookMinFloorY,
        tpFreeLookMinOutwardZ: pose.tpFreeLookMinOutwardZ,
      };
    }

    return {
      active: true,
      spotId: this.id,
      spotType: this.type,
      eyeHeight: pose.eyeHeight,
      ...(Number.isFinite(pose.fpEyeHeight)
        ? { fpEyeHeight: pose.fpEyeHeight }
        : {}),
      ...(Number.isFinite(pose.fpForwardOffset)
        ? { fpForwardOffset: pose.fpForwardOffset }
        : {}),
      wallYaw: this.wallYaw,
      playerOffsetY: pose.playerOffsetY || 0,
      followDistance: pose.tpFollowDistance,
      followHeight: pose.tpFollowHeight,
      freeLookTargetHeight: pose.freeLookTargetHeight,
      centerYaw: this.wallYaw,
      yawHalfArc: pose.yawHalfArc,
      minPitch: pose.minPitch,
      maxPitch: pose.maxPitch,
    };
  }

  setCollidersSuppressed(suppressed) {
    if (!this.staticConfig.capabilities.supportsColliderSuppression) {
      return false;
    }
    const next = Boolean(suppressed);
    if (this._colliderSuppressed === next) return false;
    this._colliderSuppressed = next;
    this._colliderVersion += 1;
    this._syncRuntimeSnapshot();
    return true;
  }

  enter({ spottedEntering = false } = {}) {
    if (this.isDisposed || this.isOccupied) {
      return { entered: false };
    }
    this.isOccupied = true;
    this.timeHiddenSec = 0;
    this.spottedEntering = Boolean(spottedEntering);
    this.compromised = Boolean(spottedEntering);
    this.exposure = this.compromised ? 1.0 : 0;
    this.flashlightLeak = false;
    this.warning = this.compromised;
    this._doorPulseTimer = 0.65;
    this._swayAmp = 1.0;
    this._colliderVersion += 1;
    this._syncRuntimeSnapshot();

    const enterSoundRange = this.config.entrySoundRange;
    const enterSubtitle = this.config.subtitles.enter;
    this._emitAudioEvent('enter', {
      soundRange: enterSoundRange,
      subtitle: enterSubtitle,
      spottedEntering: this.spottedEntering,
    });

    return {
      entered: true,
      spotId: this.id,
      spotType: this.type,
      interiorAnchor: { ...this.interiorAnchor },
      outwardYaw: this.wallYaw,
      hidePlayerMesh: Boolean(this.config.hidePlayerMesh),
      soundRange: enterSoundRange,
      spottedEntering: this.spottedEntering,
      subtitle: enterSubtitle,
    };
  }

  markCompromised({ spottedEntering = false } = {}) {
    if (this.isDisposed || !this.isOccupied) {
      return false;
    }
    const prevWarning = this.warning;
    this.compromised = true;
    if (spottedEntering) {
      this.spottedEntering = true;
    }
    this.exposure = 1.0;
    this.warning = true;
    this._syncRuntimeSnapshot();
    this._pushVisualState();
    if (!prevWarning) {
      this._emitAudioEvent('warning', {
        subtitle: this.config?.subtitles?.warning || null,
        soundRange: 3.2,
      });
    }
    return true;
  }

  exit({ forced = false, cooldownSec = 0.35 } = {}) {
    if (!this.isOccupied) {
      return { exited: false };
    }
    const wasCompromised = Boolean(
      this.compromised || this.spottedEntering || forced
    );
    this.isOccupied = false;
    this.timeHiddenSec = 0;
    this.exposure = 0;
    this.spottedEntering = false;
    this.compromised = false;
    this.flashlightLeak = false;
    this.warning = false;
    this.reenterCooldownSec = Math.max(0, cooldownSec);
    if (wasCompromised) {
      this.compromisedCooldownSec = Math.max(
        this.compromisedCooldownSec || 0,
        forced ? 3.5 : 2.5
      );
    }
    this._doorPulseTimer = 0.7;
    this._swayAmp = 1.15;
    this._doorCutawayOpacity = 1;
    this._curtainCutawayOpacity = 1;
    this._colliderSuppressed = false;
    this._colliderVersion += 1;
    this._syncRuntimeSnapshot();

    const exitSoundRange = forced
      ? this.config.ejectSoundRange
      : this.config.exitSoundRange;
    const exitSubtitle = forced
      ? this.config.subtitles.eject
      : this.config.subtitles.exit;
    this._emitAudioEvent(forced ? 'forced_exit' : 'exit', {
      forced: Boolean(forced),
      wasCompromised,
      soundRange: exitSoundRange,
      subtitle: exitSubtitle,
    });

    return {
      exited: true,
      forced: Boolean(forced),
      wasCompromised,
      spotId: this.id,
      spotType: this.type,
      exitAnchor: { ...this.entryAnchor },
      outwardYaw: this.wallYaw,
      soundRange: exitSoundRange,
      subtitle: exitSubtitle,
    };
  }

  resetState() {
    this.isOccupied = false;
    this.timeHiddenSec = 0;
    this.exposure = 0;
    this.spottedEntering = false;
    this.compromised = false;
    this.flashlightLeak = false;
    this.warning = false;
    this.reenterCooldownSec = 0;
    this.compromisedCooldownSec = 0;
    this._openProgress = 0;
    this._latchProgress = 0;
    this._doorPulseTimer = 0;
    this._externalDoorOpenOverride = null;
    this._externalLatchOverride = null;
    this._doorCutawayOpacity = 1;
    this._externalCurtainState = null;
    this._curtainCutawayOpacity = 1;
    this._colliderSuppressed = false;
    this._swayAmp = 0;
    this._colliderVersion += 1;
    this._syncRuntimeSnapshot();
    this._pushVisualState();
  }

  syncQuality(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
    if (this.isDisposed) return false;
    const nextPreset = normalizeQualityPreset(qualityPreset);
    this._qualityPreset = nextPreset;
    this.runtime.qualityPreset = nextPreset;
    let synced = false;
    if (this._qualitySyncer && this.mesh) {
      synced = Boolean(this._qualitySyncer(this.mesh, nextPreset, this));
      this._pushVisualState();
    }
    return synced;
  }

  update(delta = 0, context = null) {
    if (this.isDisposed || !Number.isFinite(delta) || delta <= 0) {
      return { ejectRequired: false, warningEntered: false };
    }

    if (this.reenterCooldownSec > 0) {
      this.reenterCooldownSec = Math.max(0, this.reenterCooldownSec - delta);
    }
    if (this.compromisedCooldownSec > 0) {
      this.compromisedCooldownSec = Math.max(
        0,
        this.compromisedCooldownSec - delta
      );
    }

    const reducedMotion = Boolean(context?.reducedMotion);
    const speedRate = reducedMotion ? 16 : 6.5;

    if (this._doorPulseTimer > 0) {
      this._doorPulseTimer = Math.max(0, this._doorPulseTimer - delta);
    }
    this._swayPhase = (this._swayPhase + delta * 2.4) % (Math.PI * 2);
    this._swayAmp = Math.max(0, this._swayAmp - delta * 1.45);
    this._flywheelAngle = (this._flywheelAngle + delta * 3.8) % (Math.PI * 2);

    const alpha = 1 - Math.exp(-speedRate * delta);

    if (this.type === HIDING_SPOT_TYPES.MACHINERY_HIDING) {
      if (Number.isFinite(this._externalLatchOverride)) {
        this._latchProgress = Math.max(
          0,
          Math.min(1, this._externalLatchOverride)
        );
      } else {
        const targetLatch = this._doorPulseTimer > 0 ? 0.85 : 0;
        this._latchProgress += (targetLatch - this._latchProgress) * alpha;
        if (targetLatch === 0 && this._latchProgress < 1e-4) {
          this._latchProgress = 0;
        }
      }
    }

    const hasDoorOverride = Number.isFinite(this._externalDoorOpenOverride);
    const hasCurtainOverride =
      (this.type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE ||
        this.type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS) &&
      Boolean(this._externalCurtainState);

    if (hasDoorOverride) {
      this._openProgress = Math.max(
        0,
        Math.min(1, this._externalDoorOpenOverride)
      );
    } else if (hasCurtainOverride) {
      this._openProgress = Math.max(
        0,
        Math.min(
          1,
          Math.max(
            this._externalCurtainState.forwardPush,
            Math.abs(this._externalCurtainState.sweepRight) * 0.7,
            Math.abs(this._externalCurtainState.sweepLeft) * 0.7
          )
        )
      );
    } else {
      const targetOpen =
        this.type === HIDING_SPOT_TYPES.FLOOR_HATCH
          ? this.isOccupied
            ? 0.28
            : this._doorPulseTimer > 0
              ? 0.92
              : 0
          : this.type === HIDING_SPOT_TYPES.STORAGE_SHELVES
            ? this._doorPulseTimer > 0
              ? 0.85
              : 0
            : this._doorPulseTimer > 0
              ? 0.85
              : this.isOccupied &&
                  this.type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS
                ? 0.14
                : 0;
      this._openProgress += (targetOpen - this._openProgress) * alpha;
      if (targetOpen === 0 && this._openProgress < 1e-4) {
        this._openProgress = 0;
      }
    }

    let warningEntered = false;
    let ejectRequired = false;

    if (this.isOccupied) {
      this.timeHiddenSec += delta;
      const maxDur = Math.max(5, this.config.maxDurationSec || 22);
      const timeRatio = this.timeHiddenSec / maxDur;
      const flashlightOn = Boolean(context?.flashlightActive);
      this.flashlightLeak = flashlightOn;

      if (flashlightOn) {
        this.exposure = Math.min(
          1,
          this.exposure + (this.config.flashlightExposureRate || 0.45) * delta
        );
      } else {
        const baselineExposure =
          timeRatio > this.config.warningRatio
            ? (timeRatio - this.config.warningRatio) /
              Math.max(0.05, 1 - this.config.warningRatio)
            : 0;
        if (this.exposure > baselineExposure) {
          this.exposure = Math.max(
            baselineExposure,
            this.exposure - delta * 0.25
          );
        } else {
          this.exposure = baselineExposure;
        }
      }

      if (this.spottedEntering || this.exposure >= 1.0) {
        this.compromised = true;
      }

      const prevWarning = this.warning;
      this.warning = Boolean(
        this.compromised ||
          this.flashlightLeak ||
          timeRatio >= (this.config.warningRatio || 0.72)
      );
      if (!prevWarning && this.warning) {
        warningEntered = true;
        this._emitAudioEvent('warning', {
          subtitle: this.config.subtitles.warning,
          soundRange: 3.2,
        });
      }

      if (this.timeHiddenSec >= maxDur) {
        this.compromised = true;
        this.exposure = 1.0;
        ejectRequired = true;
      }
    }

    this._syncRuntimeSnapshot();

    const playerPos = context?.playerPosition || context?.playerWorldPos || null;
    const isFarIdle = Boolean(
      playerPos &&
        Math.hypot(
          playerPos.x - this.worldPos.x,
          playerPos.z - this.worldPos.z
        ) > 36 &&
        !this.isOccupied &&
        this._doorPulseTimer <= 0 &&
        Math.abs(this._openProgress) < 1e-3 &&
        Math.abs(this._latchProgress) < 1e-3 &&
        this._swayAmp <= 1e-4 &&
        this._externalDoorOpenOverride === null &&
        this._externalLatchOverride === null &&
        this._externalCurtainState === null &&
        Math.abs(this._doorCutawayOpacity - 1) < 1e-3 &&
        Math.abs(this._curtainCutawayOpacity - 1) < 1e-3 &&
        !this.warning &&
        !this.compromised
    );

    if (!isFarIdle) {
      this._pushVisualState(reducedMotion);
    }

    return { ejectRequired, warningEntered };
  }

  getStatusSnapshot() {
    const maxDur = Math.max(5, this.config.maxDurationSec || 22);
    return {
      spotId: this.id,
      spotType: this.type,
      category: this.category,
      label: this.config.label,
      shortLabel: this.config.shortLabel,
      isOccupied: this.isOccupied,
      timeHiddenSec: this.timeHiddenSec,
      maxDurationSec: maxDur,
      timeRemainingSec: Math.max(0, maxDur - this.timeHiddenSec),
      exposure: this.exposure,
      warning: this.warning,
      flashlightLeak: this.flashlightLeak,
      compromised: this.compromised,
      spottedEntering: this.spottedEntering,
      concealment: this.config.concealment,
      noiseDamping: this.config.noiseDamping,
      closeDiscoveryRadius: this.config.closeDiscoveryRadius,
      verticalElevation: Number.isFinite(this.config.verticalElevation)
        ? this.config.verticalElevation
        : this.interiorAnchor.y || 0,
      flashlightDetectRange: this.config.flashlightDetectRange,
    };
  }

  _detachAndDisposeMesh() {
    const root = this.mesh;
    this.mesh = null;
    this.runtime.sceneObject = null;

    if (root) {
      if (root.parent && typeof root.parent.remove === 'function') {
        root.parent.remove(root);
      }
      if (typeof root.traverse === 'function') {
        root.traverse((obj) => {
          if (!obj) return;
          if (obj.geometry && !isSharedResource(obj.geometry)) {
            try {
              obj.geometry.dispose?.();
            } catch {
              // Ignore partial GL disposal errors.
            }
          }
          if (obj.material) {
            disposeMaterialWithTierPeer(obj.material, { allowShared: false });
          }
        });
      }
      root.clear?.();
    }

    for (const res of this._ownedResources) {
      if (!res || isSharedResource(res)) continue;
      if (res.isMaterial || res.isMeshStandardMaterial || res.isMeshLambertMaterial) {
        disposeMaterialWithTierPeer(res, { allowShared: false });
      } else {
        try {
          res.dispose?.();
        } catch {
          // Ignore partial GL disposal errors.
        }
      }
    }
    this._ownedResources.clear();
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this.isOccupied = false;
    this._detachAndDisposeMesh();
    this._qualitySyncer = null;
    this._visualUpdater = null;
    this._onAudioEvent = null;
    this.maze = null;
    this._syncRuntimeSnapshot();
    return true;
  }
}
