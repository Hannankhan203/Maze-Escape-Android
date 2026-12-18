import * as THREE from 'three';
import {
  FALLING_PIPES_CONSTANTS,
  FLOOR_GRATE_CONSTANTS,
  SUSPENDED_MACHINERY_CONSTANTS,
  VENTILATION_DUCT_CONSTANTS,
  WATER_TANK_CONSTANTS,
  resolveCeilingCollapseMount,
  resolveElectricalMount,
  resolveFallingPipesMount,
  resolveFloorGrateMount,
  resolveRottenFurnitureMount,
  resolveSteamPipeMount,
  resolveSuspendedMachineryMount,
  resolveVentilationDuctMount,
  resolveWallCollapseMount,
  resolveWaterTankMount,
} from '../../generation/hazardPlacement';
import {
  HAZARD_TYPES,
  WALL_COLLAPSE_CONSTANTS,
  isValidHazardType,
} from '../../generation/hazardTypes';
import { CELL_SIZE, gridToWorld } from '../../world/worldCoords';
import { MAZE_CEILING_CONFIG } from '../buildMazeCeiling';
import { DEFAULT_RENDER_QUALITY_PRESET, normalizeQualityPreset } from '../renderConfig';
import { disposeMaterialWithTierPeer, isSharedResource } from '../sharedResources';
import { buildCeilingCollapseMesh } from './ceilingCollapseBuilder';
import {
  buildExposedElectricalMesh,
  buildFallingPipesMesh,
  buildSteamPipeBurstMesh,
} from './conduitPipeBuilders';
import {
  buildFallingWaterTankMesh,
  buildRottenFurnitureMesh,
} from './furnitureTankBuilders';
import {
  FALLING_PIPES_HANDLING_LIMITS,
  ROTTEN_FURNITURE_HANDLING_LIMITS,
  computeBoxOrientedExtents,
  computeFallingPipesPose,
  computeMinGroundedCenterY,
  computeRottenFurniturePose,
  evalFurnitureShelfPoint,
} from './hazardGeometryHelpers';
import {
  HAZARD_PALETTE,
  disposeHazardPools,
  getHazardMaterialBundle,
  getHazardPoolStats,
  pruneUnusedHazardPools,
  syncHazardsQuality,
} from './hazardPools';
import {
  buildSuspendedMachineryMesh,
  buildVentilationDuctMesh,
} from './overheadSuspensionBuilders';
import {
  buildCollapsingFloorGrateMesh,
  buildWallCollapseMesh,
} from './structuralFloorWallBuilders';

export {
  FALLING_PIPES_HANDLING_LIMITS,
  HAZARD_PALETTE,
  ROTTEN_FURNITURE_HANDLING_LIMITS,
  computeFallingPipesPose,
  computeMinGroundedCenterY,
  computeRottenFurniturePose,
  disposeHazardPools,
  getHazardPoolStats,
  pruneUnusedHazardPools,
  syncHazardsQuality,
};

/**
 * Enriches a partial or minimal hazard specification with mount fields from
 * `maze.grid` when `buildHazardMesh` is invoked with minimal test/manual data.
 */
function resolveNormalizedHazardSpec(hazardData = {}, maze = null) {
  const type = hazardData?.type;
  if (!isValidHazardType(type)) return null;
  const grid = Array.isArray(maze?.grid) ? maze.grid : null;
  const row = Number.isInteger(hazardData.row) ? hazardData.row : null;
  const col = Number.isInteger(hazardData.col) ? hazardData.col : null;

  if (!grid || row === null || col === null) {
    return hazardData;
  }

  let resolved = null;
  switch (type) {
    case HAZARD_TYPES.CEILING_COLLAPSE:
      if (!Number.isFinite(hazardData.collapseYaw)) {
        resolved = resolveCeilingCollapseMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE:
      if (!Number.isFinite(hazardData.wallYaw)) {
        resolved = resolveRottenFurnitureMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.FALLING_PIPES_FIXTURES:
      if (!Number.isFinite(hazardData.pipeYaw)) {
        resolved = resolveFallingPipesMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.STEAM_PIPE_BURST:
      if (!Number.isFinite(hazardData.steamYaw)) {
        resolved = resolveSteamPipeMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING:
      if (!Number.isFinite(hazardData.wallYaw) || !hazardData.mountType) {
        resolved = resolveElectricalMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.COLLAPSING_FLOOR_GRATE:
      if (!Number.isFinite(hazardData.grateYaw)) {
        resolved = resolveFloorGrateMount(grid, row, col);
      }
      break;
    case HAZARD_TYPES.WALL_COLLAPSE:
      if (!Number.isFinite(hazardData.wallYaw)) {
        resolved = resolveWallCollapseMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.FALLING_WATER_TANK:
      if (!Number.isFinite(hazardData.tankYaw)) {
        resolved = resolveWaterTankMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY:
      if (!Number.isFinite(hazardData.machineryYaw)) {
        resolved = resolveSuspendedMachineryMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    case HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE:
      if (!Number.isFinite(hazardData.ductYaw)) {
        resolved = resolveVentilationDuctMount(grid, row, col, null, hazardData.wallSide || null);
      }
      break;
    default:
      break;
  }

  return resolved ? { ...resolved, ...hazardData } : hazardData;
}

/**
 * Builds a single procedural 3D `THREE.Group` for one canonical active hazard
 * archetype (`hazardData.type`). Returns `null` safely if `hazardData` is invalid.
 */
export function buildHazardMesh(hazardData = {}, options = {}) {
  const type = hazardData?.type;
  if (!isValidHazardType(type)) {
    return null;
  }

  const qualityPreset = normalizeQualityPreset(
    options?.qualityPreset ?? hazardData?.qualityPreset ?? DEFAULT_RENDER_QUALITY_PRESET
  );
  const particlesEnabled = options?.particlesEnabled !== false;
  const reducedMotion = Boolean(options?.reducedMotion);
  const maze = options?.maze || null;

  const spec = resolveNormalizedHazardSpec(hazardData, maze) || hazardData;
  const bundle = getHazardMaterialBundle(qualityPreset);
  const context = {
    bundle,
    qualityPreset,
    particlesEnabled,
    reducedMotion,
    maze,
  };

  const root = new THREE.Group();
  root.name = `hazard-${type}-${spec.id || 'default'}`;

  switch (type) {
    case HAZARD_TYPES.CEILING_COLLAPSE:
      buildCeilingCollapseMesh(root, spec, context);
      break;
    case HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE:
      buildRottenFurnitureMesh(root, spec, context);
      break;
    case HAZARD_TYPES.FALLING_PIPES_FIXTURES:
      buildFallingPipesMesh(root, spec, context);
      break;
    case HAZARD_TYPES.STEAM_PIPE_BURST:
      buildSteamPipeBurstMesh(root, spec, context);
      break;
    case HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING:
      buildExposedElectricalMesh(root, spec, context);
      break;
    case HAZARD_TYPES.COLLAPSING_FLOOR_GRATE:
      buildCollapsingFloorGrateMesh(root, spec, context);
      break;
    case HAZARD_TYPES.WALL_COLLAPSE:
      buildWallCollapseMesh(root, spec, context);
      break;
    case HAZARD_TYPES.FALLING_WATER_TANK:
      buildFallingWaterTankMesh(root, spec, context);
      break;
    case HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY:
      buildSuspendedMachineryMesh(root, spec, context);
      break;
    case HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE:
      buildVentilationDuctMesh(root, spec, context);
      break;
    default:
      return null;
  }

  root.userData = {
    ...(root.userData || {}),
    hazardId: spec.id || null,
    hazardType: type,
    row: Number.isInteger(spec.row) ? spec.row : null,
    col: Number.isInteger(spec.col) ? spec.col : null,
    qualityPreset,
    particlesEnabled,
    reducedMotion,
  };

  return root;
}

/**
 * Safely resolves world X/Z placement for a hazard specification inside `maze`.
 */
function resolveHazardWorldPosition(hazard, maze) {
  if (
    maze &&
    Array.isArray(maze.grid) &&
    Number.isInteger(hazard?.row) &&
    Number.isInteger(hazard?.col)
  ) {
    const cellPos = gridToWorld(hazard.row, hazard.col, maze);
    if (cellPos && Number.isFinite(cellPos.x) && Number.isFinite(cellPos.z)) {
      return { x: cellPos.x, y: 0, z: cellPos.z };
    }
  }
  const fallback = hazard?.cellWorldPos || hazard?.worldPos || null;
  if (fallback && Number.isFinite(fallback.x) && Number.isFinite(fallback.z)) {
    return { x: fallback.x, y: 0, z: fallback.z };
  }
  return { x: 0, y: 0, z: 0 };
}

/**
 * Builds the scene-level active hazards `THREE.Group` (`maze-hazards`) from
 * `maze.hazards` using P02 placement specs and Android preset-tiered pools.
 *
 * Always returns a valid named `THREE.Group` (empty when `maze.hazards` is
 * empty/missing) and silently filters malformed or unknown hazard specs.
 */
export function buildHazards(maze, options = {}) {
  const qualityPreset = normalizeQualityPreset(
    options?.qualityPreset ?? DEFAULT_RENDER_QUALITY_PRESET
  );
  const particlesEnabled = options?.particlesEnabled !== false;
  const reducedMotion = Boolean(options?.reducedMotion);

  const group = new THREE.Group();
  group.name = 'maze-hazards';

  const rawHazards = Array.isArray(maze?.hazards) ? maze.hazards : [];
  const hazardRoots = [];
  const countByType = {};

  for (let i = 0; i < rawHazards.length; i += 1) {
    const spec = rawHazards[i];
    if (!spec || typeof spec !== 'object' || !isValidHazardType(spec.type)) {
      continue;
    }

    const hazardRoot = buildHazardMesh(spec, {
      qualityPreset,
      particlesEnabled,
      reducedMotion,
      maze,
    });
    if (!hazardRoot) continue;

    const worldPos = resolveHazardWorldPosition(spec, maze);
    hazardRoot.position.set(worldPos.x, worldPos.y, worldPos.z);

    group.add(hazardRoot);
    hazardRoots.push(hazardRoot);
    countByType[spec.type] = (countByType[spec.type] || 0) + 1;
  }

  group.userData = {
    qualityPreset,
    particlesEnabled,
    reducedMotion,
    hazardCount: hazardRoots.length,
    countByType,
    hazardRoots,
  };

  return group;
}

function isParticleBufferAllowed(group, rootData) {
  if (!group) return false;
  const ud = group.userData || {};
  const particlesAllowed =
    typeof ud.particlesEnabled === 'boolean'
      ? ud.particlesEnabled
      : rootData?.particlesEnabled !== false;
  const reducedMotion =
    typeof ud.reducedMotion === 'boolean'
      ? ud.reducedMotion
      : Boolean(rootData?.reducedMotion);
  return particlesAllowed && !reducedMotion;
}

const _furnitureShelfPtScratch = { x: 0, y: 0, z: 0 };
const _slabEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _slabRotMat = new THREE.Matrix4();
const _ductTargetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _ductTargetQuat = new THREE.Quaternion();
const _ductPivotInvEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _ductPivotInvQuat = new THREE.Quaternion();
const _ductLocalQuat = new THREE.Quaternion();
const _ductLocalEuler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Updates the runtime visual state (`dormant`, `warning`, `active`, `disabled`/`collapsed`)
 * for a procedural hazard root produced by `buildHazardMesh`.
 *
 * Strictly preserves `particlesEnabled && !reducedMotion` gating on every node
 * tagged `hazardParticleBuffer` and performs zero per-frame allocations.
 */
export function updateHazardVisualState(hazardRoot, state = 'dormant', progress = 0) {
  if (!hazardRoot?.userData) return;

  const data = hazardRoot.userData;
  const type = data.hazardType;
  const clamped = Math.max(0, Math.min(1, Number(progress) || 0));

  switch (type) {
    case HAZARD_TYPES.CEILING_COLLAPSE: {
      const {
        soffitY = MAZE_CEILING_CONFIG.soffitY,
        activeDuration = 1.2,
        ceilingSoffitRimMesh,
        ceilingCrackGroup,
        ceilingCrackMeshes,
        ceilingCrackConfigs,
        ceilingCavityGroup,
        rubbleGroup,
        ceilingRubbleGroup,
        ceilingDebrisMeshes,
        ceilingDebrisConfigs,
        ceilingWarnPebbleGroup,
        ceilingWarnPebbles,
        ceilingWarnPebbleConfigs,
        ceilingDustGroup,
        ceilingDustMeshes,
        dustMeshes,
        ceilingDustConfigs,
        ceilingDustMat,
      } = data;
      const targetRubbleGroup = rubbleGroup || ceilingRubbleGroup;
      const targetDustMeshes = ceilingDustMeshes || dustMeshes;
      if (!ceilingDebrisMeshes || !ceilingDebrisConfigs) return;

      const dustAllowed = isParticleBufferAllowed(ceilingDustGroup, data);
      const pebblesAllowed = isParticleBufferAllowed(ceilingWarnPebbleGroup, data);

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        const isCleared = Boolean(data.isAftermathCleared);
        if (ceilingSoffitRimMesh) ceilingSoffitRimMesh.visible = false;
        if (targetRubbleGroup) targetRubbleGroup.visible = true;
        if (ceilingCrackGroup) ceilingCrackGroup.visible = true;
        if (ceilingCavityGroup) {
          ceilingCavityGroup.visible = true;
          ceilingCavityGroup.scale.set(1, 1, 1);
        }
        if (ceilingCrackMeshes && ceilingCrackConfigs) {
          for (let i = 0; i < ceilingCrackMeshes.length; i += 1) {
            const cs = ceilingCrackConfigs[i];
            ceilingCrackMeshes[i].scale.set(cs.len * 1.18, 1, cs.w * 2.1);
          }
        }
        if (ceilingWarnPebbleGroup) ceilingWarnPebbleGroup.visible = false;
        if (ceilingDustGroup) ceilingDustGroup.visible = false;
        if (ceilingDustMat) ceilingDustMat.opacity = 0;

        for (let i = 0; i < ceilingDebrisMeshes.length; i += 1) {
          const mesh = ceilingDebrisMeshes[i];
          const cfg = ceilingDebrisConfigs[i];
          mesh.castShadow = Boolean(cfg.castShadowEnabled);
          const manualState = mesh.userData?.manualState || 'fallen';
          if (
            manualState === 'picking_up' ||
            manualState === 'carried' ||
            manualState === 'placing' ||
            manualState === 'placed'
          ) {
            mesh.scale.set(cfg.sx, cfg.sy, cfg.sz);
            continue;
          }
          if (manualState === 'swept' || isCleared) {
            mesh.position.set(cfg.clearedX, cfg.clearedY, cfg.clearedZ);
            mesh.rotation.set(0.04, cfg.restRotY + 0.6, -0.04);
            mesh.scale.set(cfg.sx * 0.82, cfg.sy * 0.56, cfg.sz * 0.82);
          } else {
            mesh.position.set(cfg.restX, cfg.restY, cfg.restZ);
            mesh.rotation.set(cfg.restRotX, cfg.restRotY, cfg.restRotZ);
            mesh.scale.set(cfg.sx, cfg.sy, cfg.sz);
          }
        }
        break;
      }

      if (state === 'active') {
        const tActive = clamped * activeDuration;
        if (ceilingSoffitRimMesh) ceilingSoffitRimMesh.visible = false;
        if (targetRubbleGroup) targetRubbleGroup.visible = true;
        if (ceilingCrackGroup) ceilingCrackGroup.visible = true;
        if (ceilingCavityGroup) {
          ceilingCavityGroup.visible = true;
          ceilingCavityGroup.scale.set(1, 1, 1);
        }
        if (ceilingCrackMeshes && ceilingCrackConfigs) {
          const crackGain = 1.65 + clamped * 0.45;
          for (let i = 0; i < ceilingCrackMeshes.length; i += 1) {
            const cs = ceilingCrackConfigs[i];
            ceilingCrackMeshes[i].scale.set(cs.len * (1.1 + clamped * 0.08), 1, cs.w * crackGain);
          }
        }
        if (ceilingWarnPebbleGroup) ceilingWarnPebbleGroup.visible = false;

        let impactDustDrive = 0;
        for (let i = 0; i < ceilingDebrisMeshes.length; i += 1) {
          const mesh = ceilingDebrisMeshes[i];
          const cfg = ceilingDebrisConfigs[i];
          mesh.castShadow = Boolean(cfg.castShadowEnabled);
          mesh.scale.set(cfg.sx, cfg.sy, cfg.sz);

          const t = tActive - cfg.detachDelay;
          if (t <= 0) {
            mesh.position.set(cfg.startX, cfg.sagY, cfg.startZ);
            mesh.rotation.set(0, cfg.startRotY, 0);
          } else if (t < cfg.tImpact) {
            const u = t / cfg.tImpact;
            const rx = cfg.spinX * t;
            const ry = cfg.startRotY + cfg.spinY * t;
            const rz = cfg.spinZ * t;
            const minGroundY = computeMinGroundedCenterY(
              cfg.halfX,
              cfg.halfY,
              cfg.halfZ,
              rx,
              ry,
              rz
            );
            const y = Math.max(
              cfg.restY,
              minGroundY,
              cfg.sagY - cfg.v0Down * t - 0.5 * cfg.gravity * t * t
            );
            const x = cfg.startX + (cfg.impactX - cfg.startX) * u;
            const z = cfg.startZ + (cfg.impactZ - cfg.startZ) * u;
            mesh.position.set(x, y, z);
            mesh.rotation.set(rx, ry, rz);
          } else if (t < cfg.tImpact + cfg.tBounce) {
            const tb = t - cfg.tImpact;
            const bFrac = cfg.tBounce > 1e-4 ? Math.min(1, tb / cfg.tBounce) : 1;
            const easeOut = 1 - (1 - bFrac) * (1 - bFrac);
            const hopY = Math.max(0, cfg.vBounce * tb - 0.5 * cfg.gravity * tb * tb);
            const x = cfg.impactX + (cfg.restX - cfg.impactX) * easeOut;
            const z = cfg.impactZ + (cfg.restZ - cfg.impactZ) * easeOut;
            const fallRotX = cfg.spinX * cfg.tImpact;
            const fallRotY = cfg.startRotY + cfg.spinY * cfg.tImpact;
            const fallRotZ = cfg.spinZ * cfg.tImpact;
            const rx = fallRotX + (cfg.restRotX - fallRotX) * easeOut;
            const ry = fallRotY + (cfg.restRotY - fallRotY) * easeOut;
            const rz = fallRotZ + (cfg.restRotZ - fallRotZ) * easeOut;
            const minGroundY = computeMinGroundedCenterY(
              cfg.halfX,
              cfg.halfY,
              cfg.halfZ,
              rx,
              ry,
              rz
            );
            mesh.position.set(x, Math.max(cfg.restY, minGroundY) + hopY, z);
            mesh.rotation.set(rx, ry, rz);
            impactDustDrive = Math.max(impactDustDrive, 1 - bFrac * 0.45);
          } else {
            mesh.position.set(cfg.restX, cfg.restY, cfg.restZ);
            mesh.rotation.set(cfg.restRotX, cfg.restRotY, cfg.restRotZ);
            const postImpact = t - (cfg.tImpact + cfg.tBounce);
            if (postImpact < 0.45) {
              impactDustDrive = Math.max(impactDustDrive, Math.max(0, 1 - postImpact / 0.45) * 0.55);
            }
          }
        }

        if (ceilingDustGroup && targetDustMeshes && ceilingDustConfigs && ceilingDustMat) {
          const dustOpacity = dustAllowed ? Math.max(0, Math.min(0.42, impactDustDrive * 0.42)) : 0;
          ceilingDustGroup.visible = dustAllowed && dustOpacity > 0.01;
          ceilingDustMat.opacity = dustOpacity;
          if (ceilingDustGroup.visible) {
            const spreadT = Math.min(1, Math.max(0, (clamped - 0.36) / 0.58));
            const easeSpread = 1 - (1 - spreadT) * (1 - spreadT);
            for (let i = 0; i < targetDustMeshes.length; i += 1) {
              const puff = targetDustMeshes[i];
              const dc = ceilingDustConfigs[i];
              const px = dc.warnX + (dc.spreadX - dc.warnX) * easeSpread;
              const pz = dc.warnZ + (dc.spreadZ - dc.warnZ) * easeSpread;
              const py = dc.impactHeight + easeSpread * 0.36;
              puff.position.set(px, py, pz);
              puff.scale.setScalar(dc.baseScale * (0.75 + easeSpread * 1.15));
            }
          }
        }
        break;
      }

      if (state === 'warning') {
        const sagEase = clamped * clamped;
        if (ceilingSoffitRimMesh) ceilingSoffitRimMesh.visible = false;
        if (ceilingCrackGroup) ceilingCrackGroup.visible = clamped > 0.02;
        if (ceilingCavityGroup) {
          ceilingCavityGroup.visible = clamped > 0.25;
          if (ceilingCavityGroup.visible) {
            const cavT = Math.min(1, (clamped - 0.25) / 0.55);
            const cavScale = 0.32 + (1 - (1 - cavT) * (1 - cavT)) * 0.68;
            ceilingCavityGroup.scale.set(cavScale, 1, cavScale);
          } else {
            ceilingCavityGroup.scale.set(1, 1, 1);
          }
        }
        if (ceilingCrackMeshes && ceilingCrackConfigs) {
          const crackGrow = Math.max(0, Math.min(1, (clamped - 0.02) / 0.28));
          const lenGain = 0.28 + crackGrow * 0.72 + clamped * 0.1;
          const widthGain = 0.15 + crackGrow * 0.85 + clamped * 0.65;
          for (let i = 0; i < ceilingCrackMeshes.length; i += 1) {
            const cs = ceilingCrackConfigs[i];
            ceilingCrackMeshes[i].scale.set(cs.len * lenGain, 1, cs.w * widthGain);
          }
        }

        if (targetRubbleGroup) targetRubbleGroup.visible = clamped > 0.05;
        const emergeT = Math.max(0, Math.min(1, (clamped - 0.05) / 0.95));
        const emergeEase = Math.min(1, emergeT * 2.2);
        const tremorAmp = 0.004 + clamped * 0.006;
        for (let i = 0; i < ceilingDebrisMeshes.length; i += 1) {
          const mesh = ceilingDebrisMeshes[i];
          const cfg = ceilingDebrisConfigs[i];
          const tremor =
            Math.sin(clamped * Math.PI * (14 + (i % 3) * 4) + i * 1.3) *
            tremorAmp *
            (1 - clamped * 0.55);
          const baseY = soffitY + (cfg.startY - soffitY) * emergeEase;
          const sagY = baseY - cfg.maxSag * sagEase + tremor;
          const slabSy = 0.002 + (cfg.sy - 0.002) * emergeT;
          mesh.castShadow = clamped > 0.25 && Boolean(cfg.castShadowEnabled);
          mesh.position.set(cfg.startX, Math.min(soffitY, sagY), cfg.startZ);
          mesh.rotation.set(tremor * 1.6, cfg.startRotY, -tremor * 1.4);
          mesh.scale.set(cfg.sx, slabSy, cfg.sz);
        }

        if (ceilingWarnPebbleGroup && ceilingWarnPebbles && ceilingWarnPebbleConfigs) {
          ceilingWarnPebbleGroup.visible = pebblesAllowed && clamped > 0.04;
          if (ceilingWarnPebbleGroup.visible) {
            for (let i = 0; i < ceilingWarnPebbles.length; i += 1) {
              const p = ceilingWarnPebbles[i];
              const pc = ceilingWarnPebbleConfigs[i];
              const cycle = (clamped * 2.4 + pc.phaseOffset) % 1;
              const tFall = cycle * 0.86;
              const y = Math.max(pc.minY, pc.startY - 0.5 * 9.8 * tFall * tFall);
              const landed = y <= pc.minY + 1e-4;
              p.position.set(
                pc.x + pc.driftX * Math.min(1, tFall * 1.15),
                y,
                pc.z + pc.driftZ * Math.min(1, tFall * 1.15)
              );
              p.rotation.set(
                landed ? 0.2 : pc.spin * tFall,
                pc.spin * 0.6 * tFall,
                landed ? -0.15 : pc.spin * 0.8 * tFall
              );
            }
          }
        }

        if (ceilingDustGroup && targetDustMeshes && ceilingDustConfigs && ceilingDustMat) {
          const veilOpacity = dustAllowed ? Math.sin(clamped * Math.PI) * 0.24 : 0;
          ceilingDustGroup.visible = dustAllowed && veilOpacity > 0.01;
          ceilingDustMat.opacity = veilOpacity;
          if (ceilingDustGroup.visible) {
            for (let i = 0; i < targetDustMeshes.length; i += 1) {
              const puff = targetDustMeshes[i];
              const dc = ceilingDustConfigs[i];
              const drift = (clamped * 1.4 + dc.phase) % 1;
              const py = soffitY - 0.14 - drift * 2.15;
              puff.position.set(dc.warnX, Math.max(0.28, py), dc.warnZ);
              puff.scale.setScalar(dc.baseScale * (0.48 + drift * 0.55));
            }
          }
        }
        break;
      }

      if (ceilingSoffitRimMesh) ceilingSoffitRimMesh.visible = true;
      if (targetRubbleGroup) targetRubbleGroup.visible = false;
      if (ceilingCrackGroup) ceilingCrackGroup.visible = false;
      if (ceilingCavityGroup) {
        ceilingCavityGroup.visible = false;
        ceilingCavityGroup.scale.set(1, 1, 1);
      }
      if (ceilingCrackMeshes && ceilingCrackConfigs) {
        for (let i = 0; i < ceilingCrackMeshes.length; i += 1) {
          const cs = ceilingCrackConfigs[i];
          ceilingCrackMeshes[i].scale.set(cs.len, 1, cs.w);
        }
      }
      if (ceilingWarnPebbleGroup) ceilingWarnPebbleGroup.visible = false;
      if (ceilingDustGroup) ceilingDustGroup.visible = false;
      if (ceilingDustMat) ceilingDustMat.opacity = 0;

      for (let i = 0; i < ceilingDebrisMeshes.length; i += 1) {
        const mesh = ceilingDebrisMeshes[i];
        const cfg = ceilingDebrisConfigs[i];
        if (mesh.userData) {
          mesh.userData.manualState = 'fallen';
          if (mesh.userData.baseMaterial && mesh.material !== mesh.userData.baseMaterial) {
            mesh.material = mesh.userData.baseMaterial;
          }
        }
        mesh.castShadow = false;
        mesh.position.set(cfg.startX, cfg.startY, cfg.startZ);
        mesh.rotation.set(0, cfg.startRotY, 0);
        mesh.scale.set(cfg.sx, cfg.dormantSy ?? cfg.sy, cfg.sz);
      }
      break;
    }

    case HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE: {
      const {
        furnitureGroup,
        looseCargoMeshes,
        looseCargoConfigs,
        furnitureWarnSplinterGroup,
        furnitureWarnSplinters,
        furnitureWarnSplinterConfigs,
        furnitureDustGroup,
        furnitureDustMeshes,
        furnitureDustConfigs,
        furnitureDustMat,
        minLocalX = -1.78,
        maxLocalX = 1.78,
        spanHalfW = 1.78,
        pivotX = 0,
        pivotZ = -1.56,
        fallenPivotZ = -1.1,
        dormantPitch = 0.055,
        dormantRoll = -0.025,
        warnEndPitch = 0.095,
        warnEndRoll = -0.015,
        collapsedPitch = Math.PI * 0.5,
        collapsedRoll = 0,
        fallenYaw = 0.014,
        clearedPitch = 0.016,
        clearedRoll = -0.005,
      } = data;
      if (!furnitureGroup) return;

      const splintersAllowed = isParticleBufferAllowed(furnitureWarnSplinterGroup, data);
      const dustAllowed = isParticleBufferAllowed(furnitureDustGroup, data);
      const evalPivotY = (pitch, roll, yaw = 0) =>
        spanHalfW *
          (Math.abs(Math.sin(roll)) * Math.abs(Math.cos(pitch)) +
            Math.abs(Math.sin(yaw)) * Math.abs(Math.sin(pitch))) +
        0.005 * Math.sin(Math.max(0, Math.min(Math.PI * 0.5, pitch)));
      const clampCargoX = (val, half) =>
        Math.max(minLocalX + half + 0.06, Math.min(maxLocalX - half - 0.06, val));
      const clampCargoZ = (val, half) =>
        Math.max(-1.92 + half, Math.min(1.88 - half, val));

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        if (furnitureWarnSplinterGroup) furnitureWarnSplinterGroup.visible = false;
        if (furnitureDustGroup) furnitureDustGroup.visible = false;
        if (furnitureDustMat) furnitureDustMat.opacity = 0;

        const hasExplicitDisp =
          Number.isFinite(data.furnitureDispLocalX) ||
          Number.isFinite(data.furnitureDispLocalZ);
        const dispLocalX = Number.isFinite(data.furnitureDispLocalX)
          ? data.furnitureDispLocalX
          : 0;
        const dispLocalZ =
          data.isAftermathCleared &&
          (!hasExplicitDisp || Math.abs(data.furnitureDispLocalZ || 0) < 1e-4)
            ? ROTTEN_FURNITURE_HANDLING_LIMITS.minDispZ
            : Number.isFinite(data.furnitureDispLocalZ)
              ? data.furnitureDispLocalZ
              : 0;

        const pose = computeRottenFurniturePose(data, dispLocalX, dispLocalZ);
        furnitureGroup.position.set(pose.curPivotX, pose.curPivotY, pose.curPivotZ);
        furnitureGroup.rotation.set(pose.pitch, pose.yaw, pose.roll);

        if (looseCargoMeshes && looseCargoConfigs) {
          const cargoMinX = pose.minLocalX;
          const cargoMaxX = pose.maxLocalX;
          const clampMovedCargoX = (val, half) =>
            Math.max(cargoMinX + half + 0.06, Math.min(cargoMaxX - half - 0.06, val));
          const compT = pose.compactionT;
          const pushT = pose.pushProgress;

          for (let i = 0; i < looseCargoMeshes.length; i += 1) {
            const mesh = looseCargoMeshes[i];
            const cfg = looseCargoConfigs[i];
            const clearedRy = (cfg.dormantRotY || 0) * 0.5;
            const rx = cfg.restRotX + (clearedPitch - cfg.restRotX) * compT;
            const ry = cfg.restRotY + (clearedRy - cfg.restRotY) * compT;
            const rz = cfg.restRotZ + (clearedRoll - cfg.restRotZ) * compT;
            const minGroundedY = computeMinGroundedCenterY(
              cfg.halfX,
              cfg.halfY,
              cfg.halfZ,
              rx,
              ry,
              rz
            );
            const targetClearedY = Math.max(minGroundedY, cfg.clearedY ?? minGroundedY);
            const fallenGroundedY = Math.max(minGroundedY, cfg.restY);
            const ty = fallenGroundedY + (targetClearedY - fallenGroundedY) * compT;

            const shiftedRestX = cfg.restX + pose.dispLocalX;
            const shiftedClearedX = cfg.clearedX + pose.dispLocalX;
            const tx = clampMovedCargoX(
              shiftedRestX + (shiftedClearedX - shiftedRestX) * pushT,
              cfg.halfX
            );

            const baseRestZ = clampCargoZ(cfg.restZ, cfg.halfZ);
            const sweptLimitZ = Math.min(
              baseRestZ + Math.max(0, pose.dispLocalZ),
              pose.maxLocalZ - cfg.halfZ - 0.04
            );
            const sweepBlend = Math.min(1, pushT / 0.12);
            const sweptZ = baseRestZ + (sweptLimitZ - baseRestZ) * sweepBlend;
            const wallTuckedZ = Math.max(
              -1.92 + cfg.halfZ,
              Math.min(-1.5 - cfg.halfZ * 0.25, cfg.clearedZ)
            );
            const rawZ = sweptZ + (wallTuckedZ - sweptZ) * compT;
            const clampedZ = Math.max(
              -1.92 + cfg.halfZ,
              Math.min(pose.maxLocalZ - cfg.halfZ - 0.02, rawZ)
            );
            const tz =
              pushT <= 1e-4 ? rawZ : rawZ + (clampedZ - rawZ) * sweepBlend;

            mesh.position.set(tx, ty, tz);
            mesh.rotation.set(rx, ry, rz);
          }
        }
        break;
      }

      if (state === 'active') {
        if (furnitureWarnSplinterGroup) furnitureWarnSplinterGroup.visible = false;

        const tipNorm = Math.min(1, clamped / 0.66);
        const tipEase =
          tipNorm < 1
            ? tipNorm * tipNorm * (1.28 - 0.28 * tipNorm)
            : 1 - Math.sin(((clamped - 0.66) / 0.34) * Math.PI) * 0.01;

        const rawSlideZ = Math.max(0, Math.min(1, (clamped - 0.36) / 0.38));
        const slideZEase = rawSlideZ * rawSlideZ * (3 - 2 * rawSlideZ);
        const curPivotZ = pivotZ + (fallenPivotZ - pivotZ) * slideZEase;

        const pitch = warnEndPitch + (collapsedPitch - warnEndPitch) * tipEase;
        const roll = warnEndRoll + (collapsedRoll - warnEndRoll) * Math.min(1, tipEase);
        const yaw = fallenYaw * slideZEase;
        const curPivotY = evalPivotY(pitch, roll, yaw);

        furnitureGroup.position.set(pivotX, curPivotY, curPivotZ);
        furnitureGroup.rotation.set(pitch, yaw, roll);

        if (looseCargoMeshes && looseCargoConfigs) {
          for (let i = 0; i < looseCargoMeshes.length; i += 1) {
            const mesh = looseCargoMeshes[i];
            const cfg = looseCargoConfigs[i];
            const dormantRy = cfg.dormantRotY || 0;
            evalFurnitureShelfPoint(
              cfg.shelfX,
              cfg.shelfY,
              cfg.shelfZRel + 0.025,
              pivotX,
              curPivotY,
              curPivotZ,
              pitch,
              roll,
              _furnitureShelfPtScratch
            );
            const slideSpan = Math.max(0.05, cfg.slideEnd - cfg.slideStart);
            const rawSlide = Math.max(0, Math.min(1, (clamped - cfg.slideStart) / slideSpan));
            const slideEase = rawSlide * rawSlide * (3 - 2 * rawSlide);

            const rx = pitch + (cfg.restRotX - pitch) * slideEase;
            const ry = dormantRy + (cfg.restRotY - dormantRy) * slideEase;
            const rz = roll + (cfg.restRotZ - roll) * slideEase;
            const minGroundedY = computeMinGroundedCenterY(
              cfg.halfX,
              cfg.halfY,
              cfg.halfZ,
              rx,
              ry,
              rz
            );

            const arcLift = Math.sin(slideEase * Math.PI) * cfg.arcHeight;
            const rawX = _furnitureShelfPtScratch.x + (cfg.restX - _furnitureShelfPtScratch.x) * slideEase;
            const rawY = _furnitureShelfPtScratch.y + (cfg.restY - _furnitureShelfPtScratch.y) * slideEase + arcLift;
            const rawZ = _furnitureShelfPtScratch.z + (cfg.restZ - _furnitureShelfPtScratch.z) * slideEase;

            mesh.position.set(
              clampCargoX(rawX, cfg.halfX),
              Math.max(minGroundedY, rawY),
              clampCargoZ(rawZ, cfg.halfZ)
            );
            mesh.rotation.set(rx, ry, rz);
          }
        }

        if (furnitureDustGroup && furnitureDustMeshes && furnitureDustConfigs && furnitureDustMat) {
          furnitureDustGroup.visible = dustAllowed;
          const impactBurst =
            clamped < 0.55
              ? 0.14 + clamped * 0.25
              : Math.sin(((clamped - 0.55) / 0.45) * Math.PI) * 0.46;
          furnitureDustMat.opacity = dustAllowed ? Math.max(0, Math.min(0.48, impactBurst)) : 0;
          if (furnitureDustGroup.visible) {
            for (let i = 0; i < furnitureDustMeshes.length; i += 1) {
              const puff = furnitureDustMeshes[i];
              const cfg = furnitureDustConfigs[i];
              const spread = 0.2 + clamped * 1.2;
              puff.position.set(
                clampCargoX(cfg.baseX + cfg.dx * spread, 0.24),
                0.14 + clamped * cfg.lift,
                clampCargoZ(cfg.baseZ + cfg.dz * clamped, 0.24)
              );
              puff.scale.setScalar(cfg.baseScale * (0.55 + clamped * 1.15));
            }
          }
        }
        break;
      }

      if (state === 'warning') {
        const creep = clamped * clamped * (3 - 2 * clamped);
        const envelope = Math.sin(clamped * Math.PI);
        const shudderPitch = Math.sin(clamped * Math.PI * 14) * 0.006 * envelope;
        const shudderRoll = Math.cos(clamped * Math.PI * 12) * 0.003 * envelope;

        const pitch = dormantPitch + (warnEndPitch - dormantPitch) * creep + shudderPitch;
        const roll = dormantRoll + (warnEndRoll - dormantRoll) * creep + shudderRoll;
        const curPivotY = evalPivotY(pitch, roll);

        furnitureGroup.position.set(pivotX, curPivotY, pivotZ);
        furnitureGroup.rotation.set(pitch, 0, roll);

        if (looseCargoMeshes && looseCargoConfigs) {
          for (let i = 0; i < looseCargoMeshes.length; i += 1) {
            const mesh = looseCargoMeshes[i];
            const cfg = looseCargoConfigs[i];
            const dormantRy = cfg.dormantRotY || 0;
            const creepZRel = cfg.shelfZRel + creep * 0.025;
            evalFurnitureShelfPoint(
              cfg.shelfX,
              cfg.shelfY,
              creepZRel,
              pivotX,
              curPivotY,
              pivotZ,
              pitch,
              roll,
              _furnitureShelfPtScratch
            );
            const minGroundedY = computeMinGroundedCenterY(
              cfg.halfX,
              cfg.halfY,
              cfg.halfZ,
              pitch,
              dormantRy,
              roll
            );
            mesh.position.set(
              _furnitureShelfPtScratch.x,
              Math.max(minGroundedY, _furnitureShelfPtScratch.y),
              _furnitureShelfPtScratch.z
            );
            mesh.rotation.set(pitch, dormantRy, roll);
          }
        }

        if (furnitureWarnSplinterGroup && furnitureWarnSplinters && furnitureWarnSplinterConfigs) {
          furnitureWarnSplinterGroup.visible = splintersAllowed;
          if (furnitureWarnSplinterGroup.visible) {
            for (let i = 0; i < furnitureWarnSplinters.length; i += 1) {
              const sp = furnitureWarnSplinters[i];
              const cfg = furnitureWarnSplinterConfigs[i];
              const t = (clamped * cfg.speed + cfg.phase) % 1;
              const dropDist = Math.max(0.08, cfg.startY - 0.02);
              const y = Math.max(0.015, cfg.startY - t * t * dropDist);
              sp.position.set(cfg.x, y, cfg.z + t * 0.08);
              sp.rotation.set(t * cfg.rotSpeed, t * 2.2, t * cfg.rotSpeed * 0.7);
            }
          }
        }

        if (furnitureDustGroup && furnitureDustMeshes && furnitureDustConfigs && furnitureDustMat) {
          furnitureDustGroup.visible = dustAllowed;
          furnitureDustMat.opacity = dustAllowed ? 0.06 + clamped * 0.16 : 0;
          if (furnitureDustGroup.visible) {
            for (let i = 0; i < furnitureDustMeshes.length; i += 1) {
              const puff = furnitureDustMeshes[i];
              const cfg = furnitureDustConfigs[i];
              const spread = 0.08 + clamped * 0.24;
              puff.position.set(
                clampCargoX(cfg.baseX + cfg.dx * spread, 0.22),
                0.24 + (i % 2) * 0.45 - clamped * 0.14,
                clampCargoZ(-1.58 + cfg.dz * spread, 0.22)
              );
              puff.scale.setScalar(cfg.baseScale * (0.32 + clamped * 0.32));
            }
          }
        }
        break;
      }

      if (furnitureWarnSplinterGroup) furnitureWarnSplinterGroup.visible = false;
      if (furnitureDustGroup) furnitureDustGroup.visible = false;
      if (furnitureDustMat) furnitureDustMat.opacity = 0;

      const dormantPivotY = evalPivotY(dormantPitch, dormantRoll);
      furnitureGroup.position.set(pivotX, dormantPivotY, pivotZ);
      furnitureGroup.rotation.set(dormantPitch, 0, dormantRoll);

      if (looseCargoMeshes && looseCargoConfigs) {
        for (let i = 0; i < looseCargoMeshes.length; i += 1) {
          const mesh = looseCargoMeshes[i];
          const cfg = looseCargoConfigs[i];
          const dormantRy = cfg.dormantRotY || 0;
          evalFurnitureShelfPoint(
            cfg.shelfX,
            cfg.shelfY,
            cfg.shelfZRel,
            pivotX,
            dormantPivotY,
            pivotZ,
            dormantPitch,
            dormantRoll,
            _furnitureShelfPtScratch
          );
          const minGroundedY = computeMinGroundedCenterY(
            cfg.halfX,
            cfg.halfY,
            cfg.halfZ,
            dormantPitch,
            dormantRy,
            dormantRoll
          );
          mesh.position.set(
            _furnitureShelfPtScratch.x,
            Math.max(minGroundedY, _furnitureShelfPtScratch.y),
            _furnitureShelfPtScratch.z
          );
          mesh.rotation.set(dormantPitch, dormantRy, dormantRoll);
        }
      }
      break;
    }

    case HAZARD_TYPES.FALLING_PIPES_FIXTURES: {
      const pipeGroup = data.pipeGroup || data.pipesBundleGroup;
      if (!pipeGroup) return;

      const pipeRestY = Number.isFinite(data.pipeRestY)
        ? data.pipeRestY
        : FALLING_PIPES_CONSTANTS.pipeRestY ?? 3.12;
      const overheadZ = Number.isFinite(data.overheadZ) ? data.overheadZ : -0.95;
      const impactZ = Number.isFinite(data.impactZ) ? data.impactZ : 0;
      const baseX = Number.isFinite(data.baseX) ? data.baseX : 0;
      const clearedX = Number.isFinite(data.clearedX) ? data.clearedX : -1.7;
      const clearedZ = Number.isFinite(data.clearedZ) ? data.clearedZ : 0;

      const dustGroup = data.pipeDustGroup || data.pipesDustGroup;
      const dustMeshes = data.pipeDustMeshes || data.dustMeshes;
      const dustConfigs = data.pipeDustConfigs;
      const dustMat = data.pipeDustMat;
      const dustAllowed = isParticleBufferAllowed(dustGroup, data);

      const halfX = Number.isFinite(data.spanHalfW) ? data.spanHalfW : 1.08;
      const halfY = 0.144;
      const halfZ = Number.isFinite(data.pipeRadius) ? data.pipeRadius : 0.16;

      const warnEndY = pipeRestY - 0.065;
      const warnEndZ = overheadZ + 0.02;
      const warnEndRotX = 0.04;
      const warnEndRotZ = -0.09;
      const restMinY = Number.isFinite(data.restMinY)
        ? data.restMinY
        : computeMinGroundedCenterY(halfX, halfY, halfZ, 0, 0, 0);

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        if (dustGroup) dustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;

        if (pipeGroup.userData?.manualState) {
          break;
        }

        if (data.isAftermathCleared) {
          const clearedMinY = computeMinGroundedCenterY(halfX, halfY, halfZ, 0, Math.PI * 0.5, 0);
          pipeGroup.position.set(clearedX, clearedMinY, clearedZ);
          pipeGroup.rotation.set(0, Math.PI * 0.5, 0);
        } else if (
          Number.isFinite(data.pipesDispLocalX) ||
          Number.isFinite(data.pipesDispLocalZ)
        ) {
          const pose = computeFallingPipesPose(
            data,
            data.pipesDispLocalX || 0,
            data.pipesDispLocalZ || 0
          );
          pipeGroup.position.set(pose.curPivotX, pose.curPivotY, pose.curPivotZ);
          pipeGroup.rotation.set(pose.pitch, pose.yaw, pose.roll);
        } else {
          pipeGroup.position.set(baseX, restMinY, impactZ);
          pipeGroup.rotation.set(0, 0, 0);
        }
        break;
      }

      if (state === 'active') {
        const p = clamped;
        const hingeEndX = baseX - 0.02;
        const hingeEndY = warnEndY - 0.48;
        const hingeEndZ = warnEndZ + 0.04;
        const hingeEndRotX = warnEndRotX + 0.06;
        const hingeEndRotZ = warnEndRotZ - 0.25;

        let curX;
        let curY;
        let curZ;
        let curRotX;
        let curRotY;
        let curRotZ;

        if (p <= 0.26) {
          const t1 = p / 0.26;
          const e1 = t1 * t1;
          curX = baseX + (hingeEndX - baseX) * e1;
          curY = warnEndY + (hingeEndY - warnEndY) * e1;
          curZ = warnEndZ + (hingeEndZ - warnEndZ) * e1;
          curRotX = warnEndRotX + (hingeEndRotX - warnEndRotX) * e1;
          curRotY = 0;
          curRotZ = warnEndRotZ + (hingeEndRotZ - warnEndRotZ) * e1;
        } else if (p <= 0.78) {
          const t2 = (p - 0.26) / 0.52;
          const grav = Math.pow(t2, 1.75);
          const smooth = t2 * t2 * (3 - 2 * t2);
          curX = hingeEndX + (baseX - hingeEndX) * smooth;
          curY = hingeEndY + (restMinY - hingeEndY) * grav;
          curZ = hingeEndZ + (impactZ - hingeEndZ) * smooth;
          curRotX = hingeEndRotX + (0 - hingeEndRotX) * smooth;
          curRotY = 0;
          curRotZ = hingeEndRotZ + (0 - hingeEndRotZ) * smooth;
        } else {
          const t3 = (p - 0.78) / 0.22;
          const bounce = Math.sin(t3 * Math.PI) * (1 - t3) * 0.035;
          const rollOsc = Math.sin(t3 * Math.PI * 2) * (1 - t3) * 0.03;
          curX = baseX;
          curY = restMinY + bounce;
          curZ = impactZ + rollOsc * 0.25;
          curRotX = rollOsc;
          curRotY = 0;
          curRotZ = bounce * 0.1;
        }

        const minFloorY = computeMinGroundedCenterY(
          halfX,
          halfY,
          halfZ,
          curRotX,
          curRotY,
          curRotZ
        );
        pipeGroup.position.set(curX, Math.max(minFloorY, curY), curZ);
        pipeGroup.rotation.set(curRotX, curRotY, curRotZ);

        if (dustGroup && dustMeshes && dustConfigs && dustMat) {
          if (dustAllowed && p >= 0.68) {
            const dp = Math.min(1, (p - 0.68) / 0.32);
            dustGroup.visible = true;
            dustMat.opacity = Math.sin(dp * Math.PI) * 0.38;
            for (let i = 0; i < dustMeshes.length; i += 1) {
              const mesh = dustMeshes[i];
              const cfg = dustConfigs[i];
              const s = 0.45 + dp * (cfg.maxScale - 0.45);
              mesh.position.set(cfg.impX * (0.85 + dp * 0.22), 0.08 + dp * 0.18, cfg.impZ);
              mesh.scale.set(s * 1.15, s * 0.6, s * 1.05);
            }
          } else {
            dustGroup.visible = false;
            dustMat.opacity = 0;
          }
        }
        break;
      }

      if (state === 'warning') {
        const shudderEnv = Math.sin(clamped * Math.PI);
        const vibX = Math.sin(clamped * Math.PI * 26) * 0.012 * shudderEnv;
        const vibY = Math.cos(clamped * Math.PI * 22) * 0.011 * shudderEnv;
        const vibZ = Math.sin(clamped * Math.PI * 18) * 0.011 * shudderEnv;
        const sagEase = clamped * clamped;

        pipeGroup.position.set(
          baseX + vibX,
          pipeRestY + (warnEndY - pipeRestY) * sagEase + vibY,
          overheadZ + (warnEndZ - overheadZ) * sagEase + vibZ
        );
        pipeGroup.rotation.set(
          warnEndRotX * sagEase + vibZ * 0.4,
          0,
          warnEndRotZ * sagEase + vibX * 0.5
        );

        if (dustGroup && dustMeshes && dustConfigs && dustMat) {
          dustGroup.visible = dustAllowed;
          dustMat.opacity = dustAllowed ? Math.sin(clamped * Math.PI) * 0.28 : 0;
          if (dustGroup.visible) {
            for (let i = 0; i < dustMeshes.length; i += 1) {
              const mesh = dustMeshes[i];
              const cfg = dustConfigs[i];
              const s = 0.35 + clamped * 0.55;
              mesh.position.set(cfg.warnX, cfg.warnY - clamped * 0.28, cfg.warnZ + clamped * 0.08);
              mesh.scale.set(s, s * 0.85, s);
            }
          }
        }
        break;
      }

      if (dustGroup) {
        dustGroup.visible = false;
        if (dustMeshes && dustConfigs) {
          for (let i = 0; i < dustMeshes.length; i += 1) {
            const cfg = dustConfigs[i];
            dustMeshes[i].position.set(cfg.warnX, cfg.warnY, cfg.warnZ);
          }
        }
      }
      if (dustMat) dustMat.opacity = 0;
      pipeGroup.position.set(baseX, pipeRestY, overheadZ);
      pipeGroup.rotation.set(0, 0, 0);
      break;
    }

    case HAZARD_TYPES.STEAM_PIPE_BURST: {
      const {
        steamGroup,
        pipeGroup,
        repairPatchGroup,
        tapeWrapBandMeshes,
        steamCloud,
        steamPlumeGroup,
        steamMat,
        pipeMainY = 1.38,
        lineZ = -1.86,
        leftUnionPlate,
        rightUnionPlate,
        gasketRing,
        valveWheelMesh,
        valveWheelGroup,
        condensationGroup,
        condensationDrops,
        condensationConfigs,
        condensationMat,
        plumeLobeMeshes,
        plumeLobeConfigs,
      } = data;
      const targetPipeGroup = steamGroup || pipeGroup;
      const cloud = steamCloud || steamPlumeGroup;
      const wheel = valveWheelMesh || valveWheelGroup;
      if (!targetPipeGroup || !cloud || !steamMat) return;

      const isCleared = Boolean(data.isAftermathCleared);
      const repP = Math.max(0, Math.min(1, Number(data.repairProgress) || 0));
      const condAllowed = isParticleBufferAllowed(condensationGroup, data);
      const steamAllowed = isParticleBufferAllowed(cloud, data);

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        targetPipeGroup.position.set(0, 0, lineZ);
        if (leftUnionPlate) leftUnionPlate.position.x = isCleared ? -0.022 : -0.028;
        if (rightUnionPlate) rightUnionPlate.position.x = isCleared ? 0.022 : 0.028;
        if (gasketRing) {
          gasketRing.position.set(0, isCleared ? 0 : -0.008, isCleared ? 0 : 0.028);
        }
        if (repairPatchGroup) {
          repairPatchGroup.visible = isCleared;
          repairPatchGroup.scale.set(1, 1, 1);
          if (Array.isArray(tapeWrapBandMeshes)) {
            for (let i = 0; i < tapeWrapBandMeshes.length; i += 1) {
              const band = tapeWrapBandMeshes[i];
              band.visible = isCleared;
              band.scale.set(1, 1, 1);
            }
          }
        }
        if (wheel) {
          wheel.rotation.z = isCleared && !data.repairCompletedByTape ? -Math.PI * 0.75 : 0;
        }
        if (condensationGroup) condensationGroup.visible = false;
        if (condensationMat) condensationMat.opacity = 0;

        cloud.visible = false;
        steamMat.opacity = 0.0;
        if (plumeLobeMeshes && plumeLobeConfigs) {
          for (let i = 0; i < plumeLobeMeshes.length; i += 1) {
            const lobe = plumeLobeMeshes[i];
            const cfg = plumeLobeConfigs[i];
            lobe.visible = false;
            lobe.position.set(cfg.startX, cfg.startY, cfg.startZ);
            lobe.scale.setScalar(cfg.startScale);
          }
        }
        break;
      }

      if (repairPatchGroup) {
        if (state === 'active' && repP > 0.02) {
          repairPatchGroup.visible = true;
          repairPatchGroup.scale.set(1, 1, 1);
          if (Array.isArray(tapeWrapBandMeshes)) {
            const bandStarts = [0.16, 0.28, 0.4, 0.52, 0.64, 0.78];
            for (let i = 0; i < tapeWrapBandMeshes.length; i += 1) {
              const band = tapeWrapBandMeshes[i];
              const start = bandStarts[i] ?? 0.2 + i * 0.11;
              const localT = Math.max(0, Math.min(1, (repP - start) / 0.14));
              band.visible = localT > 0.01;
              const radialScale = 0.88 + 0.12 * localT;
              const widthScale = 0.25 + 0.75 * localT;
              band.scale.set(radialScale, widthScale, radialScale);
            }
          }
        } else {
          repairPatchGroup.visible = false;
          repairPatchGroup.scale.set(1, 1, 1);
        }
      }

      if (state === 'active') {
        const p = Math.max(0, Number(progress) || 0);
        const recoilAmp = 0.012;
        const vibX = Math.sin(p * Math.PI * 26) * recoilAmp;
        const vibY = Math.cos(p * Math.PI * 22) * recoilAmp * 0.5;
        targetPipeGroup.position.set(vibX, vibY, lineZ);
        if (leftUnionPlate) leftUnionPlate.position.x = -0.028;
        if (rightUnionPlate) rightUnionPlate.position.x = 0.028;
        if (gasketRing) gasketRing.position.set(0, -0.008, 0.028);
        if (wheel) wheel.rotation.z = 0;
        if (condensationGroup) condensationGroup.visible = false;
        if (condensationMat) condensationMat.opacity = 0;

        cloud.visible = steamAllowed;
        if (steamAllowed) {
          const ease =
            p <= 0.4
              ? (p / 0.4) * 0.5 + 0.5 * ((p / 0.4) * (p / 0.4) * (3 - 2 * (p / 0.4)))
              : 1;
          steamMat.opacity =
            p <= 0.4
              ? 0.74 + (0.86 - 0.74) * ease
              : 0.86 - 0.03 * (1 - Math.cos((p - 0.4) * 2.6));
          if (plumeLobeMeshes && plumeLobeConfigs) {
            for (let i = 0; i < plumeLobeMeshes.length; i += 1) {
              const lobe = plumeLobeMeshes[i];
              const cfg = plumeLobeConfigs[i];
              lobe.visible = true;
              const warnX = cfg.startX + (cfg.steadyX - cfg.startX) * 0.35;
              const warnY = cfg.startY + (cfg.steadyY - cfg.startY) * 0.35;
              const warnZ = cfg.startZ + (cfg.steadyZ - cfg.startZ) * 0.35;
              const warnScaleX = cfg.startScale + (cfg.steadyScaleX - cfg.startScale) * 0.38;
              const warnScaleY = cfg.startScale + (cfg.steadyScaleY - cfg.startScale) * 0.38;
              const warnScaleZ = cfg.startScale + (cfg.steadyScaleZ - cfg.startScale) * 0.38;
              if (p <= 0.4) {
                lobe.position.set(
                  warnX + (cfg.steadyX - warnX) * ease,
                  warnY + (cfg.steadyY - warnY) * ease,
                  warnZ + (cfg.steadyZ - warnZ) * ease
                );
                lobe.scale.set(
                  warnScaleX + (cfg.steadyScaleX - warnScaleX) * ease,
                  warnScaleY + (cfg.steadyScaleY - warnScaleY) * ease,
                  warnScaleZ + (cfg.steadyScaleZ - warnScaleZ) * ease
                );
              } else {
                const u = p - 0.4;
                lobe.position.set(
                  cfg.steadyX + 0.05 * Math.sin(u * (2.2 + i * 0.25)),
                  cfg.steadyY + 0.05 * Math.sin(u * (1.8 + i * 0.2)),
                  cfg.steadyZ + 0.04 * Math.sin(u * (2.4 + i * 0.2))
                );
                lobe.scale.set(
                  cfg.steadyScaleX + 0.05 * Math.sin(u * (2.3 + i * 0.22)),
                  cfg.steadyScaleY + 0.05 * Math.sin(u * (2.0 + i * 0.18)),
                  cfg.steadyScaleZ + 0.05 * Math.sin(u * (2.5 + i * 0.24))
                );
              }
            }
          }
        } else {
          steamMat.opacity = 0;
        }
        break;
      }

      if (state === 'warning') {
        const warnEase = clamped * clamped * (3 - 2 * clamped);
        const vibAmp = warnEase * 0.015;
        const vibX = Math.sin(clamped * Math.PI * 30) * vibAmp;
        const vibY = Math.cos(clamped * Math.PI * 24) * vibAmp * 0.45;
        targetPipeGroup.position.set(vibX, vibY, lineZ);

        if (leftUnionPlate) leftUnionPlate.position.x = -0.022 - warnEase * 0.006;
        if (rightUnionPlate) rightUnionPlate.position.x = 0.022 + warnEase * 0.006;
        if (gasketRing) gasketRing.position.set(0, -warnEase * 0.008, warnEase * 0.028);
        if (wheel) wheel.rotation.z = Math.sin(clamped * Math.PI * 18) * 0.04 * warnEase;

        if (condensationGroup && condensationDrops && condensationConfigs && condensationMat) {
          condensationGroup.visible = condAllowed;
          condensationMat.opacity = condAllowed ? Math.sin(clamped * Math.PI) * 0.72 : 0;
          if (condensationGroup.visible) {
            for (let i = 0; i < condensationDrops.length; i += 1) {
              const drop = condensationDrops[i];
              const cfg = condensationConfigs[i];
              const cycle = (clamped * cfg.speed + cfg.phase) % 1;
              const dropY = pipeMainY - 0.08 - cycle * cycle * cfg.dropDist;
              drop.position.set(cfg.x, Math.max(0.03, dropY), cfg.z);
            }
          }
        }

        cloud.visible = steamAllowed;
        steamMat.opacity = steamAllowed ? 0.74 * warnEase : 0;
        if (cloud.visible && plumeLobeMeshes && plumeLobeConfigs) {
          for (let i = 0; i < plumeLobeMeshes.length; i += 1) {
            const lobe = plumeLobeMeshes[i];
            const cfg = plumeLobeConfigs[i];
            lobe.visible = true;
            const warnX = cfg.startX + (cfg.steadyX - cfg.startX) * 0.35;
            const warnY = cfg.startY + (cfg.steadyY - cfg.startY) * 0.35;
            const warnZ = cfg.startZ + (cfg.steadyZ - cfg.startZ) * 0.35;
            const warnScaleX = cfg.startScale + (cfg.steadyScaleX - cfg.startScale) * 0.38;
            const warnScaleY = cfg.startScale + (cfg.steadyScaleY - cfg.startScale) * 0.38;
            const warnScaleZ = cfg.startScale + (cfg.steadyScaleZ - cfg.startScale) * 0.38;
            lobe.position.set(
              cfg.startX + (warnX - cfg.startX) * warnEase,
              cfg.startY + (warnY - cfg.startY) * warnEase,
              cfg.startZ + (warnZ - cfg.startZ) * warnEase
            );
            lobe.scale.set(
              cfg.startScale + (warnScaleX - cfg.startScale) * warnEase,
              cfg.startScale + (warnScaleY - cfg.startScale) * warnEase,
              cfg.startScale + (warnScaleZ - cfg.startScale) * warnEase
            );
          }
        }
        break;
      }

      targetPipeGroup.position.set(0, 0, lineZ);
      if (leftUnionPlate) leftUnionPlate.position.x = -0.022;
      if (rightUnionPlate) rightUnionPlate.position.x = 0.022;
      if (gasketRing) gasketRing.position.set(0, 0, 0);
      if (wheel) wheel.rotation.z = 0;
      if (condensationGroup) condensationGroup.visible = false;
      if (condensationMat) condensationMat.opacity = 0;
      cloud.visible = false;
      steamMat.opacity = 0.0;
      if (plumeLobeMeshes && plumeLobeConfigs) {
        for (let i = 0; i < plumeLobeMeshes.length; i += 1) {
          const lobe = plumeLobeMeshes[i];
          const cfg = plumeLobeConfigs[i];
          lobe.visible = false;
          lobe.position.set(cfg.startX, cfg.startY, cfg.startZ);
          lobe.scale.setScalar(cfg.startScale);
        }
      }
      break;
    }

    case HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING: {
      const {
        junctionDoorGroup,
        doorMesh,
        breakerHandleGroup,
        breakerLeverGroup,
        cableGroup,
        cablesGroup,
        insulationGroup,
        cableRestY = 0,
        arcGroup,
        arcBolts,
        arcMeshes,
        sparkGroup,
        sparkMeshes,
        sparkConfigs,
        glowMesh,
        tipMat,
        arcMat,
        sparkMat,
        glowMat,
      } = data;
      const targetDoor = junctionDoorGroup || doorMesh;
      const targetHandle = breakerHandleGroup || breakerLeverGroup;
      const targetCableGroup = cableGroup || cablesGroup;
      const targetArcBolts = arcBolts || arcMeshes;
      if (!arcGroup || !sparkGroup || !tipMat || !arcMat || !sparkMat || !glowMat) return;

      const arcsAllowed = isParticleBufferAllowed(arcGroup, data);
      const sparksAllowed = isParticleBufferAllowed(sparkGroup, data);
      const isInsulated = Boolean(data.isAftermathCleared);
      const leverProgress = isInsulated
        ? 1
        : Number.isFinite(data.breakerLeverProgress)
          ? Math.max(0, Math.min(1, data.breakerLeverProgress))
          : 0;
      if (targetHandle) {
        targetHandle.rotation.x = -0.58 + (0.52 - -0.58) * leverProgress;
      }

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        const disabledKey = isInsulated ? 'disabled:insulated' : 'disabled:safe';
        if (targetDoor) targetDoor.rotation.y = isInsulated ? 0 : -0.78;
        arcGroup.visible = false;
        sparkGroup.visible = false;
        if (glowMesh) glowMesh.visible = false;
        if (insulationGroup) insulationGroup.visible = isInsulated;
        arcMat.opacity = 0;
        sparkMat.opacity = 0;
        glowMat.opacity = 0;
        tipMat.color.setHex(HAZARD_PALETTE.copperWire);
        if (tipMat.emissive) tipMat.emissive.setHex(0x000000);
        if ('emissiveIntensity' in tipMat) tipMat.emissiveIntensity = 0;
        if (targetCableGroup) {
          targetCableGroup.position.y = cableRestY;
          targetCableGroup.rotation.z = 0;
        }
        data._visualStateKey = disabledKey;
        break;
      }

      if (insulationGroup) insulationGroup.visible = false;

      if (state === 'active') {
        const p = Math.max(0, Number(progress) || 0);
        const surgeRamp = p <= 0.25 ? p / 0.25 : 1;
        const crackle = Math.abs(Math.sin(p * Math.PI * 18));

        if (targetDoor) targetDoor.rotation.y = -0.92;
        arcGroup.visible = arcsAllowed;
        sparkGroup.visible = sparksAllowed;
        if (glowMesh) {
          glowMesh.visible = true;
          glowMesh.scale.setScalar(0.76 + surgeRamp * 0.28 + crackle * 0.24);
        }

        arcMat.color.setHex(HAZARD_PALETTE.arcWhiteBlue);
        arcMat.opacity = arcsAllowed ? 0.72 + crackle * 0.26 * surgeRamp : 0;
        sparkMat.color.setHex(HAZARD_PALETTE.sparkYellow);
        sparkMat.opacity = sparksAllowed
          ? 0.85 + 0.12 * surgeRamp * (0.5 + 0.5 * Math.cos(p * Math.PI * 12))
          : 0;
        glowMat.color.setHex(HAZARD_PALETTE.arcWhiteBlue);
        glowMat.opacity = 0.36 + (0.16 + crackle * 0.2) * surgeRamp;

        if (tipMat.emissive) {
          tipMat.emissive.setHex(HAZARD_PALETTE.arcWhiteBlue);
          tipMat.emissiveIntensity = 2.0 + crackle * 1.0 * surgeRamp;
        }

        if (arcGroup.visible && targetArcBolts) {
          for (let b = 0; b < targetArcBolts.length; b += 1) {
            const bolt = targetArcBolts[b];
            const jitter = Math.sin(p * Math.PI * (16 + b * 6) + b * 2.1);
            const sy = 0.9 + Math.abs(jitter) * 0.22;
            bolt.scale.set(0.92 + Math.abs(jitter) * 0.25, sy, 0.92 + Math.abs(jitter) * 0.25);
          }
        }

        if (sparkGroup.visible && sparkMeshes && sparkConfigs) {
          for (let i = 0; i < sparkMeshes.length; i += 1) {
            const cfg = sparkConfigs[i];
            const t = (cfg.speed + p * cfg.activeSpeed + cfg.phase) % 1;
            const spark = sparkMeshes[i];
            spark.position.set(
              cfg.originX + cfg.dx * t * 1.15,
              cfg.originY + cfg.dy * t - 0.65 * t * t,
              cfg.originZ + cfg.dz * t * 1.15
            );
            spark.scale.setScalar(Math.max(0.18, 1.05 - t * 0.85));
          }
        }

        if (targetCableGroup) {
          targetCableGroup.position.y = cableRestY;
          targetCableGroup.rotation.z = Math.sin(p * Math.PI * 22) * 0.026;
        }
        data._visualStateKey = 'active';
        break;
      }

      if (state === 'warning') {
        const ease = clamped * clamped * (3 - 2 * clamped);
        const flicker = Math.sin(clamped * Math.PI * 22) * Math.cos(clamped * Math.PI * 9);
        const endArcRamp = clamped > 0.88 ? (clamped - 0.88) / 0.12 : 0;
        const preArcFlash = endArcRamp > 0 || (clamped > 0.45 && flicker > 0.35);

        if (targetDoor) targetDoor.rotation.y = -0.78 - 0.14 * ease;
        arcGroup.visible = arcsAllowed && preArcFlash;
        arcMat.color.setHex(
          endArcRamp > 0.5 ? HAZARD_PALETTE.arcWhiteBlue : HAZARD_PALETTE.sparkYellow
        );
        arcMat.opacity = !arcsAllowed
          ? 0
          : endArcRamp > 0
            ? 0.72 * (endArcRamp * endArcRamp * (3 - 2 * endArcRamp))
            : preArcFlash
              ? 0.42 + clamped * 0.22
              : 0;

        sparkGroup.visible = sparksAllowed;
        sparkMat.color.setHex(HAZARD_PALETTE.sparkYellow);
        sparkMat.opacity = sparksAllowed ? 0.35 + ease * 0.5 : 0;

        if (glowMesh) {
          glowMesh.visible = true;
          glowMesh.scale.setScalar(0.36 + ease * 0.4 + Math.abs(flicker) * 0.08 * ease);
        }
        glowMat.color.setHex(
          endArcRamp > 0.5 ? HAZARD_PALETTE.arcWhiteBlue : HAZARD_PALETTE.sparkYellow
        );
        glowMat.opacity = 0.1 + ease * 0.26;

        if (tipMat.emissive) {
          tipMat.emissive.setHex(HAZARD_PALETTE.sparkYellow);
          tipMat.emissiveIntensity =
            0.56 + ease * 1.44 + Math.abs(Math.sin(clamped * Math.PI * 22)) * 0.22 * (1 - endArcRamp);
        }

        if (sparkGroup.visible && sparkMeshes && sparkConfigs) {
          const spread = 0.55 + ease * 0.6;
          for (let i = 0; i < sparkMeshes.length; i += 1) {
            const cfg = sparkConfigs[i];
            const t = (clamped * cfg.speed + cfg.phase) % 1;
            const spark = sparkMeshes[i];
            spark.position.set(
              cfg.originX + cfg.dx * t * spread,
              cfg.originY + cfg.dy * t - 0.65 * t * t,
              cfg.originZ + cfg.dz * t * spread
            );
            spark.scale.setScalar(Math.max(0.18, (0.65 + ease * 0.4) * (1 - t * 0.85)));
          }
        }

        if (targetCableGroup) {
          targetCableGroup.position.y = cableRestY;
          targetCableGroup.rotation.z = Math.sin(clamped * Math.PI * 28) * 0.022 * ease;
        }
        data._visualStateKey = 'warning';
        break;
      }

      if (targetDoor) targetDoor.rotation.y = -0.78;
      arcGroup.visible = false;
      sparkGroup.visible = false;
      if (glowMesh) glowMesh.visible = false;
      if (insulationGroup) insulationGroup.visible = false;
      arcMat.opacity = 0;
      sparkMat.opacity = 0;
      glowMat.opacity = 0;
      if (tipMat.emissive) tipMat.emissive.setHex(0x000000);
      if ('emissiveIntensity' in tipMat) tipMat.emissiveIntensity = 0;
      if (targetCableGroup) {
        targetCableGroup.position.y = cableRestY;
        targetCableGroup.rotation.z = 0;
      }
      data._visualStateKey = 'dormant';
      break;
    }

    case HAZARD_TYPES.COLLAPSING_FLOOR_GRATE: {
      const {
        grateRestY = FLOOR_GRATE_CONSTANTS.grateRestY ?? 0.009,
        leftLeafGroup,
        rightLeafGroup,
        bolts,
        boltRestPositions,
        brokenStubsGroup,
        warningFragGroup,
        warningFragments,
        warningFragConfigs,
        debrisGroup,
        debrisMeshes,
        debrisConfigs,
        dustGroup,
        dustMeshes,
        dustConfigs,
        dustMat,
        securedCoverGroup,
      } = data;
      if (!leftLeafGroup || !rightLeafGroup) return;

      const warnFragsAllowed = isParticleBufferAllowed(warningFragGroup, data);
      const dustAllowed = isParticleBufferAllowed(dustGroup, data);

      if (data.isAftermathCleared) {
        if (data._visualStateKey === 'secured') break;
        leftLeafGroup.rotation.z = -1.28;
        rightLeafGroup.rotation.z = 1.24;
        leftLeafGroup.position.y = grateRestY - 0.139;
        rightLeafGroup.position.y = grateRestY - 0.131;

        if (securedCoverGroup) {
          securedCoverGroup.visible = true;
          securedCoverGroup.position.set(0, 0, 0);
          securedCoverGroup.rotation.set(0, 0, 0);
          for (let i = 1; i < securedCoverGroup.children.length; i += 1) {
            const bChild = securedCoverGroup.children[i];
            if (bChild?.position) bChild.position.y = 0.025;
          }
        }
        if (brokenStubsGroup) brokenStubsGroup.visible = false;
        if (warningFragGroup) warningFragGroup.visible = false;
        if (dustGroup) dustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;
        if (debrisGroup) debrisGroup.visible = false;
        if (bolts && boltRestPositions) {
          for (let i = 0; i < bolts.length; i += 1) {
            const bp = boltRestPositions[i];
            bolts[i].visible = !bp.inPit;
          }
        }
        data._visualStateKey = 'secured';
        break;
      }

      if (securedCoverGroup && !(data.grateSecureProgress > 0)) {
        securedCoverGroup.visible = false;
      }

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        if (data._visualStateKey === 'disabled') break;
        leftLeafGroup.rotation.z = -1.28;
        rightLeafGroup.rotation.z = 1.24;
        leftLeafGroup.position.y = grateRestY - 0.139;
        rightLeafGroup.position.y = grateRestY - 0.131;

        if (brokenStubsGroup) brokenStubsGroup.visible = true;
        if (warningFragGroup) warningFragGroup.visible = false;
        if (dustGroup) dustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;

        if (debrisGroup && debrisMeshes && debrisConfigs) {
          debrisGroup.visible = true;
          for (let i = 0; i < debrisMeshes.length; i += 1) {
            const cfg = debrisConfigs[i];
            const shard = debrisMeshes[i];
            shard.position.set(cfg.endX, cfg.endY, cfg.endZ);
            shard.rotation.set(0.12, cfg.rotY, 0.08);
          }
        }
        if (bolts && boltRestPositions) {
          for (let i = 0; i < bolts.length; i += 1) {
            const bp = boltRestPositions[i];
            const bolt = bolts[i];
            bolt.visible = true;
            bolt.position.set(bp.sx, bp.sy, bp.sz);
            bolt.rotation.z = i % 2 === 0 ? 1.35 : -1.25;
          }
        }
        data._visualStateKey = 'disabled';
        break;
      }

      if (state === 'active') {
        const gravL = Math.min(1, clamped / 0.74);
        const gravR = Math.min(1, clamped / 0.78);
        const settleT = clamped > 0.74 ? (clamped - 0.74) / 0.26 : 0;
        const bounce = settleT > 0 ? Math.sin(settleT * Math.PI) * (1 - settleT) * 0.05 : 0;
        const easeL = gravL * gravL - bounce;
        const easeR = gravR * gravR - bounce * 0.85;

        leftLeafGroup.rotation.z = -0.156 - easeL * 1.124;
        rightLeafGroup.rotation.z = 0.156 + easeR * 1.084;
        leftLeafGroup.position.y = grateRestY - 0.012 - Math.min(1, gravL * gravL) * 0.127;
        rightLeafGroup.position.y = grateRestY - 0.012 - Math.min(1, gravR * gravR) * 0.119;

        if (brokenStubsGroup) brokenStubsGroup.visible = true;
        if (warningFragGroup) warningFragGroup.visible = false;

        if (bolts && boltRestPositions) {
          for (let i = 0; i < bolts.length; i += 1) {
            const bp = boltRestPositions[i];
            const bolt = bolts[i];
            bolt.visible = true;
            const warnTopY = bp.y + 0.018;
            const fallY = warnTopY + (bp.sy - warnTopY) * (clamped * clamped);
            const jump = bp.inPit ? 0 : Math.sin(clamped * Math.PI) * 0.09;
            bolt.position.set(
              bp.x + (bp.sx - bp.x) * clamped,
              fallY + jump,
              bp.z + (bp.sz - bp.z) * clamped
            );
            bolt.rotation.z = (i % 2 === 0 ? 1.35 : -1.25) * clamped;
          }
        }

        if (debrisGroup && debrisMeshes && debrisConfigs) {
          debrisGroup.visible = true;
          for (let i = 0; i < debrisMeshes.length; i += 1) {
            const cfg = debrisConfigs[i];
            const shard = debrisMeshes[i];
            const gravShard = clamped * clamped;
            const py = cfg.inPit
              ? 0.012 + (cfg.endY - 0.012) * gravShard
              : 0.014 + Math.sin(clamped * Math.PI) * cfg.arcH;
            shard.position.set(
              cfg.startX + (cfg.endX - cfg.startX) * clamped,
              py,
              cfg.startZ + (cfg.endZ - cfg.startZ) * clamped
            );
            shard.rotation.set(clamped * 2.4, cfg.rotY, clamped * 1.8);
          }
        }

        if (dustGroup && dustMeshes && dustConfigs && dustMat) {
          dustGroup.visible = dustAllowed;
          dustMat.opacity = dustAllowed ? Math.max(0, Math.sin(clamped * Math.PI) * 0.36) : 0;
          if (dustGroup.visible) {
            for (let i = 0; i < dustMeshes.length; i += 1) {
              const cfg = dustConfigs[i];
              const puff = dustMeshes[i];
              puff.position.set(
                cfg.dx * (0.2 + clamped * 0.8),
                0.04 + cfg.riseY * clamped,
                cfg.dz * (0.2 + clamped * 0.8)
              );
              puff.scale.setScalar(cfg.baseScale * (0.55 + clamped * 1.05));
            }
          }
        }

        data._visualStateKey = 'active';
        break;
      }

      if (state === 'warning') {
        const vib = Math.sin(clamped * Math.PI * 26) * (0.004 + clamped * 0.01) * clamped;
        const bend = clamped * clamped * 0.156;

        leftLeafGroup.rotation.z = -bend + vib;
        rightLeafGroup.rotation.z = bend - vib;
        leftLeafGroup.position.y = grateRestY - clamped * 0.012;
        rightLeafGroup.position.y = grateRestY - clamped * 0.012;

        if (brokenStubsGroup) brokenStubsGroup.visible = false;
        if (debrisGroup) debrisGroup.visible = false;
        if (dustGroup) dustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;

        if (bolts && boltRestPositions) {
          for (let i = 0; i < bolts.length; i += 1) {
            const bp = boltRestPositions[i];
            const bolt = bolts[i];
            bolt.visible = true;
            const rattle = Math.abs(Math.sin(clamped * Math.PI * (20 + i * 5))) * 0.009 * clamped;
            bolt.position.set(bp.x, bp.y + clamped * 0.018 + rattle, bp.z);
            bolt.rotation.z =
              Math.sin(clamped * Math.PI * 18 + i) * 0.16 * Math.sin(clamped * Math.PI);
          }
        }

        if (warningFragGroup && warningFragments && warningFragConfigs) {
          warningFragGroup.visible = warnFragsAllowed;
          if (warningFragGroup.visible) {
            for (let i = 0; i < warningFragments.length; i += 1) {
              const cfg = warningFragConfigs[i];
              const chip = warningFragments[i];
              const t = (clamped * cfg.speed + cfg.phase) % 1;
              chip.visible = t < 0.96;
              chip.position.set(
                cfg.x + Math.sin(t * Math.PI * 2 + i) * 0.025,
                0.012 - t * t * 0.63,
                cfg.z
              );
              chip.rotation.set(t * 3.1, i * 0.8, t * 2.4);
            }
          }
        }

        data._visualStateKey = 'warning';
        break;
      }

      if (data._visualStateKey === 'dormant') break;

      leftLeafGroup.rotation.z = 0;
      rightLeafGroup.rotation.z = 0;
      leftLeafGroup.position.y = grateRestY;
      rightLeafGroup.position.y = grateRestY;

      if (brokenStubsGroup) brokenStubsGroup.visible = false;
      if (warningFragGroup) warningFragGroup.visible = false;
      if (debrisGroup) debrisGroup.visible = false;
      if (dustGroup) dustGroup.visible = false;
      if (dustMat) dustMat.opacity = 0;

      if (bolts && boltRestPositions) {
        for (let i = 0; i < bolts.length; i += 1) {
          const bp = boltRestPositions[i];
          const bolt = bolts[i];
          bolt.visible = true;
          bolt.position.set(bp.x, bp.y, bp.z);
          bolt.rotation.set(0, 0, 0);
        }
      }

      data._visualStateKey = 'dormant';
      break;
    }

    case HAZARD_TYPES.WALL_COLLAPSE: {
      const {
        wallZ = -CELL_SIZE * 0.5,
        slabHalfX = 0.47,
        slabHalfY = 0.52,
        slabHalfZ = 0.022,
        crackBaseZ = -CELL_SIZE * 0.5 + 0.044,
        cavityMesh,
        rebarGroup,
        slabMeshes,
        slabConfigs,
        crackGroup,
        warningGroup,
        warningChunks,
        warningChunkConfigs,
        wallRubbleGroup,
        wallRubbleMeshes,
        wallRubbleConfigs,
        wallDustGroup,
        wallDustMeshes,
        wallDustConfigs,
        dustMat,
      } = data;
      if (!slabMeshes || !slabConfigs) return;

      const warnChipsAllowed = isParticleBufferAllowed(warningGroup, data);
      const wallDustAllowed = isParticleBufferAllowed(wallDustGroup, data);

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        const cleared = Boolean(data.isAftermathCleared);
        const partialClear =
          !cleared && Number.isFinite(data.wallClearProgress)
            ? Math.max(0, Math.min(1, data.wallClearProgress))
            : 0;
        if (partialClear > 1e-4) {
          updateWallCollapseClearVisuals(hazardRoot, partialClear);
          break;
        }
        const targetKey = cleared ? 'cleared' : 'disabled';
        if (data._visualStateKey === targetKey) break;

        if (cavityMesh) cavityMesh.visible = true;
        if (rebarGroup) rebarGroup.visible = true;

        for (let i = 0; i < slabMeshes.length; i += 1) {
          const sc = slabConfigs[i];
          const slab = slabMeshes[i];
          if (cleared) {
            slab.position.set(sc.clearedX, sc.clearedY, sc.clearedZ);
            slab.rotation.set(sc.clearedRx, sc.clearedRy, sc.clearedRz);
          } else {
            slab.position.set(sc.endX, sc.endY, sc.endZ);
            slab.rotation.set(sc.endRx, sc.endRy, sc.endRz);
          }
        }
        if (crackGroup) crackGroup.visible = false;
        if (warningGroup) warningGroup.visible = false;
        if (wallDustGroup) wallDustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;

        if (wallRubbleGroup && wallRubbleMeshes && wallRubbleConfigs) {
          wallRubbleGroup.visible = true;
          for (let i = 0; i < wallRubbleMeshes.length; i += 1) {
            const rc = wallRubbleConfigs[i];
            const block = wallRubbleMeshes[i];
            block.scale.set(rc.scaleX, rc.scaleY, rc.scaleZ);
            if (cleared) {
              block.position.set(rc.clearedX, rc.clearedY, rc.clearedZ);
              block.rotation.set(rc.clearedRx, rc.clearedRy, rc.clearedRz);
            } else {
              block.position.set(rc.endX, rc.endY, rc.endZ);
              block.rotation.set(rc.endRx, rc.endRy, rc.endRz);
            }
          }
        }
        data._visualStateKey = targetKey;
        break;
      }

      if (state === 'active') {
        if (cavityMesh) cavityMesh.visible = true;
        if (rebarGroup) rebarGroup.visible = true;

        for (let i = 0; i < slabMeshes.length; i += 1) {
          const sc = slabConfigs[i];
          const slab = slabMeshes[i];
          const u =
            clamped <= sc.detachDelay
              ? 0
              : Math.min(1, (clamped - sc.detachDelay) / Math.max(1e-4, 1 - sc.detachDelay));

          let rawX;
          let rawY;
          let rawZ;
          let rx;
          let ry;
          let rz;

          if (u <= sc.tImpact) {
            const tau = u / Math.max(1e-4, sc.tImpact);
            const tauSq = tau * tau;
            const gravEase = 0.18 * tau + 0.82 * tauSq;
            rawX = sc.restX + (sc.impactX - sc.restX) * tau;
            rawY = sc.warnEndY - (sc.warnEndY - sc.endY) * gravEase;
            rawZ = sc.warnEndZ + (sc.impactZ - sc.warnEndZ) * tau;
            rx = sc.warnRx + (sc.endRx - sc.warnRx) * tau;
            ry = sc.endRy * tau;
            rz = sc.endRz * tau;
          } else if (u <= sc.tSettle) {
            const bt = (u - sc.tImpact) / Math.max(1e-4, sc.tSettle - sc.tImpact);
            const bounce = Math.sin(bt * Math.PI) * sc.bounceH;
            rawX = sc.impactX + (sc.endX - sc.impactX) * bt;
            rawY = sc.endY + bounce;
            rawZ = sc.impactZ + (sc.endZ - sc.impactZ) * bt;
            rx = sc.endRx - Math.sin(bt * Math.PI) * 0.05;
            ry = sc.endRy;
            rz = sc.endRz;
          } else {
            rawX = sc.endX;
            rawY = sc.endY;
            rawZ = sc.endZ;
            rx = sc.endRx;
            ry = sc.endRy;
            rz = sc.endRz;
          }

          const ext = computeBoxOrientedExtents(slabHalfX, slabHalfY, slabHalfZ, rx, ry, rz);
          slab.position.set(
            rawX,
            Math.max(ext.extentY + 0.002, rawY),
            Math.max(wallZ + ext.extentZ, rawZ)
          );
          slab.rotation.set(rx, ry, rz);
        }

        if (crackGroup) crackGroup.visible = false;

        if (warningGroup && warningChunks && warningChunkConfigs) {
          const chipFade = Math.max(0, 1 - clamped / 0.35);
          if (warnChipsAllowed && chipFade > 0.01) {
            warningGroup.visible = true;
            for (let i = 0; i < warningChunks.length; i += 1) {
              const wc = warningChunkConfigs[i];
              const chip = warningChunks[i];
              const sx = wc.sx * chipFade;
              const sy = wc.sy * chipFade;
              const sz = wc.sz * chipFade;
              const chipExt = computeBoxOrientedExtents(
                sx * 0.5,
                sy * 0.5,
                sz * 0.5,
                3.1,
                i * 0.7,
                2.4
              );
              chip.scale.set(sx, sy, sz);
              chip.position.set(
                wc.endX + Math.sin(Math.PI) * 0.025,
                chipExt.extentY + 0.002,
                Math.max(wallZ + chipExt.extentZ + 0.002, wc.endZ)
              );
              chip.rotation.set(3.1, i * 0.7, 2.4);
            }
          } else {
            warningGroup.visible = false;
          }
        }

        if (wallRubbleGroup && wallRubbleMeshes && wallRubbleConfigs) {
          wallRubbleGroup.visible = true;
          const emergeScale = Math.min(1, 0.25 + (clamped / 0.14) * 0.75);
          for (let i = 0; i < wallRubbleMeshes.length; i += 1) {
            const rc = wallRubbleConfigs[i];
            const block = wallRubbleMeshes[i];
            const sMul = emergeScale;
            block.scale.set(rc.scaleX * sMul, rc.scaleY * sMul, rc.scaleZ * sMul);
            const arcY = Math.sin(clamped * Math.PI) * rc.arcH;
            const ease = clamped * clamped;
            const rx = rc.endRx * (0.2 + 0.8 * clamped) + Math.sin(clamped * Math.PI) * 1.4;
            const ry = rc.endRy * clamped;
            const rz = rc.endRz * clamped + Math.sin(clamped * Math.PI) * 0.85;
            const rubExt = computeBoxOrientedExtents(
              rc.scaleX * sMul * 0.5,
              rc.scaleY * sMul * 0.5,
              rc.scaleZ * sMul * 0.5,
              rx,
              ry,
              rz
            );
            const rawY = rc.startY + (rc.endY - rc.startY) * ease + arcY;
            const rawZ = rc.startZ + (rc.endZ - rc.startZ) * clamped;
            block.position.set(
              rc.startX + (rc.endX - rc.startX) * clamped,
              Math.max(rubExt.extentY + 0.002, rawY),
              Math.max(wallZ + rubExt.extentZ + 0.004, rawZ)
            );
            block.rotation.set(rx, ry, rz);
          }
        }

        if (wallDustGroup && wallDustMeshes && wallDustConfigs && dustMat) {
          wallDustGroup.visible = wallDustAllowed;
          dustMat.opacity = wallDustAllowed
            ? Math.max(0, (0.22 + Math.sin(clamped * Math.PI) * 0.36) * (1 - clamped * clamped))
            : 0;
          if (wallDustGroup.visible) {
            for (let i = 0; i < wallDustMeshes.length; i += 1) {
              const dc = wallDustConfigs[i];
              const puff = wallDustMeshes[i];
              puff.position.set(
                dc.x * (0.82 + clamped * 0.38),
                dc.warnEndY + dc.riseY * clamped,
                wallZ + 0.22 + dc.reachZ * clamped
              );
              puff.scale.setScalar(dc.baseScale * (0.65 + clamped * 1.15));
            }
          }
        }

        data._visualStateKey = 'active';
        break;
      }

      if (state === 'warning') {
        const tremor = Math.sin(Math.PI * clamped);
        const lean = Math.pow(clamped, 1.35);
        const vibAmp = 0.018 * tremor;

        if (cavityMesh) cavityMesh.visible = clamped > 0.16;
        if (rebarGroup) rebarGroup.visible = clamped > 0.4;

        let bulgeSum = 0;
        for (let i = 0; i < slabMeshes.length; i += 1) {
          const sc = slabConfigs[i];
          const slab = slabMeshes[i];
          const vibX = Math.sin(clamped * Math.PI * (26 + i * 5)) * vibAmp;
          const vibY = Math.cos(clamped * Math.PI * (22 + i * 4)) * (vibAmp * 0.65);
          const rx = sc.warnRx * lean;
          const ry = 0;
          const rz = vibX * 0.85;
          const bulge = sc.bulgeZ * lean;
          bulgeSum += bulge;
          const ext = computeBoxOrientedExtents(slabHalfX, slabHalfY, slabHalfZ, rx, ry, rz);
          const rawY = sc.restY - sc.warnDropY * lean + vibY;
          const rawZ = sc.restZ + bulge;
          slab.position.set(
            sc.restX + vibX,
            Math.max(ext.extentY + 0.002, rawY),
            Math.max(wallZ + ext.extentZ, rawZ)
          );
          slab.rotation.set(rx, ry, rz);
        }

        if (crackGroup) {
          crackGroup.visible = true;
          const crackScale = 0.95 + clamped * 0.27;
          crackGroup.scale.set(crackScale, crackScale, 1);
          crackGroup.position.y = 1.22 - clamped * 0.014;
          crackGroup.position.z = crackBaseZ + bulgeSum / slabMeshes.length;
        }

        if (warningGroup && warningChunks && warningChunkConfigs) {
          warningGroup.visible = warnChipsAllowed;
          if (warningGroup.visible) {
            for (let i = 0; i < warningChunks.length; i += 1) {
              const wc = warningChunkConfigs[i];
              const chip = warningChunks[i];
              chip.scale.set(wc.sx, wc.sy, wc.sz);
              const localT =
                clamped <= wc.startFrac
                  ? 0
                  : Math.min(1, (clamped - wc.startFrac) / Math.max(1e-4, wc.endFrac - wc.startFrac));
              const fallEase = localT * localT;
              const chipRx = localT * 3.1;
              const chipRy = i * 0.7;
              const chipRz = localT * 2.4;
              const chipExt = computeBoxOrientedExtents(
                wc.sx * 0.5,
                wc.sy * 0.5,
                wc.sz * 0.5,
                chipRx,
                chipRy,
                chipRz
              );
              const floorRestY = chipExt.extentY + 0.002;
              const chipY = Math.max(
                floorRestY,
                wc.startY * (1 - fallEase) + floorRestY * fallEase
              );
              const chipZ = Math.max(
                wallZ + chipExt.extentZ + 0.002,
                wc.z + (wc.endZ - wc.z) * localT
              );
              chip.position.set(
                wc.x + (wc.endX - wc.x) * localT + Math.sin(localT * Math.PI) * 0.025,
                chipY,
                chipZ
              );
              chip.rotation.set(chipRx, chipRy, chipRz);
            }
          }
        }

        if (wallRubbleGroup) wallRubbleGroup.visible = false;

        if (wallDustGroup && wallDustMeshes && wallDustConfigs && dustMat) {
          wallDustGroup.visible = wallDustAllowed;
          dustMat.opacity = wallDustAllowed
            ? Math.min(0.22, Math.sin(clamped * Math.PI * 0.5) * 0.22)
            : 0;
          if (wallDustGroup.visible) {
            for (let i = 0; i < wallDustMeshes.length; i += 1) {
              const dc = wallDustConfigs[i];
              const puff = wallDustMeshes[i];
              puff.position.set(
                dc.x * (0.72 + 0.1 * clamped),
                dc.startY + (dc.warnEndY - dc.startY) * clamped,
                wallZ + 0.08 + clamped * 0.14
              );
              puff.scale.setScalar(dc.baseScale * (0.35 + clamped * 0.3));
            }
          }
        }

        data._visualStateKey = 'warning';
        break;
      }

      if (data._visualStateKey === 'dormant') break;
      if (cavityMesh) cavityMesh.visible = false;
      if (rebarGroup) rebarGroup.visible = false;
      for (let i = 0; i < slabMeshes.length; i += 1) {
        const sc = slabConfigs[i];
        const slab = slabMeshes[i];
        slab.position.set(sc.restX, sc.restY, sc.restZ);
        slab.rotation.set(0, 0, 0);
      }
      if (crackGroup) {
        crackGroup.visible = true;
        crackGroup.scale.set(0.95, 0.95, 1);
        crackGroup.position.set(0, 1.22, crackBaseZ);
      }
      if (warningGroup) warningGroup.visible = false;
      if (wallRubbleGroup) wallRubbleGroup.visible = false;
      if (wallDustGroup) wallDustGroup.visible = false;
      if (dustMat) dustMat.opacity = 0;

      data._visualStateKey = 'dormant';
      break;
    }

    case HAZARD_TYPES.FALLING_WATER_TANK: {
      const {
        tankRestY = WATER_TANK_CONSTANTS.tankRestY,
        tankFallenY = WATER_TANK_CONSTANTS.tankFallenY,
        strapRestY = 2.74,
        sideSign = 1,
        surgeLength = 2.55,
        surgeHalfWidth = 1.05,
        brokenStraps,
        pipeStubMesh,
        tankGroup,
        seamMesh,
        leakGroup,
        leakDrops,
        leakDropConfigs,
        leakStreams,
        tankDebrisGroup,
        tankDebrisMeshes,
        tankDebrisConfigs,
        tankDustGroup,
        tankDustMeshes,
        tankDustConfigs,
        tankDustMat,
        surgeGroup,
        surgeSheetMesh,
        crestMesh,
        sprayMeshes,
        sprayConfigs,
        puddleMesh,
        leakMat,
        surgeMat,
        puddleMat,
      } = data;
      if (!tankGroup) return;

      const leakAllowed = isParticleBufferAllowed(leakGroup, data);
      const surgeAllowed = isParticleBufferAllowed(surgeGroup, data);
      const dustAllowed = isParticleBufferAllowed(tankDustGroup, data);

      const sSign = sideSign >= 0 ? 1 : -1;
      const impactProg = WATER_TANK_CONSTANTS.impactProgress;
      const settleEndProg = 0.48;
      const impactX = sSign * 0.52;
      const impactZ = -0.24;
      const impactRy = sSign * 1.18;
      const fallenX = sSign * WATER_TANK_CONSTANTS.fallenLocalX;
      const fallenZ = WATER_TANK_CONSTANTS.fallenLocalZ;
      const fallenRy = sSign * 1.48;

      const warnEndY = tankRestY - 0.055;
      const warnEndZ = 0.02;
      const warnEndRotX = 0.045;
      const warnEndRotZ = -sSign * 0.06;
      const warnEndStrapY = strapRestY - 0.035;

      const puddleCenterZ = Math.min(0.95, (surgeLength - 0.65) * 0.5);
      const puddleScaleX = Math.min(0.96, surgeHalfWidth * 0.9);
      const puddleScaleY = (surgeLength + 0.62) * 0.48;
      const puddleCenterX = Math.max(-0.55, Math.min(0.55, fallenX * 0.26));

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        const isCleared = Boolean(data.isAftermathCleared);
        const clearP = isCleared
          ? 1
          : Math.max(0, Math.min(1, Number(data.waterTankClearProgress) || 0));
        updateWaterTankClearVisuals(hazardRoot, clearP, data.waterTankApproachDir);
        break;
      }

      if (state === 'active') {
        if (clamped <= impactProg) {
          const dropT = clamped / impactProg;
          const grav = dropT * dropT;
          const smooth = dropT * dropT * (3 - 2 * dropT);
          const wobble = Math.sin(dropT * Math.PI) * (1 - 0.35 * dropT);
          tankGroup.position.set(
            impactX * smooth,
            warnEndY + (tankFallenY - warnEndY) * grav,
            warnEndZ + (impactZ - warnEndZ) * smooth
          );
          tankGroup.rotation.set(
            warnEndRotX * (1 - smooth) + wobble * 0.14,
            impactRy * smooth,
            warnEndRotZ * (1 - smooth) - sSign * wobble * 0.12
          );
        } else if (clamped <= settleEndProg) {
          const settleT = (clamped - impactProg) / (settleEndProg - impactProg);
          const settleEase = settleT * settleT * (3 - 2 * settleT);
          const bounce = Math.sin(settleT * Math.PI) * (1 - settleT) * 0.048;
          tankGroup.position.set(
            impactX + (fallenX - impactX) * settleEase,
            tankFallenY + bounce,
            impactZ + (fallenZ - impactZ) * settleEase
          );
          tankGroup.rotation.set(0, impactRy + (fallenRy - impactRy) * settleEase, 0);
        } else {
          tankGroup.position.set(fallenX, tankFallenY, fallenZ);
          tankGroup.rotation.set(0, fallenRy, 0);
        }

        const crackT = Math.min(1, clamped / impactProg);
        if (seamMesh) {
          seamMesh.scale.set(1 + 0.24 * crackT, 1 + 1.0 * crackT, 1 + 0.24 * crackT);
        }

        if (pipeStubMesh) {
          const pipeT = Math.min(1, clamped / 0.22);
          const pipeEase = pipeT * pipeT * (3 - 2 * pipeT);
          pipeStubMesh.position.set(0.34, 2.88 - 0.075 * pipeEase, -0.06);
          pipeStubMesh.rotation.set(0.24 * pipeEase, 0, -sSign * 0.32 * pipeEase);
        }

        if (brokenStraps) {
          const rightSideIndex = sSign > 0 ? 1 : 0;
          for (let i = 0; i < brokenStraps.length; i += 1) {
            const strap = brokenStraps[i];
            const delay = i === rightSideIndex ? 0 : 0.08;
            const snapT = Math.max(0, Math.min(1, (clamped - delay) / 0.2));
            const strapBaseRotZ = -sSign * 0.045;
            const targetRotZ = i === 0 ? -0.58 : 0.64;
            strap.position.y = warnEndStrapY + (strapRestY + 0.14 - warnEndStrapY) * snapT;
            strap.rotation.z = strapBaseRotZ + (targetRotZ - strapBaseRotZ) * snapT;
            strap.rotation.x = 0.3 * snapT;
          }
        }

        if (tankDebrisGroup && tankDebrisMeshes && tankDebrisConfigs) {
          tankDebrisGroup.visible = true;
          const debT = Math.min(1, clamped / 0.42);
          const debEase = debT * debT;
          for (let i = 0; i < tankDebrisMeshes.length; i += 1) {
            const dc = tankDebrisConfigs[i];
            const frag = tankDebrisMeshes[i];
            const arcY = Math.sin(debT * Math.PI) * dc.arcH;
            frag.position.set(
              dc.startX + (dc.endX - dc.startX) * debEase,
              dc.startY + (0.025 - dc.startY) * debEase + arcY,
              dc.startZ + (dc.endZ - dc.startZ) * debEase
            );
            frag.rotation.set(debT * 2.8, dc.rotY, debT * 2.1);
          }
        }

        if (tankDustGroup && tankDustMeshes && tankDustConfigs && tankDustMat) {
          const dustWinStart = 0.26;
          const dustWinEnd = 0.68;
          if (dustAllowed && clamped > dustWinStart && clamped < dustWinEnd) {
            const dustT = (clamped - dustWinStart) / (dustWinEnd - dustWinStart);
            const dustEase = 1 - Math.pow(1 - dustT, 2);
            tankDustGroup.visible = true;
            tankDustMat.opacity = Math.sin(dustT * Math.PI) * 0.55;
            for (let i = 0; i < tankDustMeshes.length; i += 1) {
              const dc = tankDustConfigs[i];
              const flake = tankDustMeshes[i];
              const rad = dc.impactRadius * dustEase;
              flake.position.set(
                Math.max(-1.65, Math.min(1.65, impactX + dc.impactDirX * rad)),
                0.05 + Math.sin(dustT * Math.PI) * dc.impactLift,
                Math.max(-1.75, Math.min(1.75, impactZ + dc.impactDirZ * rad))
              );
              flake.rotation.set(dustT * 1.6, i * 0.7 + dustT, dustT * 1.2);
              const sc = dc.baseScale * (1.2 + dustEase * 1.5);
              flake.scale.set(sc, sc * 0.72, sc);
            }
          } else {
            tankDustGroup.visible = false;
            tankDustMat.opacity = 0;
          }
        }

        const dropFrac = Math.min(1, clamped / impactProg);
        if (leakGroup) leakGroup.visible = leakAllowed && dropFrac < 0.72;
        if (leakStreams) {
          for (let i = 0; i < leakStreams.length; i += 1) leakStreams[i].visible = false;
        }

        const surgeStart = WATER_TANK_CONSTANTS.surgeStartProgress;
        const surgeT =
          clamped <= surgeStart
            ? 0
            : Math.min(1, (clamped - surgeStart) / (1 - surgeStart));
        const reachEase = 1 - Math.pow(1 - surgeT, 2.4);
        const currentFrontZ = 0.45 + reachEase * (surgeLength - 0.45);
        const backZ = -0.62;
        const spanZ = Math.max(0.28, currentFrontZ - backZ);
        const spanX = Math.min(1.86, surgeHalfWidth * (1.28 + reachEase * 0.48));

        if (surgeGroup && surgeSheetMesh && crestMesh && surgeMat) {
          const isSurgeActive = surgeAllowed && surgeT > 0.005;
          surgeGroup.visible = isSurgeActive;
          const surgeOpacity = isSurgeActive ? Math.sin(surgeT * Math.PI) * 0.78 : 0;
          surgeMat.opacity = Math.max(0, surgeOpacity);
          surgeSheetMesh.position.set(
            puddleCenterX * reachEase,
            0.024,
            (backZ + currentFrontZ) * 0.5
          );
          surgeSheetMesh.scale.set(spanX, spanZ, 1);

          crestMesh.position.set(
            puddleCenterX * reachEase,
            0.08 + Math.sin(surgeT * Math.PI) * 0.085,
            currentFrontZ - 0.08
          );
          crestMesh.scale.set(1, spanX * 0.9, 0.85 + Math.sin(surgeT * Math.PI) * 0.42);
        }

        if (sprayMeshes && sprayConfigs && leakMat) {
          leakMat.opacity = !surgeAllowed
            ? 0
            : surgeT > 0.005
              ? Math.sin(surgeT * Math.PI) * 0.72
              : Math.max(0, 0.72 * (1 - dropFrac));
          for (let i = 0; i < sprayMeshes.length; i += 1) {
            const sc = sprayConfigs[i];
            const sp = sprayMeshes[i];
            const arcY = Math.sin(surgeT * Math.PI) * sc.arcH;
            sp.position.set(
              sc.startX + (sc.endX - sc.startX) * reachEase,
              0.06 + arcY,
              0.1 + sc.reachZ * reachEase
            );
            sp.scale.setScalar(sc.baseScale * (0.55 + Math.sin(surgeT * Math.PI) * 0.65));
          }
        }

        if (puddleMesh && puddleMat) {
          puddleMesh.visible = true;
          const preT = Math.min(1, clamped / surgeStart);
          const postT = surgeT > 0 ? reachEase : 0;
          const preCenterZ = 0.12;
          const postTargetZ = puddleCenterZ;
          puddleMesh.position.set(
            puddleCenterX * postT,
            0.012,
            preCenterZ + (postTargetZ - preCenterZ) * postT
          );
          const curSX = 0.58 + preT * 0.06 + (puddleScaleX - 0.64) * postT;
          const curSY = 0.66 + preT * 0.08 + (puddleScaleY - 0.74) * postT;
          puddleMesh.scale.set(curSX, curSY, 1);
          puddleMat.opacity = 0.34 + preT * 0.06 + postT * 0.16;
        }

        data._visualStateKey = 'active';
        break;
      }

      if (state === 'warning') {
        const env = Math.sin(Math.PI * clamped);
        const sagT = clamped * clamped * (3 - 2 * clamped);
        const vibAmp = (0.008 + clamped * 0.022) * env;
        const swayZ = Math.sin(clamped * Math.PI * 20) * (0.035 + clamped * 0.065) * env;
        const swayX = Math.cos(clamped * Math.PI * 16) * (0.02 + clamped * 0.035) * env;

        tankGroup.position.set(
          Math.sin(clamped * Math.PI * 26) * vibAmp,
          tankRestY + (warnEndY - tankRestY) * sagT + Math.cos(clamped * Math.PI * 22) * (vibAmp * 0.4),
          warnEndZ * sagT + Math.cos(clamped * Math.PI * 18) * (vibAmp * 0.45)
        );
        tankGroup.rotation.set(
          warnEndRotX * sagT + swayX,
          0,
          warnEndRotZ * sagT + swayZ
        );
        if (seamMesh) {
          const strainPulse = 1 + 0.08 * env;
          seamMesh.scale.set(strainPulse, strainPulse, 1);
        }

        if (pipeStubMesh) {
          pipeStubMesh.position.set(
            0.34 + Math.sin(clamped * Math.PI * 24) * 0.004 * env,
            2.88,
            -0.06
          );
          pipeStubMesh.rotation.set(0, 0, swayZ * 0.25);
        }

        if (brokenStraps) {
          const rightSideIndex = sSign > 0 ? 1 : 0;
          for (let i = 0; i < brokenStraps.length; i += 1) {
            const strap = brokenStraps[i];
            const extraJitter =
              i === rightSideIndex ? Math.sin(clamped * Math.PI * 28) * 0.04 * env : 0;
            strap.position.y = strapRestY + (warnEndStrapY - strapRestY) * sagT;
            strap.rotation.z = -sSign * 0.045 * sagT + swayZ * 0.35 + extraJitter;
            strap.rotation.x = 0;
          }
        }

        if (tankDebrisGroup) tankDebrisGroup.visible = false;
        if (surgeGroup) surgeGroup.visible = false;
        if (surgeMat) surgeMat.opacity = 0;

        if (tankDustGroup && tankDustMeshes && tankDustConfigs && tankDustMat) {
          const showWarnDust = dustAllowed && env > 0.04;
          tankDustGroup.visible = showWarnDust;
          tankDustMat.opacity = showWarnDust ? env * 0.58 : 0;
          if (showWarnDust) {
            for (let i = 0; i < tankDustMeshes.length; i += 1) {
              const dc = tankDustConfigs[i];
              const flake = tankDustMeshes[i];
              const t = (clamped * 2.1 + dc.phase) % 1;
              const fallY = Math.max(0.03, dc.warnStartY * (1 - t * t));
              flake.position.set(
                dc.warnStartX + dc.warnDriftX * t,
                fallY,
                dc.warnStartZ + dc.warnDriftZ * t
              );
              flake.rotation.set(t * 4.2, i * 0.8 + t * 2.4, t * 3.1);
              const sc = dc.baseScale * (0.45 + 0.55 * env);
              flake.scale.set(sc, sc * 0.65, sc);
            }
          }
        }

        const baseDripOp = WATER_TANK_CONSTANTS.dormantDripOpacity;
        if (leakGroup && leakDrops && leakDropConfigs && leakMat) {
          leakGroup.visible = leakAllowed;
          leakMat.opacity = leakAllowed ? baseDripOp + clamped * (0.86 - baseDripOp) : 0;
          if (leakGroup.visible) {
            for (let i = 0; i < leakDrops.length; i += 1) {
              const cfg = leakDropConfigs[i];
              const drop = leakDrops[i];
              drop.visible = true;
              const t = (clamped * (cfg.speed + clamped * 0.9) + cfg.phase) % 1;
              const gravY = Math.max(0.025, cfg.startY * (1 - t * t));
              const dropScale = Math.min(1, t * 5) * (0.85 + clamped * 0.25);
              drop.position.set(cfg.x, gravY, cfg.z + t * 0.1);
              drop.scale.set(dropScale, dropScale * (1.55 + clamped * 0.35), dropScale);
            }
          }
        }
        if (leakStreams) {
          for (let i = 0; i < leakStreams.length; i += 1) {
            const stream = leakStreams[i];
            stream.visible = leakAllowed && clamped > 0.22;
            const pulse = 0.75 + Math.abs(Math.sin(clamped * Math.PI * (14 + i * 5))) * 0.55;
            stream.scale.set(pulse * (0.7 + clamped * 0.5), 2.04, pulse * (0.7 + clamped * 0.5));
          }
        }

        if (puddleMesh && puddleMat) {
          puddleMesh.visible = clamped > 0.005;
          puddleMesh.position.set(0, 0.012, 0.12);
          const sx = 0.14 + sagT * 0.44;
          const sy = 0.16 + sagT * 0.5;
          puddleMesh.scale.set(sx, sy, 1);
          puddleMat.opacity = clamped * 0.34;
        }

        data._visualStateKey = 'warning';
        break;
      }

      tankGroup.position.set(0, tankRestY, 0);
      tankGroup.rotation.set(0, 0, 0);
      if (seamMesh) seamMesh.scale.set(1, 1, 1);
      if (pipeStubMesh) {
        pipeStubMesh.position.set(0.34, 2.88, -0.06);
        pipeStubMesh.rotation.set(0, 0, 0);
      }

      if (brokenStraps) {
        for (let i = 0; i < brokenStraps.length; i += 1) {
          const strap = brokenStraps[i];
          strap.position.y = strapRestY;
          strap.rotation.set(0, 0, 0);
        }
      }

      if (tankDebrisGroup) tankDebrisGroup.visible = false;
      if (tankDustGroup) tankDustGroup.visible = false;
      if (tankDustMat) tankDustMat.opacity = 0;
      if (surgeGroup) surgeGroup.visible = false;
      if (surgeMat) surgeMat.opacity = 0;
      if (puddleMesh) puddleMesh.visible = false;
      if (puddleMat) puddleMat.opacity = 0;

      if (leakGroup && leakDrops && leakDropConfigs && leakMat) {
        leakGroup.visible = leakAllowed;
        leakMat.opacity = leakAllowed ? WATER_TANK_CONSTANTS.dormantDripOpacity : 0;
        if (leakGroup.visible) {
          const p = Number.isFinite(progress) ? progress : 0;
          const rawCycle = p % 1;
          const cycle = rawCycle < 0 ? rawCycle + 1 : rawCycle;
          const duty = WATER_TANK_CONSTANTS.dormantDripDuty || 0.58;
          for (let i = 0; i < leakDrops.length; i += 1) {
            const drop = leakDrops[i];
            const cfg = leakDropConfigs[i];
            if (i === 0 && cycle < duty) {
              const u = cycle / duty;
              const dropY = Math.max(0.025, cfg.startY * (1 - u * u));
              const detachScale = Math.min(1, u * 4.5) * (1 - Math.max(0, u - 0.9) * 5);
              drop.visible = detachScale > 1e-4;
              drop.position.set(cfg.x, dropY, cfg.z);
              drop.scale.set(
                0.56 * detachScale,
                1.12 * detachScale,
                0.56 * detachScale
              );
            } else {
              drop.visible = false;
            }
          }
        }
      }
      if (leakStreams) {
        for (let i = 0; i < leakStreams.length; i += 1) leakStreams[i].visible = false;
      }

      data._visualStateKey = 'dormant';
      break;
    }

    case HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY: {
      const {
        pivotY = SUSPENDED_MACHINERY_CONSTANTS.pivotY,
        restDropY = SUSPENDED_MACHINERY_CONSTANTS.machineryRestY -
          SUSPENDED_MACHINERY_CONSTANTS.pivotY,
        fallenY = SUSPENDED_MACHINERY_CONSTANTS.fallenY,
        impactLocalZ = SUSPENDED_MACHINERY_CONSTANTS.impactLocalZ,
        sideSign = 1,
        fallenLocalX = SUSPENDED_MACHINERY_CONSTANTS.fallenLocalX,
        fallenLocalZ = SUSPENDED_MACHINERY_CONSTANTS.fallenLocalZ,
        fallenRy = SUSPENDED_MACHINERY_CONSTANTS.fallenRy,
        clearedLocalX = SUSPENDED_MACHINERY_CONSTANTS.clearedLocalX,
        clearedLocalZ = SUSPENDED_MACHINERY_CONSTANTS.clearedLocalZ,
        clearedRy = SUSPENDED_MACHINERY_CONSTANTS.clearedRy,
        trolleyGroup,
        rearCable,
        frontCable,
        rearCableStub,
        frontCableStub,
        machinePivotGroup,
        machineBodyGroup,
        warnBoltGroup,
        warnBoltMeshes,
        warnBoltConfigs,
        machWarnDustGroup,
        machWarnDustMeshes,
        machWarnDustConfigs,
        machWarnDustMat,
        impactDebrisGroup,
        impactDebrisMeshes,
        impactDebrisConfigs,
        impactDustGroup,
        impactDustMeshes,
        impactDustConfigs,
        dustMat,
      } = data;
      if (!machinePivotGroup || !machineBodyGroup) return;

      const warnBoltsAllowed = isParticleBufferAllowed(warnBoltGroup, data);
      const warnDustAllowed = isParticleBufferAllowed(machWarnDustGroup, data);
      const impactDustAllowed = isParticleBufferAllowed(impactDustGroup, data);

      const sSign = sideSign >= 0 ? 1 : -1;
      const fallenLocalY = fallenY - pivotY;
      const halfAx = 0.46;
      const halfAy = 0.3;
      const halfAz = 0.33;
      const bodyCenterOffsetY = 0.035;

      const warnEndX = sSign * 0.04;
      const warnEndY = restDropY - 0.09;
      const warnEndZ = 0.08;
      const warnEndRx = 0.14;
      const warnEndRz = -sSign * 0.06;
      const warnEndTrolleyZ = 0.07;
      const warnEndTrolleyRx = 0.04;

      const impactX = sSign * 0.68;
      const impactZ = impactLocalZ;
      const impactRx = Math.PI * 0.5;
      const impactRy = sSign * 1.18;
      const settledTrolleyZ = 0.14;
      const settledTrolleyRx = 0.08;
      const settledTrolleyRz = -sSign * 0.06;

      const aimTopCableToShackle = (
        cableMesh,
        shackleLocalZ,
        trolleyZ,
        trolleyRx,
        trolleyRz,
        radiusScale = 1
      ) => {
        if (!cableMesh || !trolleyGroup) return;
        const syOff = -0.12;
        const szOff = shackleLocalZ;
        const cosTrX = Math.cos(trolleyRx);
        const sinTrX = Math.sin(trolleyRx);
        const ty1 = syOff * cosTrX - szOff * sinTrX;
        const tz1 = syOff * sinTrX + szOff * cosTrX;
        const cosTrZ = Math.cos(trolleyRz);
        const sinTrZ = Math.sin(trolleyRz);
        const topX = trolleyGroup.position.x - ty1 * sinTrZ;
        const topY = trolleyGroup.position.y + ty1 * cosTrZ;
        const topZ = trolleyZ + tz1;

        const shX = 0;
        const shY = 0.265;
        const shZ = shackleLocalZ;
        _slabEuler.set(
          machineBodyGroup.rotation.x,
          machineBodyGroup.rotation.y,
          machineBodyGroup.rotation.z,
          machineBodyGroup.rotation.order || 'YXZ'
        );
        _slabRotMat.makeRotationFromEuler(_slabEuler);
        const b = _slabRotMat.elements;
        const bx = machineBodyGroup.position.x + b[0] * shX + b[4] * shY + b[8] * shZ;
        const by = machineBodyGroup.position.y + b[1] * shX + b[5] * shY + b[9] * shZ;
        const bz = machineBodyGroup.position.z + b[2] * shX + b[6] * shY + b[10] * shZ;

        _slabEuler.set(
          machinePivotGroup.rotation.x,
          machinePivotGroup.rotation.y,
          machinePivotGroup.rotation.z,
          'XYZ'
        );
        _slabRotMat.makeRotationFromEuler(_slabEuler);
        const pM = _slabRotMat.elements;
        const botX = machinePivotGroup.position.x + pM[0] * bx + pM[4] * by + pM[8] * bz;
        const botY = machinePivotGroup.position.y + pM[1] * bx + pM[5] * by + pM[9] * bz;
        const botZ = machinePivotGroup.position.z + pM[2] * bx + pM[6] * by + pM[10] * bz;

        const dx = botX - topX;
        const dy = botY - topY;
        const dz = botZ - topZ;
        const len = Math.max(0.05, Math.hypot(dx, dy, dz));
        const ux = dx / len;
        const uy = dy / len;
        const uz = dz / len;
        const rz = Math.asin(Math.max(-0.999, Math.min(0.999, ux)));
        const rx = Math.atan2(-uz, -uy);

        cableMesh.position.set(topX, topY, topZ);
        cableMesh.rotation.set(rx, 0, rz);
        cableMesh.scale.set(radiusScale, len, radiusScale);
      };

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        const isCleared = Boolean(data.isAftermathCleared);
        if (
          !isCleared &&
          Number.isFinite(data.machineryClearProgress) &&
          data.machineryClearProgress > 1e-4
        ) {
          updateSuspendedMachineryClearVisuals(
            hazardRoot,
            data.machineryClearProgress,
            data.machineryApproachDir || null
          );
          break;
        }
        machinePivotGroup.position.set(0, pivotY, 0);
        machinePivotGroup.rotation.set(0, 0, 0);
        machineBodyGroup.position.set(
          isCleared ? clearedLocalX : fallenLocalX,
          fallenLocalY,
          isCleared ? clearedLocalZ : fallenLocalZ
        );
        machineBodyGroup.rotation.set(
          Math.PI * 0.5,
          isCleared ? clearedRy : fallenRy,
          0
        );

        if (trolleyGroup) {
          trolleyGroup.position.set(0, pivotY, settledTrolleyZ);
          trolleyGroup.rotation.set(settledTrolleyRx, 0, settledTrolleyRz);
        }
        if (rearCable) {
          rearCable.position.set(0, pivotY - 0.12, settledTrolleyZ - 0.22);
          rearCable.rotation.set(-0.22, 0, 0.14);
          rearCable.scale.set(1, 0.22, 1);
        }
        if (frontCable) {
          frontCable.position.set(0, pivotY - 0.12, settledTrolleyZ + 0.22);
          frontCable.rotation.set(0.18, 0, -0.1);
          frontCable.scale.set(1, 0.2, 1);
        }
        if (rearCableStub) {
          rearCableStub.visible = true;
          rearCableStub.rotation.set(0.55, 0, -sSign * 0.25);
          rearCableStub.scale.set(1, 0.11, 1);
        }
        if (frontCableStub) {
          frontCableStub.visible = true;
          frontCableStub.rotation.set(-0.48, 0, sSign * 0.22);
          frontCableStub.scale.set(1, 0.12, 1);
        }

        if (warnBoltGroup) warnBoltGroup.visible = false;
        if (machWarnDustGroup) machWarnDustGroup.visible = false;
        if (machWarnDustMat) machWarnDustMat.opacity = 0;
        if (impactDustGroup) impactDustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;

        if (impactDebrisGroup && impactDebrisMeshes && impactDebrisConfigs) {
          impactDebrisGroup.visible = true;
          for (let i = 0; i < impactDebrisMeshes.length; i += 1) {
            const dc = impactDebrisConfigs[i];
            const frag = impactDebrisMeshes[i];
            frag.position.set(
              isCleared ? dc.clearX : dc.endX,
              0.028,
              isCleared ? dc.clearZ : dc.endZ
            );
            frag.rotation.set(0.18, dc.rotY, 0.12);
          }
        }
        data._visualStateKey = isCleared ? 'disabled:cleared' : 'disabled';
        break;
      }

      if (state === 'active') {
        const impactProg = SUSPENDED_MACHINERY_CONSTANTS.impactProgress;
        const settleEndProg = 0.78;
        const rearSnapP = 0.04;
        const frontSnapP = 0.16;

        machinePivotGroup.position.set(0, pivotY, 0);
        machinePivotGroup.rotation.set(0, 0, 0);

        const trolleyT = Math.min(1, clamped / 0.35);
        const trolleyKick = Math.sin(trolleyT * Math.PI) * 0.04;
        const curTrolleyZ =
          warnEndTrolleyZ + (settledTrolleyZ - warnEndTrolleyZ) * trolleyT + trolleyKick;
        const curTrolleyRx =
          warnEndTrolleyRx + (settledTrolleyRx - warnEndTrolleyRx) * trolleyT + trolleyKick * 1.1;
        const curTrolleyRz = settledTrolleyRz * trolleyT;
        if (trolleyGroup) {
          trolleyGroup.position.set(0, pivotY, curTrolleyZ);
          trolleyGroup.rotation.set(curTrolleyRx, 0, curTrolleyRz);
        }

        const computeBodyMinCenterY = (rx, ry, rz) => {
          _slabEuler.set(rx, ry, rz, 'YXZ');
          _slabRotMat.makeRotationFromEuler(_slabEuler);
          const m = _slabRotMat.elements;
          return (
            Math.abs(m[1]) * halfAx +
            Math.abs(m[5]) * halfAy +
            Math.abs(m[9]) * halfAz -
            m[5] * bodyCenterOffsetY +
            0.008
          );
        };

        if (clamped <= impactProg) {
          const dropT = clamped / impactProg;
          const smooth = dropT * dropT * (3 - 2 * dropT);
          const torqueEase = smooth * 0.42 + Math.pow(dropT, 1.48) * 0.58;
          const grav = dropT * dropT;
          const rx = warnEndRx + (impactRx - warnEndRx) * torqueEase;
          const ry = impactRy * smooth;
          const rz = warnEndRz * (1 - smooth);
          const bx = warnEndX + (impactX - warnEndX) * torqueEase;
          const bz = warnEndZ + (impactZ - warnEndZ) * Math.sin(dropT * Math.PI * 0.5);
          const rawY = warnEndY + (fallenLocalY - warnEndY) * grav;
          const by = Math.max(computeBodyMinCenterY(rx, ry, rz) - pivotY, rawY);

          machineBodyGroup.position.set(bx, by, bz);
          machineBodyGroup.rotation.set(rx, ry, rz);
        } else if (clamped <= settleEndProg) {
          const settleT = (clamped - impactProg) / (settleEndProg - impactProg);
          const sEase = settleT * settleT * (3 - 2 * settleT);
          const damp = 1 - settleT;
          const bounce = Math.sin(settleT * Math.PI) * damp * 0.055;
          const skidBounceRx = Math.sin(settleT * Math.PI) * damp * 0.042;
          const skidBounceRz = -sSign * Math.sin(settleT * Math.PI * 1.5) * damp * 0.085;
          const rx = impactRx + skidBounceRx;
          const ry = impactRy + (fallenRy - impactRy) * sEase;
          const by = Math.max(
            computeBodyMinCenterY(rx, ry, skidBounceRz) - pivotY,
            fallenLocalY + bounce
          );
          machineBodyGroup.position.set(
            impactX + (fallenLocalX - impactX) * sEase,
            by,
            impactZ + (fallenLocalZ - impactZ) * sEase
          );
          machineBodyGroup.rotation.set(rx, ry, skidBounceRz);
        } else {
          machineBodyGroup.position.set(fallenLocalX, fallenLocalY, fallenLocalZ);
          machineBodyGroup.rotation.set(Math.PI * 0.5, fallenRy, 0);
        }

        if (clamped <= rearSnapP) {
          aimTopCableToShackle(rearCable, -0.22, curTrolleyZ, curTrolleyRx, curTrolleyRz, 0.78);
          if (rearCableStub) rearCableStub.visible = false;
        } else {
          const whipT = Math.min(1, (clamped - rearSnapP) / (1 - rearSnapP));
          const splitT = Math.min(1, (clamped - rearSnapP) / 0.06);
          const kickWave = Math.sin(whipT * Math.PI * 1.35) * Math.exp(-whipT * 1.15);
          const curRx = -0.22 * whipT - 0.85 * kickWave;
          const curRz = 0.14 * whipT + 0.24 * kickWave;
          if (rearCable) {
            rearCable.position.set(0, pivotY - 0.12, curTrolleyZ - 0.22);
            rearCable.rotation.set(curRx, 0, curRz);
            rearCable.scale.set(0.88 + 0.12 * splitT, 0.34 - 0.12 * splitT, 0.88 + 0.12 * splitT);
          }
          if (rearCableStub) {
            rearCableStub.visible = true;
            rearCableStub.rotation.set(0.55 * splitT, 0, -sSign * 0.25 * splitT);
            rearCableStub.scale.set(1, 0.11, 1);
          }
        }

        if (clamped <= frontSnapP) {
          aimTopCableToShackle(frontCable, 0.22, curTrolleyZ, curTrolleyRx, curTrolleyRz, 0.85);
          if (frontCableStub) frontCableStub.visible = false;
        } else {
          const whipT = Math.min(1, (clamped - frontSnapP) / (1 - frontSnapP));
          const splitT = Math.min(1, (clamped - frontSnapP) / 0.06);
          const kickWave = Math.sin(whipT * Math.PI * 1.25) * Math.exp(-whipT * 1.25);
          const curRx = 0.18 * whipT + 0.62 * kickWave;
          const curRz = -0.1 * whipT - 0.18 * kickWave;
          if (frontCable) {
            frontCable.position.set(0, pivotY - 0.12, curTrolleyZ + 0.22);
            frontCable.rotation.set(curRx, 0, curRz);
            frontCable.scale.set(0.9 + 0.1 * splitT, 0.32 - 0.12 * splitT, 0.9 + 0.1 * splitT);
          }
          if (frontCableStub) {
            frontCableStub.visible = true;
            frontCableStub.rotation.set(-0.48 * splitT, 0, sSign * 0.22 * splitT);
            frontCableStub.scale.set(1, 0.12, 1);
          }
        }

        if (warnBoltGroup) warnBoltGroup.visible = false;
        if (machWarnDustGroup) machWarnDustGroup.visible = false;
        if (machWarnDustMat) machWarnDustMat.opacity = 0;

        const impactT = clamped <= 0.36 ? 0 : Math.min(1, (clamped - 0.36) / 0.64);
        if (impactDebrisGroup && impactDebrisMeshes && impactDebrisConfigs) {
          impactDebrisGroup.visible = impactT > 0.01;
          for (let i = 0; i < impactDebrisMeshes.length; i += 1) {
            const dc = impactDebrisConfigs[i];
            const frag = impactDebrisMeshes[i];
            const arcY = Math.sin(impactT * Math.PI) * dc.arcH;
            frag.position.set(
              dc.startX + (dc.endX - dc.startX) * impactT,
              0.028 + (dc.startY - 0.028) * (1 - impactT) * (1 - impactT) + arcY,
              dc.startZ + (dc.endZ - dc.startZ) * impactT
            );
            frag.rotation.set(impactT * 3.0, dc.rotY, impactT * 2.2);
          }
        }

        if (impactDustGroup && impactDustMeshes && impactDustConfigs && dustMat) {
          const showImpactDust = impactDustAllowed && impactT > 0.01;
          impactDustGroup.visible = showImpactDust;
          dustMat.opacity = showImpactDust ? Math.max(0, Math.sin(impactT * Math.PI) * 0.5) : 0;
          if (showImpactDust) {
            for (let i = 0; i < impactDustMeshes.length; i += 1) {
              const dc = impactDustConfigs[i];
              const puff = impactDustMeshes[i];
              puff.position.set(
                fallenLocalX * 0.25 + dc.dx * (0.25 + impactT * 0.75),
                0.12 + dc.riseY * impactT,
                dc.dz * (0.4 + impactT * 0.6)
              );
              puff.scale.setScalar(dc.baseScale * (0.5 + impactT * 1.25));
            }
          }
        }

        data._visualStateKey = 'active';
        break;
      }

      if (state === 'warning') {
        const env = Math.sin(Math.PI * clamped);
        const strain = clamped * clamped * (3 - 2 * clamped);
        const swayAmp = 0.045 + clamped * 0.095;
        const swayPitch = Math.sin(clamped * Math.PI * 10) * swayAmp * env;
        const swayRoll = Math.cos(clamped * Math.PI * 8) * (0.025 + clamped * 0.05) * env;
        const vibX = Math.sin(clamped * Math.PI * 28) * (0.005 + clamped * 0.012) * env;
        const vibY = Math.cos(clamped * Math.PI * 22) * 0.004 * env;

        machinePivotGroup.position.set(vibX, pivotY + vibY, 0);
        machinePivotGroup.rotation.set(-swayPitch, 0, swayRoll);

        machineBodyGroup.position.set(
          warnEndX * strain,
          restDropY + (warnEndY - restDropY) * strain,
          warnEndZ * strain
        );
        machineBodyGroup.rotation.set(warnEndRx * strain, 0, warnEndRz * strain);

        const curTrolleyZ = warnEndTrolleyZ * strain;
        const curTrolleyRx = warnEndTrolleyRx * strain;
        if (trolleyGroup) {
          trolleyGroup.position.set(vibX * 0.5, pivotY, curTrolleyZ);
          trolleyGroup.rotation.set(curTrolleyRx, 0, swayRoll * 0.25);
        }

        aimTopCableToShackle(
          rearCable,
          -0.22,
          curTrolleyZ,
          curTrolleyRx,
          swayRoll * 0.25,
          1 - 0.22 * strain
        );
        aimTopCableToShackle(
          frontCable,
          0.22,
          curTrolleyZ,
          curTrolleyRx,
          swayRoll * 0.25,
          1 - 0.15 * strain
        );
        if (rearCableStub) rearCableStub.visible = false;
        if (frontCableStub) frontCableStub.visible = false;

        if (impactDebrisGroup) impactDebrisGroup.visible = false;
        if (impactDustGroup) impactDustGroup.visible = false;
        if (dustMat) dustMat.opacity = 0;

        if (machWarnDustGroup && machWarnDustMeshes && machWarnDustConfigs && machWarnDustMat) {
          const showWarnDust = warnDustAllowed && clamped > 0.04 && clamped < 0.96;
          machWarnDustGroup.visible = showWarnDust;
          machWarnDustMat.opacity = showWarnDust ? 0.24 * env : 0;
          if (showWarnDust) {
            for (let i = 0; i < machWarnDustMeshes.length; i += 1) {
              const dc = machWarnDustConfigs[i];
              const puff = machWarnDustMeshes[i];
              const t = (clamped * (1.25 + (i % 3) * 0.28) + i * 0.17) % 1;
              puff.position.set(
                dc.dx + Math.sin(t * Math.PI * 2 + i) * 0.06,
                Math.max(0.22, pivotY - 0.14 - t * 2.15),
                dc.dz + t * 0.14
              );
              puff.scale.setScalar(dc.baseScale * (0.42 + t * 0.52));
            }
          }
        }

        if (warnBoltGroup && warnBoltMeshes && warnBoltConfigs) {
          warnBoltGroup.visible = warnBoltsAllowed && clamped > 0.02;
          if (warnBoltGroup.visible) {
            for (let i = 0; i < warnBoltMeshes.length; i += 1) {
              const wc = warnBoltConfigs[i];
              const bolt = warnBoltMeshes[i];
              const t = (clamped * wc.speed + wc.phase) % 1;
              bolt.position.set(
                wc.x + Math.sin(t * Math.PI * 4 + i) * 0.04,
                Math.max(0.04, wc.startY * (1 - t * t)),
                wc.z + t * 0.22
              );
              bolt.rotation.set(t * 4.2, i * 0.9, t * 3.1);
            }
          }
        }

        data._visualStateKey = 'warning';
        break;
      }

      machinePivotGroup.position.set(0, pivotY, 0);
      machinePivotGroup.rotation.set(0, 0, 0);
      machineBodyGroup.position.set(0, restDropY, 0);
      machineBodyGroup.rotation.set(0, 0, 0);

      if (trolleyGroup) {
        trolleyGroup.position.set(0, pivotY, 0);
        trolleyGroup.rotation.set(0, 0, 0);
      }
      aimTopCableToShackle(rearCable, -0.22, 0, 0, 0, 1);
      aimTopCableToShackle(frontCable, 0.22, 0, 0, 0, 1);
      if (rearCableStub) rearCableStub.visible = false;
      if (frontCableStub) frontCableStub.visible = false;

      if (warnBoltGroup) warnBoltGroup.visible = false;
      if (machWarnDustGroup) machWarnDustGroup.visible = false;
      if (machWarnDustMat) machWarnDustMat.opacity = 0;
      if (impactDebrisGroup) impactDebrisGroup.visible = false;
      if (impactDustGroup) impactDustGroup.visible = false;
      if (dustMat) dustMat.opacity = 0;

      data._visualStateKey = 'dormant';
      break;
    }

    case HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE: {
      const {
        ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestY,
        ceilingAnchorY = VENTILATION_DUCT_CONSTANTS.ceilingAnchorY,
        hangerPivotY = ceilingAnchorY,
        sideSign = 1,
        hangerZ = VENTILATION_DUCT_CONSTANTS.hangerZ,
        pivotZ = VENTILATION_DUCT_CONSTANTS.pivotZ,
        bodyOffsetZ = VENTILATION_DUCT_CONSTANTS.bodyOffsetZ,
        fallenY = VENTILATION_DUCT_CONSTANTS.fallenY,
        impactLocalZ = VENTILATION_DUCT_CONSTANTS.impactLocalZ,
        fallenLocalX = sideSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX,
        fallenLocalZ = VENTILATION_DUCT_CONSTANTS.fallenLocalZ,
        fallenRy = sideSign * VENTILATION_DUCT_CONSTANTS.fallenRy,
        clearedLocalX = sideSign * VENTILATION_DUCT_CONSTANTS.clearedLocalX,
        clearedLocalZ = VENTILATION_DUCT_CONSTANTS.clearedLocalZ,
        clearedRy = sideSign * VENTILATION_DUCT_CONSTANTS.clearedRy,
        ductWidth = VENTILATION_DUCT_CONSTANTS.ductWidth,
        ductHeight = VENTILATION_DUCT_CONSTANTS.ductHeight,
        ductLen = VENTILATION_DUCT_CONSTANTS.ductLen,
        rearHangerGroup,
        frontHangerGroup,
        ductPivotGroup,
        ductBodyGroup,
        warnScrewGroup,
        warnScrewMeshes,
        warnScrewConfigs,
        warnDustGroup,
        warnDustMeshes,
        warnDustConfigs,
        warnDustMat,
        ductDebrisGroup,
        ductDebrisMeshes,
        ductDebrisConfigs,
        ductImpactDustGroup,
        ductImpactDustMeshes,
        ductImpactDustConfigs,
        ductImpactDustMat,
      } = data;
      if (!ductPivotGroup || !ductBodyGroup) return;

      const warnScrewsAllowed = isParticleBufferAllowed(warnScrewGroup, data);
      const warnDustAllowed = isParticleBufferAllowed(warnDustGroup, data);
      const impactDustAllowed = isParticleBufferAllowed(ductImpactDustGroup, data);

      const sSign = sideSign >= 0 ? 1 : -1;
      const isCleared = Boolean(data.isAftermathCleared);
      const fallenLocalY = fallenY - ductRestY;
      const fallenBodyZ = fallenLocalZ - pivotZ;
      const clearedBodyZ = clearedLocalZ - pivotZ;
      const impactMountX = sSign * 0.42;
      const impactMountZ = impactLocalZ;
      const impactRx = 0.06;
      const impactRy = sSign * 0.08;
      const impactRz = -sSign * 0.05;

      const warnEndPivotDrop = 0.05;
      const warnEndSagPitch = 0.16;
      const warnEndRearDrop = 0.03;
      const warnEndRearRx = 0.04;
      const warnEndFrontDrop = 0.08;
      const warnEndFrontRx = -0.12;
      const warnEndFrontRz = sSign * 0.16;

      const halfAx = (ductWidth + 0.06) * 0.5;
      const halfAy = (ductHeight + 0.06) * 0.5;
      const halfAz = ductLen * 0.5 + 0.015;
      const computeDuctMinCenterY = (rx, ry, rz) => {
        _slabEuler.set(rx, ry, rz, 'YXZ');
        _slabRotMat.makeRotationFromEuler(_slabEuler);
        const m = _slabRotMat.elements;
        return (
          Math.abs(m[1]) * halfAx +
          Math.abs(m[5]) * halfAy +
          Math.abs(m[9]) * halfAz +
          0.004
        );
      };

      if (state === 'disabled' || state === 'collapsed' || data.isPermanentlyCollapsed) {
        if (
          !isCleared &&
          Number.isFinite(data.ductClearProgress) &&
          data.ductClearProgress > 1e-4
        ) {
          updateVentilationDuctClearVisuals(
            hazardRoot,
            data.ductClearProgress,
            data.ductApproachDir || null
          );
          break;
        }
        ductPivotGroup.position.set(0, ductRestY, pivotZ);
        ductPivotGroup.rotation.set(0, 0, 0);
        ductBodyGroup.position.set(
          isCleared ? clearedLocalX : fallenLocalX,
          fallenLocalY,
          isCleared ? clearedBodyZ : fallenBodyZ
        );
        ductBodyGroup.rotation.set(0, isCleared ? clearedRy : fallenRy, 0);

        if (rearHangerGroup) {
          rearHangerGroup.position.set(0, hangerPivotY - 0.05, -hangerZ);
          rearHangerGroup.rotation.set(0.12, 0, -sSign * 0.08);
        }
        if (frontHangerGroup) {
          frontHangerGroup.position.set(sSign * 0.04, hangerPivotY - 0.24, hangerZ);
          frontHangerGroup.rotation.set(-0.48, 0, sSign * 0.52);
        }

        if (warnScrewGroup) warnScrewGroup.visible = false;
        if (warnDustGroup) warnDustGroup.visible = false;
        if (warnDustMat) warnDustMat.opacity = 0;
        if (ductImpactDustGroup) ductImpactDustGroup.visible = false;
        if (ductImpactDustMat) ductImpactDustMat.opacity = 0;

        if (ductDebrisGroup && ductDebrisMeshes && ductDebrisConfigs) {
          ductDebrisGroup.visible = true;
          for (let i = 0; i < ductDebrisMeshes.length; i += 1) {
            const dc = ductDebrisConfigs[i];
            const shard = ductDebrisMeshes[i];
            shard.position.set(
              isCleared ? dc.clearX : dc.endX,
              0.018,
              isCleared ? dc.clearZ : dc.endZ
            );
            shard.rotation.set(0.14, dc.rotY, 0.1);
          }
        }
        data._visualStateKey = isCleared ? 'disabled:cleared' : 'disabled';
        break;
      }

      if (state === 'active') {
        const impactProg = VENTILATION_DUCT_CONSTANTS.impactProgress;
        const settleEndProg = 0.76;

        const warn1Y = ductRestY - warnEndPivotDrop - bodyOffsetZ * Math.sin(warnEndSagPitch);
        const warn1Z = pivotZ + bodyOffsetZ * Math.cos(warnEndSagPitch);

        let targetMx;
        let targetMy;
        let targetMz;
        let targetRx;
        let targetRy;
        let targetRz;

        if (clamped <= impactProg) {
          const dropT = clamped / impactProg;
          const smooth = dropT * dropT * (3 - 2 * dropT);
          const grav = dropT * dropT;
          const tumbleWave = Math.sin(dropT * Math.PI) * 0.22;
          targetRx = warnEndSagPitch + (impactRx - warnEndSagPitch) * smooth + tumbleWave;
          targetRy = impactRy * smooth;
          targetRz = impactRz * smooth;
          targetMx = impactMountX * grav;
          targetMz = warn1Z + (impactMountZ - warn1Z) * Math.sin(dropT * Math.PI * 0.5);
          const minY = computeDuctMinCenterY(targetRx, targetRy, targetRz);
          const rawY = warn1Y + (Math.max(fallenY, minY) - warn1Y) * grav;
          targetMy = Math.max(minY, rawY);
        } else if (clamped <= settleEndProg) {
          const settleT = (clamped - impactProg) / (settleEndProg - impactProg);
          const sEase = settleT * settleT * (3 - 2 * settleT);
          const damp = 1 - sEase;
          const bounce = Math.sin(settleT * Math.PI) * (1 - settleT) * 0.045;
          targetRx = impactRx * damp;
          targetRy = impactRy + (fallenRy - impactRy) * sEase;
          targetRz = impactRz * damp;
          const minY = computeDuctMinCenterY(targetRx, targetRy, targetRz);
          targetMx = impactMountX + (fallenLocalX - impactMountX) * sEase;
          targetMz = impactMountZ + (fallenLocalZ - impactMountZ) * sEase;
          targetMy = Math.max(minY, fallenY + bounce);
        } else {
          targetMx = fallenLocalX;
          targetMy = fallenY;
          targetMz = fallenLocalZ;
          targetRx = 0;
          targetRy = fallenRy;
          targetRz = 0;
        }

        const pivotT = Math.min(1, clamped / 0.22);
        const pivotEase = pivotT * pivotT * (3 - 2 * pivotT);
        const curPivotY = (ductRestY - warnEndPivotDrop) * (1 - pivotEase) + ductRestY * pivotEase;
        const curPivotRx = warnEndSagPitch * (1 - pivotEase);

        ductPivotGroup.position.set(0, curPivotY, pivotZ);
        ductPivotGroup.rotation.set(curPivotRx, 0, 0);

        const dx = targetMx;
        const dy = targetMy - curPivotY;
        const dz = targetMz - pivotZ;
        const cosP = Math.cos(curPivotRx);
        const sinP = Math.sin(curPivotRx);
        const localY = dy * cosP + dz * sinP;
        const localZ = -dy * sinP + dz * cosP;

        _ductTargetEuler.set(targetRx, targetRy, targetRz);
        _ductTargetQuat.setFromEuler(_ductTargetEuler);
        _ductPivotInvEuler.set(-curPivotRx, 0, 0);
        _ductPivotInvQuat.setFromEuler(_ductPivotInvEuler);
        _ductLocalQuat.multiplyQuaternions(_ductPivotInvQuat, _ductTargetQuat);
        _ductLocalEuler.setFromQuaternion(_ductLocalQuat, 'YXZ');

        ductBodyGroup.position.set(dx, localY, localZ);
        ductBodyGroup.rotation.copy(_ductLocalEuler);

        const bendT = Math.min(1, clamped / 0.42);
        const snapT = Math.min(1, clamped / 0.28);
        if (rearHangerGroup) {
          rearHangerGroup.position.set(
            0,
            hangerPivotY - warnEndRearDrop - 0.02 * bendT,
            -hangerZ
          );
          rearHangerGroup.rotation.set(
            warnEndRearRx + 0.08 * bendT,
            0,
            -sSign * 0.08 * bendT
          );
        }
        if (frontHangerGroup) {
          frontHangerGroup.position.set(
            sSign * 0.04 * snapT,
            hangerPivotY - warnEndFrontDrop - 0.16 * snapT,
            hangerZ
          );
          frontHangerGroup.rotation.set(
            warnEndFrontRx - 0.36 * snapT,
            0,
            warnEndFrontRz + sSign * 0.36 * snapT
          );
        }

        if (warnScrewGroup) warnScrewGroup.visible = false;
        if (warnDustGroup) warnDustGroup.visible = false;
        if (warnDustMat) warnDustMat.opacity = 0;

        const impactT = clamped <= 0.38 ? 0 : Math.min(1, (clamped - 0.38) / 0.62);
        if (ductDebrisGroup && ductDebrisMeshes && ductDebrisConfigs) {
          ductDebrisGroup.visible = impactT > 0.01;
          for (let i = 0; i < ductDebrisMeshes.length; i += 1) {
            const dc = ductDebrisConfigs[i];
            const shard = ductDebrisMeshes[i];
            const arcY = Math.sin(impactT * Math.PI) * dc.arcH;
            shard.position.set(
              dc.startX + (dc.endX - dc.startX) * impactT,
              0.018 + (dc.startY - 0.018) * (1 - impactT) * (1 - impactT) + arcY,
              dc.startZ + (dc.endZ - dc.startZ) * impactT
            );
            shard.rotation.set(impactT * 3.1, dc.rotY, impactT * 2.0);
          }
        }

        if (
          ductImpactDustGroup &&
          ductImpactDustMeshes &&
          ductImpactDustConfigs &&
          ductImpactDustMat
        ) {
          const showImpactDust = impactDustAllowed && impactT > 0.01;
          ductImpactDustGroup.visible = showImpactDust;
          ductImpactDustMat.opacity = showImpactDust
            ? Math.max(0, Math.sin(impactT * Math.PI) * 0.54)
            : 0;
          if (showImpactDust) {
            for (let i = 0; i < ductImpactDustMeshes.length; i += 1) {
              const dc = ductImpactDustConfigs[i];
              const puff = ductImpactDustMeshes[i];
              puff.position.set(
                dc.dx * (0.28 + impactT * 0.82),
                0.12 + dc.riseY * impactT,
                dc.dz * (0.42 + impactT * 0.58)
              );
              puff.scale.setScalar(dc.baseScale * (0.55 + impactT * 1.25));
            }
          }
        }

        data._visualStateKey = 'active';
        break;
      }

      if (state === 'warning') {
        const strain = clamped * clamped * (3 - 2 * clamped);
        const env = Math.sin(Math.PI * clamped);
        const rattleX = Math.sin(clamped * Math.PI * 30) * (0.01 + clamped * 0.02) * env;
        const rattleRoll = Math.cos(clamped * Math.PI * 24) * 0.036 * env;
        const sagPitch =
          warnEndSagPitch * strain + Math.sin(clamped * Math.PI * 18) * 0.012 * env;

        ductPivotGroup.position.set(
          rattleX * 0.5,
          ductRestY - warnEndPivotDrop * strain,
          pivotZ
        );
        ductPivotGroup.rotation.set(sagPitch, 0, rattleRoll);
        ductBodyGroup.position.set(rattleX, 0, bodyOffsetZ);
        ductBodyGroup.rotation.set(0, 0, rattleRoll * 0.5);

        if (rearHangerGroup) {
          rearHangerGroup.position.set(0, hangerPivotY - warnEndRearDrop * strain, -hangerZ);
          rearHangerGroup.rotation.set(warnEndRearRx * strain, 0, rattleRoll * 0.3);
        }
        if (frontHangerGroup) {
          frontHangerGroup.position.set(
            rattleX * 0.35,
            hangerPivotY - warnEndFrontDrop * strain,
            hangerZ
          );
          frontHangerGroup.rotation.set(
            warnEndFrontRx * strain,
            0,
            warnEndFrontRz * strain + rattleRoll * 0.6
          );
        }

        if (ductDebrisGroup) ductDebrisGroup.visible = false;
        if (ductImpactDustGroup) ductImpactDustGroup.visible = false;
        if (ductImpactDustMat) ductImpactDustMat.opacity = 0;

        if (warnScrewGroup && warnScrewMeshes && warnScrewConfigs) {
          warnScrewGroup.visible = warnScrewsAllowed && clamped > 0.02;
          if (warnScrewGroup.visible) {
            for (let i = 0; i < warnScrewMeshes.length; i += 1) {
              const wc = warnScrewConfigs[i];
              const screw = warnScrewMeshes[i];
              const t = (clamped * wc.speed + wc.phase) % 1;
              screw.position.set(
                wc.x + Math.sin(t * Math.PI * 4 + i) * 0.035,
                Math.max(0.03, wc.startY * (1 - t * t)),
                wc.z + t * 0.14
              );
              screw.rotation.set(t * 5.0, i * 1.1, t * 3.4);
            }
          }
        }

        if (warnDustGroup && warnDustMeshes && warnDustConfigs && warnDustMat) {
          warnDustGroup.visible = warnDustAllowed && clamped > 0.02;
          warnDustMat.opacity = warnDustGroup.visible ? 0.18 + clamped * 0.34 : 0;
          if (warnDustGroup.visible) {
            for (let i = 0; i < warnDustMeshes.length; i += 1) {
              const dc = warnDustConfigs[i];
              const puff = warnDustMeshes[i];
              const t = (clamped * dc.speed + dc.phase) % 1;
              puff.position.set(
                dc.x + Math.sin(t * Math.PI * 2 + i) * 0.08,
                Math.max(0.18, dc.startY - t * 2.4),
                dc.z + t * 0.18
              );
              puff.scale.setScalar(dc.baseScale * (0.65 + t * 0.85));
            }
          }
        }

        data._visualStateKey = 'warning';
        break;
      }

      ductPivotGroup.position.set(0, ductRestY, pivotZ);
      ductPivotGroup.rotation.set(0, 0, 0);
      ductBodyGroup.position.set(0, 0, bodyOffsetZ);
      ductBodyGroup.rotation.set(0, 0, 0);

      if (rearHangerGroup) {
        rearHangerGroup.position.set(0, hangerPivotY, -hangerZ);
        rearHangerGroup.rotation.set(0, 0, 0);
      }
      if (frontHangerGroup) {
        frontHangerGroup.position.set(0, hangerPivotY, hangerZ);
        frontHangerGroup.rotation.set(0, 0, 0);
      }

      if (warnScrewGroup) warnScrewGroup.visible = false;
      if (warnDustGroup) warnDustGroup.visible = false;
      if (warnDustMat) warnDustMat.opacity = 0;
      if (ductDebrisGroup) ductDebrisGroup.visible = false;
      if (ductImpactDustGroup) ductImpactDustGroup.visible = false;
      if (ductImpactDustMat) ductImpactDustMat.opacity = 0;

      data._visualStateKey = 'dormant';
      break;
    }

    default:
      break;
  }
}

const WALL_CLEAR_SLAB_WINDOWS = [
  { start: 0.42, end: 0.62, liftH: 0.28 },
  { start: 0.0, end: 0.24, liftH: 0.34 },
  { start: 0.2, end: 0.44, liftH: 0.32 },
  { start: 0.56, end: 0.76, liftH: 0.26 },
];

export function updateWallCollapseClearVisuals(root, clearProgress = 0) {
  const data = root?.userData;
  if (!data || data.hazardType !== HAZARD_TYPES.WALL_COLLAPSE) return;

  const {
    wallZ = -CELL_SIZE * 0.5,
    slabHalfX = 0.47,
    slabHalfY = 0.52,
    slabHalfZ = 0.022,
    cavityMesh,
    rebarGroup,
    slabMeshes,
    slabConfigs,
    crackGroup,
    warningGroup,
    wallRubbleGroup,
    wallRubbleMeshes,
    wallRubbleConfigs,
    wallDustGroup,
    dustMat,
  } = data;

  if (!slabMeshes || !slabConfigs) return;

  const p = Math.max(0, Math.min(1, Number(clearProgress) || 0));
  data.wallClearProgress = p;

  if (cavityMesh) cavityMesh.visible = true;
  if (rebarGroup) rebarGroup.visible = true;
  if (crackGroup) crackGroup.visible = false;
  if (warningGroup) warningGroup.visible = false;
  if (wallDustGroup) wallDustGroup.visible = false;
  if (dustMat) dustMat.opacity = 0;

  for (let i = 0; i < slabMeshes.length; i += 1) {
    const sc = slabConfigs[i];
    const slab = slabMeshes[i];
    const win = WALL_CLEAR_SLAB_WINDOWS[i] || WALL_CLEAR_SLAB_WINDOWS[0];
    const rawU =
      p <= win.start
        ? 0
        : p >= win.end
          ? 1
          : (p - win.start) / Math.max(1e-4, win.end - win.start);
    const s = rawU * rawU * (3 - 2 * rawU);

    const rx = sc.endRx + (sc.clearedRx - sc.endRx) * s;
    const ry = sc.endRy + (sc.clearedRy - sc.endRy) * s;
    const rz = sc.endRz + (sc.clearedRz - sc.endRz) * s;
    const liftArc = Math.sin(rawU * Math.PI) * win.liftH;
    const rawX = sc.endX + (sc.clearedX - sc.endX) * s;
    const rawY = sc.endY + (sc.clearedY - sc.endY) * s + liftArc;
    const rawZ = sc.endZ + (sc.clearedZ - sc.endZ) * s;
    const ext = computeBoxOrientedExtents(slabHalfX, slabHalfY, slabHalfZ, rx, ry, rz);
    slab.position.set(
      rawX,
      Math.max(ext.extentY + 0.002, rawY),
      Math.max(wallZ + ext.extentZ + 0.004, rawZ)
    );
    slab.rotation.set(rx, ry, rz);
  }

  if (wallRubbleGroup && wallRubbleMeshes && wallRubbleConfigs) {
    wallRubbleGroup.visible = true;
    const count = wallRubbleMeshes.length;
    for (let i = 0; i < count; i += 1) {
      const rc = wallRubbleConfigs[i];
      const block = wallRubbleMeshes[i];
      block.scale.set(rc.scaleX, rc.scaleY, rc.scaleZ);

      let winStart;
      let winEnd;
      let liftH;
      if (i < 6) {
        winStart = 0.44 + (i / 6) * 0.16;
        winEnd = winStart + 0.2;
        liftH = 0.22;
      } else {
        const idx = i - 6;
        const span = Math.max(1, count - 6);
        winStart = 0.72 + (idx / span) * 0.16;
        winEnd = Math.min(1, winStart + 0.12);
        liftH = i >= 18 ? 0.12 : 0.09;
      }

      const rawU =
        p <= winStart
          ? 0
          : p >= winEnd
            ? 1
            : (p - winStart) / Math.max(1e-4, winEnd - winStart);
      const s = rawU * rawU * (3 - 2 * rawU);

      const rx = rc.endRx + (rc.clearedRx - rc.endRx) * s;
      const ry = rc.endRy + (rc.clearedRy - rc.endRy) * s;
      const rz = rc.endRz + (rc.clearedRz - rc.endRz) * s;
      const liftArc = Math.sin(rawU * Math.PI) * liftH;
      const rawX = rc.endX + (rc.clearedX - rc.endX) * s;
      const rawY = rc.endY + (rc.clearedY - rc.endY) * s + liftArc;
      const rawZ = rc.endZ + (rc.clearedZ - rc.endZ) * s;
      const ext = computeBoxOrientedExtents(
        rc.scaleX * 0.5,
        rc.scaleY * 0.5,
        rc.scaleZ * 0.5,
        rx,
        ry,
        rz
      );
      block.position.set(
        rawX,
        Math.max(ext.extentY + 0.002, rawY),
        Math.max(wallZ + ext.extentZ + 0.004, rawZ)
      );
      block.rotation.set(rx, ry, rz);
    }
  }

  data._visualStateKey = p <= 1e-4 ? 'disabled' : data.isAftermathCleared ? 'cleared' : 'clearing';
}

export function updateWaterTankClearVisuals(root, clearProgress = 0, approachLocalDir = null) {
  const data = root?.userData;
  if (!data || data.hazardType !== HAZARD_TYPES.FALLING_WATER_TANK) return;

  const {
    tankFallenY = WATER_TANK_CONSTANTS.tankFallenY,
    strapRestY = 2.74,
    sideSign = 1,
    surgeLength = 2.55,
    surgeHalfWidth = 1.05,
    brokenStraps,
    pipeStubMesh,
    tankGroup,
    seamMesh,
    leakGroup,
    leakStreams,
    tankDebrisGroup,
    tankDebrisMeshes,
    tankDebrisConfigs,
    tankDustGroup,
    tankDustMat,
    surgeGroup,
    puddleMesh,
    leakMat,
    surgeMat,
    puddleMat,
  } = data;

  if (!tankGroup) return;

  const p = Math.max(0, Math.min(1, Number(clearProgress) || 0));
  data.waterTankClearProgress = p;
  if (approachLocalDir) {
    data.waterTankApproachDir = approachLocalDir;
  }

  const sSign = sideSign >= 0 ? 1 : -1;
  const fallenX = sSign * WATER_TANK_CONSTANTS.fallenLocalX;
  const fallenZ = WATER_TANK_CONSTANTS.fallenLocalZ;
  const fallenRy = sSign * 1.48;
  const clearedX = sSign * WATER_TANK_CONSTANTS.clearedLocalX;
  const clearedZ = WATER_TANK_CONSTANTS.clearedLocalZ;
  const clearedRy = sSign * 1.54;

  let slideU = 0;
  let rollRockX = 0;
  if (p > 0) {
    if (p < 0.42) {
      const u1 = p / 0.42;
      const s1 = u1 * u1 * (3 - 2 * u1);
      slideU = s1 * 0.56;
      rollRockX = -sSign * Math.sin(u1 * Math.PI) * 0.14;
    } else if (p < 0.56) {
      slideU = 0.56;
    } else if (p < 0.84) {
      const u2 = (p - 0.56) / 0.28;
      const s2 = u2 * u2 * (3 - 2 * u2);
      slideU = 0.56 + 0.44 * s2;
      rollRockX = -sSign * Math.sin(u2 * Math.PI) * 0.11;
    } else {
      slideU = 1;
    }
  }

  tankGroup.position.set(
    fallenX + (clearedX - fallenX) * slideU,
    tankFallenY,
    fallenZ + (clearedZ - fallenZ) * slideU
  );
  tankGroup.rotation.set(rollRockX, fallenRy + (clearedRy - fallenRy) * slideU, 0);
  if (seamMesh) seamMesh.scale.set(1.24, 2.0, 1.24);

  if (pipeStubMesh) {
    pipeStubMesh.position.set(0.34, 2.805, -0.06);
    pipeStubMesh.rotation.set(0.24, 0, -sSign * 0.32);
  }

  if (brokenStraps) {
    for (let i = 0; i < brokenStraps.length; i += 1) {
      const strap = brokenStraps[i];
      strap.position.y = strapRestY + 0.14;
      strap.rotation.z = i === 0 ? -0.58 : 0.64;
      strap.rotation.x = 0.3;
    }
  }

  if (leakGroup) leakGroup.visible = false;
  if (leakStreams) {
    for (let i = 0; i < leakStreams.length; i += 1) leakStreams[i].visible = false;
  }
  if (leakMat) leakMat.opacity = 0;
  if (surgeGroup) surgeGroup.visible = false;
  if (surgeMat) surgeMat.opacity = 0;
  if (tankDustGroup) tankDustGroup.visible = false;
  if (tankDustMat) tankDustMat.opacity = 0;

  if (tankDebrisGroup && tankDebrisMeshes && tankDebrisConfigs) {
    tankDebrisGroup.visible = true;
    for (let i = 0; i < tankDebrisMeshes.length; i += 1) {
      const dc = tankDebrisConfigs[i];
      const frag = tankDebrisMeshes[i];
      const winStart = 0.72 + (i / Math.max(1, tankDebrisMeshes.length)) * 0.12;
      const winEnd = Math.min(1, winStart + 0.16);
      const rawU =
        p <= winStart
          ? 0
          : p >= winEnd
            ? 1
            : (p - winStart) / Math.max(1e-4, winEnd - winStart);
      const s = rawU * rawU * (3 - 2 * rawU);
      const arcY = Math.sin(rawU * Math.PI) * 0.055;
      frag.position.set(
        dc.endX + (dc.clearX - dc.endX) * s,
        0.025 + arcY,
        dc.endZ + (dc.clearZ - dc.endZ) * s
      );
      frag.rotation.set(0.14 + Math.sin(rawU * Math.PI) * 0.2, dc.rotY + s * 0.35, 0.08);
    }
  }

  if (puddleMesh && puddleMat) {
    const puddleCenterZ = Math.min(0.95, (surgeLength - 0.65) * 0.5);
    const puddleScaleX = Math.min(0.96, surgeHalfWidth * 0.9);
    const puddleScaleY = (surgeLength + 0.62) * 0.48;
    const puddleCenterX = Math.max(-0.55, Math.min(0.55, fallenX * 0.26));
    puddleMesh.visible = true;
    puddleMesh.position.set(puddleCenterX, 0.012, puddleCenterZ);
    puddleMesh.scale.set(puddleScaleX, puddleScaleY, 1);
    puddleMat.opacity = 0.56 + (0.42 - 0.56) * p;
  }

  data._visualStateKey = p <= 1e-4 ? 'disabled' : data.isAftermathCleared ? 'disabled:cleared' : 'clearing';
}

export function computeSuspendedMachineryClearSlideU(clearProgress = 0) {
  const p = Math.max(0, Math.min(1, Number(clearProgress) || 0));
  const h1End = 0.26 / 0.6;
  const repoEnd = 0.38 / 0.6;
  const h2End = 0.5 / 0.6;
  if (p <= 0) return 0;
  if (p < h1End) {
    const u1 = p / h1End;
    const lag = Math.min(1, u1 / 0.16);
    const lagSmooth = lag * lag * (3 - 2 * lag);
    const drive = Math.max(0, Math.min(1, (u1 - 0.12) / 0.88));
    const driveSmooth = drive * drive * (3 - 2 * drive);
    return 0.018 * lagSmooth + 0.502 * driveSmooth;
  }
  if (p < repoEnd) {
    return 0.52;
  }
  if (p < h2End) {
    const u2 = (p - repoEnd) / (h2End - repoEnd);
    const lag2 = Math.min(1, u2 / 0.12);
    const drive2 = Math.max(0, Math.min(1, (u2 - 0.08) / 0.92));
    const drive2Smooth = drive2 * drive2 * (3 - 2 * drive2);
    return 0.52 + 0.014 * lag2 + 0.466 * drive2Smooth;
  }
  return 1;
}

export function updateSuspendedMachineryClearVisuals(
  root,
  clearProgress = 0,
  approachLocalDir = null
) {
  const data = root?.userData;
  if (!data || data.hazardType !== HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY) return;

  const {
    pivotY = SUSPENDED_MACHINERY_CONSTANTS.pivotY,
    fallenY = SUSPENDED_MACHINERY_CONSTANTS.fallenY,
    sideSign = 1,
    hasSideWall = false,
    fallenLocalX: rawFallenX,
    fallenLocalZ = SUSPENDED_MACHINERY_CONSTANTS.fallenLocalZ,
    fallenRy: rawFallenRy,
    clearedLocalX: rawClearedX,
    clearedLocalZ: rawClearedZ,
    clearedRy: rawClearedRy,
    trolleyGroup,
    rearCable,
    frontCable,
    rearCableStub,
    frontCableStub,
    machinePivotGroup,
    machineBodyGroup,
    warnBoltGroup,
    machWarnDustGroup,
    machWarnDustMat,
    impactDebrisGroup,
    impactDebrisMeshes,
    impactDebrisConfigs,
    impactDustGroup,
    impactDustMeshes,
    impactDustConfigs,
    dustMat,
  } = data;

  if (!machinePivotGroup || !machineBodyGroup) return;

  const p = Math.max(0, Math.min(1, Number(clearProgress) || 0));
  data.machineryClearProgress = p;
  if (approachLocalDir) {
    data.machineryApproachDir = approachLocalDir;
  }

  const sSign = sideSign >= 0 ? 1 : -1;
  const fallenLocalY = fallenY - pivotY;
  const fallenX = Number.isFinite(rawFallenX)
    ? rawFallenX
    : sSign * SUSPENDED_MACHINERY_CONSTANTS.fallenLocalX;
  const fallenZ = fallenLocalZ;
  const fallenRy = Number.isFinite(rawFallenRy)
    ? rawFallenRy
    : sSign * SUSPENDED_MACHINERY_CONSTANTS.fallenRy;
  const clearedX = Number.isFinite(rawClearedX)
    ? rawClearedX
    : sSign *
      (hasSideWall
        ? SUSPENDED_MACHINERY_CONSTANTS.clearedLocalX
        : SUSPENDED_MACHINERY_CONSTANTS.clearedOpenLocalX);
  const clearedZ = Number.isFinite(rawClearedZ)
    ? rawClearedZ
    : hasSideWall
      ? SUSPENDED_MACHINERY_CONSTANTS.clearedLocalZ
      : SUSPENDED_MACHINERY_CONSTANTS.clearedOpenLocalZ;
  const clearedRy = Number.isFinite(rawClearedRy)
    ? rawClearedRy
    : sSign * SUSPENDED_MACHINERY_CONSTANTS.clearedRy;

  const h1End = 0.26 / 0.6;
  const repoEnd = 0.38 / 0.6;
  const h2End = 0.5 / 0.6;
  const slideU = computeSuspendedMachineryClearSlideU(p);
  let skidRockRz = 0;
  let skidPitchRx = 0;
  if (p > 0 && p < h1End) {
    const u1 = p / h1End;
    const bell1 = Math.sin(u1 * Math.PI);
    const shudder1 = Math.sin(u1 * Math.PI * 3) * (1 - u1) * 0.015;
    skidRockRz = -sSign * (bell1 * 0.088 + shudder1);
    skidPitchRx = bell1 * 0.044;
  } else if (p >= repoEnd && p < h2End) {
    const u2 = (p - repoEnd) / (h2End - repoEnd);
    const bell2 = Math.sin(u2 * Math.PI);
    skidRockRz = -sSign * bell2 * 0.064;
    skidPitchRx = bell2 * 0.032;
  }

  const curRx = Math.PI * 0.5 + skidPitchRx;
  const curRy = fallenRy + (clearedRy - fallenRy) * slideU;
  const curRz = skidRockRz;

  _slabEuler.set(curRx, curRy, curRz, 'YXZ');
  _slabRotMat.makeRotationFromEuler(_slabEuler);
  const m = _slabRotMat.elements;
  const minCenterY =
    Math.abs(m[1]) * 0.46 +
    Math.abs(m[5]) * 0.3 +
    Math.abs(m[9]) * 0.33 -
    m[5] * 0.035 +
    0.008;
  const curY = Math.max(minCenterY - pivotY, fallenLocalY);

  machinePivotGroup.position.set(0, pivotY, 0);
  machinePivotGroup.rotation.set(0, 0, 0);
  machineBodyGroup.position.set(
    fallenX + (clearedX - fallenX) * slideU,
    curY,
    fallenZ + (clearedZ - fallenZ) * slideU
  );
  machineBodyGroup.rotation.set(curRx, curRy, curRz);

  const settledTrolleyZ = 0.14;
  if (trolleyGroup) {
    trolleyGroup.position.set(0, pivotY, settledTrolleyZ);
    trolleyGroup.rotation.set(0.08, 0, -sSign * 0.06);
  }
  if (rearCable) {
    rearCable.position.set(0, pivotY - 0.12, settledTrolleyZ - 0.22);
    rearCable.rotation.set(-0.22, 0, 0.14);
    rearCable.scale.set(1, 0.22, 1);
  }
  if (frontCable) {
    frontCable.position.set(0, pivotY - 0.12, settledTrolleyZ + 0.22);
    frontCable.rotation.set(0.18, 0, -0.1);
    frontCable.scale.set(1, 0.2, 1);
  }
  if (rearCableStub) {
    rearCableStub.visible = true;
    rearCableStub.rotation.set(0.55, 0, -sSign * 0.25);
    rearCableStub.scale.set(1, 0.11, 1);
  }
  if (frontCableStub) {
    frontCableStub.visible = true;
    frontCableStub.rotation.set(-0.48, 0, sSign * 0.22);
    frontCableStub.scale.set(1, 0.12, 1);
  }
  if (warnBoltGroup) warnBoltGroup.visible = false;
  if (machWarnDustGroup) machWarnDustGroup.visible = false;
  if (machWarnDustMat) machWarnDustMat.opacity = 0;

  const impactDustAllowed = isParticleBufferAllowed(impactDustGroup, data);
  if (impactDustGroup && impactDustMeshes && impactDustConfigs && dustMat) {
    let dragEnv = 0;
    if (p > 0.04 && p < h1End) {
      dragEnv = Math.sin(((p - 0.04) / (h1End - 0.04)) * Math.PI);
    } else if (p > repoEnd && p < h2End) {
      dragEnv = Math.sin(((p - repoEnd) / (h2End - repoEnd)) * Math.PI) * 0.85;
    }
    const showDragDust = impactDustAllowed && dragEnv > 0.02;
    impactDustGroup.visible = showDragDust;
    if (showDragDust) {
      dustMat.opacity = 0.18 * Math.max(0, dragEnv);
      const curMachX = machineBodyGroup.position.x;
      const curMachZ = machineBodyGroup.position.z;
      for (let i = 0; i < impactDustMeshes.length; i += 1) {
        const dc = impactDustConfigs[i];
        const puff = impactDustMeshes[i];
        const spread = 0.35 + dragEnv * 0.45;
        puff.position.set(
          curMachX + (dc.dx - fallenX) * 0.42 * spread,
          0.08 + dc.riseY * 0.32 * dragEnv,
          curMachZ + (dc.dz - fallenZ) * 0.42 * spread
        );
        puff.scale.setScalar(dc.baseScale * (0.38 + dragEnv * 0.55));
      }
    } else {
      dustMat.opacity = 0;
    }
  }

  if (impactDebrisGroup && impactDebrisMeshes && impactDebrisConfigs) {
    impactDebrisGroup.visible = true;
    for (let i = 0; i < impactDebrisMeshes.length; i += 1) {
      const dc = impactDebrisConfigs[i];
      const frag = impactDebrisMeshes[i];
      const winStart = h2End - 0.015 + (i / Math.max(1, impactDebrisMeshes.length)) * 0.075;
      const winEnd = Math.min(1, winStart + 0.11);
      const rawU =
        p <= winStart
          ? 0
          : p >= winEnd
            ? 1
            : (p - winStart) / Math.max(1e-4, winEnd - winStart);
      const s = rawU * rawU * (3 - 2 * rawU);
      const arcY = Math.sin(rawU * Math.PI) * 0.05;
      frag.position.set(
        dc.endX + (dc.clearX - dc.endX) * s,
        0.028 + arcY,
        dc.endZ + (dc.clearZ - dc.endZ) * s
      );
      frag.rotation.set(0.18 + Math.sin(rawU * Math.PI) * 0.22, dc.rotY + s * 0.35, 0.12);
    }
  }

  data._visualStateKey = p <= 1e-4 ? 'disabled' : data.isAftermathCleared ? 'disabled:cleared' : 'clearing';
}

export function computeVentilationDuctClearSlideU(clearProgress = 0) {
  const p = Math.max(0, Math.min(1, Number(clearProgress) || 0));
  const h1End = 0.26 / 0.6;
  const repoEnd = 0.38 / 0.6;
  const h2End = 0.52 / 0.6;
  if (p <= 0) return 0;
  if (p < h1End) {
    const u1 = p / h1End;
    const lag = Math.min(1, u1 / 0.19);
    const lagSmooth = lag * lag * (3 - 2 * lag);
    const drive = Math.max(0, Math.min(1, (u1 - 0.15) / 0.85));
    const driveSmooth = drive * drive * (3 - 2 * drive);
    return 0.008 * lagSmooth + 0.452 * driveSmooth;
  }
  if (p < repoEnd) {
    return 0.46;
  }
  if (p < h2End) {
    const u2 = (p - repoEnd) / (h2End - repoEnd);
    const lag2 = Math.min(1, u2 / 0.11);
    const lag2Smooth = lag2 * lag2 * (3 - 2 * lag2);
    const drive2 = Math.max(0, Math.min(1, (u2 - 0.08) / 0.92));
    const drive2Smooth = drive2 * drive2 * (3 - 2 * drive2);
    return 0.46 + 0.008 * lag2Smooth + 0.532 * drive2Smooth;
  }
  return 1;
}

export function updateVentilationDuctClearVisuals(
  root,
  clearProgress = 0,
  approachLocalDir = null
) {
  const data = root?.userData;
  if (!data || data.hazardType !== HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE) return;

  const {
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYRib,
    hangerPivotY = VENTILATION_DUCT_CONSTANTS.ceilingAnchorY,
    hangerZ = 0.78,
    pivotZ = VENTILATION_DUCT_CONSTANTS.pivotZ,
    fallenY = VENTILATION_DUCT_CONSTANTS.fallenY,
    sideSign = 1,
    hasSideWall = false,
    fallenLocalX: rawFallenX,
    fallenLocalZ = VENTILATION_DUCT_CONSTANTS.fallenLocalZ,
    fallenRy: rawFallenRy,
    clearedLocalX: rawClearedX,
    clearedLocalZ: rawClearedZ,
    clearedRy: rawClearedRy,
    ductWidth = VENTILATION_DUCT_CONSTANTS.ductWidth,
    ductHeight = VENTILATION_DUCT_CONSTANTS.ductHeight,
    ductLen = VENTILATION_DUCT_CONSTANTS.ductLen,
    rearHangerGroup,
    frontHangerGroup,
    ductPivotGroup,
    ductBodyGroup,
    warnScrewGroup,
    warnDustGroup,
    warnDustMat,
    ductDebrisGroup,
    ductDebrisMeshes,
    ductDebrisConfigs,
    ductImpactDustGroup,
    ductImpactDustMeshes,
    ductImpactDustConfigs,
    ductImpactDustMat,
  } = data;

  if (!ductPivotGroup || !ductBodyGroup) return;

  const p = Math.max(0, Math.min(1, Number(clearProgress) || 0));
  data.ductClearProgress = p;
  if (approachLocalDir) {
    data.ductApproachDir = approachLocalDir;
  }

  const sSign = sideSign >= 0 ? 1 : -1;
  const fallenLocalY = fallenY - ductRestY;
  const fallenX = Number.isFinite(rawFallenX)
    ? rawFallenX
    : sSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX;
  const fallenZ = fallenLocalZ;
  const fallenRy = Number.isFinite(rawFallenRy)
    ? rawFallenRy
    : sSign * VENTILATION_DUCT_CONSTANTS.fallenRy;
  const clearedX = Number.isFinite(rawClearedX)
    ? rawClearedX
    : sSign *
      (hasSideWall
        ? VENTILATION_DUCT_CONSTANTS.clearedLocalX
        : VENTILATION_DUCT_CONSTANTS.clearedOpenLocalX);
  const clearedZ = Number.isFinite(rawClearedZ)
    ? rawClearedZ
    : hasSideWall
      ? VENTILATION_DUCT_CONSTANTS.clearedLocalZ
      : VENTILATION_DUCT_CONSTANTS.clearedOpenLocalZ;
  const clearedRy = Number.isFinite(rawClearedRy)
    ? rawClearedRy
    : sSign * VENTILATION_DUCT_CONSTANTS.clearedRy;

  const h1End = 0.26 / 0.6;
  const repoEnd = 0.38 / 0.6;
  const h2End = 0.52 / 0.6;
  const slideU = computeVentilationDuctClearSlideU(p);

  let ductRockRz = 0;
  let ductPitchRx = 0;
  if (p > 0 && p < h1End) {
    const u1 = p / h1End;
    const bell1 = Math.sin(u1 * Math.PI);
    const preBreakShudder =
      u1 < 0.24 ? Math.sin(u1 * Math.PI * 6) * (1 - u1 / 0.24) * 0.014 : 0;
    const slideShudder1 = Math.sin(u1 * Math.PI * 3.2) * (1 - u1) * 0.008;
    ductRockRz = -sSign * (bell1 * 0.044 + preBreakShudder + slideShudder1);
    ductPitchRx = bell1 * 0.02;
  } else if (p >= repoEnd && p < h2End) {
    const u2 = (p - repoEnd) / (h2End - repoEnd);
    const bell2 = Math.sin(u2 * Math.PI) * (1 - 0.35 * u2);
    const slideShudder2 = Math.sin(u2 * Math.PI * 2.5) * (1 - u2) * 0.006;
    ductRockRz = -sSign * (bell2 * 0.032 + slideShudder2);
    ductPitchRx = bell2 * 0.014;
  }

  const curRx = ductPitchRx;
  const curRy = fallenRy + (clearedRy - fallenRy) * slideU;
  const curRz = ductRockRz;

  const halfAx = (ductWidth + 0.06) * 0.5;
  const halfAy = (ductHeight + 0.06) * 0.5;
  const halfAz = ductLen * 0.5 + 0.015;
  _slabEuler.set(curRx, curRy, curRz, 'YXZ');
  _slabRotMat.makeRotationFromEuler(_slabEuler);
  const m = _slabRotMat.elements;
  const minCenterY =
    Math.abs(m[1]) * halfAx +
    Math.abs(m[5]) * halfAy +
    Math.abs(m[9]) * halfAz +
    0.004;
  const curLocalY = Math.max(minCenterY - ductRestY, fallenLocalY);
  const curLocalX = fallenX + (clearedX - fallenX) * slideU;
  const curLocalZ = fallenZ + (clearedZ - fallenZ) * slideU;

  ductPivotGroup.position.set(0, ductRestY, pivotZ);
  ductPivotGroup.rotation.set(0, 0, 0);
  ductBodyGroup.position.set(curLocalX, curLocalY, curLocalZ - pivotZ);
  ductBodyGroup.rotation.set(curRx, curRy, curRz);

  if (rearHangerGroup) {
    rearHangerGroup.position.set(0, hangerPivotY - 0.05, -hangerZ);
    rearHangerGroup.rotation.set(0.12, 0, -sSign * 0.08);
  }
  if (frontHangerGroup) {
    frontHangerGroup.position.set(sSign * 0.04, hangerPivotY - 0.24, hangerZ);
    frontHangerGroup.rotation.set(-0.48, 0, sSign * 0.52);
  }
  if (warnScrewGroup) warnScrewGroup.visible = false;
  if (warnDustGroup) warnDustGroup.visible = false;
  if (warnDustMat) warnDustMat.opacity = 0;

  const impactDustAllowed = isParticleBufferAllowed(ductImpactDustGroup, data);
  if (
    ductImpactDustGroup &&
    ductImpactDustMeshes &&
    ductImpactDustConfigs &&
    ductImpactDustMat
  ) {
    let dragEnv = 0;
    const break1 = h1End * 0.14;
    const break2 = repoEnd + (h2End - repoEnd) * 0.08;
    if (p > break1 && p < h1End) {
      dragEnv = Math.sin(((p - break1) / (h1End - break1)) * Math.PI);
    } else if (p > break2 && p < h2End) {
      dragEnv = Math.sin(((p - break2) / (h2End - break2)) * Math.PI) * 0.85;
    }
    const showDragDust = impactDustAllowed && dragEnv > 0.02;
    ductImpactDustGroup.visible = showDragDust;
    if (showDragDust) {
      ductImpactDustMat.opacity = 0.16 * Math.max(0, dragEnv);
      for (let i = 0; i < ductImpactDustMeshes.length; i += 1) {
        const dc = ductImpactDustConfigs[i];
        const puff = ductImpactDustMeshes[i];
        const spread = 0.35 + dragEnv * 0.45;
        puff.position.set(
          curLocalX + (dc.dx - fallenX * 0.35) * 0.45 * spread,
          0.07 + dc.riseY * 0.28 * dragEnv,
          curLocalZ + (dc.dz - fallenZ) * 0.4 * spread
        );
        puff.scale.setScalar(dc.baseScale * (0.36 + dragEnv * 0.52));
      }
    } else {
      ductImpactDustMat.opacity = 0;
    }
  }

  if (ductDebrisGroup && ductDebrisMeshes && ductDebrisConfigs) {
    ductDebrisGroup.visible = true;
    for (let i = 0; i < ductDebrisMeshes.length; i += 1) {
      const dc = ductDebrisConfigs[i];
      const shard = ductDebrisMeshes[i];
      const winStart = h2End - 0.02 + (i / Math.max(1, ductDebrisMeshes.length)) * 0.065;
      const winEnd = Math.min(1, winStart + 0.095);
      const rawU =
        p <= winStart
          ? 0
          : p >= winEnd
            ? 1
            : (p - winStart) / Math.max(1e-4, winEnd - winStart);
      const s = rawU * rawU * (3 - 2 * rawU);
      const arcY = Math.sin(rawU * Math.PI) * 0.042;
      shard.position.set(
        dc.endX + (dc.clearX - dc.endX) * s,
        0.018 + arcY,
        dc.endZ + (dc.clearZ - dc.endZ) * s
      );
      shard.rotation.set(0.14 + Math.sin(rawU * Math.PI) * 0.2, dc.rotY + s * 0.35, 0.1);
    }
  }

  data._visualStateKey = p <= 1e-4 ? 'disabled' : data.isAftermathCleared ? 'disabled:cleared' : 'clearing';
}

/**
 * Idempotently disposes non-shared geometries and instance-owned materials for a
 * single hazard root while keeping shared pooled geometries and material bundles
 * intact across maze transitions.
 */
export function disposeHazardMesh(root) {
  if (!root) return false;

  const disposedGeometries = new Set();
  const disposedMaterials = new Set();

  root.traverse((node) => {
    if (!node) return;
    if (
      node.geometry &&
      !isSharedResource(node.geometry) &&
      !disposedGeometries.has(node.geometry)
    ) {
      disposedGeometries.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore already-disposed geometries during teardown.
      }
    }

    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const mat = mats[i];
        if (mat && !isSharedResource(mat) && !disposedMaterials.has(mat)) {
          disposedMaterials.add(mat);
          disposeMaterialWithTierPeer(mat);
        }
      }
    }
  });

  if (root.parent) {
    root.parent.remove(root);
  }
  root.clear();

  if (root.userData && typeof root.userData === 'object') {
    for (const key of Object.keys(root.userData)) {
      root.userData[key] = null;
    }
  }

  return true;
}

/**
 * Idempotently disposes an entire `maze-hazards` container group and all child
 * hazard meshes without disturbing shared pools.
 */
export function disposeHazards(hazardsGroup) {
  if (!hazardsGroup) return false;

  const roots = Array.isArray(hazardsGroup.userData?.hazardRoots)
    ? hazardsGroup.userData.hazardRoots.slice()
    : hazardsGroup.children.slice();

  for (let i = 0; i < roots.length; i += 1) {
    disposeHazardMesh(roots[i]);
  }

  if (hazardsGroup.parent) {
    hazardsGroup.parent.remove(hazardsGroup);
  }
  hazardsGroup.clear();

  if (hazardsGroup.userData && typeof hazardsGroup.userData === 'object') {
    hazardsGroup.userData.hazardRoots = null;
    hazardsGroup.userData.countByType = null;
  }

  return true;
}

export default buildHazards;
