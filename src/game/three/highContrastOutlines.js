// High-contrast accessibility outline helpers for maze walls, elevator portals, collectibles, and interactables
import * as THREE from 'three';
import { COLLECTIBLE_TYPES } from '../mechanics/collectiblesConfig';
import { HAZARD_TYPES } from '../generation/placementCoexistence';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, WALL_HEIGHT, gridToWorld } from '../world/worldCoords';
import { MAZE_MESH_PALETTE } from './renderConfig';
import {
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';

export const HIGH_CONTRAST_COLORS = {
  wallEdge: 0x7dd3fc,
  wallBody: 0x2d3f59,
  wallBevel: 0x64748b,
  startMarker: 0xa5b4fc,
  exitUnlocked: 0x34d399,
  exitLocked: 0xfb7185,
  coin: 0xfef08a,
  keycard: 0x67e8f9,
  echoMarker: 0x7dd3fc,
  wallPass: 0xa5b4fc,
  echoReveal: 0x7dd3fc,
  coinMagnet: 0x6ee7b7,
  hazardStructural: 0xf87171,
  hazardFloor: 0xfbbf24,
  hazardElectrical: 0xfbbf24,
  hidingSpot: 0x2dd4bf,
  enemy: 0xff3b5c,
};

const outlineGeoPool = new Map();
const outlineMatPool = new Map();

function getPooledOutlineGeometry(key, factory) {
  let geo = outlineGeoPool.get(key);
  if (!geo) {
    geo = markSharedResource(factory());
    outlineGeoPool.set(key, geo);
  }
  return geo;
}

function getPooledOutlineMaterial(key, colorHex) {
  let mat = outlineMatPool.get(key);
  if (!mat) {
    mat = markSharedResource(
      new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.94,
        fog: false,
      })
    );
    outlineMatPool.set(key, mat);
  }
  return mat;
}

export function disposeHighContrastPools() {
  for (const geo of outlineGeoPool.values()) {
    geo?.dispose?.();
  }
  outlineGeoPool.clear();

  for (const mat of outlineMatPool.values()) {
    mat?.dispose?.();
  }
  outlineMatPool.clear();
}

export function getHighContrastPoolStats() {
  return {
    geometries: outlineGeoPool.size,
    materials: outlineMatPool.size,
  };
}

registerSharedPoolClearer(disposeHighContrastPools);

function getUnitBoxEdges() {
  return getPooledOutlineGeometry('unit:box', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  });
}

function getUnitRingOutlineGeometry() {
  return getPooledOutlineGeometry('unit:ring', () => {
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 16);
    const edges = new THREE.EdgesGeometry(cyl, 20);
    cyl.dispose();
    return edges;
  });
}

function createScaledOutlineBox({
  name,
  matKey,
  color,
  width,
  height,
  depth,
  x = 0,
  y = 0,
  z = 0,
}) {
  const line = new THREE.LineSegments(
    getUnitBoxEdges(),
    getPooledOutlineMaterial(matKey, color)
  );
  line.name = name;
  line.scale.set(width, height, depth);
  line.position.set(x, y, z);
  line.userData = { isHighContrastOutline: true };
  return line;
}

function createScaledOutlineRing({
  name,
  matKey,
  color,
  radius,
  height,
  x = 0,
  y = 0,
  z = 0,
  rotX = 0,
}) {
  const line = new THREE.LineSegments(
    getUnitRingOutlineGeometry(),
    getPooledOutlineMaterial(matKey, color)
  );
  line.name = name;
  line.scale.set(radius, height, radius);
  line.position.set(x, y, z);
  line.rotation.x = rotX;
  line.userData = { isHighContrastOutline: true };
  return line;
}

function resolveMazeWallPositions(mazeGroup, maze = null) {
  const cached = mazeGroup?.userData?.wallPositions;
  if (Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) {
    return null;
  }

  const positions = [];
  for (let r = 0; r < grid.length; r += 1) {
    const rowArr = grid[r];
    if (!Array.isArray(rowArr)) continue;
    for (let c = 0; c < rowArr.length; c += 1) {
      if (rowArr[c] !== CELL_TYPES.WALL) continue;
      const wp = gridToWorld(r, c, maze);
      if (wp) {
        positions.push(wp);
      }
    }
  }
  if (mazeGroup?.userData) {
    mazeGroup.userData.wallPositions = positions;
  }
  return positions;
}

/**
 * Builds a single merged LineSegments geometry enclosing every maze wall column
 * so high-contrast wall outlines cost at most 1 extra draw call.
 */
function ensureMazeWallOutline(mazeGroup, maze = null) {
  if (!mazeGroup?.userData) return null;
  if (mazeGroup.userData.wallOutline) {
    return mazeGroup.userData.wallOutline;
  }

  const wallPositions = resolveMazeWallPositions(mazeGroup, maze);
  if (!Array.isArray(wallPositions) || wallPositions.length === 0) {
    return null;
  }

  const halfW = (CELL_SIZE * 1.004) / 2;
  const halfD = (CELL_SIZE * 1.004) / 2;
  const y0 = 0.01;
  const y1 = WALL_HEIGHT + 0.012;

  const floatsPerWall = 24 * 3;
  const positions = new Float32Array(wallPositions.length * floatsPerWall);
  let offset = 0;

  const pushSeg = (ax, ay, az, bx, by, bz) => {
    positions[offset] = ax;
    positions[offset + 1] = ay;
    positions[offset + 2] = az;
    positions[offset + 3] = bx;
    positions[offset + 4] = by;
    positions[offset + 5] = bz;
    offset += 6;
  };

  for (let i = 0; i < wallPositions.length; i += 1) {
    const cx = wallPositions[i].x;
    const cz = wallPositions[i].z;
    const x0 = cx - halfW;
    const x1 = cx + halfW;
    const z0 = cz - halfD;
    const z1 = cz + halfD;

    pushSeg(x0, y1, z0, x1, y1, z0);
    pushSeg(x1, y1, z0, x1, y1, z1);
    pushSeg(x1, y1, z1, x0, y1, z1);
    pushSeg(x0, y1, z1, x0, y1, z0);

    pushSeg(x0, y0, z0, x1, y0, z0);
    pushSeg(x1, y0, z0, x1, y0, z1);
    pushSeg(x1, y0, z1, x0, y0, z1);
    pushSeg(x0, y0, z1, x0, y0, z0);

    pushSeg(x0, y0, z0, x0, y1, z0);
    pushSeg(x1, y0, z0, x1, y1, z0);
    pushSeg(x1, y0, z1, x1, y1, z1);
    pushSeg(x0, y0, z1, x0, y1, z1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = getPooledOutlineMaterial(
    'wall:edge',
    HIGH_CONTRAST_COLORS.wallEdge
  );
  const line = new THREE.LineSegments(geometry, material);
  line.name = 'maze-walls-outline';
  line.userData = { isHighContrastOutline: true };
  mazeGroup.add(line);
  mazeGroup.userData.wallOutline = line;
  return line;
}

export function syncMazeGroupContrast(mazeGroup, enabled, maze = null) {
  if (!mazeGroup?.userData) return;

  const { wallMat, capMat } = mazeGroup.userData;
  if (wallMat?.color) {
    wallMat.color.setHex(
      enabled ? HIGH_CONTRAST_COLORS.wallBody : MAZE_MESH_PALETTE.wallBody
    );
  }
  if (capMat?.color) {
    capMat.color.setHex(
      enabled ? HIGH_CONTRAST_COLORS.wallBevel : MAZE_MESH_PALETTE.wallBevel
    );
  }

  if (enabled) {
    const wallOutline = ensureMazeWallOutline(mazeGroup, maze);
    if (wallOutline) wallOutline.visible = true;
  } else if (mazeGroup.userData.wallOutline) {
    mazeGroup.userData.wallOutline.visible = false;
  }
}

function resolveExitContrastMaterial(isLocked) {
  const matKey = isLocked ? 'marker:exit:locked' : 'marker:exit:unlocked';
  const color = isLocked
    ? HIGH_CONTRAST_COLORS.exitLocked
    : HIGH_CONTRAST_COLORS.exitUnlocked;
  return { matKey, color, mat: getPooledOutlineMaterial(matKey, color) };
}

function setNodeOutlineMaterial(node, nextMat) {
  if (!node || !nextMat) return;
  if (node.isLineSegments) {
    node.material = nextMat;
    return;
  }
  node.traverse?.((child) => {
    if (child.isLineSegments) {
      child.material = nextMat;
    }
  });
}

export function syncElevatorSceneryContrast(
  elevatorSceneryGroup,
  enabled,
  isExitLocked = undefined
) {
  if (!elevatorSceneryGroup) return;

  const ud = elevatorSceneryGroup.userData || {};
  const resolvedLocked =
    typeof isExitLocked === 'boolean'
      ? isExitLocked
      : Boolean(ud.isExitLocked);

  const startPortal =
    elevatorSceneryGroup.getObjectByName?.('elevator-start-portal');
  if (startPortal) {
    let outline = startPortal.userData?.highContrastOutline;
    if (enabled && !outline) {
      const group = new THREE.Group();
      group.name = 'high-contrast-outline';
      group.add(
        createScaledOutlineBox({
          name: 'start-outline-platform',
          matKey: 'marker:start',
          color: HIGH_CONTRAST_COLORS.startMarker,
          width: 3.3,
          height: 0.14,
          depth: 3.3,
          y: 0.07,
        }),
        createScaledOutlineBox({
          name: 'start-outline-frame',
          matKey: 'marker:start',
          color: HIGH_CONTRAST_COLORS.startMarker,
          width: 3.52,
          height: 2.74,
          depth: 3.52,
          y: 1.37,
        })
      );
      group.userData = { isHighContrastOutline: true };
      startPortal.add(group);
      startPortal.userData = {
        ...(startPortal.userData || {}),
        highContrastOutline: group,
      };
      outline = group;
    }
    if (outline) outline.visible = Boolean(enabled);
  }

  const startShaft =
    elevatorSceneryGroup.getObjectByName?.('elevator-start-shaft');
  if (startShaft) {
    let collar =
      startShaft.userData?.highContrastOutline ||
      startShaft.getObjectByName?.('start-shaft-collar-outline');
    if (enabled && !collar) {
      collar = createScaledOutlineBox({
        name: 'start-shaft-collar-outline',
        matKey: 'marker:start',
        color: HIGH_CONTRAST_COLORS.startMarker,
        width: 3.28,
        height: 0.16,
        depth: 3.28,
        y: 3.58,
      });
      startShaft.add(collar);
      startShaft.userData = {
        ...(startShaft.userData || {}),
        highContrastOutline: collar,
      };
    }
    if (collar) collar.visible = Boolean(enabled);
  }

  const { matKey, color, mat } = resolveExitContrastMaterial(resolvedLocked);

  const exitPortal =
    elevatorSceneryGroup.getObjectByName?.('elevator-exit-portal');
  if (exitPortal) {
    let outline = exitPortal.userData?.highContrastOutline;
    if (enabled && !outline) {
      const group = new THREE.Group();
      group.name = 'high-contrast-outline';
      group.add(
        createScaledOutlineBox({
          name: 'exit-outline-base',
          matKey,
          color,
          width: 3.3,
          height: 0.14,
          depth: 3.3,
          y: 0.07,
        }),
        createScaledOutlineBox({
          name: 'exit-outline-left-pylon',
          matKey,
          color,
          width: 0.34,
          height: 2.66,
          depth: 0.38,
          x: -1.66,
          y: 1.33,
          z: -1.66,
        }),
        createScaledOutlineBox({
          name: 'exit-outline-right-pylon',
          matKey,
          color,
          width: 0.34,
          height: 2.66,
          depth: 0.38,
          x: 1.66,
          y: 1.33,
          z: -1.66,
        }),
        createScaledOutlineBox({
          name: 'exit-outline-lintel',
          matKey,
          color,
          width: 3.58,
          height: 0.3,
          depth: 0.42,
          y: 2.66,
          z: -1.56,
        })
      );
      group.userData = { isHighContrastOutline: true };
      exitPortal.add(group);
      exitPortal.userData = {
        ...(exitPortal.userData || {}),
        highContrastOutline: group,
      };
      outline = group;
    }
    if (outline) {
      outline.visible = Boolean(enabled);
      if (enabled) {
        setNodeOutlineMaterial(outline, mat);
      }
    }
  }

  const exitShaft =
    elevatorSceneryGroup.getObjectByName?.('elevator-exit-shaft');
  if (exitShaft) {
    let collar =
      exitShaft.userData?.highContrastOutline ||
      exitShaft.getObjectByName?.('exit-shaft-collar-outline');
    if (enabled && !collar) {
      collar = createScaledOutlineBox({
        name: 'exit-shaft-collar-outline',
        matKey,
        color,
        width: 3.28,
        height: 0.18,
        depth: 3.28,
        y: 3.54,
      });
      exitShaft.add(collar);
      exitShaft.userData = {
        ...(exitShaft.userData || {}),
        highContrastOutline: collar,
      };
    }
    if (collar) {
      collar.visible = Boolean(enabled);
      if (enabled) {
        setNodeOutlineMaterial(collar, mat);
      }
    }
  }
}

export function syncExitGateOutlineColor(
  elevatorSceneryGroup,
  isLocked
) {
  if (!elevatorSceneryGroup) return;
  const { mat } = resolveExitContrastMaterial(Boolean(isLocked));
  const exitPortal =
    elevatorSceneryGroup.getObjectByName?.('elevator-exit-portal');
  if (exitPortal?.userData?.highContrastOutline) {
    setNodeOutlineMaterial(exitPortal.userData.highContrastOutline, mat);
  }
  const exitShaft =
    elevatorSceneryGroup.getObjectByName?.('elevator-exit-shaft');
  if (exitShaft?.userData?.highContrastOutline) {
    setNodeOutlineMaterial(exitShaft.userData.highContrastOutline, mat);
  }
}

export function syncCollectibleHighContrast(mesh, enabled) {
  if (!mesh?.userData) return;
  let outline = mesh.userData.highContrastOutline;
  const effectiveEnabled = Boolean(enabled && !mesh.userData.pendingCollected);

  if (effectiveEnabled && !outline) {
    const kind =
      mesh.userData.collectibleKind ||
      (mesh.userData.ringMesh && mesh.userData.moteMesh ? 'echo_marker' : null);
    if (kind === 'coin') {
      outline = createScaledOutlineRing({
        name: 'high-contrast-outline',
        matKey: 'collectible:coin',
        color: HIGH_CONTRAST_COLORS.coin,
        radius: 0.42,
        height: 0.16,
        rotX: Math.PI / 2,
      });
    } else if (kind === 'keycard') {
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey: 'collectible:keycard',
        color: HIGH_CONTRAST_COLORS.keycard,
        width: 0.62,
        height: 0.84,
        depth: 0.24,
      });
    } else if (kind === 'echo_marker') {
      outline = createScaledOutlineRing({
        name: 'high-contrast-outline',
        matKey: 'collectible:echo',
        color: HIGH_CONTRAST_COLORS.echoMarker,
        radius: 0.34,
        height: 0.14,
        y: 0.08,
      });
    } else {
      const puType = mesh.userData.powerUpType || mesh.userData.type;
      const matKey = puType
        ? `collectible:item:${puType}`
        : 'collectible:pu:wallpass';
      const color =
        puType === COLLECTIBLE_TYPES.ECHO_REVEAL
          ? HIGH_CONTRAST_COLORS.echoReveal
          : puType === COLLECTIBLE_TYPES.SPECTRAL_COMPASS
            ? HIGH_CONTRAST_COLORS.coinMagnet
            : Number.isFinite(mesh.userData.accentColor)
              ? mesh.userData.accentColor
              : HIGH_CONTRAST_COLORS.wallPass;
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey,
        color,
        width: 0.84,
        height: 0.88,
        depth: 0.84,
      });
    }
    mesh.add(outline);
    mesh.userData.highContrastOutline = outline;
  }

  if (outline) {
    outline.visible = effectiveEnabled;
  }
}

export function syncHazardHighContrast(hazardRoot, enabled) {
  if (!hazardRoot?.userData) return;
  let outline = hazardRoot.userData.highContrastOutline;

  if (enabled && !outline) {
    const type = hazardRoot.userData.hazardType;
    const size = CELL_SIZE * 0.88;
    if (type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey: 'hazard:floor',
        color: HIGH_CONTRAST_COLORS.hazardFloor,
        width: 1.44,
        height: 0.16,
        depth: 1.56,
        y: 0.08,
      });
      const off = hazardRoot.userData.localPitOffset;
      if (off) {
        outline.position.x = Number(off.x) || 0;
        outline.position.z = Number(off.z) || 0;
      }
      if (Number.isFinite(hazardRoot.userData.grateYaw)) {
        outline.rotation.y = hazardRoot.userData.grateYaw;
      }
    } else if (type === HAZARD_TYPES.WALL_COLLAPSE) {
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey: 'hazard:structural',
        color: HIGH_CONTRAST_COLORS.hazardStructural,
        width: 2.24,
        height: 2.38,
        depth: 1.12,
        y: 1.24,
      });
      const yaw = Number.isFinite(hazardRoot.userData.wallYaw)
        ? hazardRoot.userData.wallYaw
        : 0;
      const localZ = -1.46;
      outline.position.x = localZ * Math.sin(yaw);
      outline.position.z = localZ * Math.cos(yaw);
      outline.rotation.y = yaw;
    } else if (type === HAZARD_TYPES.FALLING_WATER_TANK) {
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey: 'hazard:structural',
        color: HIGH_CONTRAST_COLORS.hazardStructural,
        width: 1.44,
        height: 0.92,
        depth: 0.92,
        y: Number.isFinite(hazardRoot.userData.tankRestY)
          ? hazardRoot.userData.tankRestY
          : 2.5,
      });
      if (Number.isFinite(hazardRoot.userData.tankYaw)) {
        outline.rotation.y = hazardRoot.userData.tankYaw;
      }
    } else if (type === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING) {
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey: 'hazard:electrical',
        color: HIGH_CONTRAST_COLORS.hazardElectrical,
        width: size,
        height: 0.56,
        depth: size,
        y: 1.5,
      });
    } else {
      outline = createScaledOutlineBox({
        name: 'high-contrast-outline',
        matKey: 'hazard:structural',
        color: HIGH_CONTRAST_COLORS.hazardStructural,
        width: size,
        height: 0.56,
        depth: size,
        y: 0.28,
      });
    }
    hazardRoot.add(outline);
    hazardRoot.userData.highContrastOutline = outline;
  }

  if (outline) {
    outline.visible = Boolean(enabled);
  }
}

const ENEMY_OUTLINE_BOUNDS = {
  wraith: { width: 0.88, height: 2.3, depth: 0.86, y: 1.15 },
  phantom: { width: 0.78, height: 1.98, depth: 0.8, y: 0.99 },
  revenant: { width: 0.98, height: 2.26, depth: 0.9, y: 1.13 },
};

export function syncEnemyHighContrast(enemyRoot, enabled) {
  if (!enemyRoot?.userData?.rig) return;
  let outline = enemyRoot.userData.highContrastOutline;

  if (enabled && !outline) {
    const parent = enemyRoot.userData.rig.scaleGroup || enemyRoot;
    const bounds =
      ENEMY_OUTLINE_BOUNDS[enemyRoot.userData.enemyType] ||
      ENEMY_OUTLINE_BOUNDS.wraith;
    outline = createScaledOutlineBox({
      name: 'high-contrast-outline',
      matKey: 'enemy:threat',
      color: HIGH_CONTRAST_COLORS.enemy,
      width: bounds.width,
      height: bounds.height,
      depth: bounds.depth,
      y: bounds.y,
    });
    parent.add(outline);
    enemyRoot.userData.highContrastOutline = outline;
  }

  if (outline) {
    outline.visible = Boolean(enabled);
  }
}

export function syncHidingSpotHighContrast(spotRoot, enabled) {
  if (!spotRoot?.userData) return;
  let outline = spotRoot.userData.highContrastOutline;

  if (enabled && !outline) {
    const spotType = spotRoot.userData.hidingSpotType;
    const halfWidth = Number.isFinite(spotRoot.userData.halfWidth)
      ? spotRoot.userData.halfWidth
      : 0.72;
    const halfDepth = Number.isFinite(spotRoot.userData.halfDepth)
      ? spotRoot.userData.halfDepth
      : 0.42;
    const height =
      spotType === 'floor_hatch'
        ? 0.28
        : spotType === 'elevated_platform'
          ? 2.38
          : spotType === 'pipe_crawlspace'
            ? 1.85
            : 2.15;

    outline = createScaledOutlineBox({
      name: 'high-contrast-outline',
      matKey: 'hiding:spot',
      color: HIGH_CONTRAST_COLORS.hidingSpot,
      width: halfWidth * 2 + 0.14,
      height,
      depth: halfDepth * 2 + 0.14,
      y: height * 0.5,
    });
    spotRoot.add(outline);
    spotRoot.userData.highContrastOutline = outline;
  }

  if (outline) {
    outline.visible = Boolean(enabled);
  }
}

/**
 * Applies or clears High-Contrast Outlines across all active maze walls, exit/start
 * portals, collectibles, environmental hazards, hiding spots, and enemies.
 */
export function applyHighContrastToScene({
  maze = null,
  mazeGroup = null,
  elevatorSceneryGroup = null,
  collectibleManager = null,
  hazardManager = null,
  hidingSpotManager = null,
  enemyManager = null,
  isExitLocked = undefined,
  enabled = false,
} = {}) {
  const active = Boolean(enabled);

  if (mazeGroup) {
    syncMazeGroupContrast(mazeGroup, active, maze);
  }

  if (elevatorSceneryGroup) {
    syncElevatorSceneryContrast(elevatorSceneryGroup, active, isExitLocked);
  }

  if (collectibleManager) {
    if (typeof collectibleManager.setHighContrastEnabled === 'function') {
      collectibleManager.setHighContrastEnabled(active);
    }
    for (const entry of collectibleManager.items?.values?.() || []) {
      syncCollectibleHighContrast(entry.mesh, active);
    }
    for (const entry of collectibleManager.keycards?.values?.() || []) {
      syncCollectibleHighContrast(entry.mesh, active);
    }
    for (const entry of collectibleManager.echoMarkers?.values?.() || []) {
      syncCollectibleHighContrast(entry.mesh, active);
    }
  }

  if (hazardManager) {
    for (const hazard of hazardManager.getHazards?.() || []) {
      syncHazardHighContrast(hazard.getMesh?.(), active);
    }
  }

  if (hidingSpotManager) {
    for (const spot of hidingSpotManager.getHidingSpots?.() || []) {
      syncHidingSpotHighContrast(spot.getMesh?.(), active);
    }
  }

  if (enemyManager) {
    for (const enemy of enemyManager.getEnemies?.() || []) {
      syncEnemyHighContrast(enemy.getMesh?.(), active);
    }
  }
}
