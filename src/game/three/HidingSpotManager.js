import * as THREE from 'three';
import {
  placeHidingSpotsWithReport,
  resolveFloorHatchCutouts,
} from '../generation/hidingSpotPlacement';
import {
  getDynamicCollider,
  registerDynamicCollider,
  unregisterDynamicCollider,
  unregisterDynamicCollidersByOwner,
  updateDynamicCollider,
} from '../world/propCollision';
import { HidingSpotAgent } from './HidingSpotAgent';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig';

const EMPTY_UPDATE_RESULT = Object.freeze({
  ejected: null,
  warningTriggered: false,
  collidersDirty: false,
});

/**
 * Shared runtime registry, lifecycle manager, and dormant Three.js scene
 * container for all procedural hiding spots in THE ABYSS Android.
 *
 * P02 Foundation Scope:
 * - Owns a dedicated `rootGroup` (`maze-hiding-spots-root`) attached into the
 *   maze scene root, left cleanly empty until P04 registers `meshFactory`.
 * - Indexes hiding spots by both unique `id` (`spots`) and `type` (`_spotsByType`)
 *   for O(1) lookup, deduplication, and clean teardown across level swaps.
 * - Exposes normalized collision metadata, floor-cutout metadata, and future
 *   enemy/player interaction hooks without mutating existing player collision.
 */
export class HidingSpotManager {
  constructor(scene = null, options = {}) {
    this.scene = scene || null;
    this.maze = null;
    this.spots = new Map();
    this._spotsByType = new Map();
    this.activeSpotId = null;
    this.isDisposed = false;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'maze-hiding-spots-root';
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this.rootGroup);
    }

    this._syncedCollisionIndex = null;
    this._syncedVersions = new Map();
    this._registeredColliderIds = new Map();
    this._collidersDirty = false;
    this._qualityPreset = normalizeQualityPreset(
      options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
    );
    this.selectedTypes = [];
    this.placementReport = null;
    this.floorHatchCutouts = [];

    this._entryValidator = null;
    this._entryBlocker = null;
    this._meshFactory =
      typeof options?.meshFactory === 'function' ? options.meshFactory : null;
    this._qualitySyncer =
      typeof options?.qualitySyncer === 'function' ? options.qualitySyncer : null;
    this._visualUpdater =
      typeof options?.visualUpdater === 'function' ? options.visualUpdater : null;
    this._onAudioEvent =
      typeof options?.onAudioEvent === 'function' ? options.onAudioEvent : null;
  }

  setAudioEventListener(listenerFn) {
    this._onAudioEvent = typeof listenerFn === 'function' ? listenerFn : null;
    for (const spot of this.spots.values()) {
      spot.setAudioEventListener(this._onAudioEvent);
    }
  }

  setEntryValidator(validatorFn) {
    this._entryValidator = typeof validatorFn === 'function' ? validatorFn : null;
  }

  setEntryBlocker(blockerFn) {
    this._entryBlocker = typeof blockerFn === 'function' ? blockerFn : null;
  }

  setMeshFactory(meshFactory) {
    this._meshFactory = typeof meshFactory === 'function' ? meshFactory : null;
  }

  setQualitySyncer(qualitySyncer) {
    this._qualitySyncer =
      typeof qualitySyncer === 'function' ? qualitySyncer : null;
  }

  setVisualUpdater(visualUpdater) {
    this._visualUpdater =
      typeof visualUpdater === 'function' ? visualUpdater : null;
  }

  setScene(scene) {
    const nextScene = scene || null;
    if (this.scene === nextScene) return;
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
    this.scene = nextScene;
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this.rootGroup);
    }
  }

  getCount() {
    return this.spots.size;
  }

  hasHidingSpot(id) {
    return this.spots.has(id);
  }

  getHidingSpots() {
    return Array.from(this.spots.values());
  }

  getAll() {
    return this.getHidingSpots();
  }

  getHidingSpot(id) {
    return this.spots.get(id) || null;
  }

  getById(id) {
    return this.getHidingSpot(id);
  }

  getByType(type) {
    const bucket = this._spotsByType.get(type);
    return bucket ? Array.from(bucket.values()) : [];
  }

  getTypeCount(type) {
    const bucket = this._spotsByType.get(type);
    return bucket ? bucket.size : 0;
  }

  getActiveSpot() {
    return this.activeSpotId ? this.spots.get(this.activeSpotId) || null : null;
  }

  isPlayerHiding() {
    const active = this.getActiveSpot();
    return Boolean(active && !active.isDisposed && active.isOccupied);
  }

  getSelectedTypes() {
    return [...this.selectedTypes];
  }

  getPlacementReport() {
    return this.placementReport;
  }

  getFloorHatchCutouts() {
    return [...this.floorHatchCutouts];
  }

  getCollisionMetadataList() {
    const list = [];
    for (const spot of this.spots.values()) {
      if (spot.collisionMetadata) {
        list.push(spot.collisionMetadata);
      }
    }
    return list;
  }

  getPlayerAnchorMetadata(spotId) {
    const spot = this.getHidingSpot(spotId);
    return spot ? spot.getPlayerAnchorMetadata() : null;
  }

  getPlayerPositioningMetadata(spotId) {
    const spot = this.getHidingSpot(spotId);
    return spot ? spot.getPlayerPositioningMetadata() : null;
  }

  getElevationMetadata(spotId) {
    const spot = this.getHidingSpot(spotId);
    return spot ? spot.getElevationMetadata() : null;
  }

  _indexSpotByType(agent) {
    let bucket = this._spotsByType.get(agent.type);
    if (!bucket) {
      bucket = new Map();
      this._spotsByType.set(agent.type, bucket);
    }
    bucket.set(agent.id, agent);
  }

  _unindexSpotByType(agent) {
    const bucket = this._spotsByType.get(agent.type);
    if (!bucket) return;
    bucket.delete(agent.id);
    if (bucket.size === 0) {
      this._spotsByType.delete(agent.type);
    }
  }

  addHidingSpot(spec, options = {}) {
    if (this.isDisposed || !spec) return null;
    const agent = new HidingSpotAgent(spec, options.maze || this.maze, {
      qualityPreset: this._qualityPreset,
      meshFactory: options.meshFactory ?? this._meshFactory,
      qualitySyncer: options.qualitySyncer ?? this._qualitySyncer,
      visualUpdater: options.visualUpdater ?? this._visualUpdater,
      onAudioEvent: options.onAudioEvent ?? this._onAudioEvent,
    });

    if (this.spots.has(agent.id)) {
      this.removeHidingSpot(agent.id);
    }

    const mesh = agent.getMesh();
    if (mesh) {
      this.rootGroup.add(mesh);
    }

    this.spots.set(agent.id, agent);
    this._indexSpotByType(agent);
    if (agent.floorCutout) {
      this.floorHatchCutouts = [
        ...this.floorHatchCutouts.filter((c) => c.id !== agent.id),
        agent.floorCutout,
      ];
    }
    this._collidersDirty = true;
    return agent;
  }

  removeHidingSpot(id) {
    const spot = this.spots.get(id);
    if (!spot) return false;
    if (this.activeSpotId === id) {
      this.activeSpotId = null;
    }
    if (this._syncedCollisionIndex) {
      unregisterDynamicCollidersByOwner(this._syncedCollisionIndex, spot.id);
    }
    this._syncedVersions.delete(spot.id);
    this._registeredColliderIds.delete(spot.id);
    this._unindexSpotByType(spot);
    this.spots.delete(id);
    if (spot.floorCutout) {
      this.floorHatchCutouts = this.floorHatchCutouts.filter(
        (c) => c.id !== spot.id
      );
    }
    spot.dispose();
    this._collidersDirty = true;
    return true;
  }

  detachFromCollisionIndex(collisionIndex = null) {
    const targetIndex = collisionIndex || this._syncedCollisionIndex;
    if (targetIndex && this._registeredColliderIds.size > 0) {
      for (const spotId of this._registeredColliderIds.keys()) {
        unregisterDynamicCollidersByOwner(targetIndex, spotId);
      }
    }
    this._syncedVersions.clear();
    this._registeredColliderIds.clear();
    if (!collisionIndex || collisionIndex === this._syncedCollisionIndex) {
      this._syncedCollisionIndex = null;
    }
    this._collidersDirty = this.spots.size > 0;
  }

  clear() {
    this.detachFromCollisionIndex();
    this.activeSpotId = null;
    for (const spot of this.spots.values()) {
      spot.dispose();
    }
    this.spots.clear();
    this._spotsByType.clear();
    this.rootGroup.clear();
    this.selectedTypes = [];
    this.placementReport = null;
    this.floorHatchCutouts = [];
    this._collidersDirty = false;
  }

  setMaze(maze, options = undefined) {
    if (this.isDisposed) return this.getHidingSpots();
    this.clear();
    this.maze = maze || null;
    if (!maze) return [];

    const hasExplicitPlacementOptions = Boolean(
      options &&
        (Array.isArray(options.hidingSpots) ||
          Array.isArray(options.hazards) ||
          options.hidingConfig !== undefined ||
          options.hidingSpotSelection !== undefined ||
          options.hidingSpotAllocation !== undefined ||
          options.seed !== undefined ||
          options.level !== undefined)
    );

    let specs;
    if (Array.isArray(options?.hidingSpots)) {
      specs = options.hidingSpots;
      this.placementReport = null;
      this.selectedTypes = Array.from(
        new Set(specs.map((s) => s?.type).filter(Boolean))
      );
    } else if (!hasExplicitPlacementOptions && Array.isArray(maze.hidingSpots)) {
      specs = maze.hidingSpots;
      this.placementReport = maze.hidingSpotPlacementReport || null;
      this.selectedTypes = Array.isArray(maze.hidingSpotSelection?.selectedTypes)
        ? [...maze.hidingSpotSelection.selectedTypes]
        : Array.from(new Set(specs.map((s) => s?.type).filter(Boolean)));
    } else {
      const placed = placeHidingSpotsWithReport(maze, options);
      specs = placed.hidingSpots;
      this.placementReport = placed.report;
      this.selectedTypes = Array.isArray(placed.selection?.selectedTypes)
        ? [...placed.selection.selectedTypes]
        : Array.from(new Set(specs.map((s) => s?.type).filter(Boolean)));
    }

    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i];
      if (!spec) continue;
      this.addHidingSpot(spec, {
        maze,
        meshFactory: options?.meshFactory,
        qualitySyncer: options?.qualitySyncer,
        visualUpdater: options?.visualUpdater,
      });
    }

    this.floorHatchCutouts = Array.isArray(maze.floorHatchCutouts)
      ? [...maze.floorHatchCutouts]
      : resolveFloorHatchCutouts(specs);
    this._collidersDirty = this.spots.size > 0;
    return this.getHidingSpots();
  }

  registerFromMaze(maze, options = undefined) {
    return this.setMaze(maze, options);
  }

  resetStates() {
    if (this.isDisposed) return;
    this.activeSpotId = null;
    for (const spot of this.spots.values()) {
      spot.resetState();
    }
    this._collidersDirty = true;
    if (this._syncedCollisionIndex) {
      this.syncCollidersToIndex(this._syncedCollisionIndex);
    }
  }

  syncQuality(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
    if (this.isDisposed) return false;
    this._qualityPreset = normalizeQualityPreset(qualityPreset);
    for (const spot of this.spots.values()) {
      spot.syncQuality(this._qualityPreset);
    }
    return true;
  }

  setQualityPreset(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
    return this.syncQuality(qualityPreset);
  }

  syncCollidersToIndex(collisionIndex) {
    if (this.isDisposed || !collisionIndex) {
      return { changed: false };
    }

    const indexChanged = collisionIndex !== this._syncedCollisionIndex;
    if (indexChanged) {
      if (this._syncedCollisionIndex) {
        this.detachFromCollisionIndex(this._syncedCollisionIndex);
      }
      this._syncedCollisionIndex = collisionIndex;
      this._collidersDirty = true;
    }

    if (!this._collidersDirty) {
      let drift = false;
      for (const spot of this.spots.values()) {
        if (this._syncedVersions.get(spot.id) !== spot.getColliderVersion()) {
          drift = true;
          break;
        }
      }
      if (!drift) {
        return { changed: false };
      }
    }

    let changed = false;
    for (const spot of this.spots.values()) {
      const version = spot.getColliderVersion();
      if (!indexChanged && this._syncedVersions.get(spot.id) === version) {
        continue;
      }
      const specs = spot.getColliderSpecs();
      let registeredIds = this._registeredColliderIds.get(spot.id);
      if (!registeredIds) {
        registeredIds = new Set();
        this._registeredColliderIds.set(spot.id, registeredIds);
      }
      const seen = new Set();

      for (let i = 0; i < specs.length; i += 1) {
        const spec = specs[i];
        seen.add(spec.id);
        const existing = getDynamicCollider(collisionIndex, spec.id);
        if (!existing) {
          const ok = registerDynamicCollider(collisionIndex, spec);
          if (ok) {
            registeredIds.add(spec.id);
            changed = true;
          }
        } else {
          const res = updateDynamicCollider(collisionIndex, spec.id, {
            enabled: Boolean(spec.enabled),
            enemyOnly: Boolean(spec.enemyOnly),
            blocksVision: Boolean(spec.blocksVision),
            height: Number.isFinite(spec.height) ? spec.height : undefined,
          });
          if (res) changed = true;
        }
      }

      for (const oldId of registeredIds) {
        if (!seen.has(oldId)) {
          unregisterDynamicCollider(collisionIndex, oldId);
          registeredIds.delete(oldId);
          changed = true;
        }
      }
      this._syncedVersions.set(spot.id, version);
    }

    this._collidersDirty = false;
    return { changed };
  }

  findNearestInteractable(playerWorldPos, playerGridCell = null, options = null) {
    if (this.isDisposed) return null;
    const active = this.getActiveSpot();
    if (active && active.isOccupied) {
      return active.getInteractableDescriptor();
    }
    if (!playerWorldPos) return null;

    const px = playerWorldPos.x;
    const pz = playerWorldPos.z;
    let bestSpot = null;
    let bestDist = Infinity;
    for (const spot of this.spots.values()) {
      const wp = spot.worldPos;
      if (wp && (Math.abs(wp.x - px) > 5.0 || Math.abs(wp.z - pz) > 5.0)) {
        continue;
      }
      if (!spot.canPlayerInteract(playerWorldPos, playerGridCell, options)) {
        continue;
      }
      const dist = spot.getDistanceToPlayer(playerWorldPos);
      if (dist < bestDist) {
        bestDist = dist;
        bestSpot = spot;
      }
    }

    return bestSpot ? bestSpot.getInteractableDescriptor() : null;
  }

  enterSpot(spotId, options = {}) {
    if (this.isDisposed) return { handled: false, action: null };
    const target = this.spots.get(spotId);
    if (!target || target.isDisposed || this.isPlayerHiding()) {
      return { handled: false, action: null };
    }
    if (this._entryBlocker) {
      const blocked = this._entryBlocker(target, options);
      if (blocked) {
        return {
          handled: false,
          action: null,
          reason:
            typeof blocked === 'string' ? blocked : blocked.reason || 'blocked',
        };
      }
    }
    if (this._entryValidator && !options?.bypassThreatValidation) {
      const denial = this._entryValidator(target, options);
      if (denial) {
        if (this._onAudioEvent) {
          try {
            this._onAudioEvent({
              action: 'hide_denied',
              spotId: target.id,
              spotType: target.type,
              worldPos: target.worldPos,
              reason: denial.reason || 'threat',
            });
          } catch {
            // Isolate audio hook errors.
          }
        }
        return {
          handled: true,
          action: 'hide_denied',
          denied: true,
          ...denial,
        };
      }
    }
    const res = target.enter(options);
    if (!res.entered) return { handled: false, action: null };
    this.activeSpotId = target.id;
    this._collidersDirty = true;
    return {
      handled: true,
      action: 'enter',
      spot: target,
      ...res,
    };
  }

  exitActiveSpot(options = {}) {
    const active = this.getActiveSpot();
    if (!active || !active.isOccupied) {
      this.activeSpotId = null;
      return { handled: false, action: null };
    }
    const res = active.exit(options);
    this.activeSpotId = null;
    this._collidersDirty = true;
    return {
      handled: Boolean(res.exited),
      action: res.forced ? 'forced_exit' : 'exit',
      spot: active,
      ...res,
    };
  }

  interact(context = {}) {
    if (this.isDisposed) return { handled: false, action: null };
    if (this.isPlayerHiding()) {
      return this.exitActiveSpot({ forced: false });
    }
    const nearest = this.findNearestInteractable(
      context.playerWorldPos,
      context.playerGridCell,
      context
    );
    if (!nearest) return { handled: false, action: null };
    return this.enterSpot(nearest.id, {
      spottedEntering: Boolean(context.spottedEntering),
    });
  }

  markSpotCompromised(spotId = null, options = {}) {
    if (this.isDisposed) return false;
    const spot = spotId ? this.spots.get(spotId) : this.getActiveSpot();
    if (!spot || !spot.isOccupied) return false;
    return spot.markCompromised(options);
  }

  getEnemyPerceptionContext(flashlightActive = false) {
    const active = this.getActiveSpot();
    if (!active || !active.isOccupied) {
      return null;
    }
    const status = active.getStatusSnapshot();
    return {
      active: true,
      spotId: status.spotId,
      spotType: status.spotType,
      concealment: status.concealment,
      exposure: status.exposure,
      compromised: status.compromised,
      spottedEntering: status.spottedEntering,
      flashlightExposed: Boolean(flashlightActive),
      flashlightDetectRange: status.flashlightDetectRange,
      noiseDamping: status.noiseDamping,
      closeDiscoveryRadius: status.closeDiscoveryRadius,
      verticalElevation: status.verticalElevation || 0,
      warning: Boolean(status.warning),
      hidePlayerMesh: Boolean(active.config?.hidePlayerMesh),
      blocksVision: Boolean(active.staticConfig?.capabilities?.blocksVision),
      openProgress: Number.isFinite(active._openProgress)
        ? active._openProgress
        : 0,
      worldPos: active.worldPos ? { ...active.worldPos } : null,
      entryAnchor: active.entryAnchor ? { ...active.entryAnchor } : null,
      interiorAnchor: active.interiorAnchor ? { ...active.interiorAnchor } : null,
    };
  }

  getStealthStatus() {
    const active = this.getActiveSpot();
    if (!active || !active.isOccupied) {
      return {
        isHiding: false,
        hidingSpotId: null,
        hidingSpotType: null,
        hidingSpotLabel: null,
        hidingExposure: 0,
        hidingTimeRemainingSec: 0,
        hidingWarning: false,
        hidingFlashlightLeak: false,
        hidingCompromised: false,
      };
    }
    const s = active.getStatusSnapshot();
    return {
      isHiding: true,
      hidingSpotId: s.spotId,
      hidingSpotType: s.spotType,
      hidingSpotLabel: s.label,
      hidingExposure: s.exposure,
      hidingTimeRemainingSec: s.timeRemainingSec,
      hidingWarning: s.warning,
      hidingFlashlightLeak: s.flashlightLeak,
      hidingCompromised: s.compromised,
    };
  }

  update(delta = 0, context = null) {
    if (this.isDisposed || !Number.isFinite(delta) || delta <= 0) {
      return EMPTY_UPDATE_RESULT;
    }

    let ejected = null;
    let warningTriggered = false;

    for (const spot of this.spots.values()) {
      const res = spot.update(delta, context);
      if (res.warningEntered && spot.id === this.activeSpotId) {
        warningTriggered = true;
      }
      if (res.ejectRequired && spot.id === this.activeSpotId) {
        ejected = this.exitActiveSpot({ forced: true, cooldownSec: 1.1 });
      }
    }

    if (!ejected && !warningTriggered && !this._collidersDirty) {
      return EMPTY_UPDATE_RESULT;
    }

    return {
      ejected,
      warningTriggered,
      collidersDirty: this._collidersDirty,
    };
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this.clear();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
    this._onAudioEvent = null;
    this._entryBlocker = null;
    this._entryValidator = null;
    this.scene = null;
    this.maze = null;
    return true;
  }
}
