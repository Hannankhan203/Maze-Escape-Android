import * as THREE from 'three';
import { ENEMY_ARCHETYPES, placeEnemiesWithReport } from '../generation/enemyPlacement.js';
import { exploreReachableCells } from '../generation/pathfinder.js';
import {
  allocateEnemyQuantitiesForLevel,
  selectEnemiesForLevel,
} from '../mechanics/levelProgression.js';
import { resolveGridCollision } from '../world/gridCollision.js';
import { CELL_SIZE } from '../world/worldCoords.js';
import {
  ECHO_PULSE_RADIUS_TILES,
  ECHO_PULSE_STUN_DURATION_SEC,
  ENEMY_STATES,
  EnemyAgent,
} from './EnemyAgent.js';
import { DEFAULT_RENDER_QUALITY_PRESET, RENDER_QUALITY_PRESETS } from './renderConfig.js';

const SEPARATION_MARGIN = 0.015;
const SEPARATION_PASSES = 3;
const SEPARATION_PROBE_DIST = 0.55;
const SEPARATION_ZERO_DIST_DIRS = Object.freeze([
  Object.freeze([1, 0]),
  Object.freeze([0, 1]),
  Object.freeze([-1, 0]),
  Object.freeze([0, -1]),
  Object.freeze([Math.SQRT1_2, Math.SQRT1_2]),
  Object.freeze([-Math.SQRT1_2, Math.SQRT1_2]),
  Object.freeze([-Math.SQRT1_2, -Math.SQRT1_2]),
  Object.freeze([Math.SQRT1_2, -Math.SQRT1_2]),
]);

/**
 * Runtime orchestrator for active EnemyAgent instances in THE ABYSS Android.
 *
 * Manages maze-lifecycle enemy spawning, staggered per-frame pathfinding budgets,
 * Echo Pulse stun/flashback dispatch, strict preset-budgeted sensor PointLights,
 * incapacitation snapshot restoration, and deterministic disposal.
 */
export class EnemyManager {
  constructor(scene = null, options = {}) {
    this.scene = scene || null;
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'enemy-manager-root';
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this.rootGroup);
    }

    this.maze = null;
    this._propColliders = null;
    this.enemies = new Map();
    this.isDisposed = false;
    this._cachedEnemiesArray = [];
    this._enemiesArrayDirty = false;
    this._peerList = [];
    this._peerListDirty = false;
    this._updateListScratch = [];
    this._isUpdating = false;
    this._needsPostUpdateEnemySync = false;
    this._repathCounter = 0;

    this._qualityPreset = options.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
    const presetDefaults = RENDER_QUALITY_PRESETS[this._qualityPreset];
    this._maxEnemyLights = Number.isFinite(options.maxEnemyLights)
      ? Math.max(0, Math.floor(options.maxEnemyLights))
      : Number.isFinite(presetDefaults?.environment?.maxDynamicLights)
        ? Math.max(0, Math.floor(presetDefaults.environment.maxDynamicLights))
        : 1;
    this._particlesEnabled = options.particlesEnabled !== false;
    this._reducedMotion = Boolean(options.reducedMotion);
    this._highContrast = Boolean(options.highContrast);
    this._repathBudgetPerFrame = Number.isInteger(options.repathBudgetPerFrame)
      ? Math.max(1, options.repathBudgetPerFrame)
      : 2;

    this._attackHitsScratch = [];
    this._recoveredEnemiesScratch = [];
    this._compromisedSpotsScratch = [];
    this._updateResultScratch = {
      attackHits: this._attackHitsScratch,
      recoveredEnemies: this._recoveredEnemiesScratch,
      compromisedSpots: this._compromisedSpotsScratch,
      enemyCount: 0,
      chasingCount: 0,
      incapacitatedCount: 0,
    };
    this._repathBudgetScratch = { remaining: this._repathBudgetPerFrame };
    this._runtimeStepOptionsScratch = {
      repathBudget: this._repathBudgetScratch,
      enemyPeers: this._peerList,
      reducedMotion: this._reducedMotion,
      particlesEnabled: this._particlesEnabled,
      highContrast: this._highContrast,
    };
    this._lightCandidatesScratch = [];
    this._sepBlockingCellsScratch = [];
    this._sepCollisionOutScratch = {
      x: 0,
      z: 0,
      collided: false,
      hitBoundary: false,
      hitProp: false,
      hitX: false,
      hitZ: false,
      blockingCells: this._sepBlockingCellsScratch,
    };
    this._sepCollisionOptsScratch = {
      radius: 0.55,
      propColliders: null,
      passes: 3,
      includeEnemyOnly: true,
      blockingCells: this._sepBlockingCellsScratch,
      out: this._sepCollisionOutScratch,
    };
    this._sepMoveAScratch = { mx: 0, mz: 0 };
    this._sepMoveBScratch = { mx: 0, mz: 0 };
    this._sepDirScratch = { nx: 1, nz: 0 };
  }

  setScene(scene) {
    if (this.isDisposed) return;
    if (this.rootGroup.parent && this.rootGroup.parent !== scene) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
    this.scene = scene || null;
    if (this.scene && typeof this.scene.add === 'function' && this.rootGroup.parent !== this.scene) {
      this.scene.add(this.rootGroup);
    }
  }

  getEnemies() {
    if (this._enemiesArrayDirty) {
      this._cachedEnemiesArray.length = 0;
      for (const agent of this.enemies.values()) {
        if (agent && !agent.isDisposed) {
          this._cachedEnemiesArray.push(agent);
        }
      }
      this._enemiesArrayDirty = false;
    }
    return this._cachedEnemiesArray;
  }

  getEnemy(id) {
    return this.enemies.get(id) || null;
  }

  getCount() {
    return this.enemies.size;
  }

  setMaxEnemyLights(maxLights) {
    const safeMax = Number.isFinite(maxLights) ? Math.max(0, Math.floor(maxLights)) : 0;
    if (this._maxEnemyLights === safeMax) return;
    this._maxEnemyLights = safeMax;
    this._syncDynamicSensorLights(null);
  }

  setQualityPreset(qualityPreset) {
    this._qualityPreset = qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      list[i].setQualityPreset(this._qualityPreset);
    }
  }

  setParticlesEnabled(enabled) {
    this._particlesEnabled = Boolean(enabled);
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      list[i].setParticlesEnabled(this._particlesEnabled);
    }
  }

  setReducedMotion(reduced) {
    this._reducedMotion = Boolean(reduced);
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      list[i].setReducedMotion(this._reducedMotion);
    }
  }

  setHighContrast(enabled) {
    this._highContrast = Boolean(enabled);
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      list[i].setHighContrast(this._highContrast);
    }
  }

  spawnEnemy(options = {}) {
    if (this.isDisposed) return null;
    const resolvedMaze = options.maze || this.maze || null;
    if (!this.maze && resolvedMaze) {
      this.maze = resolvedMaze;
    }
    const agent = new EnemyAgent({
      ...options,
      maze: resolvedMaze,
      qualityPreset: options.qualityPreset || this._qualityPreset,
      sensorLightEnabled: false,
      particlesEnabled:
        options.particlesEnabled !== undefined ? options.particlesEnabled : this._particlesEnabled,
      reducedMotion:
        options.reducedMotion !== undefined ? options.reducedMotion : this._reducedMotion,
      highContrast:
        options.highContrast !== undefined ? options.highContrast : this._highContrast,
    });
    if (agent.mesh) {
      this.rootGroup.add(agent.mesh);
    }
    this.enemies.set(agent.id, agent);
    this._enemiesArrayDirty = true;
    this._peerListDirty = true;
    if (this._isUpdating) {
      this._needsPostUpdateEnemySync = true;
    } else {
      this._reassignRepathStaggers();
      this._syncDynamicSensorLights(null);
    }
    return agent;
  }

  removeEnemy(id) {
    const agent = this.enemies.get(id);
    if (!agent) return false;

    try {
      agent.dispose?.();
    } catch {
      // Ignore teardown errors during mid-frame removal.
    }
    this.enemies.delete(id);
    this._enemiesArrayDirty = true;
    this._peerListDirty = true;
    if (this._isUpdating) {
      this._needsPostUpdateEnemySync = true;
    } else {
      this._reassignRepathStaggers();
      this._syncDynamicSensorLights(null);
    }
    return true;
  }

  _reassignRepathStaggers() {
    const count = Math.max(1, this.enemies.size);
    let slot = 0;
    for (const agent of this.enemies.values()) {
      if (agent && !agent.isDisposed) {
        agent.setRepathStagger?.(slot, count);
        slot += 1;
      }
    }
  }

  setMaze(maze, options = {}) {
    if (this.isDisposed) return [];
    this.clear();
    if (!maze?.grid) return [];
    this.maze = maze;
    this._propColliders = options?.propColliders || null;

    let placements = Array.isArray(maze.enemies) ? maze.enemies : null;
    if (!placements) {
      const level = Number(options?.level ?? maze?.level ?? 1);
      const enemyConfig = options?.enemyConfig ?? maze?.enemyConfig ?? null;
      const seed = options?.seed ?? maze?.seed;
      const baseSeed = options?.baseSeed ?? maze?.baseSeed;
      const rows = Array.isArray(maze.grid) ? maze.grid.length : Number(maze.rows || 0);
      const cols = rows > 0 && Array.isArray(maze.grid[0]) ? maze.grid[0].length : Number(maze.cols || 0);
      const startCell = maze.start || maze.playerStart || { row: 1, col: 1 };
      const reachability = maze.grid ? exploreReachableCells(maze.grid, startCell) : null;
      const walkableCount = Number(
        maze.walkableCount ?? reachability?.reachableCount ?? Math.max(1, Math.floor((rows * cols) / 2))
      );
      const enemySelection =
        options?.enemySelection ||
        selectEnemiesForLevel({
          level,
          baseSeed,
          seed,
          enemyConfig,
        });
      const enemyAllocation =
        options?.enemyAllocation ||
        allocateEnemyQuantitiesForLevel({
          level,
          baseSeed,
          seed,
          rows,
          cols,
          walkableCount,
          selection: enemySelection,
          enemyConfig,
        });
      const placed = placeEnemiesWithReport(maze, {
        level,
        enemyConfig,
        enemySelection,
        enemyAllocation,
      });
      placements = Array.isArray(placed?.enemies) ? placed.enemies : [];
    }

    const spawned = [];
    for (let i = 0; i < placements.length; i += 1) {
      const spec = placements[i];
      if (!spec || (!spec.spawnCell && !spec.position)) continue;
      const agent = this.spawnEnemy({
        id: spec.id || `enemy-${i + 1}`,
        type: spec.type,
        maze,
        level: Number(options?.level ?? maze?.level ?? 1),
        enemyConfig: options?.enemyConfig ?? maze?.enemyConfig ?? null,
        spawnCell: spec.spawnCell || null,
        position: spec.position || null,
        yaw: spec.yaw,
        patrolRoute: spec.patrolRoute || null,
        config:
          spec.config || options?.config
            ? { ...(options?.config || {}), ...(spec.config || {}) }
            : null,
      });
      if (agent) {
        spawned.push(agent);
      }
    }

    this._reassignRepathStaggers();

    if (
      Array.isArray(options?.restoredIncapacitatedEnemies) &&
      options.restoredIncapacitatedEnemies.length > 0
    ) {
      this.restoreIncapacitatedEnemies(
        options.restoredIncapacitatedEnemies,
        Number(options?.level ?? maze?.level ?? 1)
      );
    }

    this._syncDynamicSensorLights(options?.playerWorldPos || null);
    return spawned;
  }

  applyEchoPulse(worldPos, options = {}) {
    if (this.isDisposed || !worldPos) return 0;
    const radiusTiles = Number.isFinite(options.radiusTiles)
      ? Math.max(0.5, options.radiusTiles)
      : ECHO_PULSE_RADIUS_TILES;
    const radiusMeters = Number.isFinite(options.radiusMeters)
      ? Math.max(0.5, options.radiusMeters)
      : radiusTiles * CELL_SIZE;
    const radiusSq = radiusMeters * radiusMeters;
    const durationSec = Number.isFinite(options.durationSec)
      ? Math.max(0.25, options.durationSec)
      : ECHO_PULSE_STUN_DURATION_SEC;

    const list = this.getEnemies();
    let stunnedCount = 0;
    for (let i = 0; i < list.length; i += 1) {
      const enemy = list[i];
      if (!enemy || enemy.isDisposed || enemy.isIncapacitated()) continue;
      const dx = enemy.worldPos.x - worldPos.x;
      const dz = enemy.worldPos.z - worldPos.z;
      if (dx * dx + dz * dz <= radiusSq) {
        if (enemy.applyStun(durationSec)) {
          stunnedCount += 1;
        }
      }
    }
    return stunnedCount;
  }

  getIncapacitatedEnemySnapshots() {
    const snapshots = [];
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      const enemy = list[i];
      if (!enemy || enemy.isDisposed || !enemy.isIncapacitated()) continue;
      const state = enemy.getIncapacitationState();
      if (state.incapacitated && state.remainingSec > 0) {
        snapshots.push({
          id: state.id,
          type: state.type,
          remainingSec: Number(state.remainingSec.toFixed(2)),
          durationSec: Number(state.durationSec.toFixed(2)),
        });
      }
    }
    return snapshots;
  }

  restoreIncapacitatedEnemies(entries, level = 1) {
    if (this.isDisposed || !Array.isArray(entries) || entries.length === 0) return 0;
    const list = this.getEnemies();
    if (list.length === 0) return 0;

    const restoredIds = new Set();
    let count = 0;

    // Pass 1: exact ID match
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry || !(Number(entry.remainingSec) > 0)) continue;
      const target = entry.id ? this.enemies.get(entry.id) : null;
      if (target && !target.isDisposed && !restoredIds.has(target.id)) {
        if (target.restoreIncapacitation(entry.remainingSec, entry.durationSec || null, level)) {
          restoredIds.add(target.id);
          count += 1;
        }
      }
    }

    // Pass 2: fallback by enemy archetype if ID changed across reseed/rebuild
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry || !(Number(entry.remainingSec) > 0)) continue;
      if (entry.id && restoredIds.has(entry.id)) continue;
      const wantType = typeof entry.type === 'string' ? entry.type.toLowerCase() : null;
      for (let j = 0; j < list.length; j += 1) {
        const candidate = list[j];
        if (!candidate || candidate.isDisposed || restoredIds.has(candidate.id)) continue;
        if (!wantType || candidate.type === wantType) {
          if (candidate.restoreIncapacitation(entry.remainingSec, entry.durationSec || null, level)) {
            restoredIds.add(candidate.id);
            count += 1;
            break;
          }
        }
      }
    }

    if (count > 0) {
      this._syncDynamicSensorLights(null);
    }
    return count;
  }

  _syncDynamicSensorLights(playerWorldPos = null) {
    const list = this.getEnemies();
    const limit = this._maxEnemyLights;
    if (limit <= 0) {
      for (let i = 0; i < list.length; i += 1) {
        if (list[i]._sensorLightEnabled) {
          list[i].setSensorLightEnabled(false);
        }
      }
      return;
    }

    const candidates = this._lightCandidatesScratch;
    candidates.length = 0;
    const px = playerWorldPos?.x ?? 0;
    const pz = playerWorldPos?.z ?? 0;

    for (let i = 0; i < list.length; i += 1) {
      const enemy = list[i];
      if (!enemy || enemy.isDisposed || enemy.isIncapacitated()) {
        if (enemy && !enemy.isDisposed && enemy._sensorLightEnabled) {
          enemy.setSensorLightEnabled(false);
        }
        continue;
      }
      const dx = enemy.worldPos.x - px;
      const dz = enemy.worldPos.z - pz;
      const isAggressive =
        enemy.state === ENEMY_STATES.ATTACK || enemy.state === ENEMY_STATES.CHASE;
      const priorityScore = (isAggressive ? 0 : 1000000) + (dx * dx + dz * dz);
      candidates.push({ enemy, priorityScore });
    }

    if (candidates.length > 1) {
      candidates.sort((a, b) => a.priorityScore - b.priorityScore);
    }

    for (let i = 0; i < candidates.length; i += 1) {
      const shouldEnable = i < limit;
      const enemy = candidates[i].enemy;
      if (enemy._sensorLightEnabled !== shouldEnable) {
        enemy.setSensorLightEnabled(shouldEnable);
      }
    }
  }

  update(delta, playerContext = {}, runtimeOptions = {}) {
    this._attackHitsScratch.length = 0;
    this._recoveredEnemiesScratch.length = 0;
    this._compromisedSpotsScratch.length = 0;
    this._updateResultScratch.enemyCount = 0;
    this._updateResultScratch.chasingCount = 0;
    this._updateResultScratch.incapacitatedCount = 0;

    if (this.isDisposed || runtimeOptions?.paused) {
      return this._updateResultScratch;
    }

    const list = this.getEnemies();
    if (list.length === 0) {
      return this._updateResultScratch;
    }

    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.1) : 0;
    if (dt <= 0) {
      let idleActiveCount = 0;
      let idleChasingCount = 0;
      let idleIncapCount = 0;
      for (let i = 0; i < list.length; i += 1) {
        const enemy = list[i];
        if (!enemy || enemy.isDisposed) continue;
        idleActiveCount += 1;
        if (enemy.isIncapacitated()) {
          idleIncapCount += 1;
        } else if (
          enemy.state === ENEMY_STATES.CHASE ||
          enemy.state === ENEMY_STATES.ATTACK
        ) {
          idleChasingCount += 1;
        }
      }
      this._updateResultScratch.enemyCount = idleActiveCount;
      this._updateResultScratch.chasingCount = idleChasingCount;
      this._updateResultScratch.incapacitatedCount = idleIncapCount;
      return this._updateResultScratch;
    }

    const budgetPerFrame = Number.isInteger(runtimeOptions?.repathBudgetPerFrame)
      ? Math.max(1, runtimeOptions.repathBudgetPerFrame)
      : this._repathBudgetPerFrame;
    this._repathBudgetScratch.remaining = budgetPerFrame;

    const updateList = this._updateListScratch;
    updateList.length = 0;
    this._peerList.length = 0;
    for (let i = 0; i < list.length; i += 1) {
      const enemy = list[i];
      if (!enemy || enemy.isDisposed) continue;
      updateList.push(enemy);
      if (enemy.worldPos) {
        this._peerList.push(enemy);
      }
    }

    this._runtimeStepOptionsScratch.enemyPeers = this._peerList;
    this._runtimeStepOptionsScratch.reducedMotion =
      runtimeOptions?.reducedMotion !== undefined
        ? Boolean(runtimeOptions.reducedMotion)
        : this._reducedMotion;
    this._runtimeStepOptionsScratch.particlesEnabled =
      runtimeOptions?.particlesEnabled !== undefined
        ? Boolean(runtimeOptions.particlesEnabled)
        : this._particlesEnabled;
    this._runtimeStepOptionsScratch.highContrast =
      runtimeOptions?.highContrast !== undefined
        ? Boolean(runtimeOptions.highContrast)
        : this._highContrast;

    // Rotate starting offset each frame so every enemy gets fair repath budget access
    const startIdx = updateList.length > 0 ? this._repathCounter % updateList.length : 0;
    this._repathCounter = (this._repathCounter + 1) % 100000;

    let activeCount = 0;
    let chasingCount = 0;
    let incapacitatedCount = 0;

    this._isUpdating = true;
    try {
      for (let offset = 0; offset < updateList.length; offset += 1) {
        const enemy = updateList[(startIdx + offset) % updateList.length];
        if (!enemy || enemy.isDisposed || !this.enemies.has(enemy.id)) continue;

        const stepRes = enemy.update(dt, playerContext, this._runtimeStepOptionsScratch);
        if (this.isDisposed) {
          return this._updateResultScratch;
        }
        if (enemy.isDisposed || !this.enemies.has(enemy.id)) continue;

        activeCount += 1;
        if (enemy.isIncapacitated()) {
          incapacitatedCount += 1;
        } else if (
          enemy.state === ENEMY_STATES.CHASE ||
          enemy.state === ENEMY_STATES.ATTACK
        ) {
          chasingCount += 1;
        }

        if (stepRes?.attackHit) {
          this._attackHitsScratch.push(stepRes.attackHit);
        }
        if (stepRes?.recoveredFromIncapacitation) {
          this._recoveredEnemiesScratch.push({
            id: enemy.id,
            type: enemy.type,
          });
        }
        if (
          stepRes?.compromisedSpotId &&
          !this._compromisedSpotsScratch.includes(stepRes.compromisedSpotId)
        ) {
          this._compromisedSpotsScratch.push(stepRes.compromisedSpotId);
        }
      }
    } finally {
      this._isUpdating = false;
      updateList.length = 0;
    }

    if (this.isDisposed) {
      return this._updateResultScratch;
    }

    if (this._needsPostUpdateEnemySync) {
      this._needsPostUpdateEnemySync = false;
      this._reassignRepathStaggers();
    }

    // Refresh active peers in deterministic Map order after all agents finish moving
    const postList = this.getEnemies();
    this._peerList.length = 0;
    for (let i = 0; i < postList.length; i += 1) {
      const agent = postList[i];
      if (agent && !agent.isDisposed && agent.worldPos) {
        this._peerList.push(agent);
      }
    }
    this._peerListDirty = false;

    if (this._peerList.length >= 2 && this.maze) {
      this._resolveEnemySeparation(dt);
    }

    this._updateResultScratch.enemyCount = this._peerList.length || activeCount;
    this._updateResultScratch.chasingCount = chasingCount;
    this._updateResultScratch.incapacitatedCount = incapacitatedCount;
    this._syncDynamicSensorLights(playerContext?.playerWorldPos || null);
    return this._updateResultScratch;
  }

  _getSeparationAgentRadius(agent) {
    if (Number.isFinite(agent.config?.radius) && agent.config.radius > 0) {
      return agent.config.radius;
    }
    return ENEMY_ARCHETYPES[agent.type]?.radius ?? 0.55;
  }

  _getSeparationInverseMass(agent) {
    if (agent.state === ENEMY_STATES.INCAPACITATED || agent.isIncapacitated?.()) {
      return 0.15;
    }
    if (agent.isStunned || agent.stunTimer > 0 || agent.state === ENEMY_STATES.ATTACK) {
      return 0.25;
    }
    if (agent.state === ENEMY_STATES.IDLE || agent.state === ENEMY_STATES.SEARCH) {
      return 0.65;
    }
    return 1.0;
  }

  _pickClearZeroDistAxis(a, b, rA, rB, pairIdxSeed, propColliders, outDir) {
    const dirs = SEPARATION_ZERO_DIST_DIRS;
    const dirCount = dirs.length;
    const initialDir = dirs[pairIdxSeed % dirCount];
    let bestUx = initialDir[0];
    let bestUz = initialDir[1];
    let bestSpan = -1;
    const opts = this._sepCollisionOptsScratch;
    const colOut = this._sepCollisionOutScratch;
    opts.propColliders = propColliders;
    opts.passes = 3;
    opts.includeEnemyOnly = true;

    for (let d = 0; d < dirCount; d += 1) {
      const dir = dirs[(pairIdxSeed + d) % dirCount];
      const ux = dir[0];
      const uz = dir[1];

      opts.radius = rA;
      resolveGridCollision(
        a.worldPos.x - ux * SEPARATION_PROBE_DIST,
        a.worldPos.z - uz * SEPARATION_PROBE_DIST,
        this.maze,
        opts
      );
      const spanA = Math.hypot(colOut.x - a.worldPos.x, colOut.z - a.worldPos.z);

      opts.radius = rB;
      resolveGridCollision(
        b.worldPos.x + ux * SEPARATION_PROBE_DIST,
        b.worldPos.z + uz * SEPARATION_PROBE_DIST,
        this.maze,
        opts
      );
      const spanB = Math.hypot(colOut.x - b.worldPos.x, colOut.z - b.worldPos.z);

      const span = spanA + spanB;
      if (span > bestSpan + 1e-4) {
        bestSpan = span;
        bestUx = ux;
        bestUz = uz;
      }
    }

    outDir.nx = bestUx;
    outDir.nz = bestUz;
  }

  _moveClampedForSeparation(agent, dx, dz, radius, propColliders, outMove) {
    if (Math.hypot(dx, dz) <= 1e-6) {
      outMove.mx = 0;
      outMove.mz = 0;
      return;
    }
    const prevX = agent.worldPos.x;
    const prevZ = agent.worldPos.z;
    const opts = this._sepCollisionOptsScratch;
    const colOut = this._sepCollisionOutScratch;
    opts.radius = radius;
    opts.propColliders = propColliders;
    opts.passes = 3;
    opts.includeEnemyOnly = true;
    resolveGridCollision(prevX + dx, prevZ + dz, this.maze, opts);
    agent.worldPos.x = colOut.x;
    agent.worldPos.z = colOut.z;
    outMove.mx = colOut.x - prevX;
    outMove.mz = colOut.z - prevZ;
  }

  /**
   * Resolves pairwise physical overlap between active enemies using canonical archetype radii
   * while strictly respecting maze wall and prop colliders (including wall-pinned reaction transfer).
   */
  _resolveEnemySeparation(delta = 0) {
    if (!this.maze || this.enemies.size < 2) return;

    const peers = this._peerList;
    if (this._peerListDirty || peers.length === 0) {
      const activeList = this.getEnemies();
      peers.length = 0;
      for (let i = 0; i < activeList.length; i += 1) {
        const agent = activeList[i];
        if (agent && !agent.isDisposed && agent.worldPos) {
          peers.push(agent);
        }
      }
      this._peerListDirty = false;
    }

    const count = peers.length;
    if (count < 2) return;

    const propColliders = this.maze.propColliders || this._propColliders || null;
    const maxPairStepPerFrame = Math.max(0.18, 6.0 * Math.max(0, delta));
    const dirScratch = this._sepDirScratch;
    const moveA = this._sepMoveAScratch;
    const moveB = this._sepMoveBScratch;

    for (let pass = 0; pass < SEPARATION_PASSES; pass += 1) {
      let anySeparated = false;
      for (let i = 0; i < count - 1; i += 1) {
        const a = peers[i];
        if (!a || a.isDisposed || !a.worldPos) continue;
        const rA = this._getSeparationAgentRadius(a);
        const wA = this._getSeparationInverseMass(a);
        const yA = Number.isFinite(a.worldPos.y) ? a.worldPos.y : 0;

        for (let j = i + 1; j < count; j += 1) {
          const b = peers[j];
          if (!b || b.isDisposed || !b.worldPos) continue;
          const yB = Number.isFinite(b.worldPos.y) ? b.worldPos.y : 0;
          if (Math.abs(yA - yB) > 1.5) continue;

          const rB = this._getSeparationAgentRadius(b);
          const minDist = rA + rB + SEPARATION_MARGIN;
          const dx = b.worldPos.x - a.worldPos.x;
          const dz = b.worldPos.z - a.worldPos.z;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq);
          const overlap = minDist - dist;
          const step = Math.min(overlap, maxPairStepPerFrame);
          if (step <= 1e-5) continue;

          let nx;
          let nz;
          if (dist > 1e-4) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            const pairSeed = i * 5 + j * 11 + (String(a.id) < String(b.id) ? 0 : 3);
            this._pickClearZeroDistAxis(
              a,
              b,
              rA,
              rB,
              pairSeed,
              propColliders,
              dirScratch
            );
            nx = dirScratch.nx;
            nz = dirScratch.nz;
          }

          const wB = this._getSeparationInverseMass(b);
          const totalW = Math.max(1e-4, wA + wB);
          const pushA = step * (wA / totalW);
          const pushB = step * (wB / totalW);

          const reqAx = -nx * pushA;
          const reqAz = -nz * pushA;
          const reqBx = nx * pushB;
          const reqBz = nz * pushB;

          this._moveClampedForSeparation(a, reqAx, reqAz, rA, propColliders, moveA);
          this._moveClampedForSeparation(b, reqBx, reqBz, rB, propColliders, moveB);

          // Transfer unapplied separation if one agent is pinned against a wall or prop
          const remAx = reqAx - moveA.mx;
          const remAz = reqAz - moveA.mz;
          if (Math.hypot(remAx, remAz) > 1e-4) {
            this._moveClampedForSeparation(b, -remAx, -remAz, rB, propColliders, moveB);
          }
          const remBx = reqBx - moveB.mx;
          const remBz = reqBz - moveB.mz;
          if (Math.hypot(remBx, remBz) > 1e-4) {
            this._moveClampedForSeparation(a, -remBx, -remBz, rA, propColliders, moveA);
          }

          anySeparated = true;
        }
      }
      if (!anySeparated) break;
    }

    for (let i = 0; i < count; i += 1) {
      const agent = peers[i];
      if (agent && !agent.isDisposed && agent.mesh && agent.worldPos) {
        agent.mesh.position.x = agent.worldPos.x;
        agent.mesh.position.z = agent.worldPos.z;
      }
    }
  }

  resetEnemyStates() {
    if (this.isDisposed) return;
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      list[i].resetState();
    }
    this._syncDynamicSensorLights(null);
  }

  resetStates() {
    this.resetEnemyStates();
  }

  clearTemporaryEffects() {
    if (this.isDisposed) return;
    const list = this.getEnemies();
    for (let i = 0; i < list.length; i += 1) {
      list[i].clearTemporaryEffects();
    }
  }

  clear() {
    for (const enemy of this.enemies.values()) {
      try {
        enemy?.dispose?.();
      } catch {
        // Ignore teardown errors during GL loss or reset.
      }
    }
    this.enemies.clear();
    this.maze = null;
    this._propColliders = null;
    this._needsPostUpdateEnemySync = false;
    this._cachedEnemiesArray.length = 0;
    this._enemiesArrayDirty = false;
    this._peerList.length = 0;
    this._peerListDirty = false;
    this._updateListScratch.length = 0;
    this._lightCandidatesScratch.length = 0;
    this._attackHitsScratch.length = 0;
    this._recoveredEnemiesScratch.length = 0;
    this._compromisedSpotsScratch.length = 0;
    this._sepBlockingCellsScratch.length = 0;
    this.rootGroup?.clear?.();
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.clear();
    if (this.rootGroup?.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
    this.scene = null;
  }
}

export default EnemyManager;
