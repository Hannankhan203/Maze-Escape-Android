import * as THREE from 'three';
import {
  FALLING_PIPES_CONSTANTS,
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
import { HAZARD_TYPES, isValidHazardType } from '../../generation/hazardTypes';
import { gridToWorld } from '../../world/worldCoords';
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

    default:
      break;
  }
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
