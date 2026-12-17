import * as THREE from 'three';
import { placeEnemiesWithReport } from '../generation/enemyPlacement.js';
import { exploreReachableCells } from '../generation/pathfinder.js';
import {
  allocateEnemyQuantitiesForLevel,
  selectEnemiesForLevel,
} from '../mechanics/levelProgression.js';
import { CELL_SIZE } from '../world/worldCoords.js';
import {
  ECHO_PULSE_RADIUS_TILES,
  ECHO_PULSE_STUN_DURATION_SEC,
  ENEMY_STATES,
  EnemyAgent,
} from './EnemyAgent.js';
import { DEFAULT_RENDER_QUALITY_PRESET, RENDER_QUALITY_PRESETS } from './renderConfig.js';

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

    this.enemies = new Map();
    this.isDisposed = false;
    this._cachedEnemiesArray = [];
    this._enemiesArrayDirty = false;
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
      enemyPeers: this._cachedEnemiesArray,
      reducedMotion: this._reducedMotion,
      particlesEnabled: this._particlesEnabled,
      highContrast: this._highContrast,
    };
    this._lightCandidatesScratch = [];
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
    const agent = new EnemyAgent({
      ...options,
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
    this._reassignRepathStaggers();
    this._syncDynamicSensorLights(null);
    return agent;
  }

  _reassignRepathStaggers() {
    const list = this.getEnemies();
    const count = list.length;
    for (let i = 0; i < count; i += 1) {
      list[i].setRepathStagger(i, count);
    }
  }

  setMaze(maze, options = {}) {
    if (this.isDisposed) return [];
    this.clear();
    if (!maze?.grid) return [];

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
    this._updateResultScratch.enemyCount = list.length;
    if (list.length === 0) {
      return this._updateResultScratch;
    }

    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.1) : 0;
    const budgetPerFrame = Number.isInteger(runtimeOptions?.repathBudgetPerFrame)
      ? Math.max(1, runtimeOptions.repathBudgetPerFrame)
      : this._repathBudgetPerFrame;
    this._repathBudgetScratch.remaining = budgetPerFrame;

    this._runtimeStepOptionsScratch.enemyPeers = list;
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
    const startIdx = list.length > 0 ? this._repathCounter % list.length : 0;
    this._repathCounter = (this._repathCounter + 1) % 100000;

    let chasingCount = 0;
    let incapacitatedCount = 0;

    for (let offset = 0; offset < list.length; offset += 1) {
      const enemy = list[(startIdx + offset) % list.length];
      if (!enemy || enemy.isDisposed) continue;

      const stepRes = enemy.update(dt, playerContext, this._runtimeStepOptionsScratch);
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

    this._updateResultScratch.chasingCount = chasingCount;
    this._updateResultScratch.incapacitatedCount = incapacitatedCount;
    this._syncDynamicSensorLights(playerContext?.playerWorldPos || null);
    return this._updateResultScratch;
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
    this._cachedEnemiesArray.length = 0;
    this._enemiesArrayDirty = false;
    this._lightCandidatesScratch.length = 0;
    this._attackHitsScratch.length = 0;
    this._recoveredEnemiesScratch.length = 0;
    this._compromisedSpotsScratch.length = 0;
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
