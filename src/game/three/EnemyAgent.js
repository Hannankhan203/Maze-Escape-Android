// Autonomous 3D enemy agent (Wraith, Phantom, Revenant) AI, navigation, perception, and combat.
import {
  ENEMY_ARCHETYPES,
  ENEMY_TYPES,
  getEnemyArchetypeConfig,
  normalizeEnemyType,
} from '../generation/enemyPlacement.js';
import {
  findCollisionAwarePath,
  findShortestPath,
} from '../generation/pathfinder.js';
import {
  BASE_INCAPACITATION_DURATION_SECONDS,
  resolveEnemyIncapacitationDuration,
} from '../mechanics/flareGunConfig.js';
import {
  NAV_CLEARANCE_MARGIN,
  getNavigationClearanceRadius,
  hasLineOfSightInMaze,
  isCellWalkable,
  isPointClearInMaze,
  isSegmentClearInMaze,
  resolveGridCollision,
} from '../world/gridCollision.js';
import {
  hasUnobstructedPropLineOfSight,
  hasUnobstructedPropVisionLineOfSight,
} from '../world/propCollision.js';
import { CELL_SIZE, gridToWorld, worldToGrid } from '../world/worldCoords.js';
import {
  buildEnemy,
  disposeEnemy,
  setEnemyQualityPreset,
  setEnemySensorLightEnabled,
  setEnemyWatchersEyeReveal,
  updateEnemyVisualState,
} from './buildEnemy.js';
import { syncEnemyHighContrast } from './highContrastOutlines.js';

export { ENEMY_ARCHETYPES, ENEMY_TYPES };

export const TIME_FRAGMENT_RADIUS_TILES = 8;
export const TIME_FRAGMENT_SPEED_MULTIPLIER = 0.5;
export const WATCHERS_EYE_RADIUS_TILES = 10;
export const ECHO_PULSE_RADIUS_TILES = 6;
export const ECHO_PULSE_STUN_DURATION_SEC = 2.0;
export const VERTICAL_AWARENESS_THRESHOLD = 1.15;

export const ENEMY_STATES = {
  IDLE: 'idle',
  PATROL: 'patrol',
  INVESTIGATE: 'investigate',
  CHASE: 'chase',
  SEARCH: 'search',
  ATTACK: 'attack',
  INCAPACITATED: 'incapacitated',
};

export const DEFAULT_ENEMY_CONFIG = ENEMY_ARCHETYPES[ENEMY_TYPES.WRAITH];

function clampUnit(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep01(t) {
  const c = clampUnit(t);
  return c * c * (3 - 2 * c);
}

function createEmptyPose() {
  return {
    uYOffset: 0,
    uRx: 0,
    uRy: 0,
    uRz: 0,
    lowerRobeRx: 0,
    lowerRobeRz: 0,
    nRx: 0,
    nRy: 0,
    nRz: 0,
    hRx: 0,
    hRy: 0,
    hRz: 0,
    lArmRx: 0,
    lArmRy: 0,
    lArmRz: 0,
    rArmRx: 0,
    rArmRy: 0,
    rArmRz: 0,
    lElbRx: 0,
    lElbRy: 0,
    lElbRz: 0,
    rElbRx: 0,
    rElbRy: 0,
    rElbRz: 0,
    lWrRx: 0,
    lWrRy: 0,
    lWrRz: 0,
    rWrRx: 0,
    rWrRy: 0,
    rWrRz: 0,
    lLegRx: 0,
    lLegRz: 0,
    rLegRx: 0,
    rLegRz: 0,
    lKneeRx: 0,
    rKneeRx: 0,
  };
}

const POSE_KEYS = Object.keys(createEmptyPose());

function buildPose(base, overrides = null) {
  return Object.freeze({ ...base, ...(overrides || {}) });
}

const ARCHETYPE_REST_ATTACK_POSES = {
  [ENEMY_TYPES.WRAITH]: buildPose(createEmptyPose(), {
    uRx: -0.08,
    lowerRobeRx: -0.06,
    nRx: -0.1,
    hRx: 0.06,
    lArmRx: 0.08,
    lArmRz: -0.06,
    rArmRx: 0.08,
    rArmRz: 0.06,
    lElbRx: 0.36,
    rElbRx: 0.38,
    lWrRx: -0.16,
    rWrRx: -0.2,
    lLegRx: -0.04,
    rLegRx: -0.04,
  }),
  [ENEMY_TYPES.PHANTOM]: buildPose(createEmptyPose(), {
    uRx: -0.15,
    uRy: 0.05,
    uRz: -0.055,
    nRx: -0.12,
    nRy: -0.03,
    nRz: 0.085,
    hRx: 0.1,
    hRz: -0.11,
    lArmRx: -0.04,
    lArmRz: -0.07,
    rArmRx: 0.14,
    rArmRz: 0.06,
    lElbRx: 0.26,
    rElbRx: 0.62,
    lWrRx: -0.14,
    rWrRx: 0.16,
    lLegRx: -0.06,
    lLegRz: -0.045,
    rLegRx: 0.04,
    rLegRz: 0.03,
    lKneeRx: -0.22,
    rKneeRx: -0.16,
  }),
  [ENEMY_TYPES.REVENANT]: buildPose(createEmptyPose(), {
    uRx: -0.11,
    uRz: 0.035,
    nRx: -0.16,
    nRz: -0.095,
    hRx: 0.1,
    hRz: 0.135,
    lArmRx: -0.05,
    lArmRz: -0.08,
    rArmRx: -0.03,
    rArmRz: 0.09,
    lElbRx: 0.32,
    rElbRx: 0.36,
    lWrRx: -0.14,
    rWrRx: -0.16,
    lLegRx: -0.22,
    lLegRz: -0.04,
    rLegRx: -0.22,
    rLegRz: 0.035,
  }),
};

function makeVariation(id, enemyType, { windup, strike, follow }) {
  const rest = ARCHETYPE_REST_ATTACK_POSES[enemyType] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
  return Object.freeze({
    id,
    enemyType,
    windup: buildPose(rest, windup),
    strike: buildPose(rest, strike),
    follow: buildPose(rest, follow),
  });
}

export const ENEMY_ATTACK_VARIATIONS = Object.freeze({
  [ENEMY_TYPES.WRAITH]: Object.freeze([
    makeVariation('wraith_rake', ENEMY_TYPES.WRAITH, {
      windup: { uYOffset: 0.05, uRx: 0.14, uRy: -0.28, rArmRx: -0.45, rArmRz: 0.55, rElbRx: 0.72, lArmRx: 0.42 },
      strike: { uYOffset: -0.06, uRx: -0.42, uRy: 0.36, rArmRx: 1.48, rArmRz: -0.18, rElbRx: 0.18, rWrRx: 0.35, lArmRx: -0.15 },
      follow: { uYOffset: -0.02, uRx: -0.22, uRy: 0.12, rArmRx: 0.85, rElbRx: 0.45 },
    }),
    makeVariation('wraith_twin_pounce', ENEMY_TYPES.WRAITH, {
      windup: { uYOffset: 0.08, uRx: 0.16, lArmRx: -0.42, lArmRz: -0.48, rArmRx: -0.42, rArmRz: 0.48, lElbRx: 0.8, rElbRx: 0.8 },
      strike: { uYOffset: -0.08, uRx: -0.48, lArmRx: 1.52, lArmRz: 0.14, rArmRx: 1.52, rArmRz: -0.14, lElbRx: 0.15, rElbRx: 0.15 },
      follow: { uYOffset: -0.03, uRx: -0.24, lArmRx: 0.75, rArmRx: 0.75 },
    }),
  ]),
  [ENEMY_TYPES.PHANTOM]: Object.freeze([
    makeVariation('phantom_cross_slash', ENEMY_TYPES.PHANTOM, {
      windup: { uYOffset: -0.04, uRx: 0.12, uRy: 0.34, lArmRx: -0.35, lArmRz: -0.52, rArmRx: -0.42, rArmRz: 0.56, lElbRx: 0.7, rElbRx: 0.78 },
      strike: { uYOffset: 0.03, uRx: -0.44, uRy: -0.32, lArmRx: 1.46, lArmRz: 0.24, rArmRx: 1.52, rArmRz: -0.24, lElbRx: 0.2, rElbRx: 0.2 },
      follow: { uYOffset: 0.0, uRx: -0.25, uRy: -0.1, lArmRx: 0.72, rArmRx: 0.82 },
    }),
    makeVariation('phantom_frenzy_lunge', ENEMY_TYPES.PHANTOM, {
      windup: { uYOffset: -0.06, uRx: 0.08, uRy: -0.38, lArmRx: 0.32, rArmRx: -0.58, rArmRz: 0.46, rElbRx: 0.88, hRx: 0.25 },
      strike: { uYOffset: 0.04, uRx: -0.5, uRy: 0.42, rArmRx: 1.58, rArmRz: -0.18, rElbRx: 0.14, lArmRx: 0.95 },
      follow: { uYOffset: -0.01, uRx: -0.28, uRy: 0.14, rArmRx: 0.68, lArmRx: 0.65 },
    }),
  ]),
  [ENEMY_TYPES.REVENANT]: Object.freeze([
    makeVariation('revenant_heavy_cleave', ENEMY_TYPES.REVENANT, {
      windup: { uYOffset: 0.06, uRx: 0.18, uRy: -0.32, rArmRx: -0.78, rArmRz: 0.42, lArmRx: -0.55, lArmRz: -0.35, rElbRx: 0.65, hRx: 0.24 },
      strike: { uYOffset: -0.09, uRx: -0.52, uRy: 0.38, rArmRx: 1.62, rArmRz: -0.22, lArmRx: 1.38, lArmRz: 0.16, rElbRx: 0.16, lElbRx: 0.2 },
      follow: { uYOffset: -0.04, uRx: -0.28, uRy: 0.16, rArmRx: 0.88, lArmRx: 0.72 },
    }),
    makeVariation('revenant_reaping_sweep', ENEMY_TYPES.REVENANT, {
      windup: { uYOffset: 0.04, uRx: 0.12, uRy: 0.44, lArmRx: -0.45, lArmRz: -0.68, rArmRx: 0.32, lElbRx: 0.6 },
      strike: { uYOffset: -0.06, uRx: -0.42, uRy: -0.48, lArmRx: 1.54, lArmRz: 0.32, rArmRx: 1.25, lElbRx: 0.18 },
      follow: { uYOffset: -0.02, uRx: -0.22, uRy: -0.18, lArmRx: 0.78, rArmRx: 0.68 },
    }),
  ]),
});

/**
 * Validates whether a straight-line segment is clear of maze walls and prop colliders
 * at the specified horizontal radius.
 */
export function checkCorridorLineOfSight(fromPos, toPos, maze, clearanceRadius = 0.45) {
  if (!fromPos || !toPos || !maze?.grid) return false;
  return isSegmentClearInMaze(fromPos, toPos, maze, clearanceRadius, {
    step: 0.24,
    includeEnemyOnly: true,
    actorType: 'enemy',
  });
}

/**
 * Checks straight-line visibility between two world positions through maze wall cells (2D DDA).
 */
export function checkLineOfSight(fromPos, toPos, maze) {
  if (!fromPos || !toPos || !maze?.grid) return false;
  return hasLineOfSightInMaze(fromPos.x, fromPos.z, toPos.x, toPos.z, maze);
}

function generateDefaultPatrolRoute(maze, startCell) {
  if (!maze?.grid || !startCell) return startCell ? [{ ...startCell }] : [];
  const route = [{ row: startCell.row, col: startCell.col }];
  const seen = new Set([`${startCell.row},${startCell.col}`]);
  const dirs = [
    [-3, 0],
    [3, 0],
    [0, -3],
    [0, 3],
    [-2, -2],
    [2, 2],
    [-2, 2],
    [2, -2],
  ];
  for (let i = 0; i < dirs.length && route.length < 4; i += 1) {
    const nr = startCell.row + dirs[i][0];
    const nc = startCell.col + dirs[i][1];
    const key = `${nr},${nc}`;
    if (seen.has(key) || !isCellWalkable(nr, nc, maze)) continue;
    const prev = route[route.length - 1];
    const res = findShortestPath(maze.grid, prev, { row: nr, col: nc });
    if (res.found) {
      route.push({ row: nr, col: nc });
      seen.add(key);
    }
  }
  if (route.length === 1) {
    const adj = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (let i = 0; i < adj.length; i += 1) {
      const nr = startCell.row + adj[i][0];
      const nc = startCell.col + adj[i][1];
      if (isCellWalkable(nr, nc, maze)) {
        route.push({ row: nr, col: nc });
        break;
      }
    }
  }
  return route;
}

export class EnemyAgent {
  constructor(options = {}) {
    this.id = options.id || `enemy-${Math.random().toString(36).slice(2, 8)}`;
    this.type = normalizeEnemyType(options.type || ENEMY_TYPES.WRAITH);
    this.maze = options.maze || null;
    this.isDisposed = false;

    const level = Number(options.level ?? this.maze?.level ?? 1);
    const enemyConfig = options.enemyConfig ?? this.maze?.enemyConfig ?? null;
    this._configOverrides = options.config && typeof options.config === 'object' ? { ...options.config } : null;
    this.config = {
      ...getEnemyArchetypeConfig(this.type, level, enemyConfig),
      ...(this._configOverrides || {}),
    };

    this.spawnCell = options.spawnCell ? { row: options.spawnCell.row, col: options.spawnCell.col } : null;
    let initPos = options.position ? { x: options.position.x, y: options.position.y || 0, z: options.position.z } : null;
    if (!initPos && this.maze && this.spawnCell) {
      const wp = gridToWorld(this.spawnCell.row, this.spawnCell.col, this.maze);
      if (wp) initPos = { x: wp.x, y: 0, z: wp.z };
    }
    if (!initPos) {
      initPos = { x: 0, y: 0, z: 0 };
    }

    this.worldPos = { x: initPos.x, y: initPos.y || 0, z: initPos.z };
    this.yaw = Number.isFinite(options.yaw) ? options.yaw : 0;
    this._initialSpawnPos = { ...this.worldPos };
    this._initialYaw = this.yaw;

    this.patrolRoute =
      Array.isArray(options.patrolRoute) && options.patrolRoute.length > 0
        ? options.patrolRoute.map((c) => ({ row: c.row, col: c.col }))
        : generateDefaultPatrolRoute(this.maze, this.getGridCell());
    this.currentPatrolIndex = 0;

    this.state = ENEMY_STATES.PATROL;
    this.awareness = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.loseSightTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this._lastInvestigatedSoundEvent = null;
    this._lastInvestigatedSoundKey = null;

    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._repathSlot = 0;
    this._repathSlotCount = 1;
    this._failedNavAttempts = 0;
    this._chaseStuckCount = 0;

    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckTimer = 0;
    this._stuckAnchorTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._avoidanceSide = 0;
    this._avoidanceSideTimer = 0;
    this._avoidanceBlockedTimer = 0;
    this._hadChaseSightLastFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this.isMovingThisFrame = false;

    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this._lastAttackVariation = null;
    this._attackStartPose = createEmptyPose();

    this.stunTimer = 0;
    this.isStunned = false;
    this._preStunState = null;

    this.timeSlowTimer = 0;
    this.isTimeSlowed = false;
    this.speedMultiplier = 1.0;

    this.incapacitationTimer = 0;
    this.incapacitationDuration = 0;
    this._incapElapsed = 0;
    this._incapStartPose = createEmptyPose();

    this.isWatchersEyeRevealed = false;
    this._sensorLightEnabled = options.sensorLightEnabled !== false;
    this._qualityPreset = options.qualityPreset || 'balanced';
    this._reducedMotion = Boolean(options.reducedMotion);
    this._particlesEnabled = options.particlesEnabled !== false;
    this._highContrast = Boolean(options.highContrast);

    this.stridePhase = 0;
    this.hoverPhase = Math.random() * Math.PI * 2;
    this._spectralTime = 0;
    this._alertBoost = 0;
    this._skipFarVisualArticulation = false;
    this._hasLiveUpdate = false;

    this.mesh = buildEnemy({
      id: this.id,
      type: this.type,
      maze: this.maze,
      spawnCell: this.spawnCell,
      position: this.worldPos,
      yaw: this.yaw,
      sensorLightEnabled: this._sensorLightEnabled,
      qualityPreset: this._qualityPreset,
      config: this.config,
    });
    if (this._highContrast) {
      syncEnemyHighContrast(this.mesh, true);
    }
    this._applyRuntimeVisualSettings();
    updateEnemyVisualState(this.mesh, this.state, {
      incapacitated: false,
      stunned: false,
      slowed: false,
    });
  }

  getType() {
    return this.type;
  }

  getMesh() {
    return this.mesh;
  }

  getWorldPosition() {
    return this.worldPos;
  }

  getGridCell() {
    if (!this.maze) return this.spawnCell ? { ...this.spawnCell } : null;
    return worldToGrid(this.worldPos.x, this.worldPos.z, this.maze) || (this.spawnCell ? { ...this.spawnCell } : null);
  }

  isIncapacitated() {
    return (
      !this.isDisposed &&
      this.state === ENEMY_STATES.INCAPACITATED &&
      this.incapacitationTimer > 0
    );
  }

  setRepathStagger(slot = 0, slotCount = 1) {
    this._repathSlot = Number.isInteger(slot) ? Math.max(0, slot) : 0;
    this._repathSlotCount = Number.isInteger(slotCount) ? Math.max(1, slotCount) : 1;
  }

  _getChaseRepathInterval() {
    if (this._repathSlotCount <= 1) return 0.35;
    return 0.29 + (this._repathSlot % 8) * 0.0175;
  }

  setSensorLightEnabled(enabled) {
    this._sensorLightEnabled = Boolean(enabled);
    if (this.mesh) {
      setEnemySensorLightEnabled(this.mesh, this._sensorLightEnabled);
    }
  }

  setQualityPreset(qualityPreset) {
    this._qualityPreset = qualityPreset || 'balanced';
    if (this.mesh) {
      setEnemyQualityPreset(this.mesh, this._qualityPreset);
    }
  }

  setParticlesEnabled(enabled) {
    this._particlesEnabled = Boolean(enabled);
    this._applyRuntimeVisualSettings();
  }

  setReducedMotion(reduced) {
    this._reducedMotion = Boolean(reduced);
    this._applyRuntimeVisualSettings();
  }

  setHighContrast(enabled) {
    this._highContrast = Boolean(enabled);
    if (this.mesh) {
      syncEnemyHighContrast(this.mesh, this._highContrast);
    }
  }

  setWatchersEyeReveal(revealed, elapsedSec = 0) {
    this.isWatchersEyeRevealed = Boolean(revealed);
    if (this.mesh) {
      setEnemyWatchersEyeReveal(this.mesh, this.isWatchersEyeRevealed, elapsedSec);
    }
  }

  _applyRuntimeVisualSettings() {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const showParticles = Boolean(this._particlesEnabled && !this.isIncapacitated());
    if (rig.particleInner) rig.particleInner.visible = showParticles;
    if (rig.particleOuter) rig.particleOuter.visible = showParticles;
    if (rig.particleUniforms?.uMotionScale) {
      rig.particleUniforms.uMotionScale.value = this._reducedMotion ? 0.3 : 1.0;
    }
  }

  setPosition(x, y = 0, z = 0, yaw = undefined) {
    if (this.isDisposed) return;
    if (Number.isFinite(x)) this.worldPos.x = x;
    if (Number.isFinite(y)) this.worldPos.y = y;
    if (Number.isFinite(z)) this.worldPos.z = z;
    if (Number.isFinite(yaw)) this.yaw = yaw;
    if (this.mesh) {
      this.mesh.position.set(this.worldPos.x, this.worldPos.y, this.worldPos.z);
      this.mesh.rotation.y = this.yaw;
    }
  }

  setGridPosition(row, col, options = {}) {
    if (!this.maze) return;
    const wp = gridToWorld(row, col, this.maze);
    if (wp) {
      this.setPosition(wp.x, 0, wp.z, options?.yaw);
    }
  }

  setPatrolRoute(route) {
    if (Array.isArray(route) && route.length > 0) {
      this.patrolRoute = route.map((c) => ({ row: c.row, col: c.col }));
      this.currentPatrolIndex = 0;
      this.currentPathWaypoints = [];
      this.currentPathIndex = 0;
    }
  }

  setMaze(maze, options = {}) {
    this.maze = maze || null;
    if (options?.config && typeof options.config === 'object') {
      this._configOverrides = { ...options.config };
    }
    const level = Number(options?.level ?? maze?.level ?? 1);
    const enemyConfig = options?.enemyConfig ?? maze?.enemyConfig ?? null;
    this.config = {
      ...getEnemyArchetypeConfig(this.type, level, enemyConfig),
      ...(this._configOverrides || {}),
    };
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._chaseStuckCount = 0;
    this.awareness = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.loseSightTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this.resetAttackState();
    this.state = ENEMY_STATES.PATROL;

    if (maze) {
      if (options?.spawnCell) {
        this.spawnCell = { row: options.spawnCell.row, col: options.spawnCell.col };
        this.setGridPosition(options.spawnCell.row, options.spawnCell.col);
      } else {
        const curCell = this.getGridCell();
        if (curCell) this.spawnCell = { ...curCell };
      }
      this._initialSpawnPos = { ...this.worldPos };
      this._initialYaw = this.yaw;
      this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
      this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
      this.patrolRoute = options?.patrolRoute || generateDefaultPatrolRoute(maze, this.getGridCell());
      this.currentPatrolIndex = 0;
    }
  }

  applyStun(durationSec = ECHO_PULSE_STUN_DURATION_SEC) {
    if (this.isDisposed || this.isIncapacitated()) return false;
    const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : ECHO_PULSE_STUN_DURATION_SEC;
    if (this.stunTimer <= 0 && this.state !== ENEMY_STATES.ATTACK) {
      this._preStunState = this.state;
    } else if (!this._preStunState) {
      this._preStunState = ENEMY_STATES.CHASE;
    }
    this.stunTimer = Math.max(this.stunTimer, safeDur);
    this.isStunned = true;
    this.attackTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this.isMovingThisFrame = false;
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        stunned: true,
        slowed: this.isTimeSlowed,
      });
    }
    return true;
  }

  applyTimeSlow(durationSec = 6.0, speedMultiplier = TIME_FRAGMENT_SPEED_MULTIPLIER) {
    if (this.isDisposed || this.isIncapacitated()) return false;
    const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 6.0;
    const mult = Number.isFinite(speedMultiplier) && speedMultiplier > 0 && speedMultiplier <= 1 ? speedMultiplier : TIME_FRAGMENT_SPEED_MULTIPLIER;
    this.timeSlowTimer = Math.max(this.timeSlowTimer, safeDur);
    this.isTimeSlowed = true;
    this.speedMultiplier = Math.min(this.speedMultiplier, mult);
    return true;
  }

  clearTemporaryEffects() {
    this.stunTimer = 0;
    this.isStunned = false;
    this._preStunState = null;
    this.timeSlowTimer = 0;
    this.isTimeSlowed = false;
    this.speedMultiplier = 1.0;
    this.setWatchersEyeReveal(false, 0);
  }

  _getIncapacitationTimings(totalSec = BASE_INCAPACITATION_DURATION_SECONDS) {
    const total = Math.max(1.5, Number(totalSec) || BASE_INCAPACITATION_DURATION_SECONDS);
    const collapseDur = Math.min(0.85, total * 0.14);
    const recoverDur = Math.min(1.05, total * 0.18);
    const recoverStart = Math.max(collapseDur, total - recoverDur);
    return { total, collapseDur, recoverDur, recoverStart };
  }

  _captureCurrentRigPose(target) {
    const rig = this.mesh?.userData?.rig;
    if (!rig || !target) return;
    const hipY = rig.restPose?.hipHeight ?? 1.0;
    target.upperY = rig.upperBodyPivot ? rig.upperBodyPivot.position.y : hipY;
    target.uRx = rig.upperBodyPivot?.rotation.x || 0;
    target.uRy = rig.upperBodyPivot?.rotation.y || 0;
    target.uRz = rig.upperBodyPivot?.rotation.z || 0;
    target.lowerRobeRx = rig.lowerRobePivot?.rotation.x || 0;
    target.lowerRobeRz = rig.lowerRobePivot?.rotation.z || 0;
    target.nRx = rig.neckPivot?.rotation.x || 0;
    target.nRy = rig.neckPivot?.rotation.y || 0;
    target.nRz = rig.neckPivot?.rotation.z || 0;
    target.hRx = rig.headPivot?.rotation.x || 0;
    target.hRy = rig.headPivot?.rotation.y || 0;
    target.hRz = rig.headPivot?.rotation.z || 0;
    target.lArmRx = rig.leftArmPivot?.rotation.x || 0;
    target.lArmRy = rig.leftArmPivot?.rotation.y || 0;
    target.lArmRz = rig.leftArmPivot?.rotation.z || 0;
    target.rArmRx = rig.rightArmPivot?.rotation.x || 0;
    target.rArmRy = rig.rightArmPivot?.rotation.y || 0;
    target.rArmRz = rig.rightArmPivot?.rotation.z || 0;
    target.lElbRx = rig.leftElbowPivot?.rotation.x || 0;
    target.lElbRy = rig.leftElbowPivot?.rotation.y || 0;
    target.lElbRz = rig.leftElbowPivot?.rotation.z || 0;
    target.rElbRx = rig.rightElbowPivot?.rotation.x || 0;
    target.rElbRy = rig.rightElbowPivot?.rotation.y || 0;
    target.rElbRz = rig.rightElbowPivot?.rotation.z || 0;
    target.lWrRx = rig.leftWristPivot?.rotation.x || 0;
    target.lWrRy = rig.leftWristPivot?.rotation.y || 0;
    target.lWrRz = rig.leftWristPivot?.rotation.z || 0;
    target.rWrRx = rig.rightWristPivot?.rotation.x || 0;
    target.rWrRy = rig.rightWristPivot?.rotation.y || 0;
    target.rWrRz = rig.rightWristPivot?.rotation.z || 0;
    target.lLegY = rig.leftLegPivot ? rig.leftLegPivot.position.y : hipY;
    target.rLegY = rig.rightLegPivot ? rig.rightLegPivot.position.y : hipY;
    target.lLegRx = rig.leftLegPivot?.rotation.x || 0;
    target.lLegRz = rig.leftLegPivot?.rotation.z || 0;
    target.rLegRx = rig.rightLegPivot?.rotation.x || 0;
    target.rLegRz = rig.rightLegPivot?.rotation.z || 0;
    target.lKneeRx = rig.leftKneePivot?.rotation.x || 0;
    target.rKneeRx = rig.rightKneePivot?.rotation.x || 0;
  }

  _restoreRigRestHeightAndStance() {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const hipY = rig.restPose?.hipHeight ?? 1.0;
    if (this.mesh) {
      this.mesh.position.set(this.worldPos.x, 0, this.worldPos.z);
    }
    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y = hipY;
      rig.upperBodyPivot.rotation.set(0, 0, 0);
    }
    if (rig.lowerRobePivot) {
      rig.lowerRobePivot.rotation.set(0, 0, 0);
      rig.lowerRobePivot.scale.set(1, 1, 1);
    }
    if (rig.shroudPivot) {
      rig.shroudPivot.rotation.set(0, 0, 0);
      rig.shroudPivot.scale.set(1, 1, 1);
    }
    if (rig.leftLegPivot) {
      rig.leftLegPivot.position.y = hipY;
      rig.leftLegPivot.rotation.set(0, 0, 0);
    }
    if (rig.rightLegPivot) {
      rig.rightLegPivot.position.y = hipY;
      rig.rightLegPivot.rotation.set(0, 0, 0);
    }
    if (rig.leftKneePivot) rig.leftKneePivot.rotation.set(0, 0, 0);
    if (rig.rightKneePivot) rig.rightKneePivot.rotation.set(0, 0, 0);
    if (rig.leftArmPivot) rig.leftArmPivot.rotation.set(0, 0, 0);
    if (rig.rightArmPivot) rig.rightArmPivot.rotation.set(0, 0, 0);
    if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.set(0, 0, 0);
    if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.set(0, 0, 0);
    if (rig.leftWristPivot) rig.leftWristPivot.rotation.set(0, 0, 0);
    if (rig.rightWristPivot) rig.rightWristPivot.rotation.set(0, 0, 0);
    if (rig.neckPivot) rig.neckPivot.rotation.set(0, 0, 0);
    if (rig.headPivot) rig.headPivot.rotation.set(0, 0, 0);
  }

  applyIncapacitation(durationSec = null, options = {}) {
    if (this.isDisposed) return false;
    const level = Number(options?.level ?? this.maze?.level ?? 1);
    const resolvedDur =
      Number.isFinite(durationSec) && durationSec > 0
        ? durationSec
        : resolveEnemyIncapacitationDuration(this.type, level);
    const wasAlreadyIncap = this.isIncapacitated();
    const shouldRefresh = options?.refresh !== false;

    if (wasAlreadyIncap && !shouldRefresh) {
      return false;
    }

    if (!wasAlreadyIncap) {
      this._captureCurrentRigPose(this._incapStartPose);
      this._incapElapsed = 0;
    }

    this.state = ENEMY_STATES.INCAPACITATED;
    this.incapacitationDuration = resolvedDur;
    this.incapacitationTimer = resolvedDur;
    this.isStunned = false;
    this.stunTimer = 0;
    this._preStunState = null;
    this.attackTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this.awareness = 0;
    this.loseSightTimer = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._hadChaseSightLastFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this._stuckTimer = 0;
    this._stuckAnchorTimer = 0;
    this._stuckRecoveryTimer = 0;
    this.isMovingThisFrame = false;

    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      this.mesh.position.y = 0;
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: true,
        stunned: false,
        slowed: this.isTimeSlowed,
      });
      this._animateIncapacitated();
    }
    return true;
  }

  restoreIncapacitation(remainingSec, durationSec = null) {
    if (this.isDisposed) return false;
    const safeRemaining = Number(remainingSec);
    if (!Number.isFinite(safeRemaining) || safeRemaining <= 0) {
      return false;
    }
    const level = Number(this.maze?.level ?? 1);
    const defaultTotal = resolveEnemyIncapacitationDuration(this.type, level);
    const safeTotal =
      Number.isFinite(durationSec) && durationSec > 0
        ? Math.max(safeRemaining, durationSec)
        : Math.max(safeRemaining, defaultTotal);

    this.isStunned = false;
    this.stunTimer = 0;
    this._preStunState = null;
    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this.awareness = 0;
    this.loseSightTimer = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._hadChaseSightLastFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this._stuckTimer = 0;
    this._stuckAnchorTimer = 0;
    this._stuckRecoveryTimer = 0;
    this.isMovingThisFrame = false;

    this._captureCurrentRigPose(this._incapStartPose);
    this.state = ENEMY_STATES.INCAPACITATED;
    this.incapacitationDuration = safeTotal;
    this.incapacitationTimer = safeRemaining;
    const { collapseDur } = this._getIncapacitationTimings(safeTotal);
    this._incapElapsed = Math.max(collapseDur, safeTotal - safeRemaining);

    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      this.mesh.position.y = 0;
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: true,
        stunned: false,
        slowed: this.isTimeSlowed,
      });
      this._animateIncapacitated();
    }
    return true;
  }

  getIncapacitationState() {
    const active = this.isIncapacitated();
    return {
      id: this.id,
      type: this.type,
      incapacitated: active,
      remainingSec: active ? Math.max(0, this.incapacitationTimer) : 0,
      durationSec: active ? Math.max(this.incapacitationTimer, this.incapacitationDuration || 0) : 0,
    };
  }

  _recoverFromIncapacitation() {
    this.incapacitationTimer = 0;
    this.incapacitationDuration = 0;
    this._incapElapsed = 0;
    this.isStunned = false;
    this.stunTimer = 0;
    this._preStunState = null;
    this.awareness = 0;
    this.loseSightTimer = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this._lastHeardWorldPos = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this._needsImmediateRepath = true;
    this.isMovingThisFrame = false;
    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    this.state = ENEMY_STATES.PATROL;

    this._restoreRigRestHeightAndStance();
    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: false,
        stunned: false,
        slowed: this.isTimeSlowed,
      });
    }
    this._captureCurrentRigPose(this._attackStartPose);
  }

  _animateIncapacitated() {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    this.mesh.position.y = 0;

    const { total, collapseDur, recoverDur, recoverStart } = this._getIncapacitationTimings(
      this.incapacitationDuration || BASE_INCAPACITATION_DURATION_SECONDS
    );
    const elapsed = clampUnit(this._incapElapsed / total) * total;
    const motionScale = this._reducedMotion ? 0.25 : 1.0;
    const sp = this._incapStartPose || createEmptyPose();
    const hipY = rig.restPose?.hipHeight ?? 1.0;

    const holdElapsed = Math.max(0, elapsed - collapseDur);
    const holdBreath = Math.sin(holdElapsed * 1.35) * motionScale;
    const holdDrift = Math.sin(holdElapsed * 0.68 + 0.9) * motionScale;

    const rest = ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
    const proneUpperY = this.type === ENEMY_TYPES.WRAITH ? 0.145 : this.type === ENEMY_TYPES.PHANTOM ? 0.245 : 0.255;
    const proneLegY = this.type === ENEMY_TYPES.PHANTOM ? 0.23 : hipY;

    const collapseNorm = collapseDur > 0 ? clampUnit(elapsed / collapseDur) : 1;
    const recoverNorm = elapsed > recoverStart && recoverDur > 0 ? clampUnit((elapsed - recoverStart) / recoverDur) : 0;

    const blendTrack = (startVal, staggerVal, proneVal, braceVal, restVal) => {
      if (elapsed < collapseDur) {
        if (collapseNorm <= 0.36) {
          return startVal + (staggerVal - startVal) * smoothstep01(collapseNorm / 0.36);
        }
        const dropT = smoothstep01((collapseNorm - 0.36) / 0.64);
        return staggerVal + (proneVal - staggerVal) * dropT;
      }
      if (elapsed >= recoverStart) {
        if (recoverNorm <= 0.46) {
          return proneVal + (braceVal - proneVal) * smoothstep01(recoverNorm / 0.46);
        }
        return braceVal + (restVal - braceVal) * smoothstep01((recoverNorm - 0.46) / 0.54);
      }
      return proneVal;
    };

    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y = blendTrack(
        sp.upperY ?? hipY,
        hipY * 0.85,
        proneUpperY,
        hipY * 0.78,
        hipY
      );
      rig.upperBodyPivot.rotation.x = blendTrack(sp.uRx ?? rest.uRx, -0.6, -1.5 + holdBreath * 0.012, -0.7, rest.uRx);
      rig.upperBodyPivot.rotation.y = blendTrack(sp.uRy ?? rest.uRy, 0.08, 0.06, 0.05, rest.uRy);
      rig.upperBodyPivot.rotation.z = blendTrack(sp.uRz ?? rest.uRz, 0.1, 0.1 + holdDrift * 0.01, 0.06, rest.uRz);
    }
    if (rig.lowerRobePivot) {
      rig.lowerRobePivot.rotation.x = blendTrack(sp.lowerRobeRx ?? 0, -0.4, -0.18, -0.42, rest.lowerRobeRx);
      rig.lowerRobePivot.scale.set(
        blendTrack(1, 1.04, 1.08, 1.04, 1),
        blendTrack(1, 0.94, 0.92, 0.95, 1),
        blendTrack(1, 0.65, 0.32, 0.65, 1)
      );
    }
    if (rig.shroudPivot) {
      rig.shroudPivot.rotation.x = blendTrack(0, -0.22, -0.08, -0.24, 0);
      rig.shroudPivot.scale.set(
        blendTrack(1, 1.06, 1.1, 1.06, 1),
        blendTrack(1, 0.94, 0.94, 0.96, 1),
        blendTrack(1, 0.74, 0.4, 0.7, 1)
      );
    }
    if (rig.neckPivot) {
      rig.neckPivot.rotation.x = blendTrack(sp.nRx ?? 0, 0.18, 0.2 + holdBreath * 0.012, 0.14, rest.nRx);
      rig.neckPivot.rotation.z = blendTrack(sp.nRz ?? 0, -0.08, -0.08, -0.04, rest.nRz);
    }
    if (rig.headPivot) {
      rig.headPivot.rotation.x = blendTrack(sp.hRx ?? 0, 0.2, 0.16 + holdBreath * 0.012, 0.12, rest.hRx);
      rig.headPivot.rotation.y = blendTrack(sp.hRy ?? 0, 0.16, 0.44 + holdDrift * 0.02, 0.12, rest.hRy);
      rig.headPivot.rotation.z = blendTrack(sp.hRz ?? 0, -0.1, -0.1, -0.04, rest.hRz);
    }
    if (rig.leftArmPivot) {
      rig.leftArmPivot.rotation.x = blendTrack(sp.lArmRx ?? 0, 0.56, 0.08, 0.46, rest.lArmRx);
      rig.leftArmPivot.rotation.z = blendTrack(sp.lArmRz ?? 0, -0.5, -1.08 + holdDrift * 0.012, -0.3, rest.lArmRz);
    }
    if (rig.rightArmPivot) {
      rig.rightArmPivot.rotation.x = blendTrack(sp.rArmRx ?? 0, 0.48, 0.08, 0.42, rest.rArmRx);
      rig.rightArmPivot.rotation.z = blendTrack(sp.rArmRz ?? 0, 0.5, 1.04 - holdDrift * 0.012, 0.3, rest.rArmRz);
    }
    if (rig.leftElbowPivot) {
      rig.leftElbowPivot.rotation.x = blendTrack(sp.lElbRx ?? 0, -0.46, -0.18, -0.38, rest.lElbRx);
    }
    if (rig.rightElbowPivot) {
      rig.rightElbowPivot.rotation.x = blendTrack(sp.rElbRx ?? 0, -0.42, -0.2, -0.36, rest.rElbRx);
    }
    if (rig.leftLegPivot) {
      if (this.type === ENEMY_TYPES.PHANTOM) {
        rig.leftLegPivot.position.y = blendTrack(sp.lLegY ?? hipY, hipY * 0.72, proneLegY, hipY * 0.64, hipY);
      }
      rig.leftLegPivot.rotation.x = blendTrack(sp.lLegRx ?? 0, -0.46, this.type === ENEMY_TYPES.PHANTOM ? -1.48 : -0.1, -0.56, rest.lLegRx);
      rig.leftLegPivot.rotation.z = blendTrack(sp.lLegRz ?? 0, -0.08, -0.1, -0.05, rest.lLegRz);
    }
    if (rig.rightLegPivot) {
      if (this.type === ENEMY_TYPES.PHANTOM) {
        rig.rightLegPivot.position.y = blendTrack(sp.rLegY ?? hipY, hipY * 0.72, proneLegY, hipY * 0.64, hipY);
      }
      rig.rightLegPivot.rotation.x = blendTrack(sp.rLegRx ?? 0, -0.4, this.type === ENEMY_TYPES.PHANTOM ? -1.46 : -0.08, -0.52, rest.rLegRx);
      rig.rightLegPivot.rotation.z = blendTrack(sp.rLegRz ?? 0, 0.08, 0.12, 0.06, rest.rLegRz);
    }
    if (rig.leftKneePivot) {
      rig.leftKneePivot.rotation.x = Math.min(0, blendTrack(sp.lKneeRx ?? 0, -0.8, -0.16, -0.95, rest.lKneeRx));
    }
    if (rig.rightKneePivot) {
      rig.rightKneePivot.rotation.x = Math.min(0, blendTrack(sp.rKneeRx ?? 0, -0.75, -0.22, -0.9, rest.rKneeRx));
    }
  }

  resetAttackState() {
    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hasDealtDamageInAttack = false;
    this._activeAttackVariation = null;
    this._lastAttackVariation = null;
    this._skipFarVisualArticulation = false;
    this._needsImmediateRepath = false;
    this._deferredRepathFrames = 0;
    this._chaseStuckCount = 0;
    this._stuckTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._failedNavAttempts = 0;
    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorTimer = 0;
    this._avoidanceSide = 0;
    this._avoidanceSideTimer = 0;
    this._avoidanceBlockedTimer = 0;
    this._hadChaseSightLastFrame = false;
    this.isMovingThisFrame = false;
    this._postAttackThreatTimer = 0;
    this._postExitThreatTimer = 0;
    this._lastHeardWorldPos = null;
    this._lastInvestigatedSoundEvent = null;
    this._lastInvestigatedSoundKey = null;
    this._spectralTime = 0;
    this._alertBoost = 0;
    this.incapacitationTimer = 0;
    this.incapacitationDuration = 0;
    this._incapElapsed = 0;
    if (this.state === ENEMY_STATES.ATTACK || this.state === ENEMY_STATES.INCAPACITATED) {
      this.state = ENEMY_STATES.PATROL;
    }
    this.clearTemporaryEffects();
    const rig = this.mesh?.userData?.rig;
    if (rig?.particleInner) {
      rig.particleInner.rotation.set(0, 0, 0);
      rig.particleInner.position.set(0, 0, 0);
    }
    if (rig?.particleOuter) {
      rig.particleOuter.rotation.set(0, 0, 0);
      rig.particleOuter.position.set(0, 0, 0);
    }
    this._restoreRigRestHeightAndStance();
    this._applyRuntimeVisualSettings();
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: false,
        stunned: false,
        slowed: false,
      });
    }
    this._captureCurrentRigPose(this._attackStartPose);
  }

  resetState() {
    if (this.isDisposed) return;
    const targetYaw = Number.isFinite(this._initialYaw) ? this._initialYaw : 0;
    if (
      this.maze &&
      this.spawnCell &&
      Number.isInteger(this.spawnCell.row) &&
      Number.isInteger(this.spawnCell.col)
    ) {
      this.setGridPosition(this.spawnCell.row, this.spawnCell.col, { yaw: targetYaw });
    } else if (this._initialSpawnPos) {
      this.setPosition(
        this._initialSpawnPos.x,
        this._initialSpawnPos.y,
        this._initialSpawnPos.z,
        targetYaw
      );
    } else {
      this.yaw = targetYaw;
      if (this.mesh) this.mesh.rotation.y = this.yaw;
    }

    this.state = ENEMY_STATES.PATROL;
    this.awareness = 0;
    this.idleTimer = 0;
    this.searchTimer = 0;
    this.loseSightTimer = 0;
    this.lastKnownPlayerPos = null;
    this.lastKnownPlayerCell = null;
    this.investigateTarget = null;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;
    this.currentPatrolIndex = 0;
    this.targetGridCell = null;
    this.repathCooldown = 0;
    this.stridePhase = 0;
    this.hoverPhase = 0;
    this.resetAttackState();
    this.state = ENEMY_STATES.PATROL;
    this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z };
    this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z };
    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, { stunned: false, slowed: false });
    }
  }

  _rotateTowardWorldPos(targetX, targetZ, turnRate, delta) {
    const dx = targetX - this.worldPos.x;
    const dz = targetZ - this.worldPos.z;
    if (Math.hypot(dx, dz) <= 1e-4) return 0;
    const targetYaw = Math.atan2(-dx, -dz);
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnAlpha = 1 - Math.exp(-Math.max(0.5, turnRate) * Math.max(0, delta));
    this.yaw += diff * turnAlpha;
    if (this.mesh) this.mesh.rotation.y = this.yaw;
    return diff;
  }

  onPlayerExitedHiding(playerWorldPos, playerGridCell = null, options = {}) {
    if (this.isDisposed || !this.maze || !playerWorldPos || this.isIncapacitated()) return false;
    const dx = playerWorldPos.x - this.worldPos.x;
    const dz = playerWorldPos.z - this.worldPos.z;
    const dist = Math.hypot(dx, dz);
    const maxSenseRange = Math.max(this.config.visionRange || 10.5, this.config.hearingSprintRange || 8.5);
    const wasTracking =
      this.state === ENEMY_STATES.CHASE ||
      this.state === ENEMY_STATES.ATTACK ||
      this.state === ENEMY_STATES.INVESTIGATE ||
      this.state === ENEMY_STATES.SEARCH ||
      this.awareness >= 0.35 ||
      this.loseSightTimer > 0;

    if (!wasTracking && !options?.forced && dist > maxSenseRange) return false;
    if (this.type === ENEMY_TYPES.PHANTOM && !wasTracking && dist > maxSenseRange) return false;

    const isWithinVertical =
      this.type !== ENEMY_TYPES.REVENANT || this._isWithinVerticalAwareness(playerWorldPos);
    const hasLOS =
      isWithinVertical &&
      checkLineOfSight(this.worldPos, playerWorldPos, this.maze) &&
      ((this.type !== ENEMY_TYPES.PHANTOM && this.type !== ENEMY_TYPES.REVENANT) ||
        !this.maze?.propColliders ||
        hasUnobstructedPropVisionLineOfSight(
          this.worldPos.x,
          this.worldPos.z,
          playerWorldPos.x,
          playerWorldPos.z,
          this.maze.propColliders,
          options?.spot?.id
            ? { ignoreOwnerId: options.spot.id, includeEnemyOnly: true }
            : { includeEnemyOnly: true }
        ));
    const closeExitRange =
      this.type === ENEMY_TYPES.REVENANT
        ? this.config.closeProximityRange || 1.5
        : this.config.closeProximityRange || 2.0;

    let isVisualSpot = false;
    if (hasLOS && dist <= (this.config.visionRange || 10.5)) {
      if (dist <= closeExitRange) {
        isVisualSpot = true;
      } else {
        const lookYaw = this._getPerceptionLookYaw();
        const forwardX = -Math.sin(lookYaw);
        const forwardZ = -Math.cos(lookYaw);
        const dot = (forwardX * dx + forwardZ * dz) / Math.max(1e-5, dist);
        isVisualSpot = dot >= Math.cos((this.config.visionFov || Math.PI * 0.65) / 2);
      }
    }

    const phantomHeardExit = Boolean(
      this.type === ENEMY_TYPES.PHANTOM && dist <= (this.config.hearingWalkRange || 9.0)
    );

    if (!wasTracking && !options?.forced && !isVisualSpot && !phantomHeardExit) {
      return false;
    }

    const targetCell =
      playerGridCell ||
      worldToGrid(playerWorldPos.x, playerWorldPos.z, this.maze) ||
      this.getGridCell();

    this._stuckTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._chaseStuckCount = 0;
    this._avoidanceSide = 0;
    this._avoidanceSideTimer = 0;
    this.currentPathWaypoints = [];
    this.currentPathIndex = 0;

    if (hasLOS && (wasTracking || isVisualSpot || options?.forced)) {
      this._postExitThreatTimer = Math.max(this._postExitThreatTimer, 3.0);
      this.awareness = 1.0;
      this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration);
      this.lastKnownPlayerPos = { x: playerWorldPos.x, y: playerWorldPos.y || 0, z: playerWorldPos.z };
      if (targetCell) {
        this.lastKnownPlayerCell = { ...targetCell };
        this.investigateTarget = { ...targetCell };
      }
      if (!this.isStunned && this.stunTimer <= 0 && this.state !== ENEMY_STATES.ATTACK) {
        this.state = ENEMY_STATES.CHASE;
        this.repathCooldown = 0;
        this._needsImmediateRepath = true;
      }
      return true;
    }

    if (wasTracking || options?.forced || phantomHeardExit) {
      this._postExitThreatTimer = Math.max(this._postExitThreatTimer, 2.2);
      this._lastHeardWorldPos = { x: playerWorldPos.x, y: 0, z: playerWorldPos.z };
      if (targetCell) {
        this.lastKnownPlayerCell = { ...targetCell };
        this.investigateTarget = { ...targetCell };
      }
      if (
        !this.isStunned &&
        this.stunTimer <= 0 &&
        this.state !== ENEMY_STATES.ATTACK &&
        this.state !== ENEMY_STATES.CHASE
      ) {
        this.state = ENEMY_STATES.INVESTIGATE;
        this.repathCooldown = 0;
        this._needsImmediateRepath = true;
        if (targetCell) {
          this._navigateToCell(targetCell, null, this._lastHeardWorldPos);
        }
      }
      return true;
    }

    return false;
  }

  _usesCollisionAwareNavigation() {
    return this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM;
  }

  _getHeardSoundKey(playerContext, perception) {
    if (!perception?.canHear) return null;
    const se = playerContext?.soundEvent;
    if (se?.position) {
      const sDist = Math.hypot(se.position.x - this.worldPos.x, se.position.z - this.worldPos.z);
      const baseRange = Number.isFinite(se.range) ? se.range : this.config.hearingWalkRange;
      if (sDist <= baseRange * 1.05) {
        if (se.id !== undefined && se.id !== null) return `evt:id:${se.id}`;
        if (Number.isFinite(se.timestamp)) {
          return `evt:ts:${se.timestamp}:${Math.round(se.position.x * 4)},${Math.round(se.position.z * 4)}`;
        }
        return `evt:pos:${Math.round(se.position.x * 4)},${Math.round(se.position.z * 4)}:${Math.round(baseRange * 2)}`;
      }
    }
    const cell = perception.heardCell;
    if (cell) {
      const isSprint = Boolean(playerContext?.playerMotion?.isSprinting);
      return `motion:${isSprint ? 'sprint' : 'walk'}:${cell.row},${cell.col}`;
    }
    return null;
  }

  _isFreshHeardSound(playerContext, perception) {
    if (!perception?.canHear || !perception?.heardCell) return false;
    const se = playerContext?.soundEvent;
    const key = this._getHeardSoundKey(playerContext, perception);
    if (!key) return false;
    if (se && se === this._lastInvestigatedSoundEvent && key === this._lastInvestigatedSoundKey) {
      return false;
    }
    if (key.startsWith('evt:') && key === this._lastInvestigatedSoundKey) return false;
    if (key.startsWith('motion:')) {
      const pPos = playerContext?.playerWorldPos;
      const curCell = this.getGridCell();
      const sameAsSelfCell =
        curCell &&
        curCell.row === perception.heardCell.row &&
        curCell.col === perception.heardCell.col;
      if (sameAsSelfCell && pPos && Math.hypot(pPos.x - this.worldPos.x, pPos.z - this.worldPos.z) < 0.75) {
        return false;
      }
    }
    return true;
  }

  _recordInvestigatedSound(playerContext, perception) {
    const key = this._getHeardSoundKey(playerContext, perception);
    this._lastInvestigatedSoundKey = key;
    this._lastInvestigatedSoundEvent = playerContext?.soundEvent || null;
  }

  _isWithinVerticalAwareness(targetWorldPos, threshold = VERTICAL_AWARENESS_THRESHOLD) {
    if (!targetWorldPos) return true;
    const targetY = Number.isFinite(targetWorldPos.y) ? targetWorldPos.y : 0;
    const selfY = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0;
    return Math.abs(targetY - selfY) < threshold;
  }

  _hasClearRevenantVisionLOS(targetWorldPos, ignoreOwnerId = null) {
    if (!this.maze || !targetWorldPos) return false;
    if (!checkLineOfSight(this.worldPos, targetWorldPos, this.maze)) return false;
    if (!this.maze.propColliders) return true;
    return hasUnobstructedPropVisionLineOfSight(
      this.worldPos.x,
      this.worldPos.z,
      targetWorldPos.x,
      targetWorldPos.z,
      this.maze.propColliders,
      ignoreOwnerId ? { ignoreOwnerId, includeEnemyOnly: true } : { includeEnemyOnly: true }
    );
  }

  _canRevenantCloseSense(playerContext, dist = null, isHidden = false) {
    if (this.type !== ENEMY_TYPES.REVENANT || isHidden) return false;
    const targetPos = playerContext?.playerWorldPos;
    if (!targetPos) return false;
    const maxRange = Number.isFinite(this.config?.closeProximityRange)
      ? Math.max(0, this.config.closeProximityRange)
      : 1.5;
    const measuredDist = Number.isFinite(dist)
      ? dist
      : Math.hypot(targetPos.x - this.worldPos.x, targetPos.z - this.worldPos.z);
    if (measuredDist > maxRange) return false;
    const ey = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0;
    const py = Number.isFinite(targetPos.y) ? targetPos.y : 0;
    if (Math.abs(py - ey) >= VERTICAL_AWARENESS_THRESHOLD) return false;
    const hidingSpot = playerContext?.hidingSpot;
    if (
      Boolean(hidingSpot?.active) &&
      Number.isFinite(hidingSpot?.verticalElevation) &&
      Math.abs(hidingSpot.verticalElevation - ey) >= VERTICAL_AWARENESS_THRESHOLD
    ) {
      return false;
    }
    const ignoreOwnerId =
      hidingSpot?.active && hidingSpot?.compromised && hidingSpot?.spotId ? hidingSpot.spotId : null;
    return this._hasClearRevenantVisionLOS(targetPos, ignoreOwnerId);
  }

  _getNavigationClearanceRadius() {
    const physicalRadius = Number.isFinite(this.config?.radius)
      ? Math.max(0.05, this.config.radius)
      : 0.64;
    return getNavigationClearanceRadius(physicalRadius, NAV_CLEARANCE_MARGIN);
  }

  _isPointClear(px, pz, radius = this._getNavigationClearanceRadius()) {
    if (!this.maze || !Number.isFinite(px) || !Number.isFinite(pz)) return false;
    const safeRadius = Number.isFinite(radius)
      ? Math.max(0.05, radius)
      : this._getNavigationClearanceRadius();
    return isPointClearInMaze(px, pz, this.maze, safeRadius, {
      includeEnemyOnly: true,
      actorType: 'enemy',
    });
  }

  _resolveSafeTargetWorldPos(targetWorldPos, targetCell) {
    if (!this.maze) return null;
    const clearanceRadius = this._getNavigationClearanceRadius();
    const physRadius = this.config?.radius || 0.64;
    const fallbackCenter = targetCell ? gridToWorld(targetCell.row, targetCell.col, this.maze) : null;
    if (!targetWorldPos || !Number.isFinite(targetWorldPos.x) || !Number.isFinite(targetWorldPos.z)) {
      return fallbackCenter;
    }
    const rawCell = worldToGrid(targetWorldPos.x, targetWorldPos.z, this.maze);
    if (!rawCell || !isCellWalkable(rawCell.row, rawCell.col, this.maze)) {
      return fallbackCenter;
    }
    if (this._isPointClear(targetWorldPos.x, targetWorldPos.z, clearanceRadius)) {
      return { x: targetWorldPos.x, z: targetWorldPos.z };
    }
    const col = resolveGridCollision(targetWorldPos.x, targetWorldPos.z, this.maze, {
      radius: clearanceRadius,
      propColliders: this.maze.propColliders || null,
      passes: 3,
      includeEnemyOnly: true,
    });
    if (Number.isFinite(col?.x) && Number.isFinite(col?.z) && this._isPointClear(col.x, col.z, physRadius)) {
      return { x: col.x, z: col.z };
    }
    return fallbackCenter;
  }

  _buildPropDetourSegment(fromPos, toPos, clearanceRadius = this._getNavigationClearanceRadius(), corridorCells = null) {
    if (!fromPos || !toPos || !this.maze) return null;
    const safeClearance = Math.max(this._getNavigationClearanceRadius(), clearanceRadius || 0);
    const physClearance = this.config?.radius || 0.64;
    const subRes = findCollisionAwarePath(this.maze, fromPos, toPos, {
      clearanceRadius: safeClearance,
      physicalRadius: physClearance,
      corridorCells,
      preferredLaneBias: this._avoidanceSide !== 0 ? this._avoidanceSide * 0.68 : 0,
      includeEnemyOnly: true,
    });
    if (subRes.found && subRes.waypoints.length > 0) {
      const lastWp = subRes.waypoints[subRes.waypoints.length - 1];
      const endDist = Math.hypot(lastWp.x - toPos.x, lastWp.z - toPos.z);
      if (endDist <= 0.12) return subRes.waypoints;
      if (
        checkCorridorLineOfSight(lastWp, toPos, this.maze, safeClearance) ||
        checkCorridorLineOfSight(lastWp, toPos, this.maze, physClearance) ||
        (endDist <= 0.95 && this._isPointClear(toPos.x, toPos.z, physClearance))
      ) {
        return [...subRes.waypoints, { x: toPos.x, z: toPos.z }];
      }
      return subRes.waypoints;
    }
    return null;
  }

  _tryNavigateToCell(targetCell, options = {}) {
    if (!this.maze || !targetCell) return false;
    const currentCell = this.getGridCell();
    if (!currentCell) return false;

    const resolvedWorldTarget =
      options?.targetWorldPos ||
      (this.state === ENEMY_STATES.CHASE
        ? this.lastKnownPlayerPos
        : this.state === ENEMY_STATES.INVESTIGATE
          ? this._lastHeardWorldPos || this.lastKnownPlayerPos
          : null);

    if (currentCell.row === targetCell.row && currentCell.col === targetCell.col) {
      this._deferredRepathFrames = 0;
      if (
        this._usesCollisionAwareNavigation() &&
        resolvedWorldTarget &&
        Number.isFinite(resolvedWorldTarget.x) &&
        Number.isFinite(resolvedWorldTarget.z)
      ) {
        const safeWp = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell);
        if (safeWp) {
          const clearanceRadius = this._getNavigationClearanceRadius();
          if (
            this.maze.propColliders &&
            !checkCorridorLineOfSight(this.worldPos, safeWp, this.maze, clearanceRadius)
          ) {
            const detour = this._buildPropDetourSegment(this.worldPos, safeWp, clearanceRadius, [currentCell]);
            this.currentPathWaypoints = detour && detour.length > 0 ? detour : [{ x: safeWp.x, z: safeWp.z }];
          } else {
            this.currentPathWaypoints = [{ x: safeWp.x, z: safeWp.z }];
          }
        } else {
          this.currentPathWaypoints = [];
        }
      } else {
        this.currentPathWaypoints = [];
      }
      this.currentPathIndex = 0;
      this.targetGridCell = targetCell;
      return true;
    }

    const budget = options?.runtimeOptions?.repathBudget || null;
    const urgent = Boolean(options?.urgent);
    if (!urgent && budget) {
      const maxDeferFrames = Math.max(2, Math.min(8, this._repathSlotCount));
      if (budget.remaining > 0) {
        budget.remaining -= 1;
        this._deferredRepathFrames = 0;
      } else if (this._deferredRepathFrames >= maxDeferFrames) {
        this._deferredRepathFrames = 0;
      } else {
        this._deferredRepathFrames += 1;
        return false;
      }
    } else {
      this._deferredRepathFrames = 0;
      if (budget && budget.remaining > 0) budget.remaining -= 1;
    }

    return this._navigateToCell(targetCell, currentCell, resolvedWorldTarget);
  }

  _navigateToCell(targetCell, precomputedCurrentCell = null, targetWorldPos = null) {
    if (!this.maze || !targetCell) return false;
    const currentCell = precomputedCurrentCell || this.getGridCell();
    if (!currentCell) return false;

    const resolvedWorldTarget =
      targetWorldPos ||
      (this.state === ENEMY_STATES.CHASE
        ? this.lastKnownPlayerPos
        : this.state === ENEMY_STATES.INVESTIGATE
          ? this._lastHeardWorldPos || this.lastKnownPlayerPos
          : null);

    if (currentCell.row === targetCell.row && currentCell.col === targetCell.col) {
      if (this._usesCollisionAwareNavigation() && resolvedWorldTarget) {
        const safeWp = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell);
        this.currentPathWaypoints = safeWp ? [{ x: safeWp.x, z: safeWp.z }] : [];
      } else {
        this.currentPathWaypoints = [];
      }
      this.currentPathIndex = 0;
      this.targetGridCell = targetCell;
      return true;
    }

    let pathResult = findShortestPath(this.maze.grid, currentCell, targetCell);
    let fallbackTargetCell = targetCell;
    if (!pathResult.found || pathResult.path.length <= 1) {
      const neighbors = [
        { row: targetCell.row - 1, col: targetCell.col },
        { row: targetCell.row + 1, col: targetCell.col },
        { row: targetCell.row, col: targetCell.col - 1 },
        { row: targetCell.row, col: targetCell.col + 1 },
      ];
      let foundFallback = false;
      for (let i = 0; i < neighbors.length; i += 1) {
        const n = neighbors[i];
        if (isCellWalkable(n.row, n.col, this.maze)) {
          const subRes = findShortestPath(this.maze.grid, currentCell, n);
          if (subRes.found && subRes.path.length > 1) {
            pathResult = subRes;
            fallbackTargetCell = n;
            foundFallback = true;
            break;
          }
        }
      }
      if (!foundFallback || !pathResult.found || pathResult.path.length <= 1) {
        this._failedNavAttempts += 1;
        return false;
      }
    }
    this._failedNavAttempts = 0;

    const pathCells = pathResult.path;
    const rawWaypoints = [];
    for (let i = 1; i < pathCells.length; i += 1) {
      const cell = pathCells[i];
      const isLast = i === pathCells.length - 1;
      let wp = gridToWorld(cell.row, cell.col, this.maze);
      if (
        this._usesCollisionAwareNavigation() &&
        isLast &&
        resolvedWorldTarget &&
        fallbackTargetCell === targetCell
      ) {
        const safeEnd = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell);
        if (safeEnd) wp = safeEnd;
      }
      if (wp) rawWaypoints.push(wp);
    }

    const clearanceRadius = this._getNavigationClearanceRadius();
    if (this._usesCollisionAwareNavigation() && rawWaypoints.length > 0) {
      const smoothed = [];
      let curPos = { x: this.worldPos.x, z: this.worldPos.z };
      let idx = -1;
      for (let pass = 0; pass < rawWaypoints.length + 2 && idx < rawWaypoints.length - 1; pass += 1) {
        let bestNext = idx + 1;
        for (let j = rawWaypoints.length - 1; j > idx + 1; j -= 1) {
          if (checkCorridorLineOfSight(curPos, rawWaypoints[j], this.maze, clearanceRadius)) {
            bestNext = j;
            break;
          }
        }
        const chosen = rawWaypoints[bestNext];
        if (!checkCorridorLineOfSight(curPos, chosen, this.maze, clearanceRadius)) {
          const detourSeg = this._buildPropDetourSegment(curPos, chosen, clearanceRadius, pathCells);
          if (detourSeg && detourSeg.length > 0) {
            for (let d = 0; d < detourSeg.length; d += 1) {
              smoothed.push(detourSeg[d]);
            }
            curPos = detourSeg[detourSeg.length - 1];
            idx = bestNext;
            continue;
          }
        }
        smoothed.push(chosen);
        curPos = chosen;
        idx = bestNext;
      }
      this.currentPathWaypoints = smoothed.length > 0 ? smoothed : rawWaypoints;
    } else {
      this.currentPathWaypoints = rawWaypoints;
    }

    this.currentPathIndex = 0;
    this.targetGridCell = targetCell;
    return true;
  }

  _getPerceptionLookYaw() {
    if (this.type !== ENEMY_TYPES.PHANTOM) return this.yaw;
    const rawHeadYaw = this.mesh?.userData?.rig?.headPivot?.rotation?.y;
    if (!Number.isFinite(rawHeadYaw)) return this.yaw;
    return this.yaw + Math.max(-1.05, Math.min(1.05, rawHeadYaw));
  }

  _checkPerception(playerContext) {
    if (!playerContext?.playerWorldPos || !this.maze) {
      return {
        canSee: false,
        canHear: false,
        heardCell: null,
        isHidden: false,
        isHidingSpotConcealed: false,
        spotCompromised: false,
        isElevatedAboveEnemy: false,
        verticalDelta: 0,
        dist: Infinity,
      };
    }

    const isPhantomVeil = Boolean(
      playerContext.phantomVeilActive ||
        (playerContext.activeEffects?.phantomVeilRemainingMs || 0) > 0
    );
    const hidingSpot = playerContext.hidingSpot;
    const px = playerContext.playerWorldPos.x;
    const py = Number.isFinite(playerContext.playerWorldPos.y) ? playerContext.playerWorldPos.y : 0;
    const pz = playerContext.playerWorldPos.z;
    const ex = this.worldPos.x;
    const ey = Number.isFinite(this.worldPos.y) ? this.worldPos.y : 0;
    const ez = this.worldPos.z;

    const dx = px - ex;
    const dz = pz - ez;
    const dist = Math.hypot(dx, dz);
    const verticalDelta = py - ey;
    const spotVerticalElevation = Math.max(
      py,
      Boolean(hidingSpot?.active) && Number.isFinite(hidingSpot?.verticalElevation)
        ? hidingSpot.verticalElevation
        : 0
    );
    const effectiveVerticalSeparation = spotVerticalElevation - ey;
    const isElevatedAboveEnemy = Boolean(hidingSpot?.active) && effectiveVerticalSeparation >= 1.15;

    const hasClearVisionLOS = (ignoreHidingSpotId = null) => {
      if (!checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)) {
        return false;
      }
      if (
        (this.type === ENEMY_TYPES.PHANTOM || this.type === ENEMY_TYPES.REVENANT) &&
        this.maze?.propColliders
      ) {
        return hasUnobstructedPropVisionLineOfSight(
          ex,
          ez,
          px,
          pz,
          this.maze.propColliders,
          ignoreHidingSpotId
            ? { ignoreOwnerId: ignoreHidingSpotId, includeEnemyOnly: true }
            : { includeEnemyOnly: true }
        );
      }
      return true;
    };

    const lookYaw = this._getPerceptionLookYaw();
    const isInVisionConeAndLOS = (ignoreHidingSpotId = null) => {
      if (dist > this.config.visionRange) return false;
      if (dist <= 1e-5) return hasClearVisionLOS(ignoreHidingSpotId);
      const forwardX = -Math.sin(lookYaw);
      const forwardZ = -Math.cos(lookYaw);
      const dot = (forwardX * dx + forwardZ * dz) / dist;
      return dot >= Math.cos(this.config.visionFov / 2) && hasClearVisionLOS(ignoreHidingSpotId);
    };

    const noiseDamping =
      !isPhantomVeil && hidingSpot?.active && Number.isFinite(hidingSpot.noiseDamping)
        ? Math.max(0.1, hidingSpot.noiseDamping)
        : 1.0;

    let canHear = false;
    let heardCell = null;

    if (playerContext.soundEvent?.position) {
      const sPos = playerContext.soundEvent.position;
      const sDist = Math.hypot(sPos.x - ex, sPos.z - ez);
      const baseRange = Number.isFinite(playerContext.soundEvent.range)
        ? playerContext.soundEvent.range
        : this.config.hearingWalkRange;
      if (sDist <= baseRange * noiseDamping) {
        canHear = true;
        heardCell = playerContext.soundEvent.cell || worldToGrid(sPos.x, sPos.z, this.maze);
      }
    }

    const isSprinting = Boolean(playerContext.playerMotion?.isSprinting);
    const isMoving = Boolean(playerContext.playerMotion?.moved);
    if (!canHear) {
      if (isSprinting && dist <= this.config.hearingSprintRange * noiseDamping) {
        canHear = true;
        heardCell = playerContext.playerGridCell || worldToGrid(px, pz, this.maze);
      } else if (isMoving && dist <= this.config.hearingWalkRange * noiseDamping) {
        canHear = true;
        heardCell = playerContext.playerGridCell || worldToGrid(px, pz, this.maze);
      }
    }

    let spotCompromised = false;
    if (!isPhantomVeil && hidingSpot?.active) {
      const spottedOrTimedOut = Boolean(
        hidingSpot.compromised || hidingSpot.spottedEntering || (hidingSpot.exposure ?? 0) >= 1.0
      );
      const hidingSpotId = hidingSpot.spotId || null;
      const flashlightDetected = Boolean(
        hidingSpot.flashlightExposed &&
          dist <= (hidingSpot.flashlightDetectRange ?? 8.0) &&
          hasClearVisionLOS(hidingSpotId)
      );
      const closeDiscoveryDetected = Boolean(
        !isElevatedAboveEnemy &&
          (hidingSpot.closeDiscoveryRadius || 0) > 0 &&
          dist <= hidingSpot.closeDiscoveryRadius &&
          hasClearVisionLOS(hidingSpotId)
      );
      const elevatedSightlineDetected = Boolean(
        !isElevatedAboveEnemy &&
          (hidingSpot.verticalElevation || 0) >= 1.45 &&
          isInVisionConeAndLOS()
      );
      spotCompromised =
        spottedOrTimedOut ||
        flashlightDetected ||
        closeDiscoveryDetected ||
        elevatedSightlineDetected;
    }

    const isHidden = Boolean(
      isPhantomVeil ||
        playerContext.playerHidden ||
        playerContext.isHidden ||
        (hidingSpot?.active && !spotCompromised)
    );
    const isHidingSpotConcealed = Boolean(
      !isPhantomVeil && hidingSpot?.active && !spotCompromised && isHidden
    );

    let canSee = false;
    if (!isHidden) {
      const ignoreCompromisedSpotId =
        spotCompromised && hidingSpot?.active && hidingSpot?.spotId ? hidingSpot.spotId : null;
      const withinVerticalEnvelope =
        this.type === ENEMY_TYPES.REVENANT
          ? Math.abs(verticalDelta) < VERTICAL_AWARENESS_THRESHOLD && !isElevatedAboveEnemy
          : verticalDelta < VERTICAL_AWARENESS_THRESHOLD;
      const isBlockedByVerticalDeckOrFloor =
        this.type === ENEMY_TYPES.REVENANT &&
        !spotCompromised &&
        (verticalDelta <= -VERTICAL_AWARENESS_THRESHOLD ||
          (verticalDelta >= VERTICAL_AWARENESS_THRESHOLD && (isElevatedAboveEnemy || dist <= 2.4)));
      const canOmniSenseClose =
        (dist <= this.config.closeProximityRange && withinVerticalEnvelope) || spotCompromised;
      if (canOmniSenseClose) {
        canSee = hasClearVisionLOS(ignoreCompromisedSpotId);
      } else if (!isBlockedByVerticalDeckOrFloor && isInVisionConeAndLOS(ignoreCompromisedSpotId)) {
        canSee = true;
      }
    }

    return {
      canSee,
      canHear,
      heardCell,
      isHidden,
      isHidingSpotConcealed,
      spotCompromised,
      isElevatedAboveEnemy,
      verticalDelta,
      dist,
    };
  }

  _moveAlongPath(speed, delta, options = {}) {
    this.isMovingThisFrame = false;
    if (!this.maze || this.currentPathWaypoints.length === 0 || this.currentPathIndex >= this.currentPathWaypoints.length) {
      this._needsImmediateRepath = true;
      return { arrived: true, moved: false };
    }

    let targetWp = this.currentPathWaypoints[this.currentPathIndex];
    while (
      this.currentPathIndex < this.currentPathWaypoints.length &&
      (!targetWp || !Number.isFinite(targetWp.x) || !Number.isFinite(targetWp.z))
    ) {
      this.currentPathIndex += 1;
      targetWp = this.currentPathWaypoints[this.currentPathIndex];
    }
    if (this.currentPathIndex >= this.currentPathWaypoints.length || !targetWp) {
      this._needsImmediateRepath = true;
      return { arrived: true, moved: false };
    }

    const dx = targetWp.x - this.worldPos.x;
    const dz = targetWp.z - this.worldPos.z;
    const dist = Math.hypot(dx, dz);
    const arriveDist = this.currentPathIndex === this.currentPathWaypoints.length - 1 ? 0.24 : 0.34;
    if (dist <= arriveDist) {
      this.currentPathIndex += 1;
      const arrivedAll = this.currentPathIndex >= this.currentPathWaypoints.length;
      if (arrivedAll) this.currentPathWaypoints = [];
      return { arrived: arrivedAll, moved: false };
    }

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const stepDist = Math.min(dist, Math.max(0, speed) * Math.max(0, delta));

    // Subtle enemy peer separation so packs do not stack on the exact same pixel
    let sepX = 0;
    let sepZ = 0;
    const peers = options?.enemyPeers;
    if (Array.isArray(peers) && peers.length > 1) {
      for (let i = 0; i < peers.length; i += 1) {
        const peer = peers[i];
        if (!peer || peer === this || peer.isDisposed || peer.isIncapacitated()) continue;
        const pdx = this.worldPos.x - peer.worldPos.x;
        const pdz = this.worldPos.z - peer.worldPos.z;
        const pDistSq = pdx * pdx + pdz * pdz;
        if (pDistSq > 1e-6 && pDistSq < 1.15 * 1.15) {
          const pDist = Math.sqrt(pDistSq);
          const push = ((1.15 - pDist) / 1.15) * 0.45 * stepDist;
          sepX += (pdx / pDist) * push;
          sepZ += (pdz / pDist) * push;
        }
      }
    }

    const nextX = this.worldPos.x + dirX * stepDist + sepX;
    const nextZ = this.worldPos.z + dirZ * stepDist + sepZ;
    const col = resolveGridCollision(nextX, nextZ, this.maze, {
      radius: this.config.radius || 0.5,
      propColliders: this.maze.propColliders || null,
      passes: 3,
      includeEnemyOnly: true,
    });

    const movedDist = Math.hypot(col.x - this.worldPos.x, col.z - this.worldPos.z);
    this.worldPos.x = col.x;
    this.worldPos.z = col.z;
    this.isMovingThisFrame = movedDist > 1e-4;

    if (Math.hypot(dx, dz) > 0.05) {
      this._rotateTowardWorldPos(targetWp.x, targetWp.z, this.config.turnSpeed, delta);
    }
    if (this.mesh) {
      this.mesh.position.set(this.worldPos.x, this.worldPos.y, this.worldPos.z);
      this.mesh.rotation.y = this.yaw;
    }

    return { arrived: false, moved: this.isMovingThisFrame };
  }

  _pickPatrolDestination() {
    if (!Array.isArray(this.patrolRoute) || this.patrolRoute.length === 0) {
      return this.getGridCell();
    }
    const curCell = this.getGridCell();
    let wp = this.patrolRoute[this.currentPatrolIndex % this.patrolRoute.length];
    if (
      curCell &&
      wp &&
      curCell.row === wp.row &&
      curCell.col === wp.col &&
      this.patrolRoute.length > 1
    ) {
      this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
      wp = this.patrolRoute[this.currentPatrolIndex];
    }
    return wp;
  }

  _updateRevenantSpectralEffects(isChaseState, isAlertState, delta, timeScale) {
    const motionScale = this._reducedMotion ? 0.3 : 1.0;
    const alertBoostTarget = isChaseState ? 1.0 : isAlertState ? 0.5 : 0.0;
    this._alertBoost += (alertBoostTarget - this._alertBoost) * (1 - Math.exp(-6 * delta));
    this._spectralTime = (this._spectralTime + delta * timeScale * motionScale) % 1000;

    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    if (rig.particleUniforms) {
      rig.particleUniforms.uTime.value = this._spectralTime;
      rig.particleUniforms.uAlertBoost.value = this._alertBoost;
      rig.particleUniforms.uMotionScale.value = motionScale;
    }
    if (!this._particlesEnabled) return;
    const spinRate = 0.8 + this._alertBoost * 1.4;
    if (rig.particleInner) {
      rig.particleInner.rotation.y += delta * timeScale * spinRate * motionScale;
      rig.particleInner.position.y = Math.sin(this._spectralTime * 2.1) * 0.05 * motionScale;
    }
    if (rig.particleOuter) {
      rig.particleOuter.rotation.y -= delta * timeScale * spinRate * 0.72 * motionScale;
      rig.particleOuter.position.y = Math.cos(this._spectralTime * 1.7) * 0.06 * motionScale;
    }
  }

  _animateLimbs(speed, delta) {
    if (this._skipFarVisualArticulation) return;
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const rate = Math.max(1.5, speed * 2.1);
    const motionScale = this._reducedMotion ? 0.35 : 1.0;
    this.stridePhase = (this.stridePhase + delta * rate) % (Math.PI * 2);
    const phase = this.stridePhase;
    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase);
    const amplitude = (this.state === ENEMY_STATES.CHASE ? 0.52 : 0.32) * motionScale;
    const blend = 1 - Math.exp(-12 * delta);
    const step = (cur, target) => cur + (target - cur) * blend;
    const hipY = rig.restPose?.hipHeight ?? 1.0;
    const isChase = this.state === ENEMY_STATES.CHASE;
    const isAlert = this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH;

    if (rig.upperBodyPivot) {
      const bob = this.type === ENEMY_TYPES.PHANTOM ? -Math.max(0, sinP) * 0.025 : sinP * 0.03 * motionScale;
      rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, hipY + bob);
      rig.upperBodyPivot.rotation.x = step(rig.upperBodyPivot.rotation.x, isChase ? -0.32 : isAlert ? -0.2 : -0.11);
      rig.upperBodyPivot.rotation.z = step(rig.upperBodyPivot.rotation.z, sinP * (isChase ? 0.055 : 0.035) * motionScale);
    }
    if (rig.headPivot && this.state !== ENEMY_STATES.SEARCH) {
      rig.headPivot.rotation.x = step(rig.headPivot.rotation.x, isChase ? 0.18 : 0.08);
      rig.headPivot.rotation.y = step(rig.headPivot.rotation.y, 0);
      rig.headPivot.rotation.z = step(rig.headPivot.rotation.z, Math.sin(this.hoverPhase * 1.1) * 0.07 * motionScale);
    }
    if (rig.leftArmPivot) {
      rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, isChase ? 0.72 + sinP * 0.22 : -0.04 + sinP * amplitude * 0.65);
      rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08);
    }
    if (rig.rightArmPivot) {
      rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, isChase ? 0.78 - sinP * 0.22 : 0.04 - sinP * amplitude * 0.65);
      rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.08);
    }
    if (rig.leftElbowPivot) {
      rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.36 + cosP * 0.1);
    }
    if (rig.rightElbowPivot) {
      rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.4 - cosP * 0.1);
    }
    if (rig.leftLegPivot) {
      rig.leftLegPivot.rotation.x = step(rig.leftLegPivot.rotation.x, (this.type === ENEMY_TYPES.PHANTOM ? 0 : -0.22) + sinP * amplitude * 0.8);
    }
    if (rig.rightLegPivot) {
      rig.rightLegPivot.rotation.x = step(rig.rightLegPivot.rotation.x, (this.type === ENEMY_TYPES.PHANTOM ? 0 : -0.22) - sinP * amplitude * 0.8);
    }
    if (rig.leftKneePivot) {
      rig.leftKneePivot.rotation.x = step(rig.leftKneePivot.rotation.x, this.type === ENEMY_TYPES.PHANTOM ? -Math.max(0.08, cosP * 0.25 + 0.2) : 0);
    }
    if (rig.rightKneePivot) {
      rig.rightKneePivot.rotation.x = step(rig.rightKneePivot.rotation.x, this.type === ENEMY_TYPES.PHANTOM ? -Math.max(0.06, -cosP * 0.35 + 0.16) : 0);
    }
  }

  _dampLimbs(delta) {
    if (this._skipFarVisualArticulation) return;
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const blend = 1 - Math.exp(-8 * delta);
    const rest = ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
    const hipY = rig.restPose?.hipHeight ?? 1.0;
    const motionScale = this._reducedMotion ? 0.35 : 1.0;
    const idleWave = Math.sin(this.hoverPhase * 1.1) * motionScale;

    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y += (hipY + idleWave * 0.024 - rig.upperBodyPivot.position.y) * blend;
      rig.upperBodyPivot.rotation.x += (rest.uRx - rig.upperBodyPivot.rotation.x) * blend;
      rig.upperBodyPivot.rotation.y += (rest.uRy - rig.upperBodyPivot.rotation.y) * blend;
      rig.upperBodyPivot.rotation.z += (rest.uRz - rig.upperBodyPivot.rotation.z) * blend;
    }
    if (rig.headPivot && this.state !== ENEMY_STATES.SEARCH) {
      rig.headPivot.rotation.x += (rest.hRx - rig.headPivot.rotation.x) * blend;
      const targetHeadY = this.state === ENEMY_STATES.IDLE ? Math.sin(this.hoverPhase * 0.5) * 0.16 * motionScale : 0;
      rig.headPivot.rotation.y += (targetHeadY - rig.headPivot.rotation.y) * blend;
      rig.headPivot.rotation.z += (rest.hRz + idleWave * 0.06 - rig.headPivot.rotation.z) * blend;
    }
    if (rig.leftArmPivot) rig.leftArmPivot.rotation.x += (rest.lArmRx - rig.leftArmPivot.rotation.x) * blend;
    if (rig.rightArmPivot) rig.rightArmPivot.rotation.x += (rest.rArmRx - rig.rightArmPivot.rotation.x) * blend;
    if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x += (rest.lElbRx - rig.leftElbowPivot.rotation.x) * blend;
    if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x += (rest.rElbRx - rig.rightElbowPivot.rotation.x) * blend;
    if (rig.leftLegPivot) rig.leftLegPivot.rotation.x += (rest.lLegRx - rig.leftLegPivot.rotation.x) * blend;
    if (rig.rightLegPivot) rig.rightLegPivot.rotation.x += (rest.rLegRx - rig.rightLegPivot.rotation.x) * blend;
  }

  _enterAttackState(playerContext) {
    this.state = ENEMY_STATES.ATTACK;
    this.attackTimer = 0;
    this.hasDealtDamageInAttack = false;
    this.isMovingThisFrame = false;
    this._stuckTimer = 0;
    this._stuckRecoveryTimer = 0;
    this._captureCurrentRigPose(this._attackStartPose);

    const pool = ENEMY_ATTACK_VARIATIONS[this.type] || ENEMY_ATTACK_VARIATIONS[ENEMY_TYPES.WRAITH];
    let picked = pool[0];
    if (pool.length > 1) {
      const idx = Math.floor(Math.random() * pool.length);
      picked = pool[idx];
      if (picked === this._lastAttackVariation) {
        picked = pool[(idx + 1) % pool.length];
      }
    }
    this._activeAttackVariation = picked;
    this._lastAttackVariation = picked;

    if (playerContext?.playerWorldPos) {
      this._rotateTowardWorldPos(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, 24, 0.05);
    }
  }

  _animateAttack(progress) {
    const rig = this.mesh?.userData?.rig;
    if (!rig) return;
    const variation = this._activeAttackVariation || (ENEMY_ATTACK_VARIATIONS[this.type] || ENEMY_ATTACK_VARIATIONS[ENEMY_TYPES.WRAITH])[0];
    const rest = ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH];
    const startPose = this._attackStartPose || rest;
    const motionScale = this._reducedMotion ? 0.45 : 1.0;

    let fromPose = startPose;
    let toPose = variation.windup;
    let segT = 0;
    if (progress < 0.36) {
      fromPose = startPose;
      toPose = variation.windup;
      segT = smoothstep01(progress / 0.36);
    } else if (progress < 0.62) {
      fromPose = variation.windup;
      toPose = variation.strike;
      segT = smoothstep01((progress - 0.36) / 0.26);
    } else if (progress < 0.82) {
      fromPose = variation.strike;
      toPose = variation.follow;
      segT = smoothstep01((progress - 0.62) / 0.2);
    } else {
      fromPose = variation.follow;
      toPose = rest;
      segT = smoothstep01((progress - 0.82) / 0.18);
    }

    const interp = (k) => {
      const a = Number(fromPose[k] || 0);
      const b = Number(toPose[k] || 0);
      const r = Number(rest[k] || 0);
      const val = a + (b - a) * segT;
      return r + (val - r) * motionScale;
    };

    const hipY = rig.restPose?.hipHeight ?? 1.0;
    if (rig.upperBodyPivot) {
      rig.upperBodyPivot.position.y = hipY + interp('uYOffset');
      rig.upperBodyPivot.rotation.set(interp('uRx'), interp('uRy'), interp('uRz'));
    }
    if (rig.neckPivot) rig.neckPivot.rotation.set(interp('nRx'), interp('nRy'), interp('nRz'));
    if (rig.headPivot) rig.headPivot.rotation.set(interp('hRx'), interp('hRy'), interp('hRz'));
    if (rig.leftArmPivot) rig.leftArmPivot.rotation.set(interp('lArmRx'), interp('lArmRy'), interp('lArmRz'));
    if (rig.rightArmPivot) rig.rightArmPivot.rotation.set(interp('rArmRx'), interp('rArmRy'), interp('rArmRz'));
    if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.set(interp('lElbRx'), interp('lElbRy'), interp('lElbRz'));
    if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.set(interp('rElbRx'), interp('rElbRy'), interp('rElbRz'));
    if (rig.leftWristPivot) rig.leftWristPivot.rotation.set(interp('lWrRx'), interp('lWrRy'), interp('lWrRz'));
    if (rig.rightWristPivot) rig.rightWristPivot.rotation.set(interp('rWrRx'), interp('rWrRy'), interp('rWrRz'));
    if (rig.leftLegPivot) {
      rig.leftLegPivot.rotation.x = interp('lLegRx');
      rig.leftLegPivot.rotation.z = interp('lLegRz');
    }
    if (rig.rightLegPivot) {
      rig.rightLegPivot.rotation.x = interp('rLegRx');
      rig.rightLegPivot.rotation.z = interp('rLegRz');
    }
  }

  _stepMovementAndAnimate(speed, delta, runtimeOptions) {
    const moveRes = this._moveAlongPath(speed, delta, runtimeOptions);
    if (this.isMovingThisFrame) {
      this._animateLimbs(speed, delta);
    } else {
      this._dampLimbs(delta);
    }
    return moveRes;
  }

  update(delta, playerContext = {}, runtimeOptions = {}) {
    if (this.isDisposed || !this.maze) return null;
    this._hasLiveUpdate = true;
    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.1) : 0;

    if (runtimeOptions?.reducedMotion !== undefined) {
      const rm = Boolean(runtimeOptions.reducedMotion);
      if (rm !== this._reducedMotion) this.setReducedMotion(rm);
    }
    if (runtimeOptions?.particlesEnabled !== undefined) {
      const pe = Boolean(runtimeOptions.particlesEnabled);
      if (pe !== this._particlesEnabled) this.setParticlesEnabled(pe);
    }
    if (runtimeOptions?.highContrast !== undefined) {
      const hc = Boolean(runtimeOptions.highContrast);
      if (hc !== this._highContrast) this.setHighContrast(hc);
    }

    const activeEffects = playerContext?.activeEffects || null;
    if (this.timeSlowTimer > 0) {
      this.timeSlowTimer = Math.max(0, this.timeSlowTimer - dt);
      if (this.timeSlowTimer <= 0) {
        this.isTimeSlowed = false;
        this.speedMultiplier = 1.0;
      }
    }

    const distToPlayer = playerContext?.playerWorldPos
      ? Math.hypot(playerContext.playerWorldPos.x - this.worldPos.x, playerContext.playerWorldPos.z - this.worldPos.z)
      : Infinity;
    const withinTimeFragment =
      Boolean(playerContext?.playerWorldPos) &&
      (activeEffects?.timeFragmentRemainingMs || 0) > 0 &&
      distToPlayer <= TIME_FRAGMENT_RADIUS_TILES * CELL_SIZE;
    const effectiveSpeedMult = Math.min(
      this.speedMultiplier,
      withinTimeFragment ? TIME_FRAGMENT_SPEED_MULTIPLIER : 1.0
    );
    const timeSlowedFlag = Boolean(this.isTimeSlowed || withinTimeFragment);
    const scaledDelta = dt * effectiveSpeedMult;

    if (this.state === ENEMY_STATES.INCAPACITATED && this.incapacitationTimer > 0) {
      this.incapacitationTimer = Math.max(0, this.incapacitationTimer - dt);
      this._incapElapsed += dt;
      this.isMovingThisFrame = false;
      this.setWatchersEyeReveal(
        Boolean(playerContext?.playerWorldPos) &&
          (activeEffects?.watchersEyeRemainingMs || 0) > 0 &&
          distToPlayer <= WATCHERS_EYE_RADIUS_TILES * CELL_SIZE,
        this._spectralTime
      );
      if (this.incapacitationTimer <= 0) {
        this._recoverFromIncapacitation();
        return {
          attackHit: null,
          recoveredFromIncapacitation: true,
          enemyId: this.id,
          state: this.state,
          enemyType: this.type,
          worldPos: { ...this.worldPos },
          isStunned: this.isStunned,
          isTimeSlowed: timeSlowedFlag,
          speedMultiplier: effectiveSpeedMult,
          isWatchersEyeRevealed: this.isWatchersEyeRevealed,
        };
      }
      this._animateIncapacitated();
      return {
        attackHit: null,
        recoveredFromIncapacitation: false,
        enemyId: this.id,
        state: this.state,
        enemyType: this.type,
        worldPos: { ...this.worldPos },
        isStunned: false,
        isTimeSlowed: timeSlowedFlag,
        speedMultiplier: effectiveSpeedMult,
        isWatchersEyeRevealed: this.isWatchersEyeRevealed,
      };
    }

    this.hoverPhase = (this.hoverPhase + dt * (this._reducedMotion ? 0.6 : 1.8)) % (Math.PI * 2);
    if (this.attackCooldownTimer > 0) this.attackCooldownTimer = Math.max(0, this.attackCooldownTimer - dt);
    if (this.repathCooldown > 0) this.repathCooldown = Math.max(0, this.repathCooldown - scaledDelta);
    if (this._avoidanceSideTimer > 0) {
      this._avoidanceSideTimer = Math.max(0, this._avoidanceSideTimer - scaledDelta);
      if (this._avoidanceSideTimer <= 0) this._avoidanceSide = 0;
    }
    if (this._stuckRecoveryTimer > 0) this._stuckRecoveryTimer = Math.max(0, this._stuckRecoveryTimer - scaledDelta);
    if (this._postAttackThreatTimer > 0) this._postAttackThreatTimer = Math.max(0, this._postAttackThreatTimer - scaledDelta);
    if (this._postExitThreatTimer > 0) this._postExitThreatTimer = Math.max(0, this._postExitThreatTimer - scaledDelta);

    const perception = this._checkPerception(playerContext);
    const isHidden = perception.isHidden;
    const hidingSpot = playerContext?.hidingSpot || null;
    const ignoreCompromisedSpotId =
      perception.spotCompromised && hidingSpot?.active && hidingSpot?.spotId ? hidingSpot.spotId : null;
    const effectiveAttackRange =
      this.type === ENEMY_TYPES.REVENANT
        ? this.config.attackRange || 2.15
        : this.config.attackRange || 1.85;

    const disp = Math.hypot(this.worldPos.x - this._lastWorldPos.x, this.worldPos.z - this._lastWorldPos.z);
    const isMovingState =
      this.state === ENEMY_STATES.PATROL ||
      this.state === ENEMY_STATES.INVESTIGATE ||
      this.state === ENEMY_STATES.CHASE;
    const isCloseCombatEngagement =
      this.state === ENEMY_STATES.CHASE && !isHidden && distToPlayer <= effectiveAttackRange * 1.12;
    const hasActivePath =
      Array.isArray(this.currentPathWaypoints) && this.currentPathIndex < this.currentPathWaypoints.length;

    if (isCloseCombatEngagement) {
      this._stuckTimer = 0;
      this._stuckAnchorTimer = 0;
      this._stuckAnchorPos.x = this.worldPos.x;
      this._stuckAnchorPos.z = this.worldPos.z;
    } else if (isMovingState) {
      let oscillating = false;
      if (hasActivePath) {
        this._stuckAnchorTimer += scaledDelta;
        if (this._stuckAnchorTimer >= 0.45) {
          const netDisp = Math.hypot(
            this.worldPos.x - this._stuckAnchorPos.x,
            this.worldPos.z - this._stuckAnchorPos.z
          );
          if (netDisp < 0.22) {
            oscillating = true;
            this._stuckTimer += this._stuckAnchorTimer;
            this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1;
            this._avoidanceSideTimer = 0.75;
            this.currentPathWaypoints = [];
            this.currentPathIndex = 0;
            this._needsImmediateRepath = true;
            this.repathCooldown = 0;
          }
          this._stuckAnchorPos.x = this.worldPos.x;
          this._stuckAnchorPos.z = this.worldPos.z;
          this._stuckAnchorTimer = 0;
        }
      } else {
        this._stuckAnchorTimer = 0;
        this._stuckAnchorPos.x = this.worldPos.x;
        this._stuckAnchorPos.z = this.worldPos.z;
      }

      if (disp < 0.04 * scaledDelta || oscillating) {
        if (!oscillating) this._stuckTimer += scaledDelta;
        if (this._stuckTimer >= 0.5 && this._stuckTimer < 1.0) {
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        } else if (this._stuckTimer >= 1.0 && this._stuckTimer < 1.8) {
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        } else if (this._stuckTimer >= 1.8) {
          this._stuckTimer = 0;
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
          this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1;
          this._avoidanceSideTimer = 0.85;
          if (this.state === ENEMY_STATES.CHASE && !perception.canSee) {
            this.state = ENEMY_STATES.INVESTIGATE;
            this.investigateTarget = this.lastKnownPlayerCell || this.getGridCell();
            this._stuckRecoveryTimer = 2.0;
          } else if (this.state === ENEMY_STATES.INVESTIGATE) {
            this.state = ENEMY_STATES.SEARCH;
            this.searchTimer = this.config.searchDuration;
          } else if (this.state === ENEMY_STATES.PATROL && this.patrolRoute.length > 0) {
            this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
          }
        }
      } else {
        this._stuckTimer = Math.max(0, this._stuckTimer - scaledDelta * 1.5);
      }
    } else {
      this._stuckTimer = 0;
      this._stuckAnchorTimer = 0;
      this._stuckAnchorPos.x = this.worldPos.x;
      this._stuckAnchorPos.z = this.worldPos.z;
    }
    this._lastWorldPos.x = this.worldPos.x;
    this._lastWorldPos.z = this.worldPos.z;

    this._skipFarVisualArticulation =
      Boolean(playerContext?.playerWorldPos) &&
      distToPlayer > 34 &&
      this.state !== ENEMY_STATES.ATTACK &&
      this.state !== ENEMY_STATES.CHASE;

    if (this.type === ENEMY_TYPES.REVENANT) {
      const isChaseState = this.state === ENEMY_STATES.CHASE || this.state === ENEMY_STATES.ATTACK;
      const isAlertState = this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH;
      if (!this._skipFarVisualArticulation) {
        this._updateRevenantSpectralEffects(isChaseState, isAlertState, dt, effectiveSpeedMult);
      } else {
        this._spectralTime = (this._spectralTime + dt * effectiveSpeedMult) % 1000;
      }
    } else {
      this._spectralTime = (this._spectralTime + dt * effectiveSpeedMult) % 1000;
    }

    const watchersEyeRevealed =
      Boolean(playerContext?.playerWorldPos) &&
      (activeEffects?.watchersEyeRemainingMs || 0) > 0 &&
      distToPlayer <= WATCHERS_EYE_RADIUS_TILES * CELL_SIZE;
    this.setWatchersEyeReveal(watchersEyeRevealed, this._spectralTime);

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - scaledDelta);
      this._dampLimbs(scaledDelta * 0.45);
      if (this.stunTimer <= 0) {
        this.isStunned = false;
        const targetState = this._preStunState || ENEMY_STATES.PATROL;
        this._preStunState = null;
        if (targetState === ENEMY_STATES.CHASE && perception.isHidden) {
          this.state = ENEMY_STATES.INVESTIGATE;
          this.investigateTarget = this.lastKnownPlayerCell || playerContext?.playerGridCell || this.getGridCell();
        } else {
          this.state = targetState;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        }
      }
      updateEnemyVisualState(this.mesh, this.state, {
        stunned: this.isStunned,
        slowed: timeSlowedFlag,
      });
      return {
        attackHit: null,
        state: this.state,
        enemyType: this.type,
        worldPos: { ...this.worldPos },
        isStunned: this.isStunned,
        isTimeSlowed: timeSlowedFlag,
        speedMultiplier: effectiveSpeedMult,
        isWatchersEyeRevealed: this.isWatchersEyeRevealed,
      };
    }

    const verticalAttackDelta = playerContext?.playerWorldPos
      ? Math.abs((playerContext.playerWorldPos.y || 0) - (this.worldPos.y || 0))
      : 0;
    const maxVerticalAttackReach = Number.isFinite(this.config?.verticalAttackReach)
      ? Math.max(0.1, this.config.verticalAttackReach)
      : 1.1;
    const withinVerticalAttackReach = verticalAttackDelta <= maxVerticalAttackReach;
    const hasDirectPlayerLOS = Boolean(
      playerContext?.playerWorldPos && checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)
    );
    const hasClearVisualAttackLOS =
      this.type === ENEMY_TYPES.REVENANT
        ? Boolean(
            withinVerticalAttackReach &&
              playerContext?.playerWorldPos &&
              this._hasClearRevenantVisionLOS(playerContext.playerWorldPos, ignoreCompromisedSpotId)
          )
        : hasDirectPlayerLOS;
    const hasClearMeleeStrikeLOS = Boolean(
      hasDirectPlayerLOS &&
        withinVerticalAttackReach &&
        ((this.type !== ENEMY_TYPES.REVENANT && this.type !== ENEMY_TYPES.PHANTOM) ||
          !this.maze?.propColliders ||
          !playerContext?.playerWorldPos ||
          hasUnobstructedPropLineOfSight(
            this.worldPos.x,
            this.worldPos.z,
            playerContext.playerWorldPos.x,
            playerContext.playerWorldPos.z,
            this.maze.propColliders,
            ignoreCompromisedSpotId
              ? { ignoreOwnerId: ignoreCompromisedSpotId, includeEnemyOnly: true }
              : { includeEnemyOnly: true }
          ))
    );

    let attackHit = null;

    switch (this.state) {
      case ENEMY_STATES.ATTACK: {
        this.isMovingThisFrame = false;
        this._hadChaseSightLastFrame = false;
        if (playerContext?.playerWorldPos) {
          const hasAttackSight =
            this.type === ENEMY_TYPES.REVENANT ? hasClearVisualAttackLOS : hasDirectPlayerLOS;
          if (!isHidden && hasAttackSight) {
            this.awareness = 1.0;
            this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration);
            this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
            this.lastKnownPlayerCell = playerContext.playerGridCell
              ? { ...playerContext.playerGridCell }
              : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          }
          if (!isHidden && (this.type !== ENEMY_TYPES.REVENANT || hasClearVisualAttackLOS)) {
            this._rotateTowardWorldPos(
              playerContext.playerWorldPos.x,
              playerContext.playerWorldPos.z,
              this.config.turnSpeed * 1.4,
              scaledDelta
            );
          }
        }

        this.attackTimer += scaledDelta;
        const attackProgress = Math.min(1, this.attackTimer / Math.max(0.05, this.config.attackDuration));
        this._animateAttack(attackProgress);

        if (this.attackTimer >= this.config.attackHitDelay && !this.hasDealtDamageInAttack) {
          this.hasDealtDamageInAttack = true;
          const liveDist = playerContext?.playerWorldPos
            ? Math.hypot(playerContext.playerWorldPos.x - this.worldPos.x, playerContext.playerWorldPos.z - this.worldPos.z)
            : distToPlayer;
          let withinStrikeArc = true;
          if (
            (this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM) &&
            playerContext?.playerWorldPos &&
            liveDist > 0.35
          ) {
            const fx = -Math.sin(this.yaw);
            const fz = -Math.cos(this.yaw);
            const dot =
              (fx * (playerContext.playerWorldPos.x - this.worldPos.x) +
                fz * (playerContext.playerWorldPos.z - this.worldPos.z)) /
              liveDist;
            const minArcDot = this.type === ENEMY_TYPES.PHANTOM ? Math.cos(Math.PI * 0.56) : Math.cos(Math.PI * 0.65);
            withinStrikeArc = dot >= minArcDot;
          }
          if (
            !isHidden &&
            withinVerticalAttackReach &&
            liveDist <= effectiveAttackRange * 1.25 &&
            hasClearMeleeStrikeLOS &&
            withinStrikeArc
          ) {
            attackHit = {
              enemyId: this.id,
              enemyType: this.type,
              damage: this.config.attackDamage,
              position: { ...this.worldPos },
              playerPos: playerContext.playerWorldPos ? { ...playerContext.playerWorldPos } : null,
            };
          }
        }

        if (this.attackTimer >= this.config.attackDuration) {
          this.attackCooldownTimer = this.config.attackCooldown;
          this.attackTimer = 0;
          this.hasDealtDamageInAttack = false;
          this._activeAttackVariation = null;
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
          this._postAttackThreatTimer = 3.0;
          if (!isHidden && (perception.canSee || this.loseSightTimer > 0)) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
          } else {
            this.state = ENEMY_STATES.INVESTIGATE;
            this.investigateTarget = this.lastKnownPlayerCell || playerContext?.playerGridCell || this.getGridCell();
            if (this.investigateTarget) {
              this._tryNavigateToCell(this.investigateTarget, {
                runtimeOptions,
                urgent: true,
                targetWorldPos: this.lastKnownPlayerPos,
              });
            }
          }
        }
        break;
      }

      case ENEMY_STATES.CHASE: {
        if (!isHidden && perception.canSee && playerContext?.playerWorldPos) {
          this._rotateTowardWorldPos(
            playerContext.playerWorldPos.x,
            playerContext.playerWorldPos.z,
            this.config.turnSpeed * 1.2,
            scaledDelta
          );
          this.awareness = 1.0;
          this.loseSightTimer = this.config.loseSightDuration;
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          this._hadChaseSightLastFrame = true;
        } else {
          this.loseSightTimer = Math.max(0, this.loseSightTimer - scaledDelta);
          this._hadChaseSightLastFrame = false;
        }

        if (
          !isHidden &&
          distToPlayer <= effectiveAttackRange &&
          this.attackCooldownTimer <= 0 &&
          (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
        ) {
          this._enterAttackState(playerContext);
          break;
        }

        if (
          !isHidden &&
          distToPlayer <= effectiveAttackRange &&
          (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
        ) {
          this.isMovingThisFrame = false;
          this._dampLimbs(scaledDelta);
          break;
        }

        if (isHidden || (!perception.canSee && this.loseSightTimer <= 0)) {
          this.state = ENEMY_STATES.INVESTIGATE;
          this.investigateTarget = this.lastKnownPlayerCell || this.getGridCell();
          this.repathCooldown = 0;
          this._needsImmediateRepath = true;
          break;
        }

        const chaseGoalCell =
          this.lastKnownPlayerCell ||
          (this.lastKnownPlayerPos
            ? worldToGrid(this.lastKnownPlayerPos.x, this.lastKnownPlayerPos.z, this.maze)
            : null);

        if (
          chaseGoalCell &&
          (this._needsImmediateRepath ||
            this.repathCooldown <= 0 ||
            this.currentPathWaypoints.length === 0 ||
            !this.targetGridCell ||
            this.targetGridCell.row !== chaseGoalCell.row ||
            this.targetGridCell.col !== chaseGoalCell.col)
        ) {
          const didRepath = this._tryNavigateToCell(chaseGoalCell, {
            runtimeOptions,
            urgent: this._needsImmediateRepath,
            targetWorldPos: this.lastKnownPlayerPos,
          });
          if (didRepath) {
            this.repathCooldown = this._getChaseRepathInterval();
            this._needsImmediateRepath = false;
          }
        }

        this._stepMovementAndAnimate(this.config.chaseSpeed, scaledDelta, runtimeOptions);
        break;
      }

      case ENEMY_STATES.INVESTIGATE: {
        if (!isHidden && perception.canSee) {
          const gainRate = this.config.detectionDelay > 0 ? 1 / this.config.detectionDelay : 10;
          this.awareness = Math.min(1, this.awareness + gainRate * scaledDelta);
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          if (this.awareness >= 0.45 || perception.spotCompromised) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.loseSightTimer = this.config.loseSightDuration;
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
            break;
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.16 * scaledDelta);
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : playerContext.playerWorldPos
              ? { ...playerContext.playerWorldPos }
              : null;
          this._needsImmediateRepath = true;
          this.repathCooldown = 0;
        }

        if (!this.investigateTarget) {
          this.state = ENEMY_STATES.SEARCH;
          this.searchTimer = this.config.searchDuration;
          break;
        }

        if (
          this._needsImmediateRepath ||
          this.currentPathWaypoints.length === 0 ||
          this.repathCooldown <= 0
        ) {
          const didRepath = this._tryNavigateToCell(this.investigateTarget, {
            runtimeOptions,
            urgent: this._needsImmediateRepath,
            targetWorldPos: this._lastHeardWorldPos || this.lastKnownPlayerPos,
          });
          if (didRepath) {
            this.repathCooldown = 0.65;
            this._needsImmediateRepath = false;
          }
        }

        const moveRes = this._stepMovementAndAnimate(
          this.config.investigateSpeed,
          scaledDelta,
          runtimeOptions
        );
        if (moveRes.arrived) {
          this.state = ENEMY_STATES.SEARCH;
          this.searchTimer = this.config.searchDuration;
          this.currentPathWaypoints = [];
          this.currentPathIndex = 0;
        }
        break;
      }

      case ENEMY_STATES.SEARCH: {
        this.isMovingThisFrame = false;
        this.searchTimer = Math.max(0, this.searchTimer - scaledDelta);

        if (!isHidden && perception.canSee) {
          this.awareness = 1.0;
          this.loseSightTimer = this.config.loseSightDuration;
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          this.state = ENEMY_STATES.CHASE;
          this.repathCooldown = 0;
          this._needsImmediateRepath = true;
          break;
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : null;
          this.state = ENEMY_STATES.INVESTIGATE;
          this._needsImmediateRepath = true;
          break;
        }

        // Active sweep scan while searching
        const sweepDir = Math.sin(this.hoverPhase * 1.45);
        this.yaw += sweepDir * (this.config.turnSpeed * 0.32) * scaledDelta;
        if (this.mesh) {
          this.mesh.rotation.y = this.yaw;
          const head = this.mesh.userData?.rig?.headPivot;
          if (head && this.type === ENEMY_TYPES.PHANTOM) {
            head.rotation.y = Math.sin(this.hoverPhase * 2.2) * 0.72;
          }
        }
        this._dampLimbs(scaledDelta);

        if (this.searchTimer <= 0) {
          this.awareness = 0;
          this.lastKnownPlayerPos = null;
          this.lastKnownPlayerCell = null;
          this.investigateTarget = null;
          this.state = ENEMY_STATES.PATROL;
          this._needsImmediateRepath = true;
        }
        break;
      }

      case ENEMY_STATES.IDLE: {
        this.isMovingThisFrame = false;
        this.idleTimer = Math.max(0, this.idleTimer - scaledDelta);
        this._dampLimbs(scaledDelta);

        if (!isHidden && perception.canSee) {
          const gainRate = this.config.detectionDelay > 0 ? 1 / this.config.detectionDelay : 10;
          this.awareness = Math.min(1, this.awareness + gainRate * scaledDelta);
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          if (this.awareness >= 0.75 || perception.spotCompromised) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.loseSightTimer = this.config.loseSightDuration;
            this._needsImmediateRepath = true;
            break;
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.25 * scaledDelta);
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : null;
          this.state = ENEMY_STATES.INVESTIGATE;
          this._needsImmediateRepath = true;
          break;
        }

        if (this.idleTimer <= 0) {
          if (this.patrolRoute.length > 0) {
            this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length;
          }
          this.state = ENEMY_STATES.PATROL;
          this._needsImmediateRepath = true;
        }
        break;
      }

      case ENEMY_STATES.PATROL:
      default: {
        if (!isHidden && perception.canSee) {
          const gainRate = this.config.detectionDelay > 0 ? 1 / this.config.detectionDelay : 10;
          this.awareness = Math.min(1, this.awareness + gainRate * scaledDelta);
          this.lastKnownPlayerPos = { ...playerContext.playerWorldPos };
          this.lastKnownPlayerCell = playerContext.playerGridCell
            ? { ...playerContext.playerGridCell }
            : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze);
          if (
            this.awareness >= 1.0 ||
            perception.spotCompromised ||
            distToPlayer <= (this.config.closeProximityRange || 1.65)
          ) {
            this.state = ENEMY_STATES.CHASE;
            this.awareness = 1.0;
            this.loseSightTimer = this.config.loseSightDuration;
            this.repathCooldown = 0;
            this._needsImmediateRepath = true;
            break;
          }
        } else {
          this.awareness = Math.max(0, this.awareness - 0.22 * scaledDelta);
        }

        if (this._isFreshHeardSound(playerContext, perception)) {
          this._recordInvestigatedSound(playerContext, perception);
          this.investigateTarget = perception.heardCell;
          this._lastHeardWorldPos = playerContext.soundEvent?.position
            ? { ...playerContext.soundEvent.position }
            : null;
          this.state = ENEMY_STATES.INVESTIGATE;
          this._needsImmediateRepath = true;
          break;
        }

        const patrolGoal = this._pickPatrolDestination();
        if (
          patrolGoal &&
          (this._needsImmediateRepath ||
            this.currentPathWaypoints.length === 0 ||
            this.repathCooldown <= 0)
        ) {
          const didRepath = this._tryNavigateToCell(patrolGoal, {
            runtimeOptions,
            urgent: this._needsImmediateRepath,
          });
          if (didRepath) {
            this.repathCooldown = 0.85;
            this._needsImmediateRepath = false;
          }
        }

        const moveRes = this._stepMovementAndAnimate(
          this.config.patrolSpeed,
          scaledDelta,
          runtimeOptions
        );
        if (moveRes.arrived) {
          this.state = ENEMY_STATES.IDLE;
          this.idleTimer = this.config.idleDuration || 1.5;
        }
        break;
      }
    }

    if (this.mesh) {
      updateEnemyVisualState(this.mesh, this.state, {
        incapacitated: false,
        stunned: this.isStunned,
        slowed: timeSlowedFlag,
      });
    }

    return {
      attackHit,
      recoveredFromIncapacitation: false,
      enemyId: this.id,
      state: this.state,
      enemyType: this.type,
      worldPos: { ...this.worldPos },
      isStunned: this.isStunned,
      isTimeSlowed: timeSlowedFlag,
      speedMultiplier: effectiveSpeedMult,
      isWatchersEyeRevealed: this.isWatchersEyeRevealed,
    };
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this.mesh) {
      disposeEnemy(this.mesh);
      this.mesh = null;
    }
    this.currentPathWaypoints = [];
    this.maze = null;
  }
}

export default EnemyAgent;
