import {
  DEFAULT_HIDING_INTERACT_RANGE,
  HIDING_SPOT_CONFIG,
  HIDING_SPOT_TYPES,
} from '../mechanics/hidingConfig';
import {
  HIDING_SPOT_CATEGORY,
  createHidingSpotRecord,
} from '../mechanics/hidingSpotModel';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig';
import {
  disposeMaterialWithTierPeer,
  isSharedResource,
} from './sharedResources';

/**
 * Shared runtime instance wrapper for an individual hiding spot in THE ABYSS Android.
 *
 * P02 Foundation Scope:
 * - Wraps the canonical `createHidingSpotRecord` data model (static archetype
 *   metadata, spawn record, spatial bounds/anchors, collision metadata, and
 *   mutable runtime lifecycle state) for all 8 hiding-spot archetypes.
 * - Intentionally constructs zero 3D geometry or placeholder meshes (`mesh = null`
 *   unless explicitly supplied in P04+ via `meshFactory` / `attachSceneObject`).
 * - Tracks instance-owned resources strictly separated from shared pools via
 *   `isSharedResource` so disposal never corrupts shared pooled textures/materials.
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

    // P02 intentionally owns zero geometry/placeholder meshes by default.
    // P04+ supplies `options.meshFactory` or calls `attachSceneObject`.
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

    if (
      !options?.skipLineOfSight &&
      typeof options?.lineOfSightCheck === 'function' &&
      this.maze
    ) {
      if (
        !options.lineOfSightCheck(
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

    return {
      entered: true,
      spotId: this.id,
      spotType: this.type,
      interiorAnchor: { ...this.interiorAnchor },
      outwardYaw: this.wallYaw,
      hidePlayerMesh: Boolean(this.config.hidePlayerMesh),
      soundRange: this.config.entrySoundRange,
      spottedEntering: this.spottedEntering,
      subtitle: this.config.subtitles.enter,
    };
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
    this._colliderVersion += 1;
    this._syncRuntimeSnapshot();

    return {
      exited: true,
      forced: Boolean(forced),
      wasCompromised,
      spotId: this.id,
      spotType: this.type,
      exitAnchor: { ...this.entryAnchor },
      outwardYaw: this.wallYaw,
      soundRange: forced
        ? this.config.ejectSoundRange
        : this.config.exitSoundRange,
      subtitle: forced ? this.config.subtitles.eject : this.config.subtitles.exit,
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

    if (this._visualUpdater && this.mesh) {
      this._visualUpdater(this.mesh, {
        openProgress: 0,
        latchProgress: 0,
        occupied: false,
        warning: false,
        compromised: false,
        doorCutawayOpacity: 1,
        curtainSweepRight: 0,
        curtainSweepLeft: 0,
        curtainForwardPush: 0,
        curtainPendulum: 0,
        curtainCutawayOpacity: 1,
      });
    }
  }

  syncQuality(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
    if (this.isDisposed) return false;
    const nextPreset = normalizeQualityPreset(qualityPreset);
    this._qualityPreset = nextPreset;
    this.runtime.qualityPreset = nextPreset;
    if (this._qualitySyncer && this.mesh) {
      return Boolean(this._qualitySyncer(this.mesh, nextPreset, this));
    }
    return false;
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
    const targetOpen = this._doorPulseTimer > 0 ? 0.85 : 0;
    this._openProgress += (targetOpen - this._openProgress) * alpha;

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
      }

      if (this.timeHiddenSec >= maxDur) {
        this.compromised = true;
        this.exposure = 1.0;
        ejectRequired = true;
      }
    }

    this._syncRuntimeSnapshot();

    if (this._visualUpdater && this.mesh) {
      this._visualUpdater(this.mesh, {
        openProgress: this._openProgress,
        latchProgress: this._latchProgress,
        occupied: this.isOccupied,
        warning: this.warning,
        compromised: this.compromised,
        swayPhase: this._swayPhase,
        swayAmp: this._swayAmp,
        flywheelAngle: this._flywheelAngle,
        reducedMotion,
      });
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
    this.maze = null;
    this._syncRuntimeSnapshot();
    return true;
  }
}
