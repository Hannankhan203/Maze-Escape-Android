import { placeHazardsWithReport } from '../../generation/hazardPlacement';
import { isValidHazardType } from '../../generation/hazardTypes';
import {
  getDynamicCollider,
  registerDynamicCollider,
  unregisterDynamicCollider,
  unregisterDynamicCollidersByOwner,
  updateDynamicCollider,
  validateHazardColliderPlacement,
} from '../../world/propCollision';
import { DEFAULT_RENDER_QUALITY_PRESET } from '../renderConfig';
import { HAZARD_STATES, HazardAgent } from './HazardAgent';

const EMPTY_HAZARD_HITS = Object.freeze([]);
const EMPTY_TRIGGERED_HAZARDS = Object.freeze([]);
const EMPTY_UPDATE_RESULT = Object.freeze({
  hazardHits: EMPTY_HAZARD_HITS,
  triggeredHazards: EMPTY_TRIGGERED_HAZARDS,
  movementEffects: null,
  collidersDirty: false,
});
const NOOP_COLLIDER_SYNC = Object.freeze({
  changed: false,
  anyNewlyEnabled: false,
  rejectedIds: null,
});

function buildMeshLookup(hazardsGroup) {
  const byId = new Map();
  const byCellAndType = new Map();
  if (!hazardsGroup) {
    return { byId, byCellAndType };
  }
  const roots = Array.isArray(hazardsGroup.userData?.hazardRoots)
    ? hazardsGroup.userData.hazardRoots
    : hazardsGroup.children || [];
  for (let i = 0; i < roots.length; i += 1) {
    const root = roots[i];
    const data = root?.userData;
    if (!root || !data) continue;
    if (typeof data.hazardId === 'string' && data.hazardId.trim()) {
      byId.set(data.hazardId.trim(), root);
    }
    if (
      isValidHazardType(data.hazardType) &&
      Number.isInteger(data.row) &&
      Number.isInteger(data.col)
    ) {
      const key = `${data.hazardType}:${data.row},${data.col}`;
      if (!byCellAndType.has(key)) {
        byCellAndType.set(key, root);
      }
    }
  }
  return { byId, byCellAndType };
}

function matchExistingMesh(spec, lookup) {
  if (!spec || !lookup) return null;
  const candidateId = typeof spec.id === 'string' ? spec.id.trim() : '';
  if (candidateId && lookup.byId.has(candidateId)) {
    return lookup.byId.get(candidateId);
  }
  if (
    isValidHazardType(spec.type) &&
    Number.isInteger(spec.row) &&
    Number.isInteger(spec.col)
  ) {
    const key = `${spec.type}:${spec.row},${spec.col}`;
    if (lookup.byCellAndType.has(key)) {
      return lookup.byCellAndType.get(key);
    }
  }
  return null;
}

function approxDiff(a, b, eps = 1e-6) {
  return Math.abs((Number(a) || 0) - (Number(b) || 0)) > eps;
}

function didDynamicColliderSpecChange(existing, spec, shouldEnable, expectedStepHeight) {
  if (!existing) return true;
  const expectedKind = spec.kind === 'circle' ? 'circle' : 'obb';
  if (existing.kind !== expectedKind) return true;
  if (existing.enabled !== shouldEnable) return true;
  if (Boolean(existing.allowCorridorBlock) !== Boolean(spec.allowCorridorBlock)) return true;
  if (Boolean(existing.traversable) !== Boolean(spec.traversable)) return true;
  if (Number.isInteger(spec.row) && existing.row !== spec.row) return true;
  if (Number.isInteger(spec.col) && existing.col !== spec.col) return true;
  if (Number.isFinite(spec.cx) && approxDiff(existing.cx, spec.cx)) return true;
  if (Number.isFinite(spec.cz) && approxDiff(existing.cz, spec.cz)) return true;
  if (Number.isFinite(spec.yaw) && approxDiff(existing.yaw, spec.yaw)) return true;
  if (Number.isFinite(spec.halfW) && approxDiff(existing.localHalfW, spec.halfW)) return true;
  if (Number.isFinite(spec.halfD) && approxDiff(existing.localHalfD, spec.halfD)) return true;
  if (Number.isFinite(spec.radius) && approxDiff(existing.radius, spec.radius)) return true;
  if (approxDiff(existing.stepHeight, expectedStepHeight)) return true;
  return false;
}

/**
 * Orchestrates multiple `HazardAgent` instances, binding them to existing
 * P03 `maze-hazards` geometry and synchronizing dynamic colliders into
 * `propCollisionIndex`.
 */
export class HazardManager {
  constructor(sceneOrOptions = null, options = {}) {
    const isPlainOptions =
      sceneOrOptions &&
      typeof sceneOrOptions === 'object' &&
      !sceneOrOptions.isObject3D &&
      ('scene' in sceneOrOptions ||
        'hazardsGroup' in sceneOrOptions ||
        'qualityPreset' in sceneOrOptions);
    const resolvedOpts = isPlainOptions ? sceneOrOptions : options || {};
    this.scene = isPlainOptions ? resolvedOpts.scene || null : sceneOrOptions || null;
    this.hazardsGroup = resolvedOpts.hazardsGroup || null;
    this.maze = null;
    this.qualityPreset = resolvedOpts.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
    this.buildMeshes =
      typeof resolvedOpts.buildMeshes === 'boolean'
        ? resolvedOpts.buildMeshes
        : Boolean(this.scene && !this.hazardsGroup);
    this.hazards = new Map();
    this._hazardsListVersion = 0;
    this.controllers = new Map();
    this.nearbyInteractable = null;
    this.placementReport = null;
    this.isDisposed = false;
    this.engine = resolvedOpts.engine || null;
    this._syncedCollisionIndex = null;
    this._syncedHazardVersions = new Map();
    this._registeredIdsByHazard = new Map();
    this._collidersDirty = false;
    this._syncResultOut = {
      changed: false,
      anyNewlyEnabled: false,
      rejectedIds: null,
    };
    this._updateResultOut = {
      hazardHits: EMPTY_HAZARD_HITS,
      triggeredHazards: EMPTY_TRIGGERED_HAZARDS,
      movementEffects: null,
      collidersDirty: false,
    };
  }

  setScene(scene) {
    this.scene = scene || null;
  }

  attachEngine(engine) {
    if (this.isDisposed) return false;
    this.engine = engine || null;
    for (const hazard of this.hazards.values()) {
      hazard.attachEngine?.(this.engine);
    }
    for (const controller of this.controllers.values()) {
      if (!controller) continue;
      if (typeof controller.attachEngine === 'function') {
        controller.attachEngine(this.engine);
      } else {
        controller.engine = this.engine;
      }
    }
    return true;
  }

  registerController(id, controller) {
    if (this.isDisposed || typeof id !== 'string' || !id.trim() || !controller) {
      return null;
    }
    const key = id.trim();
    const existing = this.controllers.get(key);
    if (existing && existing !== controller) {
      existing.dispose?.();
    }
    this.controllers.set(key, controller);
    if (this.engine) {
      if (typeof controller.attachEngine === 'function') {
        controller.attachEngine(this.engine);
      } else if (!controller.engine) {
        controller.engine = this.engine;
      }
    }
    return controller;
  }

  unregisterController(id, { dispose = false } = {}) {
    if (typeof id !== 'string' || !id.trim()) return false;
    const key = id.trim();
    const existing = this.controllers.get(key);
    if (!existing) return false;
    this.controllers.delete(key);
    if (dispose) {
      existing.dispose?.();
    }
    return true;
  }

  getController(id) {
    if (typeof id !== 'string' || !id.trim()) return null;
    return this.controllers.get(id.trim()) || null;
  }

  getControllers() {
    return Array.from(this.controllers.values());
  }

  resetControllers(options = null) {
    if (this.isDisposed || this.controllers.size === 0) return;
    for (const controller of this.controllers.values()) {
      controller?.reset?.(options);
    }
  }

  disposeControllers() {
    if (this.controllers.size === 0) return;
    for (const controller of this.controllers.values()) {
      controller?.dispose?.();
    }
    this.controllers.clear();
  }

  attachVisualGroup(hazardsGroup) {
    this.hazardsGroup = hazardsGroup || null;
    if (!hazardsGroup || this.hazards.size === 0) return 0;
    const lookup = buildMeshLookup(hazardsGroup);
    let matchedCount = 0;
    for (const hazard of this.hazards.values()) {
      const matched = matchExistingMesh(
        { id: hazard.id, type: hazard.type, row: hazard.row, col: hazard.col },
        lookup
      );
      if (matched) {
        hazard.attachMesh(matched, { ownsMesh: false });
        matchedCount += 1;
      }
    }
    return matchedCount;
  }

  getCount() {
    return this.hazards.size;
  }

  getHazardsVersion() {
    return this._hazardsListVersion;
  }

  getHazards() {
    return Array.from(this.hazards.values());
  }

  getActiveHazards() {
    const active = [];
    for (const hazard of this.hazards.values()) {
      if (!hazard.isDisposed && !hazard.isDisabled) {
        active.push(hazard);
      }
    }
    return active;
  }

  getHazard(id) {
    return this.hazards.get(id) || null;
  }

  getHazardsAtCell(row, col) {
    const out = [];
    if (!Number.isInteger(row) || !Number.isInteger(col)) return out;
    for (const hazard of this.hazards.values()) {
      if (hazard.row === row && hazard.col === col) {
        out.push(hazard);
      }
    }
    return out;
  }

  findHazardsInRadius(x, z, radius = 0) {
    const out = [];
    if (!Number.isFinite(x) || !Number.isFinite(z)) return out;
    const r = Math.max(0, Number(radius) || 0);
    const rSq = r * r;
    for (const hazard of this.hazards.values()) {
      const pos = hazard.getPosition();
      if (!pos) continue;
      const dx = pos.x - x;
      const dz = pos.z - z;
      if (dx * dx + dz * dz <= rSq) {
        out.push(hazard);
      }
    }
    return out;
  }

  getPlacementReport() {
    return this.placementReport;
  }

  markCollidersDirty() {
    if (!this.isDisposed) {
      this._collidersDirty = true;
    }
  }

  addHazard(spec, options = {}) {
    if (this.isDisposed || !spec || typeof spec !== 'object' || !isValidHazardType(spec.type)) {
      return null;
    }
    const qualityPreset =
      options?.qualityPreset || spec?.qualityPreset || this.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
    const existingMesh =
      options?.mesh ||
      (this.hazardsGroup ? matchExistingMesh(spec, buildMeshLookup(this.hazardsGroup)) : null);
    const shouldBuildMesh =
      !existingMesh &&
      (options?.buildMesh === true ||
        (options?.buildMesh !== false && this.buildMeshes && Boolean(this.scene)));

    const agent = new HazardAgent(spec, options?.maze || this.maze, {
      qualityPreset,
      mesh: existingMesh,
      buildMesh: shouldBuildMesh,
      particlesEnabled: options?.particlesEnabled,
      reducedMotion: options?.reducedMotion,
      engine: options?.engine || this.engine,
    });

    if (this.hazards.has(agent.id)) {
      this.removeHazard(agent.id);
    }
    const mesh = agent.getMesh();
    if (mesh && this.scene && !existingMesh && !mesh.parent) {
      this.scene.add(mesh);
    }
    this.hazards.set(agent.id, agent);
    this._hazardsListVersion += 1;
    this._collidersDirty = true;
    return agent;
  }

  removeHazard(id) {
    const hazard = this.hazards.get(id);
    if (!hazard) return false;
    if (this._syncedCollisionIndex) {
      unregisterDynamicCollidersByOwner(this._syncedCollisionIndex, hazard.id);
    }
    this._syncedHazardVersions.delete(hazard.id);
    this._registeredIdsByHazard.delete(hazard.id);
    if (this.nearbyInteractable?.id === hazard.id) {
      this.nearbyInteractable = null;
    }
    hazard.dispose();
    this.hazards.delete(id);
    this._hazardsListVersion += 1;
    this._collidersDirty = true;
    return true;
  }

  detachFromCollisionIndex(collisionIndex = null) {
    const targetIndex = collisionIndex || this._syncedCollisionIndex;
    if (targetIndex && this._registeredIdsByHazard.size > 0) {
      for (const hazardId of this._registeredIdsByHazard.keys()) {
        unregisterDynamicCollidersByOwner(targetIndex, hazardId);
      }
    }
    this._syncedHazardVersions.clear();
    this._registeredIdsByHazard.clear();
    if (!collisionIndex || collisionIndex === this._syncedCollisionIndex) {
      this._syncedCollisionIndex = null;
    }
    this._collidersDirty = this.hazards.size > 0;
  }

  clear() {
    this.resetControllers();
    this.detachFromCollisionIndex();
    this.nearbyInteractable = null;
    for (const hazard of this.hazards.values()) {
      hazard.dispose();
    }
    if (this.hazards.size > 0) {
      this._hazardsListVersion += 1;
    }
    this.hazards.clear();
    this.placementReport = null;
    this._collidersDirty = false;
  }

  setMaze(maze, options = undefined) {
    if (this.isDisposed) return;
    this.clear();
    this.maze = maze || null;
    if (options?.qualityPreset) {
      this.qualityPreset = options.qualityPreset;
    }
    if (options?.hazardsGroup !== undefined) {
      this.hazardsGroup = options.hazardsGroup || null;
    }

    if (!maze) return;

    const hasExplicitPlacementOptions = Boolean(
      options &&
        (Array.isArray(options.hazards) ||
          Array.isArray(options.hazardTypes) ||
          Array.isArray(options.types) ||
          Array.isArray(options.placements) ||
          Array.isArray(options.specs) ||
          Array.isArray(options.hidingSpots) ||
          options.count !== undefined ||
          options.seed !== undefined ||
          options.level !== undefined ||
          options.hazardConfig !== undefined)
    );

    let hazardSpecs;
    if (Array.isArray(options?.hazards)) {
      hazardSpecs = options.hazards;
      this.placementReport = null;
    } else if (!hasExplicitPlacementOptions && Array.isArray(maze.hazards)) {
      hazardSpecs = maze.hazards;
      this.placementReport = maze.hazardPlacementReport || null;
    } else {
      const resolvedOptions = {
        ...(options || {}),
        ...(options?.hidingSpots === undefined &&
        Array.isArray(maze.hidingSpots) &&
        !Array.isArray(maze.hazards)
          ? { hidingSpots: maze.hidingSpots }
          : {}),
      };
      const placed = placeHazardsWithReport(maze, resolvedOptions);
      hazardSpecs = placed.hazards;
      this.placementReport = placed.report || null;
    }

    if (!Array.isArray(hazardSpecs) || hazardSpecs.length === 0) {
      this._collidersDirty = false;
      return;
    }

    const meshLookup = this.hazardsGroup ? buildMeshLookup(this.hazardsGroup) : null;
    const shouldBuildFallbackMeshes =
      !this.hazardsGroup &&
      (options?.buildMeshes === true || (options?.buildMeshes !== false && this.buildMeshes));

    for (let i = 0; i < hazardSpecs.length; i += 1) {
      const rawSpec = hazardSpecs[i];
      if (!rawSpec || typeof rawSpec !== 'object' || !isValidHazardType(rawSpec.type)) {
        continue;
      }

      let spec = rawSpec;
      const candidateId = typeof rawSpec.id === 'string' ? rawSpec.id.trim() : '';
      if (candidateId && this.hazards.has(candidateId)) {
        let suffix = 2;
        while (this.hazards.has(`${candidateId}-${suffix}`)) {
          suffix += 1;
        }
        spec = { ...rawSpec, id: `${candidateId}-${suffix}` };
      }

      const matchedMesh = meshLookup ? matchExistingMesh(spec, meshLookup) : null;
      const agent = new HazardAgent(spec, maze, {
        qualityPreset: spec.qualityPreset || this.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET,
        mesh: matchedMesh,
        buildMesh: !matchedMesh && shouldBuildFallbackMeshes,
        particlesEnabled: options?.particlesEnabled,
        reducedMotion: options?.reducedMotion,
        engine: options?.engine || this.engine,
      });

      const mesh = agent.getMesh();
      if (mesh && this.scene && !matchedMesh && !mesh.parent) {
        this.scene.add(mesh);
      }
      this.hazards.set(agent.id, agent);
    }

    if (this.hazards.size > 0) {
      this._hazardsListVersion += 1;
    }
    this._collidersDirty = this.hazards.size > 0;
  }

  resetHazardStates(collisionIndex = null) {
    if (this.isDisposed) return;
    this.resetControllers();
    this.nearbyInteractable = null;
    for (const hazard of this.hazards.values()) {
      hazard.resetState();
    }
    this._collidersDirty = true;
    const targetIndex = collisionIndex || this._syncedCollisionIndex;
    if (targetIndex) {
      this.syncCollidersToIndex(targetIndex, this.maze);
    }
  }

  reset(collisionIndex = null) {
    this.resetHazardStates(collisionIndex);
  }

  /**
   * Synchronizes dynamic hazard colliders into `collisionIndex` incrementally.
   * Performs an O(1) zero-allocation early return whenever no hazard collider
   * version changed since the last sync.
   */
  syncCollidersToIndex(collisionIndex, maze = null) {
    if (this.isDisposed || !collisionIndex) {
      return NOOP_COLLIDER_SYNC;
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
      let anyVersionDrift = false;
      for (const hazard of this.hazards.values()) {
        if (this._syncedHazardVersions.get(hazard.id) !== hazard.getColliderVersion()) {
          anyVersionDrift = true;
          break;
        }
      }
      if (!anyVersionDrift) {
        return NOOP_COLLIDER_SYNC;
      }
    }

    const targetMaze = maze || this.maze;
    let changed = false;
    let anyNewlyEnabled = false;
    let rejectedIds = null;

    for (const hazard of this.hazards.values()) {
      const version = hazard.getColliderVersion();
      if (!indexChanged && this._syncedHazardVersions.get(hazard.id) === version) {
        continue;
      }

      const specs = hazard.getColliderSpecs();
      let registeredIds = this._registeredIdsByHazard.get(hazard.id);
      if (!registeredIds) {
        registeredIds = new Set();
        this._registeredIdsByHazard.set(hazard.id, registeredIds);
      }

      const seenIds = registeredIds.size > 0 ? new Set() : null;

      for (let i = 0; i < specs.length; i += 1) {
        const spec = specs[i];
        if (!spec || !spec.id) continue;
        if (seenIds) seenIds.add(spec.id);

        const existing = getDynamicCollider(collisionIndex, spec.id);
        const wasEnabled = Boolean(existing && existing.enabled);
        let shouldEnable = Boolean(spec.enabled);

        if (shouldEnable && targetMaze) {
          const check = validateHazardColliderPlacement(targetMaze, spec, {
            index: collisionIndex,
            ignoreOwnerId: hazard.id,
          });
          if (!check.valid) {
            shouldEnable = false;
            if (!rejectedIds) rejectedIds = [];
            rejectedIds.push(spec.id);
          }
        }

        if (!existing) {
          const registered = registerDynamicCollider(collisionIndex, {
            id: spec.id,
            ownerId: hazard.id,
            propId: hazard.id,
            propType: hazard.type,
            row: spec.row,
            col: spec.col,
            kind: spec.kind,
            cx: spec.cx,
            cz: spec.cz,
            halfW: spec.halfW,
            halfD: spec.halfD,
            radius: spec.radius,
            yaw: spec.yaw,
            enabled: shouldEnable,
            allowCorridorBlock: Boolean(spec.allowCorridorBlock),
            traversable: Boolean(spec.traversable),
            stepHeight:
              Number.isFinite(spec.stepHeight) && spec.stepHeight > 0 ? spec.stepHeight : 0,
          });
          if (registered) {
            registeredIds.add(spec.id);
            changed = true;
            if (shouldEnable) {
              anyNewlyEnabled = true;
            }
          }
        } else {
          const expectedStepHeight =
            Number.isFinite(spec.stepHeight) && spec.stepHeight > 0 ? spec.stepHeight : 0;
          if (didDynamicColliderSpecChange(existing, spec, shouldEnable, expectedStepHeight)) {
            const res = updateDynamicCollider(collisionIndex, spec.id, {
              row: spec.row,
              col: spec.col,
              kind: spec.kind,
              cx: spec.cx,
              cz: spec.cz,
              halfW: spec.halfW,
              halfD: spec.halfD,
              radius: spec.radius,
              yaw: spec.yaw,
              enabled: shouldEnable,
              allowCorridorBlock: Boolean(spec.allowCorridorBlock),
              traversable: Boolean(spec.traversable),
              stepHeight: expectedStepHeight,
            });
            if (res) {
              changed = true;
              if (!wasEnabled && shouldEnable) {
                anyNewlyEnabled = true;
              }
            }
          }
        }
      }

      if (seenIds) {
        for (const oldId of registeredIds) {
          if (!seenIds.has(oldId)) {
            if (unregisterDynamicCollider(collisionIndex, oldId)) {
              changed = true;
            }
            registeredIds.delete(oldId);
          }
        }
      }

      this._syncedHazardVersions.set(hazard.id, version);
    }

    this._collidersDirty = false;
    const out = this._syncResultOut;
    out.changed = changed;
    out.anyNewlyEnabled = anyNewlyEnabled;
    out.rejectedIds = rejectedIds;
    return out;
  }

  findNearestInteractable(playerWorldPos, playerGridCell = null, options = null) {
    if (this.isDisposed || !playerWorldPos || this.hazards.size === 0) {
      this.nearbyInteractable = null;
      return null;
    }

    const px = playerWorldPos.x;
    const pz = playerWorldPos.z;
    let nearest = null;
    let nearestDist = Infinity;

    for (const hazard of this.hazards.values()) {
      const refPos = hazard.dangerWorldPos || hazard.worldPos || hazard.cellWorldPos;
      if (refPos) {
        if (Math.abs(refPos.x - px) > 5.5 || Math.abs(refPos.z - pz) > 5.5) {
          continue;
        }
      }
      const desc = hazard.getInteractableDescriptor(playerWorldPos, playerGridCell, options);
      if (!desc) continue;
      if (desc.distance < nearestDist) {
        nearestDist = desc.distance;
        nearest = desc;
      }
    }

    this.nearbyInteractable = nearest;
    return nearest;
  }

  interactWithHazard(hazardOrId = null, context = null) {
    if (this.isDisposed) {
      return {
        handled: false,
        action: null,
        hazard: null,
        clearAftermath: false,
        emitSoundRange: 0,
      };
    }

    const interactOptions =
      context?.propColliders || context?.engine
        ? {
            ...(context.propColliders ? { propColliders: context.propColliders } : {}),
            ...(context.engine ? { engine: context.engine } : {}),
          }
        : null;

    let hazard = null;
    if (hazardOrId) {
      hazard = typeof hazardOrId === 'string' ? this.getHazard(hazardOrId) : hazardOrId;
    } else if (context?.playerWorldPos) {
      const nearest = this.findNearestInteractable(
        context.playerWorldPos,
        context.playerGridCell || null,
        interactOptions
      );
      hazard = nearest ? this.getHazard(nearest.id) : null;
    }

    if (!hazard || hazard.isDisposed || !this.hazards.has(hazard.id)) {
      return {
        handled: false,
        action: null,
        hazard: null,
        clearAftermath: false,
        emitSoundRange: 0,
      };
    }

    const prevVersion = hazard.getColliderVersion();
    const result = hazard.interact(context);
    if (hazard.getColliderVersion() !== prevVersion) {
      this._collidersDirty = true;
      if (this._syncedCollisionIndex) {
        this.syncCollidersToIndex(this._syncedCollisionIndex, this.maze);
      }
    }

    if (context?.playerWorldPos) {
      this.findNearestInteractable(
        context.playerWorldPos,
        context.playerGridCell || null,
        interactOptions
      );
    } else if (result.handled && this.nearbyInteractable?.id === hazard.id) {
      this.nearbyInteractable = null;
    }

    return result;
  }

  update(delta = 0, playerContext = null) {
    if (this.isDisposed || this.hazards.size === 0 || delta <= 0) {
      return EMPTY_UPDATE_RESULT;
    }

    let hazardHits = null;
    let triggeredHazards = null;
    let movementEffects = null;
    let collidersDirty = this._collidersDirty;

    for (const hazard of this.hazards.values()) {
      const prevVersion = hazard.getColliderVersion();
      const prevState = hazard.getState();
      const hit = hazard.update(delta, playerContext);
      if (prevState !== HAZARD_STATES.ACTIVE && hazard.getState() === HAZARD_STATES.ACTIVE) {
        if (!triggeredHazards) triggeredHazards = [];
        triggeredHazards.push(hazard);
      }
      if (hazard.getColliderVersion() !== prevVersion) {
        collidersDirty = true;
      }
      if (hit) {
        if (!hazardHits) hazardHits = [];
        hazardHits.push(hit);
      }
      const moveEffect = hazard.lastMovementEffect;
      if (
        moveEffect &&
        Number.isFinite(moveEffect.speedMultiplier) &&
        moveEffect.speedMultiplier < 1
      ) {
        if (!movementEffects || moveEffect.speedMultiplier < movementEffects.speedMultiplier) {
          movementEffects = moveEffect;
        }
      }
    }

    if (collidersDirty) {
      this._collidersDirty = true;
    }

    if (!hazardHits && !triggeredHazards && !movementEffects && !collidersDirty) {
      return EMPTY_UPDATE_RESULT;
    }

    const out = this._updateResultOut;
    out.hazardHits = hazardHits || EMPTY_HAZARD_HITS;
    out.triggeredHazards = triggeredHazards || EMPTY_TRIGGERED_HAZARDS;
    out.movementEffects = movementEffects;
    out.collidersDirty = collidersDirty;
    return out;
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this.clear();
    this.disposeControllers();
    this.engine = null;
    this.hazardsGroup = null;
    this.scene = null;
    this.maze = null;
    return true;
  }
}
