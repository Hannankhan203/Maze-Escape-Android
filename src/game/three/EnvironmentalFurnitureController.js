import * as THREE from 'three';
import { PROP_TYPES } from '../generation/environmentalPropPlacement';
import { PLAYER_RADIUS } from '../world/worldCoords';
import {
  COLLIDER_KIND_OBB,
  obbOverlapsCircleXZ,
  overlapsAnyOtherPropColliderOBB,
  overlapsNearbyPilasterOBB,
  registerDynamicCollider,
  setStaticPropCollidersEnabledByOwner,
  unregisterDynamicCollider,
  updateDynamicCollider,
  validatePropColliderPlacement,
} from '../world/propCollision';
import { resolveBrokenChairTipSequenceData } from './buildEnvironmentalProps';
import { DEFAULT_RENDER_QUALITY_PRESET, normalizeQualityPreset } from './renderConfig';

/**
 * Ambient & structural furniture animation controller for THE ABYSS Android
 * (P01: Core Environmental Props #1–12).
 *
 * Drives subtle, infrequent, deterministic animations for eligible instances of:
 * - `desk_broken` (drawer creep, damaged-corner tabletop settle, paper flutter)
 * - `chair_broken` (gentle wobble, clearance-validated one-time tip-over + dynamic OBB)
 * - `chair_overturned` (gentle floor rock, clearance-validated one-time settle + dynamic OBB)
 * - `filing_cabinet` (drawer rail creep, crooked drawer settle, micro panel vibrate)
 * - `storage_locker` (open door hinge drift / settle rattle / hanging micro-sway)
 * - `storage_shelf` (loose on-shelf cargo rattle)
 * - `industrial_barrel` (thermal hull creak shudder, occasional leak drip cue)
 *
 * Strictly zero per-frame heap allocations, proximity-gated (`<= 15m`),
 * respects `paused`, `reducedMotion`, `particlesEnabled`, and `qualityPreset`,
 * and cleans up all dynamic colliders & particle resources on `reset()`/`dispose()`.
 */

const MAX_ACTIVE_DISTANCE = 15.0;
const MAX_ACTIVE_DISTANCE_SQ = MAX_ACTIVE_DISTANCE * MAX_ACTIVE_DISTANCE;
const CLOSE_SILENCE_DISTANCE = 2.0;
const MAX_PARTICLES = 16;
const MIN_CORRIDOR_PASSAGE = 1.9;

// Pre-allocated scratch math objects (zero per-frame heap allocations)
const _scratchVecA = new THREE.Vector3();
const _scratchScale = new THREE.Vector3(1, 1, 1);
const _scratchQuatA = new THREE.Quaternion();
const _scratchIdentityQuat = new THREE.Quaternion();
const _scratchEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _scratchMatDelta = new THREE.Matrix4();
const _scratchMatLocal = new THREE.Matrix4();
const _scratchMatWorld = new THREE.Matrix4();
const _scratchMatPivotA = new THREE.Matrix4();
const _scratchMatPivotB = new THREE.Matrix4();
const _scratchColor = new THREE.Color();
const _scratchWorldPos = { x: 0, y: 0.45, z: 0 };
const _scratchCuePayload = {
  cue: '',
  propId: '',
  propType: '',
  worldPos: _scratchWorldPos,
  distance: 0,
  intensity: 0.5,
  impactDelaySec: 0,
};
const _scratchFinalColliderSpec = {
  id: '',
  ownerId: '',
  propId: '',
  propType: 'chair_overturned',
  category: 'furniture',
  kind: COLLIDER_KIND_OBB,
  row: 0,
  col: 0,
  cx: 0,
  cz: 0,
  halfW: 0.4,
  halfD: 0.21,
  yaw: 0,
  blocksVision: false,
};
const _scratchDynPatch = {
  cx: 0,
  cz: 0,
  halfW: 0.4,
  halfD: 0.21,
  yaw: 0,
  propType: 'chair_overturned',
};

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hashStringToUnitFloat(input) {
  const str = String(input || '');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100000) / 100000;
}

function resolveAxisTiltsForDeskCorner(damagedCorner) {
  if (damagedCorner === 'FL') return { tx: 0.014, tz: 0.017 };
  if (damagedCorner === 'FR') return { tx: 0.014, tz: -0.017 };
  if (damagedCorner === 'BL') return { tx: -0.013, tz: 0.016 };
  if (damagedCorner === 'BR') return { tx: -0.013, tz: -0.016 };
  return { tx: 0.012, tz: -0.014 };
}

function sampleLiftCurve(keys, t) {
  if (!Array.isArray(keys) || keys.length === 0) return 0;
  if (keys.length === 1) return keys[0];
  const scaled = clamp(t, 0, 1) * (keys.length - 1);
  const idx = Math.min(keys.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  return keys[idx] + (keys[idx + 1] - keys[idx]) * frac;
}

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function easeInOutQuad(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) * 0.5;
}

function resolveBudgetMultiplier(qualityPreset) {
  const preset = normalizeQualityPreset(qualityPreset);
  if (preset === 'performance') return 0.55;
  if (preset === 'balanced') return 0.85;
  return 1.0;
}

export class EnvironmentalFurnitureController {
  constructor(options = {}) {
    this.isDisposed = false;
    this.isPaused = false;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.particlesEnabled = options.particlesEnabled !== false;
    this.qualityPreset = normalizeQualityPreset(
      options.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
    );

    this._root = options.root || null;
    this._maze = null;
    this._propCollisionIndex = options.propCollisionIndex || null;
    this._onFurnitureCue =
      typeof options.onFurnitureCue === 'function'
        ? options.onFurnitureCue
        : null;

    this._desks = [];
    this._chairs = [];
    this._overturnedChairs = [];
    this._cabinets = [];
    this._lockers = [];
    this._shelves = [];
    this._barrels = [];
    this._allTargets = [];
    this._dynamicColliderIds = [];
    this._disabledOwnerIds = [];
    this._elapsedSec = 0;

    // Pre-allocated tiny dust/splinter InstancedMesh pool (max 16 particles)
    this._particleGeometry = null;
    this._particleMaterial = null;
    this._particleMesh = null;
    this._particleNextSlot = 0;
    this._activeParticleCount = 0;
    this._particleSlots = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      sx: 0.02,
      sy: 0.02,
      sz: 0.02,
      life: 0,
      maxLife: 0.55,
      gravity: 0,
    }));

    if (options.maze && options.propsGroup) {
      this.setMaze(options.maze, options.propsGroup, {
        propCollisionIndex: this._propCollisionIndex,
        reducedMotion: this.reducedMotion,
        particlesEnabled: this.particlesEnabled,
        qualityPreset: this.qualityPreset,
      });
    }
  }

  setConfig({ reducedMotion, particlesEnabled, qualityPreset, paused } = {}) {
    if (typeof reducedMotion === 'boolean') {
      this.reducedMotion = reducedMotion;
      if (reducedMotion) {
        this._clearParticles();
      }
    }
    if (typeof particlesEnabled === 'boolean') {
      this.particlesEnabled = particlesEnabled;
      if (!particlesEnabled) {
        this._clearParticles();
      }
    }
    if (typeof qualityPreset === 'string' && qualityPreset.length > 0) {
      this.qualityPreset = normalizeQualityPreset(qualityPreset);
      if (this.qualityPreset === 'performance') {
        this._clearParticles();
      }
    }
    if (typeof paused === 'boolean') {
      this.isPaused = paused;
    }
  }

  setOnFurnitureCue(callback) {
    this._onFurnitureCue = typeof callback === 'function' ? callback : null;
  }

  _emitCue(cue, propId, propType, wx, wy, wz, distance, intensity = 0.5, impactDelaySec = 0) {
    if (!this._onFurnitureCue || this.isDisposed) return;
    _scratchWorldPos.x = wx;
    _scratchWorldPos.y = wy;
    _scratchWorldPos.z = wz;
    _scratchCuePayload.cue = cue;
    _scratchCuePayload.propId = propId;
    _scratchCuePayload.propType = propType;
    _scratchCuePayload.worldPos = _scratchWorldPos;
    _scratchCuePayload.distance = distance;
    _scratchCuePayload.intensity = intensity;
    _scratchCuePayload.impactDelaySec = impactDelaySec;
    try {
      this._onFurnitureCue(_scratchCuePayload);
    } catch {
      // Never allow audio/haptic callback failures to disrupt frame updates.
    }
  }

  _ensureParticlePoolMounted(parent) {
    if (!parent || this.isDisposed) return;
    if (!this._particleGeometry) {
      this._particleGeometry = new THREE.BoxGeometry(1, 1, 1);
    }
    if (!this._particleMaterial) {
      this._particleMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
    }
    if (!this._particleMesh) {
      const mesh = new THREE.InstancedMesh(
        this._particleGeometry,
        this._particleMaterial,
        MAX_PARTICLES
      );
      mesh.name = 'environmental-furniture-particles';
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      _scratchMatDelta.makeScale(0, 0, 0);
      for (let i = 0; i < MAX_PARTICLES; i += 1) {
        mesh.setMatrixAt(i, _scratchMatDelta);
        _scratchColor.setRGB(0.62, 0.56, 0.48);
        mesh.setColorAt(i, _scratchColor);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
      mesh.visible = false;
      this._particleMesh = mesh;
    }
    if (this._particleMesh.parent !== parent) {
      parent.add(this._particleMesh);
    }
  }

  _clearParticles() {
    this._activeParticleCount = 0;
    this._particleNextSlot = 0;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this._particleSlots[i].active = false;
    }
    if (this._particleMesh) {
      _scratchMatDelta.makeScale(0, 0, 0);
      for (let i = 0; i < MAX_PARTICLES; i += 1) {
        this._particleMesh.setMatrixAt(i, _scratchMatDelta);
      }
      this._particleMesh.instanceMatrix.needsUpdate = true;
      this._particleMesh.visible = false;
    }
  }

  _spawnBurstParticles(wx, wy, wz, count, seedBase, isSplinterHeavy = false) {
    if (
      !this.particlesEnabled ||
      this.reducedMotion ||
      this.qualityPreset === 'performance' ||
      !this._particleMesh ||
      this.isDisposed
    ) {
      return;
    }
    const safeCount = Math.min(6, Math.max(1, count | 0));
    for (let i = 0; i < safeCount; i += 1) {
      const slotIdx = this._particleNextSlot;
      this._particleNextSlot = (this._particleNextSlot + 1) % MAX_PARTICLES;
      const slot = this._particleSlots[slotIdx];
      const h1 = hashStringToUnitFloat(`${seedBase}:p:${i}:a`);
      const h2 = hashStringToUnitFloat(`${seedBase}:p:${i}:b`);
      const h3 = hashStringToUnitFloat(`${seedBase}:p:${i}:c`);
      const isSplinter = isSplinterHeavy ? i % 2 === 0 : i % 3 === 0;

      if (!slot.active) {
        this._activeParticleCount += 1;
      }
      slot.active = true;
      slot.x = wx + (h1 - 0.5) * 0.26;
      slot.y = Math.max(0.03, wy + h2 * 0.14);
      slot.z = wz + (h3 - 0.5) * 0.26;
      const angle = h1 * Math.PI * 2;
      const speed = isSplinter ? 0.5 + h2 * 0.55 : 0.16 + h2 * 0.24;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = isSplinter ? 0.78 + h3 * 0.65 : 0.22 + h3 * 0.3;
      slot.vz = Math.sin(angle) * speed;
      slot.rx = h1 * 3.1;
      slot.ry = h2 * 3.1;
      slot.rz = h3 * 3.1;
      slot.vrx = isSplinter ? (h1 - 0.5) * 7.2 : (h1 - 0.5) * 2.0;
      slot.vry = isSplinter ? (h2 - 0.5) * 6.4 : (h2 - 0.5) * 1.6;
      slot.vrz = isSplinter ? (h3 - 0.5) * 7.2 : (h3 - 0.5) * 2.0;

      if (isSplinter) {
        slot.sx = 0.015 + h1 * 0.012;
        slot.sy = 0.008 + h2 * 0.006;
        slot.sz = 0.044 + h3 * 0.036;
        slot.gravity = 5.2;
        slot.maxLife = 0.5 + h2 * 0.24;
        _scratchColor.setRGB(0.45 + h1 * 0.12, 0.34 + h2 * 0.09, 0.24 + h3 * 0.07);
      } else {
        const puffSize = 0.03 + h2 * 0.028;
        slot.sx = puffSize;
        slot.sy = puffSize;
        slot.sz = puffSize;
        slot.gravity = 0.42;
        slot.maxLife = 0.58 + h3 * 0.3;
        _scratchColor.setRGB(0.65, 0.61, 0.55);
      }
      slot.life = 0;
      this._particleMesh.setColorAt(slotIdx, _scratchColor);
    }

    if (this._particleMesh.instanceColor) {
      this._particleMesh.instanceColor.needsUpdate = true;
    }
    this._particleMesh.visible = true;
  }

  _updateParticles(delta) {
    if (!this._particleMesh || this._activeParticleCount <= 0) return;
    if (!this.particlesEnabled || this.reducedMotion) {
      this._clearParticles();
      return;
    }

    let anyDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const slot = this._particleSlots[i];
      if (!slot.active) continue;

      slot.life += delta;
      if (slot.life >= slot.maxLife) {
        slot.active = false;
        this._activeParticleCount = Math.max(0, this._activeParticleCount - 1);
        _scratchMatDelta.makeScale(0, 0, 0);
        this._particleMesh.setMatrixAt(i, _scratchMatDelta);
        anyDirty = true;
        continue;
      }

      slot.vy -= slot.gravity * delta;
      slot.x += slot.vx * delta;
      slot.y += slot.vy * delta;
      slot.z += slot.vz * delta;
      if (slot.y < 0.012) {
        slot.y = 0.012;
        slot.vy = 0;
        slot.vx *= 0.6;
        slot.vz *= 0.6;
        slot.vrx *= 0.4;
        slot.vry *= 0.4;
        slot.vrz *= 0.4;
      }
      slot.rx += slot.vrx * delta;
      slot.ry += slot.vry * delta;
      slot.rz += slot.vrz * delta;

      const progress = slot.life / slot.maxLife;
      const fadeScale =
        progress > 0.6 ? Math.max(0.01, (1 - progress) / 0.4) : 1.0;
      _scratchEuler.set(slot.rx, slot.ry, slot.rz, 'XYZ');
      _scratchQuatA.setFromEuler(_scratchEuler);
      _scratchVecA.set(slot.x, slot.y, slot.z);
      _scratchScale.set(
        slot.sx * fadeScale,
        slot.sy * fadeScale,
        slot.sz * fadeScale
      );
      _scratchMatDelta.compose(_scratchVecA, _scratchQuatA, _scratchScale);
      this._particleMesh.setMatrixAt(i, _scratchMatDelta);
      anyDirty = true;
    }

    if (anyDirty) {
      this._particleMesh.instanceMatrix.needsUpdate = true;
    }
    if (this._activeParticleCount <= 0) {
      this._particleMesh.visible = false;
    }
  }

  _restorePartListToBase(parts) {
    if (!Array.isArray(parts)) return;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part?.instancedMesh || !part.baseWorldMatrix) continue;
      part.instancedMesh.setMatrixAt(part.instanceIndex, part.baseWorldMatrix);
      part.instancedMesh.instanceMatrix.needsUpdate = true;
    }
  }

  _applyDeltaToParts(target, parts, deltaMat) {
    if (!target?.baseWorldMatrix || !Array.isArray(parts)) return;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part?.instancedMesh) continue;
      _scratchMatLocal.multiplyMatrices(deltaMat, part.baseLocalMatrix);
      _scratchMatWorld.multiplyMatrices(target.baseWorldMatrix, _scratchMatLocal);
      part.instancedMesh.setMatrixAt(part.instanceIndex, _scratchMatWorld);
      part.instancedMesh.instanceMatrix.needsUpdate = true;
    }
  }

  _applyPivotRotationToParts(target, parts, pivotX, pivotY, pivotZ, rx, ry, rz) {
    _scratchMatPivotA.makeTranslation(pivotX, pivotY, pivotZ);
    _scratchEuler.set(rx, ry, rz, 'XYZ');
    _scratchQuatA.setFromEuler(_scratchEuler);
    _scratchMatDelta.makeRotationFromQuaternion(_scratchQuatA);
    _scratchMatPivotB.makeTranslation(-pivotX, -pivotY, -pivotZ);
    _scratchMatDelta.premultiply(_scratchMatPivotA).multiply(_scratchMatPivotB);
    this._applyDeltaToParts(target, parts, _scratchMatDelta);
  }

  _releaseDynamicColliders() {
    if (this._propCollisionIndex) {
      for (let i = 0; i < this._dynamicColliderIds.length; i += 1) {
        unregisterDynamicCollider(
          this._propCollisionIndex,
          this._dynamicColliderIds[i]
        );
      }
      for (let i = 0; i < this._disabledOwnerIds.length; i += 1) {
        setStaticPropCollidersEnabledByOwner(
          this._propCollisionIndex,
          this._disabledOwnerIds[i],
          true
        );
      }
    }
    this._dynamicColliderIds.length = 0;
    this._disabledOwnerIds.length = 0;
  }

  /**
   * Restores all animated props to their initial rest poses and restores static
   * colliders (used on level reset / restart without rebuilding scene meshes).
   */
  reset() {
    this._releaseDynamicColliders();
    this._clearParticles();
    this._elapsedSec = 0;

    for (let i = 0; i < this._allTargets.length; i += 1) {
      this._restorePartListToBase(this._allTargets[i]?.parts);
    }

    for (let i = 0; i < this._desks.length; i += 1) {
      const d = this._desks[i];
      d.settled = false;
      d.settling = false;
      d.settleProgress = 0;
      d.settleDelayTimer = 0;
      d.lastAudioAt = -100;
      d.lastDirtyVal = NaN;
    }

    for (let i = 0; i < this._chairs.length; i += 1) {
      const c = this._chairs[i];
      c.tipState = 'idle';
      c.tipProgress = 0;
      c.tipParticleFired = false;
      c.wobbleSilenceBlend = 1;
      c.wobbleLastAudioAt = -100;
      c.lastVisualZeroed = true;
    }

    for (let i = 0; i < this._overturnedChairs.length; i += 1) {
      const oc = this._overturnedChairs[i];
      oc.settleState = 'idle';
      oc.settleProgress = 0;
      oc.settleParticleFired = false;
      oc.rockSilenceBlend = 1;
      oc.lastAudioAt = -100;
      oc.lastVisualZeroed = true;
    }

    for (let i = 0; i < this._cabinets.length; i += 1) {
      const cab = this._cabinets[i];
      cab.settled = false;
      cab.settling = false;
      cab.settleProgress = 0;
      cab.settleDelayTimer = 0;
      cab.burstProgress = -1;
      cab.silenceBlend = 1;
      cab.lastAudioAt = -100;
      cab.lastDirtyVal = NaN;
      cab.lastVisualZeroed = true;
    }

    for (let i = 0; i < this._lockers.length; i += 1) {
      const lk = this._lockers[i];
      lk.burstProgress = -1;
      lk.silenceBlend = 1;
      lk.lastAudioAt = -100;
      lk.lastDirtyVal = NaN;
      lk.lastVisualZeroed = true;
    }

    for (let i = 0; i < this._shelves.length; i += 1) {
      const sh = this._shelves[i];
      sh.burstProgress = -1;
      sh.silenceBlend = 1;
      sh.lastAudioAt = -100;
      sh.lastVisualZeroed = true;
    }

    for (let i = 0; i < this._barrels.length; i += 1) {
      const br = this._barrels[i];
      br.burstProgress = -1;
      br.silenceBlend = 1;
      br.lastAudioAt = -100;
      br.lastVisualZeroed = true;
    }
  }

  /**
   * Indexes all animatable P01 environmental props from `propsGroup` with
   * deterministic, strictly budgeted roles.
   */
  setMaze(maze, propsGroup = null, options = null) {
    this._releaseDynamicColliders();
    this._clearParticles();
    this._elapsedSec = 0;
    this._desks.length = 0;
    this._chairs.length = 0;
    this._overturnedChairs.length = 0;
    this._cabinets.length = 0;
    this._lockers.length = 0;
    this._shelves.length = 0;
    this._barrels.length = 0;
    this._allTargets = [];

    this._maze = maze || null;
    if (options && typeof options === 'object') {
      if ('propCollisionIndex' in options) {
        this._propCollisionIndex = options.propCollisionIndex || null;
      }
      if ('reducedMotion' in options) {
        this.reducedMotion = Boolean(options.reducedMotion);
      }
      if ('particlesEnabled' in options) {
        this.particlesEnabled = options.particlesEnabled !== false;
      }
      if (typeof options.qualityPreset === 'string' && options.qualityPreset.length > 0) {
        this.qualityPreset = normalizeQualityPreset(options.qualityPreset);
      }
      if (options.root) {
        this._root = options.root;
      }
    }

    if (this._root && maze) {
      this._ensureParticlePoolMounted(this._root);
    }

    const resolvedGroup =
      propsGroup?.userData?.isEnvironmentalProps
        ? propsGroup
        : propsGroup?.userData?.environmentalPropsGroup ||
          propsGroup?.getObjectByName?.('maze-environmental-props') ||
          null;
    const targets = resolvedGroup?.userData?.furnitureAnimTargets;
    if (!maze || !Array.isArray(targets) || targets.length === 0) {
      return this.getSummary();
    }

    this._allTargets = targets;
    const seedPrefix = String(maze?.seed ?? 0);
    const budgetMul = resolveBudgetMultiplier(this.qualityPreset);

    const deskTargets = [];
    const chairTargets = [];
    const overturnedChairTargets = [];
    const cabinetTargets = [];
    const lockerTargets = [];
    const shelfTargets = [];
    const barrelTargets = [];

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      if (!target || !Array.isArray(target.parts) || target.parts.length === 0) {
        continue;
      }
      switch (target.propType) {
        case PROP_TYPES.DESK_BROKEN:
          deskTargets.push(target);
          break;
        case PROP_TYPES.CHAIR_BROKEN:
          chairTargets.push(target);
          break;
        case PROP_TYPES.CHAIR_OVERTURNED:
          overturnedChairTargets.push(target);
          break;
        case PROP_TYPES.FILING_CABINET:
          cabinetTargets.push(target);
          break;
        case PROP_TYPES.STORAGE_LOCKER:
          lockerTargets.push(target);
          break;
        case PROP_TYPES.STORAGE_SHELF:
          shelfTargets.push(target);
          break;
        case PROP_TYPES.INDUSTRIAL_BARREL:
          barrelTargets.push(target);
          break;
        default:
          break;
      }
    }

    // 1. Broken Desks (~20% animated, capped tightly for mobile)
    const maxAnimatedDesks = Math.min(
      Math.max(1, Math.round(6 * budgetMul)),
      deskTargets.length >= 4
        ? Math.max(1, Math.round(deskTargets.length * 0.22 * budgetMul))
        : Math.min(1, deskTargets.length)
    );
    const rankedDesks = deskTargets
      .map((target) => {
        const meta = target.meta || {};
        const drawerState = meta.drawerState || 'closed';
        const drawerParts = [];
        const upperAssemblyParts = [];
        const paperParts = [];
        const folderParts = [];

        for (let p = 0; p < target.parts.length; p += 1) {
          const part = target.parts[p];
          if (!part.instancedMesh) continue;
          if (part.name === 'desk-drawer' || part.name === 'desk-hardware') {
            drawerParts.push(part);
            upperAssemblyParts.push(part);
          } else if (part.name === 'desk-paper') {
            if (paperParts.length < 2) paperParts.push(part);
            upperAssemblyParts.push(part);
          } else if (part.name === 'desk-folder') {
            if (folderParts.length < 1) folderParts.push(part);
            upperAssemblyParts.push(part);
          } else if (part.name === 'desk-top') {
            upperAssemblyParts.push(part);
          }
        }

        const canSlideDrawer =
          drawerParts.length > 0 &&
          (drawerState === 'closed' ||
            drawerState === 'ajar' ||
            drawerState === 'slightly_open' ||
            drawerState === 'half_open');
        const canSettleTop =
          upperAssemblyParts.length > 0 &&
          Boolean(meta.damagedCorner && meta.damagedCorner !== 'none');
        const canFlutterPaper = paperParts.length > 0 || folderParts.length > 0;

        return {
          target,
          meta,
          drawerState,
          drawerParts,
          upperAssemblyParts,
          paperParts,
          folderParts,
          canSlideDrawer,
          canSettleTop,
          canFlutterPaper,
          rankScore: hashStringToUnitFloat(`${seedPrefix}:deskRank:${target.propId}`),
          roleRoll: hashStringToUnitFloat(`${seedPrefix}:deskRole:${target.propId}`),
        };
      })
      .filter((e) => e.canSlideDrawer || e.canSettleTop || e.canFlutterPaper)
      .sort((a, b) => a.rankScore - b.rankScore);

    const deskBudget = Math.min(maxAnimatedDesks, rankedDesks.length);
    for (let i = 0; i < deskBudget; i += 1) {
      const entry = rankedDesks[i];
      const { target, meta, drawerState, roleRoll } = entry;
      let behavior = null;
      if (roleRoll < 0.42 && entry.canSlideDrawer) {
        behavior = 'drawer';
      } else if (roleRoll < 0.7 && entry.canSettleTop) {
        behavior = 'tabletop_settle';
      } else if (entry.canFlutterPaper) {
        behavior = 'paper_flutter';
      } else if (entry.canSlideDrawer) {
        behavior = 'drawer';
      } else if (entry.canSettleTop) {
        behavior = 'tabletop_settle';
      }
      if (!behavior) continue;

      const phase =
        hashStringToUnitFloat(`${seedPrefix}:deskPhase:${target.propId}`) *
        Math.PI *
        2;
      const { tx, tz } = resolveAxisTiltsForDeskCorner(meta.damagedCorner);
      const slideRange =
        drawerState === 'closed' || drawerState === 'ajar'
          ? { min: 0.0, max: 0.03 }
          : drawerState === 'slightly_open'
            ? { min: -0.024, max: 0.01 }
            : { min: -0.036, max: 0.0 };

      this._desks.push({
        propId: target.propId,
        target,
        behavior,
        worldX: target.worldPos[0],
        worldZ: target.worldPos[2],
        drawerParts: entry.drawerParts,
        upperAssemblyParts: entry.upperAssemblyParts,
        paperParts: entry.paperParts,
        folderParts: entry.folderParts,
        phase,
        freqHz:
          0.22 + hashStringToUnitFloat(`${seedPrefix}:df:${target.propId}`) * 0.14,
        tiltSign: phase > Math.PI ? 1 : -1,
        slideMin: slideRange.min,
        slideMax: slideRange.max,
        settleTiltX: tx,
        settleTiltZ: tz,
        settled: false,
        settling: false,
        settleProgress: 0,
        settleDelay: 0.18 + (phase / (Math.PI * 2)) * 0.42,
        settleDelayTimer: 0,
        lastAudioAt: -100,
        nextAudioDelay: 2.5 + (phase / (Math.PI * 2)) * 4.5,
        lastDirtyVal: NaN,
      });
    }

    // 2. Broken Chairs (~12% wobble + ~6% one-time tip-over)
    const maxTotalActiveChairs = Math.min(
      Math.max(1, Math.round(6 * budgetMul)),
      chairTargets.length >= 6
        ? Math.max(1, Math.round(chairTargets.length * 0.18 * budgetMul))
        : Math.min(1, chairTargets.length)
    );
    const maxTipChairs =
      chairTargets.length >= 10
        ? Math.min(3, Math.max(1, Math.round(chairTargets.length * 0.06)))
        : chairTargets.length > 0
          ? 1
          : 0;

    const chairCandidates = [];
    for (let i = 0; i < chairTargets.length; i += 1) {
      const target = chairTargets[i];
      const meta = target.meta || {};
      const tipFinalShape =
        meta.tipOver?.finalShape ||
        (Array.isArray(meta.tipOver?.finalShapes) ? meta.tipOver.finalShapes[0] : null);
      const tipEligible = Boolean(
        meta.tipOver?.eligible === true && tipFinalShape
      );
      const wobbleEligible = Boolean(
        meta.stabilityProfile === 'wobble' ||
          (meta.wobbleConfig?.eligible === true &&
            meta.stabilityProfile !== 'stable' &&
            meta.stabilityProfile !== 'static')
      );
      if (!tipEligible && !wobbleEligible) continue;

      const bodyParts = [];
      for (let p = 0; p < target.parts.length; p += 1) {
        const part = target.parts[p];
        if (!part.instancedMesh) continue;
        // Detached floor leg stays on the ground
        if (part.name === 'chair-body') {
          bodyParts.push(part);
        }
      }
      if (bodyParts.length === 0) continue;

      chairCandidates.push({
        target,
        meta,
        tipEligible,
        wobbleEligible,
        tipFinalShape,
        bodyParts,
        tipRank: hashStringToUnitFloat(`${seedPrefix}:chairTipRank:${target.propId}`),
        wobbleRank: hashStringToUnitFloat(
          `${seedPrefix}:chairWobbleRank:${target.propId}`
        ),
      });
    }

    const assignedChairIds = new Set();
    let tipChairCount = 0;
    let wobbleChairCount = 0;

    const registerChairEntry = (candidate, behavior) => {
      const { target, meta, bodyParts, tipFinalShape } = candidate;
      const scale = target.scale > 0 ? target.scale : 1;
      const yaw = target.rotationYaw || 0;
      const phase =
        hashStringToUnitFloat(`${seedPrefix}:chairPhase:${target.propId}`) *
        Math.PI *
        2;
      const initialShape =
        meta.tipOver?.initialShape ||
        (Array.isArray(meta.shapes) && meta.shapes.length > 0
          ? meta.shapes[0]
          : { kind: 'obb', x: 0, z: 0.02, halfW: 0.215, halfD: 0.23, yaw: 0 });

      let tipSeq = null;
      let finalShape = null;
      if (behavior === 'tip_over') {
        tipSeq = resolveBrokenChairTipSequenceData(meta);
        finalShape = tipFinalShape;
        tipChairCount += 1;
      } else {
        wobbleChairCount += 1;
      }

      assignedChairIds.add(target.propId);
      this._chairs.push({
        propId: target.propId,
        target,
        meta,
        behavior,
        row: target.row,
        col: target.col,
        worldX: target.worldPos[0],
        worldZ: target.worldPos[2],
        rotationYaw: yaw,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        scale,
        bodyParts,
        phase,
        wobbleAmp: Math.min(
          0.026,
          Number(meta.wobbleConfig?.ampRad ?? meta.wobbleConfig?.amplitudeRad) ||
            0.021
        ),
        wobbleFreqHz: clamp(
          Number(meta.wobbleConfig?.freqHz ?? meta.wobbleConfig?.frequencyHz) ||
            1.85,
          1.2,
          2.8
        ),
        wobbleAxis: meta.wobbleConfig?.axis || 'diagonal',
        wobbleSilenceBlend: 1,
        wobbleLastAudioAt: -100,
        wobbleNextAudioDelay: 2.5 + (phase / (Math.PI * 2)) * 5.0,
        tipSeq,
        initialShape,
        finalShape,
        tipState: 'idle',
        tipProgress: 0,
        tipDurationSec: 0.56,
        tipColliderId: `furniture-tip:${target.propId}`,
        tipParticleFired: false,
        lastVisualZeroed: true,
      });
    };

    const tipCandidates = chairCandidates
      .filter((c) => c.tipEligible)
      .sort((a, b) => a.tipRank - b.tipRank);
    for (let i = 0; i < tipCandidates.length; i += 1) {
      if (tipChairCount >= maxTipChairs || tipChairCount >= maxTotalActiveChairs) {
        break;
      }
      registerChairEntry(tipCandidates[i], 'tip_over');
    }

    const maxWobbleChairs = Math.min(
      Math.max(0, maxTotalActiveChairs - tipChairCount),
      chairTargets.length >= 6
        ? Math.max(1, Math.round(chairTargets.length * 0.12 * budgetMul))
        : tipChairCount === 0 && chairTargets.length > 0
          ? 1
          : 0
    );
    const wobbleCandidates = chairCandidates
      .filter((c) => c.wobbleEligible && !assignedChairIds.has(c.target.propId))
      .sort((a, b) => a.wobbleRank - b.wobbleRank);
    for (let i = 0; i < wobbleCandidates.length; i += 1) {
      if (wobbleChairCount >= maxWobbleChairs) break;
      registerChairEntry(wobbleCandidates[i], 'wobble');
    }

    // 3. Overturned Chairs (<=10% rock, <=5% one-time settle)
    const maxTotalActiveOverturned = Math.min(
      Math.max(1, Math.round(4 * budgetMul)),
      overturnedChairTargets.length >= 4
        ? Math.max(1, Math.floor(overturnedChairTargets.length * 0.15))
        : Math.min(1, overturnedChairTargets.length)
    );
    const maxSettleOverturned =
      overturnedChairTargets.length >= 8
        ? Math.min(2, Math.max(1, Math.floor(overturnedChairTargets.length * 0.06)))
        : overturnedChairTargets.length > 0
          ? 1
          : 0;

    const overturnedCandidates = [];
    for (let i = 0; i < overturnedChairTargets.length; i += 1) {
      const target = overturnedChairTargets[i];
      const meta = target.meta || {};
      const slipCfg = meta.slipConfig || null;
      const slipFinalShape =
        slipCfg?.finalShape ||
        (Array.isArray(slipCfg?.finalShapes) ? slipCfg.finalShapes[0] : null);
      const slipLocalDx = Number.isFinite(slipCfg?.localDx)
        ? slipCfg.localDx
        : (Array.isArray(slipCfg?.direction) ? Number(slipCfg.direction[0]) || 0 : 0) *
          (Number(slipCfg?.distance) || 0);
      const slipLocalDz = Number.isFinite(slipCfg?.localDz)
        ? slipCfg.localDz
        : (Array.isArray(slipCfg?.direction) ? Number(slipCfg.direction[1]) || 0 : 0) *
          (Number(slipCfg?.distance) || 0);
      const slipDist = Math.hypot(slipLocalDx, slipLocalDz);
      const settleEligible = Boolean(
        meta.stabilityProfile === 'fallen_unstable_settle' &&
          slipCfg?.eligible === true &&
          slipFinalShape &&
          slipDist > 0.005 &&
          slipDist <= 0.18
      );
      const rockEligible = Boolean(meta.stabilityProfile === 'fallen_rocking');
      if (!settleEligible && !rockEligible) continue;

      const bodyParts = [];
      for (let p = 0; p < target.parts.length; p += 1) {
        const part = target.parts[p];
        if (!part.instancedMesh) continue;
        if (part.name === 'chair-overturned-body') {
          bodyParts.push(part);
        }
      }
      if (bodyParts.length === 0) continue;

      overturnedCandidates.push({
        target,
        meta,
        settleEligible,
        rockEligible,
        slipFinalShape,
        slipLocalDx,
        slipLocalDz,
        bodyParts,
        settleRank: hashStringToUnitFloat(
          `${seedPrefix}:ovtSettleRank:${target.propId}`
        ),
        rockRank: hashStringToUnitFloat(
          `${seedPrefix}:ovtRockRank:${target.propId}`
        ),
      });
    }

    const assignedOverturnedIds = new Set();
    let settleOverturnedCount = 0;
    let rockingOverturnedCount = 0;

    const registerOverturnedEntry = (candidate, behavior) => {
      const { target, meta, bodyParts, slipFinalShape, slipLocalDx, slipLocalDz } =
        candidate;
      const scale = target.scale > 0 ? target.scale : 1;
      const yaw = target.rotationYaw || 0;
      const phase =
        hashStringToUnitFloat(`${seedPrefix}:ovtPhase:${target.propId}`) *
        Math.PI *
        2;
      const slipCfg = meta.slipConfig || null;
      const invScale = scale > 0 ? 1 / scale : 1;

      if (behavior === 'fallen_settle') {
        settleOverturnedCount += 1;
      } else {
        rockingOverturnedCount += 1;
      }

      assignedOverturnedIds.add(target.propId);
      this._overturnedChairs.push({
        propId: target.propId,
        target,
        meta,
        behavior,
        row: target.row,
        col: target.col,
        worldX: target.worldPos[0],
        worldZ: target.worldPos[2],
        rotationYaw: yaw,
        cosYaw: Math.cos(yaw),
        sinYaw: Math.sin(yaw),
        scale,
        bodyParts,
        phase,
        rockAxis: meta.wobbleConfig?.axis || 'roll',
        rockAmp: Math.min(
          0.016,
          Number(meta.wobbleConfig?.ampRad ?? meta.wobbleConfig?.amplitudeRad) ||
            0.012
        ),
        rockFreqHz: clamp(
          Number(meta.wobbleConfig?.freqHz ?? meta.wobbleConfig?.frequencyHz) ||
            1.3,
          0.95,
          2.1
        ),
        rockSilenceBlend: 1,
        lastAudioAt: -100,
        nextAudioDelay: 3.5 + (phase / (Math.PI * 2)) * 5.0,
        lastVisualZeroed: true,
        initialShape:
          slipCfg?.initialShape ||
          (Array.isArray(meta.shapes) && meta.shapes.length > 0
            ? meta.shapes[0]
            : null),
        finalShape: behavior === 'fallen_settle' ? slipFinalShape : null,
        localDx: slipLocalDx * invScale,
        localDz: slipLocalDz * invScale,
        rotDelta: Number(slipCfg?.rotDelta) || 0,
        settleState: 'idle',
        settleProgress: 0,
        settleDurationSec: 0.34,
        settleColliderId: `furniture-ovt-settle:${target.propId}`,
        settleParticleFired: false,
      });
    };

    const settleCandidates = overturnedCandidates
      .filter((c) => c.settleEligible)
      .sort((a, b) => a.settleRank - b.settleRank);
    for (let i = 0; i < settleCandidates.length; i += 1) {
      if (
        settleOverturnedCount >= maxSettleOverturned ||
        settleOverturnedCount >= maxTotalActiveOverturned
      ) {
        break;
      }
      registerOverturnedEntry(settleCandidates[i], 'fallen_settle');
    }

    const rockCandidates = overturnedCandidates
      .filter((c) => c.rockEligible && !assignedOverturnedIds.has(c.target.propId))
      .sort((a, b) => a.rockRank - b.rockRank);
    for (let i = 0; i < rockCandidates.length; i += 1) {
      if (rockingOverturnedCount + settleOverturnedCount >= maxTotalActiveOverturned) {
        break;
      }
      registerOverturnedEntry(rockCandidates[i], 'fallen_rock');
    }

    // 4. Upright Filing Cabinets (<=10% animated)
    const maxAnimatedCabinets = Math.min(
      Math.max(1, Math.round(3 * budgetMul)),
      cabinetTargets.length >= 6
        ? Math.max(1, Math.floor(cabinetTargets.length * 0.12))
        : cabinetTargets.length >= 2
          ? 1
          : 0
    );
    const rankedCabinets = cabinetTargets
      .map((target) => {
        const meta = target.meta || {};
        const drawerState = meta.drawerState || 'closed';
        const drawerParts = [];
        const bodyParts = [];

        for (let p = 0; p < target.parts.length; p += 1) {
          const part = target.parts[p];
          if (!part.instancedMesh) continue;
          if (part.name === 'cabinet-spilled-papers') continue;
          if (
            part.name === 'cabinet-drawer-anim' ||
            part.name === 'cabinet-drawer-anim-handle' ||
            part.name === 'cabinet-drawer-anim-papers'
          ) {
            drawerParts.push(part);
            bodyParts.push(part);
          } else if (
            part.name === 'cabinet-body' ||
            part.name === 'cabinet-drawers-static' ||
            part.name === 'cabinet-handles'
          ) {
            bodyParts.push(part);
          }
        }
        if (bodyParts.length === 0) return null;

        const canRailCreep =
          drawerParts.length > 0 &&
          drawerState !== 'jammed_crooked' &&
          drawerState !== 'jammed_bottom';
        const canDrawerSettle =
          drawerParts.length > 0 &&
          (drawerState === 'jammed_crooked' ||
            drawerState === 'jammed_bottom' ||
            meta.damagePreset === 'dented_panels' ||
            meta.damagePreset === 'warped_frame') &&
          drawerState !== 'closed' &&
          drawerState !== 'closed_ajar';

        return {
          target,
          meta,
          drawerState,
          drawerParts,
          bodyParts,
          canRailCreep,
          canDrawerSettle,
          rankScore: hashStringToUnitFloat(`${seedPrefix}:cabRank:${target.propId}`),
          roleRoll: hashStringToUnitFloat(`${seedPrefix}:cabRole:${target.propId}`),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rankScore - b.rankScore);

    const cabinetBudget = Math.min(maxAnimatedCabinets, rankedCabinets.length);
    for (let i = 0; i < cabinetBudget; i += 1) {
      const entry = rankedCabinets[i];
      const { target, drawerState, roleRoll } = entry;
      const behavior =
        entry.canDrawerSettle && roleRoll >= 0.65
          ? 'drawer_settle'
          : roleRoll < 0.5 && entry.canRailCreep
            ? 'drawer_rail_creep'
            : 'panel_vibrate';
      const phase =
        hashStringToUnitFloat(`${seedPrefix}:cabPhase:${target.propId}`) *
        Math.PI *
        2;
      const slideRange =
        drawerState === 'closed'
          ? { min: 0.0, max: 0.014 }
          : { min: -0.02, max: 0.0 };

      this._cabinets.push({
        propId: target.propId,
        target,
        behavior,
        worldX: target.worldPos[0],
        worldZ: target.worldPos[2],
        drawerParts: entry.drawerParts,
        bodyParts: entry.bodyParts,
        phase,
        freqHz:
          0.18 + hashStringToUnitFloat(`${seedPrefix}:cabF:${target.propId}`) * 0.1,
        slideMin: slideRange.min,
        slideMax: slideRange.max,
        silenceBlend: 1,
        burstTimer: 3.0 + (phase / (Math.PI * 2)) * 6.0,
        burstProgress: -1,
        burstDurationSec: 0.5,
        settled: false,
        settling: false,
        settleProgress: 0,
        settleDelay: 0.35 + (phase / (Math.PI * 2)) * 0.45,
        settleDelayTimer: 0,
        lastAudioAt: -100,
        nextAudioDelay: 4.5 + (phase / (Math.PI * 2)) * 6.0,
        lastDirtyVal: NaN,
        lastVisualZeroed: true,
      });
    }

    // 5. Upright Storage Lockers (open doors >= 0.2 rad; pivot matches buildEnvironmentalProps.js)
    const maxAnimatedLockers = Math.min(
      Math.max(1, Math.round(3 * budgetMul)),
      lockerTargets.length >= 6
        ? Math.max(1, Math.floor(lockerTargets.length * 0.15))
        : lockerTargets.length >= 2
          ? 1
          : 0
    );
    const rankedLockers = lockerTargets
      .map((target) => {
        const meta = target.meta || {};
        if (meta.doorState === 'both_closed') return null;

        const leftDoorParts = [];
        const rightDoorParts = [];
        for (let p = 0; p < target.parts.length; p += 1) {
          const part = target.parts[p];
          if (!part.instancedMesh) continue;
          if (
            part.name === 'locker-door-left' ||
            part.name === 'locker-door-left-hw'
          ) {
            leftDoorParts.push(part);
          } else if (
            part.name === 'locker-door-right' ||
            part.name === 'locker-door-right-hw'
          ) {
            rightDoorParts.push(part);
          }
        }

        const leftAngle = Number(meta.leftDoorAngle) || 0;
        const rightAngle = Number(meta.rightDoorAngle) || 0;
        const leftOpenValid =
          Boolean(meta.leftDoorPresent) &&
          leftAngle >= 0.2 &&
          leftDoorParts.length > 0;
        const rightOpenValid =
          Boolean(meta.rightDoorPresent) &&
          rightAngle >= 0.2 &&
          rightDoorParts.length > 0;
        if (!leftOpenValid && !rightOpenValid) return null;

        let side = 'left';
        let doorParts = leftDoorParts;
        let isCrooked = Boolean(meta.leftDoorCrooked);
        if (leftOpenValid && rightOpenValid) {
          if (meta.rightDoorCrooked && !meta.leftDoorCrooked) {
            side = 'right';
            doorParts = rightDoorParts;
            isCrooked = true;
          } else if (!meta.leftDoorCrooked && rightAngle > leftAngle) {
            side = 'right';
            doorParts = rightDoorParts;
            isCrooked = Boolean(meta.rightDoorCrooked);
          }
        } else if (rightOpenValid) {
          side = 'right';
          doorParts = rightDoorParts;
          isCrooked = Boolean(meta.rightDoorCrooked);
        }

        return {
          target,
          side,
          doorParts,
          isCrooked,
          rankScore: hashStringToUnitFloat(
            `${seedPrefix}:lockerRank:${target.propId}`
          ),
          roleRoll: hashStringToUnitFloat(
            `${seedPrefix}:lockerRole:${target.propId}`
          ),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rankScore - b.rankScore);

    const lockerBudget = Math.min(maxAnimatedLockers, rankedLockers.length);
    for (let i = 0; i < lockerBudget; i += 1) {
      const entry = rankedLockers[i];
      const behavior = entry.isCrooked
        ? 'hanging_door_micro'
        : entry.roleRoll < 0.45
          ? 'door_settle_rattle'
          : 'door_hinge_drift';
      const phase =
        hashStringToUnitFloat(`${seedPrefix}:lockerPhase:${entry.target.propId}`) *
        Math.PI *
        2;
      // Exact hinge coordinates matching `getStorageLockerDescriptorParts`
      const pivotX = entry.side === 'left' ? -0.39 : 0.39;
      const pivotY = behavior === 'hanging_door_micro' ? 1.68 : 0.08;
      const pivotZ = 0.23;

      this._lockers.push({
        propId: entry.target.propId,
        target: entry.target,
        side: entry.side,
        behavior,
        worldX: entry.target.worldPos[0],
        worldZ: entry.target.worldPos[2],
        doorParts: entry.doorParts,
        pivotX,
        pivotY,
        pivotZ,
        phase,
        freqHz:
          0.14 +
          hashStringToUnitFloat(`${seedPrefix}:lockerF:${entry.target.propId}`) *
            0.08,
        maxAngleRad:
          behavior === 'hanging_door_micro'
            ? 0.01
            : behavior === 'door_settle_rattle'
              ? 0.014
              : 0.019,
        silenceBlend: 1,
        burstTimer: 4.5 + (phase / (Math.PI * 2)) * 7.5,
        burstProgress: -1,
        burstDurationSec: 0.48,
        lastAudioAt: -100,
        nextAudioDelay: 5.5 + (phase / (Math.PI * 2)) * 6.5,
        lastDirtyVal: NaN,
        lastVisualZeroed: true,
      });
    }

    // 6. Upright Storage Shelves (loose cargo micro-rattle only)
    const maxAnimatedShelves = Math.min(
      Math.max(1, Math.round(3 * budgetMul)),
      shelfTargets.length >= 6
        ? Math.max(1, Math.floor(shelfTargets.length * 0.12))
        : shelfTargets.length >= 2
          ? 1
          : 0
    );
    const rankedShelves = shelfTargets
      .map((target) => {
        const looseParts = [];
        for (let p = 0; p < target.parts.length; p += 1) {
          const part = target.parts[p];
          if (part.instancedMesh && part.name === 'shelf-loose-cargo') {
            looseParts.push(part);
          }
        }
        if (looseParts.length === 0) return null;
        return {
          target,
          looseParts,
          rankScore: hashStringToUnitFloat(
            `${seedPrefix}:shelfRank:${target.propId}`
          ),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rankScore - b.rankScore);

    const shelfBudget = Math.min(maxAnimatedShelves, rankedShelves.length);
    for (let i = 0; i < shelfBudget; i += 1) {
      const entry = rankedShelves[i];
      const phase =
        hashStringToUnitFloat(`${seedPrefix}:shelfPhase:${entry.target.propId}`) *
        Math.PI *
        2;
      this._shelves.push({
        propId: entry.target.propId,
        target: entry.target,
        behavior: 'shelf_item_rattle',
        worldX: entry.target.worldPos[0],
        worldZ: entry.target.worldPos[2],
        looseParts: entry.looseParts,
        phase,
        silenceBlend: 1,
        burstTimer: 5.5 + (phase / (Math.PI * 2)) * 8.0,
        burstProgress: -1,
        burstDurationSec: 0.44,
        lastAudioAt: -100,
        nextAudioDelay: 6.5 + (phase / (Math.PI * 2)) * 7.5,
        lastVisualZeroed: true,
      });
    }

    // 7. Upright Industrial Barrels (thermal shudder / leak drip cue)
    const maxAnimatedBarrels = Math.min(
      Math.max(1, Math.round(3 * budgetMul)),
      barrelTargets.length >= 6
        ? Math.max(1, Math.floor(barrelTargets.length * 0.12))
        : barrelTargets.length >= 2
          ? 1
          : 0
    );
    const rankedBarrels = barrelTargets
      .map((target) => {
        const meta = target.meta || {};
        if (meta.isOverturned) return null;
        const hullParts = [];
        for (let p = 0; p < target.parts.length; p += 1) {
          const part = target.parts[p];
          if (
            part.instancedMesh &&
            (part.name === 'barrel-body' || part.name === 'barrel-hoops')
          ) {
            hullParts.push(part);
          }
        }
        if (hullParts.length === 0) return null;
        return {
          target,
          hullParts,
          hasLeak: Boolean(meta.leakage && meta.leakage !== 'none'),
          rankScore: hashStringToUnitFloat(
            `${seedPrefix}:barrelRank:${target.propId}`
          ),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rankScore - b.rankScore);

    const barrelBudget = Math.min(maxAnimatedBarrels, rankedBarrels.length);
    for (let i = 0; i < barrelBudget; i += 1) {
      const entry = rankedBarrels[i];
      const phase =
        hashStringToUnitFloat(
          `${seedPrefix}:barrelPhase:${entry.target.propId}`
        ) *
        Math.PI *
        2;
      this._barrels.push({
        propId: entry.target.propId,
        target: entry.target,
        behavior: entry.hasLeak ? 'barrel_drip' : 'barrel_thermal_shudder',
        worldX: entry.target.worldPos[0],
        worldZ: entry.target.worldPos[2],
        hullParts: entry.hullParts,
        phase,
        silenceBlend: 1,
        burstTimer: 6.0 + (phase / (Math.PI * 2)) * 9.0,
        burstProgress: -1,
        burstDurationSec: 0.36,
        lastAudioAt: -100,
        nextAudioDelay: 7.0 + (phase / (Math.PI * 2)) * 7.5,
        lastVisualZeroed: true,
      });
    }

    return this.getSummary();
  }

  getSummary() {
    let wobbleChairCount = 0;
    let tipChairCount = 0;
    for (let i = 0; i < this._chairs.length; i += 1) {
      if (this._chairs[i].behavior === 'tip_over') tipChairCount += 1;
      else wobbleChairCount += 1;
    }
    let settleOverturnedCount = 0;
    let rockingOverturnedCount = 0;
    for (let i = 0; i < this._overturnedChairs.length; i += 1) {
      if (this._overturnedChairs[i].behavior === 'fallen_settle') {
        settleOverturnedCount += 1;
      } else {
        rockingOverturnedCount += 1;
      }
    }
    return {
      animatedDeskCount: this._desks.length,
      wobbleChairCount,
      tipChairCount,
      rockingOverturnedCount,
      settleOverturnedCount,
      animatedCabinetCount: this._cabinets.length,
      animatedLockerCount: this._lockers.length,
      animatedShelfCount: this._shelves.length,
      animatedBarrelCount: this._barrels.length,
      totalAnimatedTargets:
        this._desks.length +
        this._chairs.length +
        this._overturnedChairs.length +
        this._cabinets.length +
        this._lockers.length +
        this._shelves.length +
        this._barrels.length,
    };
  }

  _canSafelyCommitDynamicObb(
    entry,
    finalShape,
    propType,
    playerX,
    playerZ
  ) {
    if (!finalShape || !this._maze) return false;

    const sx = (Number(finalShape.x) || 0) * entry.scale;
    const sz = (Number(finalShape.z) || 0) * entry.scale;
    const finalCx = entry.worldX + sx * entry.cosYaw + sz * entry.sinYaw;
    const finalCz = entry.worldZ - sx * entry.sinYaw + sz * entry.cosYaw;
    const finalYaw = entry.rotationYaw + (Number(finalShape.yaw) || 0);
    const finalHalfW = (Number(finalShape.halfW) || 0.25) * entry.scale;
    const finalHalfD = (Number(finalShape.halfD) || 0.25) * entry.scale;
    const ux = Math.cos(finalYaw);
    const uz = -Math.sin(finalYaw);
    const vx = Math.sin(finalYaw);
    const vz = Math.cos(finalYaw);

    // 1. Never tip/settle onto or pinch the player
    if (
      obbOverlapsCircleXZ(
        finalCx,
        finalCz,
        ux,
        uz,
        vx,
        vz,
        finalHalfW,
        finalHalfD,
        playerX,
        playerZ,
        PLAYER_RADIUS + 0.16
      )
    ) {
      return false;
    }

    // 2. Never clip wall pilasters
    if (
      overlapsNearbyPilasterOBB(
        this._maze.grid,
        finalCx,
        finalCz,
        ux,
        uz,
        vx,
        vz,
        finalHalfW,
        finalHalfD
      )
    ) {
      return false;
    }

    // 3. Never overlap another prop collider
    if (
      this._propCollisionIndex &&
      overlapsAnyOtherPropColliderOBB(
        this._propCollisionIndex,
        finalCx,
        finalCz,
        ux,
        uz,
        vx,
        vz,
        finalHalfW,
        finalHalfD,
        entry.propId
      )
    ) {
      return false;
    }

    // 4. Validate wall clearance & corridor walkability (>= 1.90m passage)
    _scratchFinalColliderSpec.id = entry.tipColliderId || entry.settleColliderId;
    _scratchFinalColliderSpec.ownerId = entry.propId;
    _scratchFinalColliderSpec.propId = entry.propId;
    _scratchFinalColliderSpec.propType = propType;
    _scratchFinalColliderSpec.row = entry.row;
    _scratchFinalColliderSpec.col = entry.col;
    _scratchFinalColliderSpec.cx = finalCx;
    _scratchFinalColliderSpec.cz = finalCz;
    _scratchFinalColliderSpec.halfW = finalHalfW;
    _scratchFinalColliderSpec.halfD = finalHalfD;
    _scratchFinalColliderSpec.yaw = finalYaw;

    const valid = validatePropColliderPlacement(
      _scratchFinalColliderSpec,
      this._maze,
      this._propCollisionIndex,
      {
        ignoreOwnerId: entry.propId,
        minCorridorPassage: MIN_CORRIDOR_PASSAGE,
      }
    );
    return valid;
  }

  _beginDynamicColliderSwap(entry, colliderId, propType) {
    if (!this._propCollisionIndex || !entry.initialShape) return;
    setStaticPropCollidersEnabledByOwner(
      this._propCollisionIndex,
      entry.propId,
      false
    );
    if (!this._disabledOwnerIds.includes(entry.propId)) {
      this._disabledOwnerIds.push(entry.propId);
    }

    const sx = (Number(entry.initialShape.x) || 0) * entry.scale;
    const sz = (Number(entry.initialShape.z) || 0) * entry.scale;
    const cx = entry.worldX + sx * entry.cosYaw + sz * entry.sinYaw;
    const cz = entry.worldZ - sx * entry.sinYaw + sz * entry.cosYaw;
    const yaw = entry.rotationYaw + (Number(entry.initialShape.yaw) || 0);
    const halfW = (Number(entry.initialShape.halfW) || 0.22) * entry.scale;
    const halfD = (Number(entry.initialShape.halfD) || 0.22) * entry.scale;

    registerDynamicCollider(this._propCollisionIndex, {
      id: colliderId,
      ownerId: entry.propId,
      propId: entry.propId,
      propType,
      category: 'furniture',
      kind: COLLIDER_KIND_OBB,
      row: entry.row,
      col: entry.col,
      cx,
      cz,
      halfW,
      halfD,
      yaw,
      blocksVision: false,
      enabled: true,
    });
    if (!this._dynamicColliderIds.includes(colliderId)) {
      this._dynamicColliderIds.push(colliderId);
    }
  }

  _interpolateDynamicCollider(entry, colliderId, propType, t) {
    if (!this._propCollisionIndex || !entry.initialShape || !entry.finalShape) {
      return;
    }
    const alpha = clamp(t, 0, 1);
    const initSx = (Number(entry.initialShape.x) || 0) * entry.scale;
    const initSz = (Number(entry.initialShape.z) || 0) * entry.scale;
    const finalSx = (Number(entry.finalShape.x) || 0) * entry.scale;
    const finalSz = (Number(entry.finalShape.z) || 0) * entry.scale;
    const sx = initSx + (finalSx - initSx) * alpha;
    const sz = initSz + (finalSz - initSz) * alpha;

    const initHw = (Number(entry.initialShape.halfW) || 0.22) * entry.scale;
    const initHd = (Number(entry.initialShape.halfD) || 0.22) * entry.scale;
    const finalHw = (Number(entry.finalShape.halfW) || 0.28) * entry.scale;
    const finalHd = (Number(entry.finalShape.halfD) || 0.24) * entry.scale;
    const initYaw = Number(entry.initialShape.yaw) || 0;
    const finalYaw = Number(entry.finalShape.yaw) || 0;

    _scratchDynPatch.cx = entry.worldX + sx * entry.cosYaw + sz * entry.sinYaw;
    _scratchDynPatch.cz = entry.worldZ - sx * entry.sinYaw + sz * entry.cosYaw;
    _scratchDynPatch.halfW = initHw + (finalHw - initHw) * alpha;
    _scratchDynPatch.halfD = initHd + (finalHd - initHd) * alpha;
    _scratchDynPatch.yaw =
      entry.rotationYaw + initYaw + (finalYaw - initYaw) * alpha;
    _scratchDynPatch.propType = propType;

    updateDynamicCollider(
      this._propCollisionIndex,
      colliderId,
      _scratchDynPatch
    );
  }

  _stepDesks(delta, playerX, playerZ) {
    for (let i = 0; i < this._desks.length; i += 1) {
      const desk = this._desks[i];
      const dx = playerX - desk.worldX;
      const dz = playerZ - desk.worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) continue;
      const dist = Math.sqrt(distSq);

      if (desk.behavior === 'drawer') {
        const wave = 0.5 + 0.5 * Math.sin(this._elapsedSec * desk.freqHz * Math.PI * 2 + desk.phase);
        const slideZ = desk.slideMin + (desk.slideMax - desk.slideMin) * wave;
        if (Math.abs(slideZ - desk.lastDirtyVal) > 0.0005) {
          desk.lastDirtyVal = slideZ;
          _scratchMatDelta.makeTranslation(0, 0, slideZ);
          this._applyDeltaToParts(desk.target, desk.drawerParts, _scratchMatDelta);
        }
        if (
          dist < 10.5 &&
          dist > CLOSE_SILENCE_DISTANCE &&
          this._elapsedSec - desk.lastAudioAt > desk.nextAudioDelay
        ) {
          desk.lastAudioAt = this._elapsedSec;
          desk.nextAudioDelay = 8.0 + hashStringToUnitFloat(`${desk.propId}:${this._elapsedSec | 0}`) * 7.0;
          this._emitCue(
            'desk_creak',
            desk.propId,
            PROP_TYPES.DESK_BROKEN,
            desk.worldX,
            0.58,
            desk.worldZ,
            dist,
            0.42
          );
        }
      } else if (desk.behavior === 'tabletop_settle') {
        if (!desk.settled && !desk.settling && dist < 8.5 && dist > 1.8) {
          desk.settleDelayTimer += delta;
          if (desk.settleDelayTimer >= desk.settleDelay) {
            desk.settling = true;
            desk.settleProgress = 0;
            this._emitCue(
              'desk_joint_snap',
              desk.propId,
              PROP_TYPES.DESK_BROKEN,
              desk.worldX,
              0.72,
              desk.worldZ,
              dist,
              0.55
            );
            this._spawnBurstParticles(
              desk.worldX,
              0.42,
              desk.worldZ,
              4,
              `${desk.propId}:settle`,
              false
            );
          }
        }
        if (desk.settling) {
          desk.settleProgress = Math.min(1, desk.settleProgress + delta / 0.38);
          const e = easeOutCubic(desk.settleProgress);
          this._applyPivotRotationToParts(
            desk.target,
            desk.upperAssemblyParts,
            0,
            0.7,
            0,
            desk.settleTiltX * e,
            0,
            desk.settleTiltZ * e
          );
          if (desk.settleProgress >= 1) {
            desk.settling = false;
            desk.settled = true;
          }
        }
      } else if (desk.behavior === 'paper_flutter') {
        const lift = Math.sin(this._elapsedSec * 1.45 + desk.phase) * 0.008;
        const tilt = Math.cos(this._elapsedSec * 1.15 + desk.phase) * 0.025 * desk.tiltSign;
        if (Math.abs(lift - desk.lastDirtyVal) > 0.0004) {
          desk.lastDirtyVal = lift;
          _scratchEuler.set(tilt, 0, tilt * 0.6, 'XYZ');
          _scratchQuatA.setFromEuler(_scratchEuler);
          _scratchVecA.set(0, Math.max(0, lift), 0);
          _scratchScale.set(1, 1, 1);
          _scratchMatDelta.compose(_scratchVecA, _scratchQuatA, _scratchScale);
          if (desk.paperParts.length > 0) {
            this._applyDeltaToParts(desk.target, desk.paperParts, _scratchMatDelta);
          } else if (desk.folderParts.length > 0) {
            this._applyDeltaToParts(desk.target, desk.folderParts, _scratchMatDelta);
          }
        }
        if (
          dist < 8.5 &&
          dist > CLOSE_SILENCE_DISTANCE &&
          this._elapsedSec - desk.lastAudioAt > desk.nextAudioDelay
        ) {
          desk.lastAudioAt = this._elapsedSec;
          desk.nextAudioDelay = 9.0 + hashStringToUnitFloat(`${desk.propId}:pf:${this._elapsedSec | 0}`) * 7.0;
          this._emitCue(
            'desk_paper_flutter',
            desk.propId,
            PROP_TYPES.DESK_BROKEN,
            desk.worldX,
            0.78,
            desk.worldZ,
            dist,
            0.32
          );
        }
      }
    }
  }

  _stepChairs(delta, playerX, playerZ) {
    for (let i = 0; i < this._chairs.length; i += 1) {
      const chair = this._chairs[i];
      const dx = playerX - chair.worldX;
      const dz = playerZ - chair.worldZ;
      const distSq = dx * dx + dz * dz;

      if (chair.behavior === 'tip_over') {
        if (chair.tipState === 'tipped') continue;
        if (chair.tipState === 'idle') {
          if (distSq > 7.5 * 7.5 || distSq < 2.1 * 2.1) continue;
          const dist = Math.sqrt(distSq);
          if (
            this._canSafelyCommitDynamicObb(
              chair,
              chair.finalShape,
              PROP_TYPES.CHAIR_OVERTURNED,
              playerX,
              playerZ
            )
          ) {
            chair.tipState = 'tipping';
            chair.tipProgress = 0;
            this._beginDynamicColliderSwap(
              chair,
              chair.tipColliderId,
              PROP_TYPES.CHAIR_OVERTURNED
            );
            this._emitCue(
              'chair_tip_full',
              chair.propId,
              PROP_TYPES.CHAIR_BROKEN,
              chair.worldX,
              0.42,
              chair.worldZ,
              dist,
              0.82,
              chair.tipDurationSec * 0.72
            );
          }
        }

        if (chair.tipState === 'tipping') {
          chair.tipProgress = Math.min(
            1,
            chair.tipProgress + delta / chair.tipDurationSec
          );
          const p = chair.tipProgress;
          const ease = easeInOutQuad(p);
          const tipSeq = chair.tipSeq;

          if (tipSeq) {
            _scratchQuatA.copy(_scratchIdentityQuat).slerp(tipSeq.endQuat, ease);
            const liftY = sampleLiftCurve(tipSeq.liftKeysY, p);
            _scratchVecA.set(
              tipSeq.endPosX * ease,
              liftY,
              tipSeq.endPosZ * ease
            );
            _scratchScale.set(1, 1, 1);
            _scratchMatDelta.compose(_scratchVecA, _scratchQuatA, _scratchScale);
            this._applyDeltaToParts(chair.target, chair.bodyParts, _scratchMatDelta);
          }

          this._interpolateDynamicCollider(
            chair,
            chair.tipColliderId,
            PROP_TYPES.CHAIR_OVERTURNED,
            ease
          );

          if (!chair.tipParticleFired && p >= 0.78) {
            chair.tipParticleFired = true;
            this._spawnBurstParticles(
              chair.worldX,
              0.12,
              chair.worldZ,
              6,
              `${chair.propId}:tip`,
              true
            );
          }
          if (p >= 1) {
            chair.tipState = 'tipped';
          }
        }
        continue;
      }

      // Gentle wobble chair
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) {
        if (!chair.lastVisualZeroed) {
          this._restorePartListToBase(chair.bodyParts);
          chair.lastVisualZeroed = true;
        }
        continue;
      }
      const dist = Math.sqrt(distSq);
      const targetBlend = dist < CLOSE_SILENCE_DISTANCE ? 0 : 1;
      chair.wobbleSilenceBlend +=
        (targetBlend - chair.wobbleSilenceBlend) * Math.min(1, delta * 5.0);

      if (chair.wobbleSilenceBlend <= 0.01) {
        if (!chair.lastVisualZeroed) {
          this._restorePartListToBase(chair.bodyParts);
          chair.lastVisualZeroed = true;
        }
        continue;
      }

      chair.lastVisualZeroed = false;
      const angle =
        Math.sin(this._elapsedSec * chair.wobbleFreqHz * Math.PI * 2 + chair.phase) *
        chair.wobbleAmp *
        chair.wobbleSilenceBlend;
      const rx = chair.wobbleAxis === 'roll' ? 0 : angle * 0.82;
      const rz = chair.wobbleAxis === 'pitch' ? 0 : angle * 0.74;
      this._applyPivotRotationToParts(
        chair.target,
        chair.bodyParts,
        0,
        0.02,
        0,
        rx,
        0,
        rz
      );

      if (
        dist < 9.5 &&
        dist > CLOSE_SILENCE_DISTANCE &&
        this._elapsedSec - chair.wobbleLastAudioAt > chair.wobbleNextAudioDelay
      ) {
        chair.wobbleLastAudioAt = this._elapsedSec;
        chair.wobbleNextAudioDelay =
          7.5 + hashStringToUnitFloat(`${chair.propId}:w:${this._elapsedSec | 0}`) * 6.5;
        this._emitCue(
          'chair_wobble',
          chair.propId,
          PROP_TYPES.CHAIR_BROKEN,
          chair.worldX,
          0.36,
          chair.worldZ,
          dist,
          0.4
        );
      }
    }
  }

  _stepOverturnedChairs(delta, playerX, playerZ) {
    for (let i = 0; i < this._overturnedChairs.length; i += 1) {
      const oc = this._overturnedChairs[i];
      const dx = playerX - oc.worldX;
      const dz = playerZ - oc.worldZ;
      const distSq = dx * dx + dz * dz;

      if (oc.behavior === 'fallen_settle') {
        if (oc.settleState === 'settled') continue;
        if (oc.settleState === 'idle') {
          if (distSq > 7.0 * 7.0 || distSq < 2.0 * 2.0) continue;
          const dist = Math.sqrt(distSq);
          if (
            this._canSafelyCommitDynamicObb(
              oc,
              oc.finalShape,
              PROP_TYPES.CHAIR_OVERTURNED,
              playerX,
              playerZ
            )
          ) {
            oc.settleState = 'settling';
            oc.settleProgress = 0;
            this._beginDynamicColliderSwap(
              oc,
              oc.settleColliderId,
              PROP_TYPES.CHAIR_OVERTURNED
            );
            this._emitCue(
              'chair_overturned_settle',
              oc.propId,
              PROP_TYPES.CHAIR_OVERTURNED,
              oc.worldX,
              0.2,
              oc.worldZ,
              dist,
              0.54
            );
          }
        }
        if (oc.settleState === 'settling') {
          oc.settleProgress = Math.min(
            1,
            oc.settleProgress + delta / oc.settleDurationSec
          );
          const e = easeOutCubic(oc.settleProgress);
          _scratchEuler.set(0, oc.rotDelta * e, 0, 'XYZ');
          _scratchQuatA.setFromEuler(_scratchEuler);
          _scratchVecA.set(oc.localDx * e, 0, oc.localDz * e);
          _scratchScale.set(1, 1, 1);
          _scratchMatDelta.compose(_scratchVecA, _scratchQuatA, _scratchScale);
          this._applyDeltaToParts(oc.target, oc.bodyParts, _scratchMatDelta);
          this._interpolateDynamicCollider(
            oc,
            oc.settleColliderId,
            PROP_TYPES.CHAIR_OVERTURNED,
            e
          );
          if (!oc.settleParticleFired && oc.settleProgress >= 0.6) {
            oc.settleParticleFired = true;
            this._spawnBurstParticles(
              oc.worldX,
              0.08,
              oc.worldZ,
              3,
              `${oc.propId}:ovt`,
              false
            );
          }
          if (oc.settleProgress >= 1) {
            oc.settleState = 'settled';
          }
        }
        continue;
      }

      // Gentle rocking on floor
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) {
        if (!oc.lastVisualZeroed) {
          this._restorePartListToBase(oc.bodyParts);
          oc.lastVisualZeroed = true;
        }
        continue;
      }
      const dist = Math.sqrt(distSq);
      const targetBlend = dist < CLOSE_SILENCE_DISTANCE ? 0 : 1;
      oc.rockSilenceBlend +=
        (targetBlend - oc.rockSilenceBlend) * Math.min(1, delta * 5.0);
      if (oc.rockSilenceBlend <= 0.01) {
        if (!oc.lastVisualZeroed) {
          this._restorePartListToBase(oc.bodyParts);
          oc.lastVisualZeroed = true;
        }
        continue;
      }

      oc.lastVisualZeroed = false;
      const angle =
        Math.sin(this._elapsedSec * oc.rockFreqHz * Math.PI * 2 + oc.phase) *
        oc.rockAmp *
        oc.rockSilenceBlend;
      const rx = oc.rockAxis === 'pitch' ? angle : 0;
      const rz = oc.rockAxis === 'pitch' ? 0 : angle;
      this._applyPivotRotationToParts(
        oc.target,
        oc.bodyParts,
        0,
        0.04,
        0,
        rx,
        0,
        rz
      );

      if (
        dist < 9.0 &&
        dist > CLOSE_SILENCE_DISTANCE &&
        this._elapsedSec - oc.lastAudioAt > oc.nextAudioDelay
      ) {
        oc.lastAudioAt = this._elapsedSec;
        oc.nextAudioDelay =
          8.5 + hashStringToUnitFloat(`${oc.propId}:rk:${this._elapsedSec | 0}`) * 6.5;
        this._emitCue(
          'chair_overturned_creak',
          oc.propId,
          PROP_TYPES.CHAIR_OVERTURNED,
          oc.worldX,
          0.22,
          oc.worldZ,
          dist,
          0.36
        );
      }
    }
  }

  _stepCabinets(delta, playerX, playerZ) {
    for (let i = 0; i < this._cabinets.length; i += 1) {
      const cab = this._cabinets[i];
      const dx = playerX - cab.worldX;
      const dz = playerZ - cab.worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) {
        if (!cab.lastVisualZeroed && cab.behavior !== 'drawer_settle') {
          this._restorePartListToBase(cab.bodyParts);
          cab.lastVisualZeroed = true;
        }
        continue;
      }
      const dist = Math.sqrt(distSq);

      if (cab.behavior === 'drawer_rail_creep') {
        const wave =
          0.5 +
          0.5 * Math.sin(this._elapsedSec * cab.freqHz * Math.PI * 2 + cab.phase);
        const slideZ = cab.slideMin + (cab.slideMax - cab.slideMin) * wave;
        if (Math.abs(slideZ - cab.lastDirtyVal) > 0.0004) {
          cab.lastDirtyVal = slideZ;
          cab.lastVisualZeroed = false;
          _scratchMatDelta.makeTranslation(0, 0, slideZ);
          this._applyDeltaToParts(cab.target, cab.drawerParts, _scratchMatDelta);
        }
        if (
          dist < 10.0 &&
          dist > CLOSE_SILENCE_DISTANCE &&
          this._elapsedSec - cab.lastAudioAt > cab.nextAudioDelay
        ) {
          cab.lastAudioAt = this._elapsedSec;
          cab.nextAudioDelay =
            9.5 + hashStringToUnitFloat(`${cab.propId}:cr:${this._elapsedSec | 0}`) * 7.0;
          this._emitCue(
            'cabinet_drawer_rail',
            cab.propId,
            PROP_TYPES.FILING_CABINET,
            cab.worldX,
            0.78,
            cab.worldZ,
            dist,
            0.4
          );
        }
      } else if (cab.behavior === 'drawer_settle') {
        if (!cab.settled && !cab.settling && dist < 8.5 && dist > 1.8) {
          cab.settleDelayTimer += delta;
          if (cab.settleDelayTimer >= cab.settleDelay) {
            cab.settling = true;
            cab.settleProgress = 0;
            this._emitCue(
              'cabinet_drawer_settle',
              cab.propId,
              PROP_TYPES.FILING_CABINET,
              cab.worldX,
              0.66,
              cab.worldZ,
              dist,
              0.48
            );
          }
        }
        if (cab.settling) {
          cab.settleProgress = Math.min(1, cab.settleProgress + delta / 0.36);
          const e = easeOutCubic(cab.settleProgress);
          _scratchEuler.set(0.018 * e, 0, 0.014 * e, 'XYZ');
          _scratchQuatA.setFromEuler(_scratchEuler);
          _scratchVecA.set(0, -0.009 * e, 0.01 * e);
          _scratchScale.set(1, 1, 1);
          _scratchMatDelta.compose(_scratchVecA, _scratchQuatA, _scratchScale);
          this._applyDeltaToParts(cab.target, cab.drawerParts, _scratchMatDelta);
          if (cab.settleProgress >= 1) {
            cab.settling = false;
            cab.settled = true;
          }
        }
      } else {
        // Rare subtle panel vibrate burst
        if (cab.burstProgress < 0) {
          cab.burstTimer -= delta;
          if (cab.burstTimer <= 0 && dist > CLOSE_SILENCE_DISTANCE) {
            cab.burstProgress = 0;
            cab.burstTimer =
              7.5 + hashStringToUnitFloat(`${cab.propId}:pv:${this._elapsedSec | 0}`) * 8.0;
            if (dist < 10.0) {
              this._emitCue(
                'cabinet_panel_vibrate',
                cab.propId,
                PROP_TYPES.FILING_CABINET,
                cab.worldX,
                0.7,
                cab.worldZ,
                dist,
                0.35
              );
            }
          }
        } else {
          cab.burstProgress += delta / cab.burstDurationSec;
          if (cab.burstProgress >= 1) {
            cab.burstProgress = -1;
            this._restorePartListToBase(cab.bodyParts);
            cab.lastVisualZeroed = true;
          } else {
            cab.lastVisualZeroed = false;
            const env = Math.sin(cab.burstProgress * Math.PI);
            const jitter = Math.sin(cab.burstProgress * Math.PI * 12) * 0.0022 * env;
            _scratchMatDelta.makeTranslation(jitter, 0, jitter * 0.5);
            this._applyDeltaToParts(cab.target, cab.bodyParts, _scratchMatDelta);
          }
        }
      }
    }
  }

  _stepLockers(delta, playerX, playerZ) {
    for (let i = 0; i < this._lockers.length; i += 1) {
      const lk = this._lockers[i];
      const dx = playerX - lk.worldX;
      const dz = playerZ - lk.worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) {
        if (!lk.lastVisualZeroed) {
          this._restorePartListToBase(lk.doorParts);
          lk.lastVisualZeroed = true;
        }
        continue;
      }
      const dist = Math.sqrt(distSq);
      const targetBlend = dist < CLOSE_SILENCE_DISTANCE ? 0 : 1;
      lk.silenceBlend +=
        (targetBlend - lk.silenceBlend) * Math.min(1, delta * 5.0);

      if (lk.silenceBlend <= 0.01) {
        if (!lk.lastVisualZeroed) {
          this._restorePartListToBase(lk.doorParts);
          lk.lastVisualZeroed = true;
        }
        continue;
      }

      if (lk.behavior === 'door_settle_rattle') {
        if (lk.burstProgress < 0) {
          lk.burstTimer -= delta;
          if (lk.burstTimer <= 0) {
            lk.burstProgress = 0;
            lk.burstTimer =
              7.0 + hashStringToUnitFloat(`${lk.propId}:lr:${this._elapsedSec | 0}`) * 8.0;
            if (dist < 10.5) {
              this._emitCue(
                'locker_door_settle',
                lk.propId,
                PROP_TYPES.STORAGE_LOCKER,
                lk.worldX,
                0.96,
                lk.worldZ,
                dist,
                0.42
              );
            }
          }
        } else {
          lk.burstProgress += delta / lk.burstDurationSec;
          if (lk.burstProgress >= 1) {
            lk.burstProgress = -1;
            this._restorePartListToBase(lk.doorParts);
            lk.lastVisualZeroed = true;
          } else {
            lk.lastVisualZeroed = false;
            const env = Math.sin(lk.burstProgress * Math.PI);
            const swing =
              Math.sin(lk.burstProgress * Math.PI * 8) *
              lk.maxAngleRad *
              env *
              lk.silenceBlend;
            this._applyPivotRotationToParts(
              lk.target,
              lk.doorParts,
              lk.pivotX,
              lk.pivotY,
              lk.pivotZ,
              0,
              swing,
              0
            );
          }
        }
      } else {
        const angle =
          Math.sin(this._elapsedSec * lk.freqHz * Math.PI * 2 + lk.phase) *
          lk.maxAngleRad *
          lk.silenceBlend;
        if (Math.abs(angle - lk.lastDirtyVal) > 0.0004) {
          lk.lastDirtyVal = angle;
          lk.lastVisualZeroed = false;
          const rx = lk.behavior === 'hanging_door_micro' ? angle * 0.35 : 0;
          this._applyPivotRotationToParts(
            lk.target,
            lk.doorParts,
            lk.pivotX,
            lk.pivotY,
            lk.pivotZ,
            rx,
            angle,
            0
          );
        }
        if (
          dist < 10.0 &&
          this._elapsedSec - lk.lastAudioAt > lk.nextAudioDelay
        ) {
          lk.lastAudioAt = this._elapsedSec;
          lk.nextAudioDelay =
            9.0 + hashStringToUnitFloat(`${lk.propId}:lh:${this._elapsedSec | 0}`) * 7.5;
          this._emitCue(
            'locker_hinge_creak',
            lk.propId,
            PROP_TYPES.STORAGE_LOCKER,
            lk.worldX,
            1.1,
            lk.worldZ,
            dist,
            0.38
          );
        }
      }
    }
  }

  _stepShelves(delta, playerX, playerZ) {
    for (let i = 0; i < this._shelves.length; i += 1) {
      const sh = this._shelves[i];
      const dx = playerX - sh.worldX;
      const dz = playerZ - sh.worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) {
        if (!sh.lastVisualZeroed) {
          this._restorePartListToBase(sh.looseParts);
          sh.lastVisualZeroed = true;
        }
        continue;
      }
      const dist = Math.sqrt(distSq);

      if (sh.burstProgress < 0) {
        sh.burstTimer -= delta;
        if (sh.burstTimer <= 0 && dist > CLOSE_SILENCE_DISTANCE) {
          sh.burstProgress = 0;
          sh.burstTimer =
            8.0 + hashStringToUnitFloat(`${sh.propId}:sh:${this._elapsedSec | 0}`) * 8.5;
          if (dist < 10.5) {
            this._emitCue(
              'shelf_metal_resonance',
              sh.propId,
              PROP_TYPES.STORAGE_SHELF,
              sh.worldX,
              1.1,
              sh.worldZ,
              dist,
              0.38
            );
          }
        }
      } else {
        sh.burstProgress += delta / sh.burstDurationSec;
        if (sh.burstProgress >= 1) {
          sh.burstProgress = -1;
          this._restorePartListToBase(sh.looseParts);
          sh.lastVisualZeroed = true;
        } else {
          sh.lastVisualZeroed = false;
          const env = Math.sin(sh.burstProgress * Math.PI);
          const jitter = Math.sin(sh.burstProgress * Math.PI * 10) * 0.003 * env;
          _scratchMatDelta.makeTranslation(jitter, Math.abs(jitter) * 0.4, 0);
          this._applyDeltaToParts(sh.target, sh.looseParts, _scratchMatDelta);
        }
      }
    }
  }

  _stepBarrels(delta, playerX, playerZ) {
    for (let i = 0; i < this._barrels.length; i += 1) {
      const br = this._barrels[i];
      const dx = playerX - br.worldX;
      const dz = playerZ - br.worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > MAX_ACTIVE_DISTANCE_SQ) {
        if (!br.lastVisualZeroed) {
          this._restorePartListToBase(br.hullParts);
          br.lastVisualZeroed = true;
        }
        continue;
      }
      const dist = Math.sqrt(distSq);

      if (br.behavior === 'barrel_drip') {
        if (
          dist < 9.5 &&
          dist > CLOSE_SILENCE_DISTANCE &&
          this._elapsedSec - br.lastAudioAt > br.nextAudioDelay
        ) {
          br.lastAudioAt = this._elapsedSec;
          br.nextAudioDelay =
            5.5 + hashStringToUnitFloat(`${br.propId}:dr:${this._elapsedSec | 0}`) * 5.5;
          this._emitCue(
            'barrel_drip',
            br.propId,
            PROP_TYPES.INDUSTRIAL_BARREL,
            br.worldX,
            0.35,
            br.worldZ,
            dist,
            0.34
          );
        }
        continue;
      }

      if (br.burstProgress < 0) {
        br.burstTimer -= delta;
        if (br.burstTimer <= 0 && dist > CLOSE_SILENCE_DISTANCE) {
          br.burstProgress = 0;
          br.burstTimer =
            8.5 + hashStringToUnitFloat(`${br.propId}:br:${this._elapsedSec | 0}`) * 9.0;
          if (dist < 10.5) {
            this._emitCue(
              'barrel_metal_creak',
              br.propId,
              PROP_TYPES.INDUSTRIAL_BARREL,
              br.worldX,
              0.46,
              br.worldZ,
              dist,
              0.42
            );
          }
        }
      } else {
        br.burstProgress += delta / br.burstDurationSec;
        if (br.burstProgress >= 1) {
          br.burstProgress = -1;
          this._restorePartListToBase(br.hullParts);
          br.lastVisualZeroed = true;
        } else {
          br.lastVisualZeroed = false;
          const env = Math.sin(br.burstProgress * Math.PI);
          const tilt = Math.sin(br.burstProgress * Math.PI * 10) * 0.005 * env;
          this._applyPivotRotationToParts(
            br.target,
            br.hullParts,
            0,
            0.02,
            0,
            tilt,
            0,
            tilt * 0.7
          );
        }
      }
    }
  }

  update(deltaSec, options = {}) {
    if (this.isDisposed || this.isPaused || options?.paused) return;
    if (this.reducedMotion || options?.reducedMotion) {
      if (this._activeParticleCount > 0) {
        this._clearParticles();
      }
      return;
    }

    const delta =
      Number.isFinite(deltaSec) && deltaSec > 0 ? Math.min(deltaSec, 0.08) : 0;
    if (delta <= 0) return;

    this._elapsedSec += delta;
    this._updateParticles(delta);

    const playerPos = options?.playerPosition || options?.cameraPosition || null;
    if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
      return;
    }
    const px = playerPos.x;
    const pz = playerPos.z;

    if (this._desks.length > 0) this._stepDesks(delta, px, pz);
    if (this._chairs.length > 0) this._stepChairs(delta, px, pz);
    if (this._overturnedChairs.length > 0) this._stepOverturnedChairs(delta, px, pz);
    if (this._cabinets.length > 0) this._stepCabinets(delta, px, pz);
    if (this._lockers.length > 0) this._stepLockers(delta, px, pz);
    if (this._shelves.length > 0) this._stepShelves(delta, px, pz);
    if (this._barrels.length > 0) this._stepBarrels(delta, px, pz);
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this._releaseDynamicColliders();
    this._clearParticles();

    if (this._particleMesh) {
      if (this._particleMesh.parent) {
        this._particleMesh.parent.remove(this._particleMesh);
      }
      try {
        this._particleMesh.dispose?.();
      } catch {
        // Ignore particle mesh dispose errors.
      }
      this._particleMesh = null;
    }
    if (this._particleGeometry) {
      try {
        this._particleGeometry.dispose();
      } catch {
        // Ignore geometry dispose errors.
      }
      this._particleGeometry = null;
    }
    if (this._particleMaterial) {
      try {
        this._particleMaterial.dispose();
      } catch {
        // Ignore material dispose errors.
      }
      this._particleMaterial = null;
    }

    this._desks.length = 0;
    this._chairs.length = 0;
    this._overturnedChairs.length = 0;
    this._cabinets.length = 0;
    this._lockers.length = 0;
    this._shelves.length = 0;
    this._barrels.length = 0;
    this._allTargets = [];
    this._maze = null;
    this._propCollisionIndex = null;
    this._root = null;
    this._onFurnitureCue = null;
  }
}

export default EnvironmentalFurnitureController;
