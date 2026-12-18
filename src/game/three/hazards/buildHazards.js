import * as THREE from 'three';
import {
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
