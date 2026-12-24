import * as THREE from 'three';
import {
  PROP_TYPES,
  placeEnvironmentalProps,
} from '../generation/environmentalPropPlacement';
import { gridToWorld } from '../world/worldCoords';
import { createMazeChunkLayout } from './spatialChunking';
import { DEFAULT_RENDER_QUALITY_PRESET, normalizeQualityPreset } from './renderConfig';
import {
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';
import {
  PROP_MATERIAL_PALETTE,
  collectEnvironmentalPropPresetTextures,
  disposeEnvironmentalPropTexturePools,
  getEnvironmentalPropMaterials,
  getEnvironmentalPropTexturePoolStats,
  getEnvironmentalPropTextureSet,
  isEnvironmentalPropPresetCached,
  pruneUnusedEnvironmentalPropPools,
  warmEnvironmentalPropTextureSetAsync,
} from './environmentalPropTextures';

/**
 * Procedural 3D environmental prop builder for THE ABYSS Android
 * (P01: Core Environmental Props #1–12).
 *
 * - Builds all 12 prop types from procedural Three.js BufferGeometries with
 *   authentic industrial horror wear, damage, displacement, and variant cues.
 * - Pools variant sub-geometries and batches instances into spatially chunked
 *   `THREE.InstancedMesh` draw calls (`maxChunksPerAxis: 2`).
 * - Applies per-instance color variation (`setColorAt`) and non-shadow-casting
 *   exclusions for small/flat decorative parts.
 * - Extracts structured `furnitureAnimTargets` for `EnvironmentalFurnitureController`.
 * - Supports live quality-preset material switching (`syncEnvironmentalPropsQuality`)
 *   without rebuilding geometry.
 */

export {
  PROP_MATERIAL_PALETTE,
  collectEnvironmentalPropPresetTextures,
  getEnvironmentalPropMaterials,
  getEnvironmentalPropTextureSet,
  isEnvironmentalPropPresetCached,
  pruneUnusedEnvironmentalPropPools,
  warmEnvironmentalPropTextureSetAsync,
};

export const NON_SHADOW_CASTING_PROP_PARTS = Object.freeze(
  new Set([
    'desk-paper',
    'desk-folder',
    'desk-hardware',
    'chair-paper',
    'chair-detached',
    'cabinet-handles',
    'cabinet-papers',
    'cabinet-spilled-papers',
    'locker-hardware',
    'locker-interior',
    'shelf-hardware',
    'shelf-spill',
    'barrel-hoops',
    'barrel-leakage',
    'barrel-detached-lid',
    'crate-hardware',
    'crate-cargo',
    'toolbox-hardware',
    'toolbox-tools',
    'toolbox-spill',
    'panel-interior',
    'panel-conduit',
    'panel-wires',
    'panel-accent',
    'debris-slabs',
    'debris-scree',
    'debris-rebar',
    'debris-cable',
  ])
);

const propGeometryPool = new Map();
const IDENTITY_MATRIX = new THREE.Matrix4();
const _tmpMat = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpVec = new THREE.Vector3();
const _tmpScale = new THREE.Vector3(1, 1, 1);
const _instPos = new THREE.Vector3();
const _instQuat = new THREE.Quaternion();
const _instScale = new THREE.Vector3();
const _instYAxis = new THREE.Vector3(0, 1, 0);
const _instPropMatrix = new THREE.Matrix4();
const _instColor = new THREE.Color();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hash1i(i, seed = 4099) {
  let h = (i * 374761393 + seed * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function getPooledGeometry(key, factory) {
  let geo = propGeometryPool.get(key);
  if (geo) return geo;
  geo = factory();
  if (!geo) return null;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  markSharedResource(geo);
  propGeometryPool.set(key, geo);
  return geo;
}

export function disposeEnvironmentalPropPools() {
  for (const geo of propGeometryPool.values()) {
    try {
      geo.dispose();
    } catch {
      // Ignore already disposed geometry
    }
  }
  propGeometryPool.clear();
  disposeEnvironmentalPropTexturePools();
}

export function getEnvironmentalPropPoolStats() {
  return {
    geometries: propGeometryPool.size,
    ...getEnvironmentalPropTexturePoolStats(),
  };
}

registerSharedPoolClearer(disposeEnvironmentalPropPools);

/**
 * Pure-JS non-indexed attribute-aligned BufferGeometry merger supporting
 * position, normal, uv, and optional vertex color arrays. Disposes source
 * scratch geometries automatically.
 */
function mergeGeometries(geoList, includeVertexColors = false) {
  const valid = [];
  let totalVerts = 0;

  for (let i = 0; i < geoList.length; i += 1) {
    const raw = geoList[i];
    if (!raw) continue;
    const g = raw.index ? raw.toNonIndexed() : raw;
    const pos = g.attributes.position;
    if (!pos || pos.count === 0) {
      if (g !== raw) g.dispose();
      raw.dispose();
      continue;
    }
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    valid.push({ geo: g, raw });
    totalVerts += pos.count;
  }

  if (valid.length === 0 || totalVerts === 0) {
    return null;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = includeVertexColors ? new Float32Array(totalVerts * 3) : null;

  let vOff = 0;
  for (let i = 0; i < valid.length; i += 1) {
    const { geo, raw } = valid[i];
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const col = geo.attributes.color;
    const count = pos.count;

    for (let v = 0; v < count; v += 1) {
      const i3 = (vOff + v) * 3;
      const i2 = (vOff + v) * 2;
      positions[i3] = pos.getX(v);
      positions[i3 + 1] = pos.getY(v);
      positions[i3 + 2] = pos.getZ(v);

      normals[i3] = norm ? norm.getX(v) : 0;
      normals[i3 + 1] = norm ? norm.getY(v) : 1;
      normals[i3 + 2] = norm ? norm.getZ(v) : 0;

      uvs[i2] = uv ? uv.getX(v) : 0;
      uvs[i2 + 1] = uv ? uv.getY(v) : 0;

      if (colors) {
        if (col) {
          colors[i3] = col.getX(v);
          colors[i3 + 1] = col.getY(v);
          colors[i3 + 2] = col.getZ(v);
        } else {
          colors[i3] = 1;
          colors[i3 + 1] = 1;
          colors[i3 + 2] = 1;
        }
      }
    }

    vOff += count;
    if (geo !== raw) geo.dispose();
    raw.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return merged;
}

function transformGeo(geo, { tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  if (rx !== 0 || ry !== 0 || rz !== 0 || sx !== 1 || sy !== 1 || sz !== 1 || tx !== 0 || ty !== 0 || tz !== 0) {
    _tmpEuler.set(rx, ry, rz, 'XYZ');
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpVec.set(tx, ty, tz);
    _tmpScale.set(sx, sy, sz);
    _tmpMat.compose(_tmpVec, _tmpQuat, _tmpScale);
    geo.applyMatrix4(_tmpMat);
  }
  return geo;
}

function makeBox(w, h, d, opts = {}) {
  const g = new THREE.BoxGeometry(w, h, d, opts.sw || 1, opts.sh || 1, opts.sd || 1);
  return transformGeo(g, opts);
}

function makeCyl(rTop, rBot, h, segs = 10, opts = {}) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs, opts.hSegs || 1, Boolean(opts.openEnded));
  return transformGeo(g, opts);
}

function applyFlatVertexColor(geo, r, g, b) {
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    arr[i * 3] = r;
    arr[i * 3 + 1] = g;
    arr[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function createDeformedRock(seed, rx, ry, rz, colorHex) {
  const base = new THREE.IcosahedronGeometry(1, 0);
  const g = base.index ? base.toNonIndexed() : base;
  if (g !== base) base.dispose();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Deterministic per-vertex facet jaggedness based on quantized direction
    const qx = Math.round(x * 10);
    const qy = Math.round(y * 10);
    const qz = Math.round(z * 10);
    const n = 0.72 + hash1i(qx * 73 + qy * 151 + qz * 283, seed) * 0.52;
    pos.setXYZ(i, x * rx * n, y * ry * n, z * rz * n);
  }
  g.computeVertexNormals();
  const col = new THREE.Color(colorHex);
  applyFlatVertexColor(g, col.r, col.g, col.b);
  return g;
}

function makeLocalMat(tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  return m.compose(new THREE.Vector3(tx, ty, tz), q, new THREE.Vector3(1, 1, 1));
}

function groundGeometryToFloor(geo) {
  geo.computeBoundingBox();
  if (geo.boundingBox && Number.isFinite(geo.boundingBox.min.y)) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  return geo;
}

// ============================================================================
// 1. BROKEN DESK (`desk_broken`)
// ============================================================================
function getBrokenDeskDescriptorParts(desc = {}) {
  const variant = desc.variant || 'front_right_broken';
  const damagedCorner = desc.damagedCorner || 'FR';
  const drawerState = desc.drawerState || 'ajar';
  const hasPaper = desc.hasScatteredPaper !== false;

  const isCollapsed = variant === 'heavy_sag_collapse';
  const isIntactLegs = variant === 'cracked_top_intact_legs';
  const tiltSignX = damagedCorner === 'FL' ? 1 : -1;
  const tiltSignZ = damagedCorner === 'BR' ? -1 : 1;
  const topTiltX = isIntactLegs ? 0.015 : isCollapsed ? 0.14 * tiltSignZ : 0.075 * tiltSignZ;
  const topTiltZ = isIntactLegs ? 0.01 : isCollapsed ? 0.12 * tiltSignX : 0.065 * tiltSignX;
  const topY = isCollapsed ? 0.66 : 0.73;

  const topKey = `desk:top:${variant}:${damagedCorner}`;
  const topGeo = getPooledGeometry(topKey, () => {
    const geos = [];
    // Multi-plank wooden tabletop with warped/split damaged plank
    const plankCount = 4;
    const plankD = 0.66 / plankCount;
    for (let i = 0; i < plankCount; i += 1) {
      const pz = -0.33 + plankD * (i + 0.5);
      const isDamagedPlank =
        (damagedCorner === 'FR' || damagedCorner === 'FL') ? i === 3 : i === 0;
      const len = isDamagedPlank && !isIntactLegs ? 1.08 : 1.28;
      const shiftX =
        isDamagedPlank && !isIntactLegs
          ? damagedCorner.endsWith('R')
            ? -0.09
            : 0.09
          : 0;
      const warpRz = isDamagedPlank ? (damagedCorner.endsWith('R') ? -0.04 : 0.04) : 0;
      geos.push(
        makeBox(len, 0.044, plankD - 0.006, {
          tx: shiftX,
          ty: topY,
          tz: pz,
          rx: topTiltX,
          rz: topTiltZ + warpRz,
        })
      );
    }
    // Perimeter apron rails & side modesty panels
    geos.push(
      makeBox(1.18, 0.11, 0.03, { tx: 0, ty: topY - 0.075, tz: -0.27, rx: topTiltX, rz: topTiltZ }),
      makeBox(0.03, 0.11, 0.54, { tx: -0.57, ty: topY - 0.075, tz: 0, rx: topTiltX, rz: topTiltZ }),
      makeBox(0.03, 0.11, 0.54, { tx: 0.57, ty: topY - 0.075, tz: 0, rx: topTiltX, rz: topTiltZ }),
      // Pedestal drawer housing on intact side
      makeBox(0.42, 0.36, 0.52, {
        tx: damagedCorner.endsWith('R') ? -0.36 : 0.36,
        ty: topY - 0.21,
        tz: 0.01,
        rx: topTiltX,
        rz: topTiltZ,
      })
    );
    return mergeGeometries(geos);
  });

  const legsKey = `desk:legs:${variant}:${damagedCorner}`;
  const legsGeo = getPooledGeometry(legsKey, () => {
    const geos = [];
    const corners = [
      { id: 'FL', x: -0.56, z: 0.26 },
      { id: 'FR', x: 0.56, z: 0.26 },
      { id: 'BL', x: -0.56, z: -0.26 },
      { id: 'BR', x: 0.56, z: -0.26 },
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const c = corners[i];
      const isBroken = !isIntactLegs && c.id === damagedCorner;
      if (isBroken) {
        // Short splintered upper stub + fallen detached leg resting on floor
        geos.push(
          makeBox(0.055, 0.24, 0.055, {
            tx: c.x,
            ty: topY - 0.15,
            tz: c.z,
            rx: topTiltX + 0.12,
            rz: topTiltZ + 0.1,
          }),
          makeBox(0.052, 0.48, 0.052, {
            tx: c.x * 0.78,
            ty: 0.028,
            tz: c.z + 0.04,
            rx: Math.PI * 0.5,
            ry: c.x > 0 ? 0.45 : -0.45,
          })
        );
      } else {
        const legH = topY - 0.02;
        geos.push(
          makeBox(0.056, legH, 0.056, {
            tx: c.x,
            ty: legH * 0.5,
            tz: c.z,
            rx: topTiltX * 0.35,
            rz: topTiltZ * 0.35,
          })
        );
      }
    }
    return mergeGeometries(geos);
  });

  const parts = [
    {
      name: 'desk-top',
      geometry: topGeo,
      materialKey: 'deskWood',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'desk-legs',
      geometry: legsGeo,
      materialKey: 'chairWood',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  // Animated drawer + pull handle (unless missing)
  if (drawerState !== 'missing') {
    const drawerSideX = damagedCorner.endsWith('R') ? -0.36 : 0.36;
    const pullZ =
      drawerState === 'half_open'
        ? 0.18
        : drawerState === 'jammed_crooked'
          ? 0.12
          : 0.05;
    const crookRz = drawerState === 'jammed_crooked' ? 0.08 : 0;

    const drawerGeo = getPooledGeometry('desk:drawer:box', () =>
      mergeGeometries([
        makeBox(0.37, 0.11, 0.46, { ty: 0 }),
        makeBox(0.39, 0.125, 0.024, { tz: 0.23 }),
      ])
    );
    const handleGeo = getPooledGeometry('desk:drawer:handle', () =>
      mergeGeometries([
        makeBox(0.11, 0.018, 0.024, { tz: 0.252 }),
        makeBox(0.018, 0.018, 0.02, { tx: -0.045, tz: 0.242 }),
        makeBox(0.018, 0.018, 0.02, { tx: 0.045, tz: 0.242 }),
      ])
    );

    const drawerMat = makeLocalMat(
      drawerSideX,
      topY - 0.13,
      pullZ,
      topTiltX,
      0,
      topTiltZ + crookRz
    );
    parts.push(
      {
        name: 'desk-drawer',
        geometry: drawerGeo,
        materialKey: 'deskWood',
        castShadow: true,
        localMatrix: drawerMat,
      },
      {
        name: 'desk-hardware',
        geometry: handleGeo,
        materialKey: 'rustyMetal',
        castShadow: false,
        localMatrix: drawerMat,
      }
    );
  }

  // Scattered archival papers & folder on tabletop
  if (hasPaper) {
    const paperGeo = getPooledGeometry('desk:paper:sheet', () =>
      makeBox(0.21, 0.004, 0.28, { ty: 0.002 })
    );
    const folderGeo = getPooledGeometry('desk:folder:manila', () =>
      makeBox(0.24, 0.012, 0.31, { ty: 0.006 })
    );
    const pMat1 = makeLocalMat(-0.18, topY + 0.025, 0.04, topTiltX, 0.24, topTiltZ);
    const pMat2 = makeLocalMat(0.16, topY + 0.024, -0.08, topTiltX, -0.42, topTiltZ);
    const fMat = makeLocalMat(-0.04, topY + 0.024, -0.1, topTiltX, 0.11, topTiltZ);
    parts.push(
      {
        name: 'desk-paper',
        geometry: paperGeo,
        materialKey: 'paperStained',
        castShadow: false,
        localMatrix: pMat1,
      },
      {
        name: 'desk-paper',
        geometry: paperGeo,
        materialKey: 'paperStained',
        castShadow: false,
        localMatrix: pMat2,
      },
      {
        name: 'desk-folder',
        geometry: folderGeo,
        materialKey: 'cardboardBox',
        castShadow: false,
        localMatrix: fMat,
      }
    );
  }

  return parts;
}

// ============================================================================
// 2. BROKEN CHAIR (`chair_broken`) & 3. OVERTURNED CHAIR (`chair_overturned`)
// ============================================================================
function buildChairPartsGeos(variant = 'snapped_leg', damagedCorner = 'FR', backrestStyle = 'two_slat_cracked') {
  const key = `chair:body:${variant}:${damagedCorner}:${backrestStyle}`;
  const bodyGeo = getPooledGeometry(key, () => {
    const geos = [];
    const leanX = variant === 'missing_leg_lean' ? 0.08 : 0.02;
    const leanZ = variant === 'snapped_leg' ? -0.07 : 0.02;
    const seatY = 0.44;

    // Seat slab (split or worn)
    geos.push(
      makeBox(0.42, 0.036, 0.42, { ty: seatY, rx: leanX, rz: leanZ })
    );

    // 4 legs with optional broken stub
    const legCoords = [
      { id: 'FL', x: -0.18, z: 0.18 },
      { id: 'FR', x: 0.18, z: 0.18 },
      { id: 'BL', x: -0.18, z: -0.18 },
      { id: 'BR', x: 0.18, z: -0.18 },
    ];
    for (let i = 0; i < legCoords.length; i += 1) {
      const lc = legCoords[i];
      const isShort =
        (variant === 'snapped_leg' || variant === 'missing_leg_lean') &&
        lc.id === damagedCorner;
      const h = isShort ? 0.24 : seatY;
      const cy = isShort ? seatY - h * 0.5 : h * 0.5;
      geos.push(makeBox(0.038, h, 0.038, { tx: lc.x, ty: cy, tz: lc.z }));
    }

    // Horizontal lower stretchers
    geos.push(
      makeBox(0.36, 0.024, 0.024, { ty: 0.16, tz: -0.18 }),
      makeBox(0.024, 0.024, 0.36, { tx: -0.18, ty: 0.16 }),
      makeBox(0.024, 0.024, 0.36, { tx: 0.18, ty: 0.16 })
    );

    // Backrest uprights + slats
    geos.push(
      makeBox(0.038, 0.46, 0.038, { tx: -0.18, ty: seatY + 0.23, tz: -0.19, rx: -0.08 }),
      makeBox(0.038, 0.46, 0.038, { tx: 0.18, ty: seatY + 0.23, tz: -0.19, rx: -0.08 }),
      makeBox(0.38, 0.075, 0.022, {
        ty: seatY + 0.41,
        tz: -0.21,
        rx: -0.08,
        rz: backrestStyle === 'bent_frame' ? 0.07 : 0,
      })
    );
    if (backrestStyle !== 'missing_slat') {
      geos.push(
        makeBox(backrestStyle === 'two_slat_cracked' ? 0.29 : 0.36, 0.055, 0.02, {
          tx: backrestStyle === 'two_slat_cracked' ? -0.03 : 0,
          ty: seatY + 0.24,
          tz: -0.2,
          rx: -0.08,
          rz: backrestStyle === 'two_slat_cracked' ? -0.09 : 0,
        })
      );
    }

    return groundGeometryToFloor(mergeGeometries(geos));
  });
  return bodyGeo;
}

function getBrokenChairDescriptorParts(desc = {}) {
  const variant = desc.variant || 'snapped_leg';
  const damagedCorner = desc.damagedCorner || 'FR';
  const backrestStyle = desc.backrestStyle || 'two_slat_cracked';
  const bodyGeo = buildChairPartsGeos(variant, damagedCorner, backrestStyle);

  const parts = [
    {
      name: 'chair-body',
      geometry: bodyGeo,
      materialKey: 'chairWood',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (variant === 'snapped_leg' || variant === 'missing_leg_lean') {
    const legPieceGeo = getPooledGeometry('chair:detached:leg', () =>
      groundGeometryToFloor(
        makeBox(0.036, 0.24, 0.036, { tx: 0.22, ty: 0.02, tz: 0.14, rx: Math.PI * 0.5, ry: 0.65 })
      )
    );
    parts.push({
      name: 'chair-detached',
      geometry: legPieceGeo,
      materialKey: 'chairWood',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

function getOverturnedChairDescriptorParts(desc = {}) {
  const fallenPose = desc.fallenPose || 'side_left';
  const collapseLevel = desc.collapseLevel || 'intact_frame';

  const bodyKey = `chair_overturned:body:${fallenPose}:${collapseLevel}`;
  const bodyGeo = getPooledGeometry(bodyKey, () => {
    const geos = [];
    const seatY = 0.44;
    geos.push(makeBox(0.42, 0.036, 0.42, { ty: seatY }));

    const legs = [
      { id: 'FL', x: -0.18, z: 0.18 },
      { id: 'FR', x: 0.18, z: 0.18 },
      { id: 'BL', x: -0.18, z: -0.18 },
      { id: 'BR', x: 0.18, z: -0.18 },
    ];
    for (let i = 0; i < legs.length; i += 1) {
      const l = legs[i];
      if (collapseLevel === 'detached_leg' && l.id === 'FR') {
        geos.push(makeBox(0.038, 0.12, 0.038, { tx: l.x, ty: seatY - 0.06, tz: l.z }));
      } else {
        geos.push(makeBox(0.038, seatY, 0.038, { tx: l.x, ty: seatY * 0.5, tz: l.z }));
      }
    }
    geos.push(
      makeBox(0.36, 0.024, 0.024, { ty: 0.16, tz: -0.18 }),
      makeBox(0.024, 0.024, 0.36, { tx: -0.18, ty: 0.16 }),
      makeBox(0.038, 0.46, 0.038, { tx: -0.18, ty: seatY + 0.23, tz: -0.19, rx: -0.06 }),
      makeBox(0.038, 0.46, 0.038, { tx: 0.18, ty: seatY + 0.23, tz: -0.19, rx: -0.06 }),
      makeBox(0.38, 0.075, 0.022, { ty: seatY + 0.41, tz: -0.21, rx: -0.06 }),
      makeBox(0.36, 0.055, 0.02, { ty: seatY + 0.24, tz: -0.2, rx: -0.06 })
    );

    const merged = mergeGeometries(geos);
    let rx = 0;
    let ry = 0;
    let rz = 0;
    if (fallenPose === 'side_left') {
      rz = Math.PI * 0.5;
      ry = 0.15;
    } else if (fallenPose === 'side_right') {
      rz = -Math.PI * 0.5;
      ry = -0.15;
    } else if (fallenPose === 'on_back') {
      rx = -Math.PI * 0.52;
      rz = 0.08;
    } else if (fallenPose === 'face_down') {
      rx = Math.PI * 0.54;
      rz = -0.1;
    } else {
      // angled_sprawl
      rz = Math.PI * 0.48;
      rx = 0.28;
      ry = 0.35;
    }
    transformGeo(merged, { rx, ry, rz });
    return groundGeometryToFloor(merged);
  });

  const parts = [
    {
      name: 'chair-overturned-body',
      geometry: bodyGeo,
      materialKey: 'chairWood',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (collapseLevel === 'detached_leg') {
    const legGeo = getPooledGeometry('chair_overturned:detached_leg', () =>
      groundGeometryToFloor(
        makeBox(0.036, 0.32, 0.036, { tx: 0.34, ty: 0.02, tz: 0.12, rx: Math.PI * 0.5, ry: 0.85 })
      )
    );
    parts.push({
      name: 'chair-detached',
      geometry: legGeo,
      materialKey: 'chairWood',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  if (desc.hasScatteredPaper) {
    const paperGeo = getPooledGeometry('chair_overturned:paper', () =>
      groundGeometryToFloor(
        makeBox(0.22, 0.004, 0.28, { tx: -0.24, ty: 0.004, tz: 0.18, ry: 0.52 })
      )
    );
    parts.push({
      name: 'chair-paper',
      geometry: paperGeo,
      materialKey: 'paperStained',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

/**
 * Computes deterministic animation endpoints (target quaternion, horizontal
 * displacement, and grounded floor-contact Y lift curve) for a tipping
 * `chair_broken` instance.
 */
export function resolveBrokenChairTipSequenceData(desc = {}) {
  const tipAxis = desc?.tipOver?.tipAxis || 'front';
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  let endPosX = 0;
  let endPosZ = 0;

  if (tipAxis === 'left') {
    euler.set(0.04, 0.12, Math.PI * 0.5);
    endPosX = -0.28;
    endPosZ = 0.03;
  } else if (tipAxis === 'right') {
    euler.set(0.04, -0.12, -Math.PI * 0.5);
    endPosX = 0.28;
    endPosZ = 0.03;
  } else {
    euler.set(Math.PI * 0.52, 0.06, -0.05);
    endPosX = 0.02;
    endPosZ = 0.32;
  }

  const endQuat = new THREE.Quaternion().setFromEuler(euler);
  // Precomputed grounded lift trajectory so chair corners never sink below y = 0
  const liftKeysY = [0.0, 0.06, 0.14, 0.2, 0.22, 0.21];
  return {
    tipAxis,
    endQuat,
    endPosX,
    endPosZ,
    endScale: 1.0,
    liftKeysY,
  };
}

// ============================================================================
// 4. FILING CABINET (`filing_cabinet`) & 5. OVERTURNED (`filing_cabinet_overturned`)
// ============================================================================
function getFilingCabinetDescriptorParts(desc = {}, isOverturned = false) {
  const damagePreset = desc.damagePreset || 'aged_scratched';
  const drawerState = desc.drawerState || 'staggered_open';

  if (isOverturned) {
    const fallenPose = desc.fallenPose || 'fallen_side_left';
    const hasDetachedDrawer = desc.hasDetachedDrawer !== false;
    const bodyKey = `cabinet_overturned:body:${fallenPose}:${damagePreset}`;

    const bodyGeo = getPooledGeometry(bodyKey, () => {
      const geos = [
        // Heavy outer steel carcass (hollow front recess via 5 wall slabs)
        makeBox(0.48, 1.26, 0.04, { ty: 0.63, tz: -0.28 }), // back
        makeBox(0.035, 1.26, 0.58, { tx: -0.225, ty: 0.63 }), // left side
        makeBox(0.035, 1.26, 0.58, { tx: 0.225, ty: 0.63 }), // right side
        makeBox(0.48, 0.04, 0.58, { ty: 1.24 }), // top
        makeBox(0.48, 0.04, 0.58, { ty: 0.02 }), // bottom
        // 3 jammed interior drawers partially ejected
        makeBox(0.42, 0.26, 0.5, { ty: 0.2, tz: 0.04 }),
        makeBox(0.42, 0.26, 0.5, { ty: 0.52, tz: 0.14, rz: 0.04 }),
        makeBox(0.42, 0.26, 0.5, { ty: 0.84, tz: 0.08 }),
      ];
      const merged = mergeGeometries(geos);
      if (fallenPose === 'fallen_front') {
        transformGeo(merged, { rx: Math.PI * 0.5, ry: 0.06 });
      } else if (fallenPose === 'fallen_side_right') {
        transformGeo(merged, { rz: -Math.PI * 0.5, ry: -0.1 });
      } else if (fallenPose === 'angled_topple') {
        transformGeo(merged, { rz: Math.PI * 0.5, ry: 0.28 });
      } else {
        transformGeo(merged, { rz: Math.PI * 0.5, ry: 0.08 });
      }
      return groundGeometryToFloor(merged);
    });

    const parts = [
      {
        name: 'cabinet-overturned-body',
        geometry: bodyGeo,
        materialKey: 'cabinetPaint',
        castShadow: true,
        localMatrix: IDENTITY_MATRIX,
      },
    ];

    if (hasDetachedDrawer) {
      const sign = desc.detachedDrawerSign || 1;
      const detKey = `cabinet_overturned:detached_drawer:${sign}`;
      const detGeo = getPooledGeometry(detKey, () => {
        const geos = [
          makeBox(0.42, 0.025, 0.48, { ty: 0.015 }), // bottom
          makeBox(0.42, 0.24, 0.025, { ty: 0.13, tz: 0.24 }), // front face
          makeBox(0.022, 0.2, 0.48, { tx: -0.2, ty: 0.11 }), // left rail
          makeBox(0.022, 0.2, 0.48, { tx: 0.2, ty: 0.11 }), // right rail
          makeBox(0.42, 0.18, 0.022, { ty: 0.1, tz: -0.23 }), // back
        ];
        const m = mergeGeometries(geos);
        transformGeo(m, { tx: sign * 0.18, tz: 0.44, ry: sign * 0.48, rz: sign * 0.08 });
        return groundGeometryToFloor(m);
      });
      parts.push({
        name: 'cabinet-detached-drawer',
        geometry: detGeo,
        materialKey: 'darkSteel',
        castShadow: true,
        localMatrix: IDENTITY_MATRIX,
      });
    }

    if (desc.hasSpilledPapers !== false) {
      const spillGeo = getPooledGeometry('cabinet_overturned:spilled_papers', () =>
        groundGeometryToFloor(
          mergeGeometries([
            makeBox(0.22, 0.004, 0.28, { tx: -0.22, ty: 0.003, tz: 0.34, ry: 0.35 }),
            makeBox(0.21, 0.004, 0.27, { tx: 0.12, ty: 0.004, tz: 0.42, ry: -0.62 }),
            makeBox(0.24, 0.008, 0.3, { tx: -0.04, ty: 0.005, tz: 0.38, ry: 1.04 }),
            makeBox(0.2, 0.004, 0.26, { tx: 0.32, ty: 0.003, tz: 0.24, ry: 0.88 }),
          ])
        )
      );
      parts.push({
        name: 'cabinet-spilled-papers',
        geometry: spillGeo,
        materialKey: 'paperStained',
        castShadow: false,
        localMatrix: IDENTITY_MATRIX,
      });
    }

    return parts;
  }

  // Upright 4-drawer industrial steel filing cabinet
  const carcassGeo = getPooledGeometry(`cabinet:carcass:${damagePreset}`, () => {
    const tiltZ = damagePreset === 'warped_frame' ? 0.025 : 0;
    const geos = [
      makeBox(0.48, 1.28, 0.035, { ty: 0.64, tz: -0.28, rz: tiltZ }), // back
      makeBox(0.032, 1.28, 0.58, { tx: -0.224, ty: 0.64, rz: tiltZ }), // left
      makeBox(0.032, 1.28, 0.58, { tx: 0.224, ty: 0.64, rz: tiltZ }), // right
      makeBox(0.48, 0.036, 0.58, { ty: 1.262, rz: tiltZ + (damagePreset === 'dented_top' ? -0.03 : 0) }), // top
      makeBox(0.48, 0.05, 0.58, { ty: 0.025 }), // plinth base
      // Horizontal drawer dividers
      makeBox(0.44, 0.018, 0.54, { ty: 0.34, tz: -0.01 }),
      makeBox(0.44, 0.018, 0.54, { ty: 0.65, tz: -0.01 }),
      makeBox(0.44, 0.018, 0.54, { ty: 0.96, tz: -0.01 }),
    ];
    return mergeGeometries(geos);
  });

  const drawerPullsByState = {
    closed_ajar: [0.0, 0.01, 0.04, 0.0],
    top_open: [0.0, 0.01, 0.03, 0.2],
    mid_open: [0.0, 0.02, 0.19, 0.02],
    staggered_open: [0.03, 0.14, 0.05, 0.21],
    jammed_bottom: [0.16, 0.02, 0.01, 0.04],
  };
  const pulls = drawerPullsByState[drawerState] || drawerPullsByState.staggered_open;
  const drawerHeights = [0.19, 0.495, 0.805, 1.11];

  // Pick the most open drawer as the animated sliding drawer
  let animDrawerIdx = 3;
  let maxPull = -1;
  for (let i = 0; i < pulls.length; i += 1) {
    if (pulls[i] > maxPull) {
      maxPull = pulls[i];
      animDrawerIdx = i;
    }
  }

  const staticDrawersGeo = getPooledGeometry(`cabinet:static_drawers:${drawerState}`, () => {
    const geos = [];
    for (let i = 0; i < 4; i += 1) {
      if (i === animDrawerIdx) continue;
      const pull = pulls[i];
      const dy = drawerHeights[i];
      geos.push(
        makeBox(0.41, 0.27, 0.5, { ty: dy, tz: pull }),
        makeBox(0.43, 0.28, 0.024, { ty: dy, tz: 0.255 + pull })
      );
    }
    return mergeGeometries(geos);
  });

  const staticHandlesGeo = getPooledGeometry(`cabinet:static_handles:${drawerState}`, () => {
    const geos = [];
    for (let i = 0; i < 4; i += 1) {
      if (i === animDrawerIdx) continue;
      const pull = pulls[i];
      const dy = drawerHeights[i];
      geos.push(
        makeBox(0.11, 0.02, 0.026, { ty: dy + 0.015, tz: 0.278 + pull }), // pull handle
        makeBox(0.085, 0.045, 0.012, { ty: dy + 0.08, tz: 0.27 + pull }) // label frame
      );
    }
    return mergeGeometries(geos);
  });

  const singleDrawerGeo = getPooledGeometry('cabinet:single_drawer:box', () =>
    mergeGeometries([
      makeBox(0.41, 0.25, 0.5, { ty: 0 }),
      makeBox(0.43, 0.28, 0.024, { tz: 0.255 }),
    ])
  );
  const singleHandleGeo = getPooledGeometry('cabinet:single_drawer:handle', () =>
    mergeGeometries([
      makeBox(0.11, 0.02, 0.026, { ty: 0.015, tz: 0.278 }),
      makeBox(0.085, 0.045, 0.012, { ty: 0.08, tz: 0.27 }),
    ])
  );
  const drawerFilesGeo = getPooledGeometry('cabinet:single_drawer:files', () =>
    mergeGeometries([
      makeBox(0.36, 0.2, 0.018, { ty: 0.03, tz: 0.14, rx: 0.06 }),
      makeBox(0.36, 0.21, 0.018, { ty: 0.035, tz: 0.07, rx: -0.04 }),
      makeBox(0.36, 0.19, 0.018, { ty: 0.025, tz: -0.02, rx: 0.05 }),
    ])
  );

  const animDrawerMat = makeLocalMat(0, drawerHeights[animDrawerIdx], pulls[animDrawerIdx]);

  const parts = [
    {
      name: 'cabinet-body',
      geometry: carcassGeo,
      materialKey: 'cabinetPaint',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'cabinet-drawers-static',
      geometry: staticDrawersGeo,
      materialKey: 'cabinetPaint',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'cabinet-handles',
      geometry: staticHandlesGeo,
      materialKey: 'metalChrome',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'cabinet-drawer-anim',
      geometry: singleDrawerGeo,
      materialKey: 'cabinetPaint',
      castShadow: true,
      localMatrix: animDrawerMat,
    },
    {
      name: 'cabinet-drawer-anim-handle',
      geometry: singleHandleGeo,
      materialKey: 'metalChrome',
      castShadow: false,
      localMatrix: animDrawerMat,
    },
  ];

  if (pulls[animDrawerIdx] > 0.06) {
    parts.push({
      name: 'cabinet-drawer-anim-papers',
      geometry: drawerFilesGeo,
      materialKey: 'paperStained',
      castShadow: false,
      localMatrix: animDrawerMat,
    });
  }

  if (desc.hasSpilledPapers) {
    const spillGeo = getPooledGeometry('cabinet:floor_spill', () =>
      groundGeometryToFloor(
        mergeGeometries([
          makeBox(0.21, 0.004, 0.27, { tx: -0.14, ty: 0.003, tz: 0.36, ry: 0.42 }),
          makeBox(0.22, 0.004, 0.28, { tx: 0.15, ty: 0.004, tz: 0.41, ry: -0.31 }),
        ])
      )
    );
    parts.push({
      name: 'cabinet-spilled-papers',
      geometry: spillGeo,
      materialKey: 'paperStained',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

// ============================================================================
// 6. STORAGE LOCKER (`storage_locker`) — Ordinary environmental prop, NOT hiding spot
// ============================================================================
function getStorageLockerDescriptorParts(desc = {}) {
  const damagePreset = desc.damagePreset || 'standard';
  const contentPreset = desc.contentPreset || 'storage_boxes';

  const carcassGeo = getPooledGeometry(`locker:carcass:${damagePreset}`, () => {
    const geos = [
      makeBox(0.84, 1.82, 0.032, { ty: 0.91, tz: -0.23 }), // back panel
      makeBox(0.032, 1.82, 0.48, { tx: -0.404, ty: 0.91 }), // left outer wall
      makeBox(0.032, 1.82, 0.48, { tx: 0.404, ty: 0.91 }), // right outer wall
      makeBox(0.026, 1.76, 0.44, { tx: 0, ty: 0.91, tz: -0.01 }), // center bay divider
      makeBox(0.84, 0.036, 0.48, { ty: 1.802 }), // top cap
      makeBox(0.84, 0.06, 0.48, { ty: 0.03 }), // steel base plinth
      // Interior upper shelves in both bays
      makeBox(0.38, 0.02, 0.42, { tx: -0.2, ty: 1.44, tz: -0.01 }),
      makeBox(0.38, 0.02, 0.42, { tx: 0.2, ty: 1.44, tz: -0.01 }),
      makeBox(0.38, 0.02, 0.42, { tx: -0.2, ty: 0.56, tz: -0.01 }),
    ];
    return mergeGeometries(geos);
  });

  const interiorGeo = getPooledGeometry(`locker:interior:${contentPreset}`, () => {
    const geos = [
      // Coat rods
      makeCyl(0.012, 0.012, 0.36, 6, { tx: -0.2, ty: 1.36, tz: -0.02, rz: Math.PI * 0.5 }),
      makeCyl(0.012, 0.012, 0.36, 6, { tx: 0.2, ty: 1.36, tz: -0.02, rz: Math.PI * 0.5 }),
    ];
    if (contentPreset === 'storage_boxes') {
      geos.push(
        makeBox(0.28, 0.2, 0.28, { tx: -0.2, ty: 1.55, tz: -0.02, ry: 0.12 }),
        makeBox(0.26, 0.24, 0.28, { tx: 0.2, ty: 0.18, tz: -0.02, ry: -0.08 }),
        makeBox(0.22, 0.18, 0.24, { tx: -0.2, ty: 0.66, tz: -0.02, ry: 0.2 })
      );
    } else if (contentPreset === 'work_gear') {
      geos.push(
        makeCyl(0.11, 0.12, 0.14, 8, { tx: -0.2, ty: 1.52, tz: -0.02 }), // hard hat
        makeBox(0.26, 0.16, 0.22, { tx: 0.2, ty: 1.53, tz: -0.02 }),
        makeBox(0.24, 0.18, 0.26, { tx: -0.2, ty: 0.15, tz: -0.01, ry: 0.15 })
      );
    } else if (contentPreset === 'binder_stack') {
      geos.push(
        makeBox(0.26, 0.06, 0.28, { tx: -0.2, ty: 1.48, tz: -0.02, ry: 0.08 }),
        makeBox(0.25, 0.06, 0.28, { tx: -0.2, ty: 1.54, tz: -0.02, ry: -0.1 }),
        makeBox(0.28, 0.14, 0.26, { tx: 0.2, ty: 1.52, tz: -0.02 })
      );
    } else {
      geos.push(makeBox(0.24, 0.14, 0.22, { tx: 0.2, ty: 0.13, tz: -0.02, ry: 0.25 }));
    }
    return mergeGeometries(geos);
  });

  // Left door pivoted around its left hinge edge (local x = 0..0.38)
  const leftDoorGeo = getPooledGeometry('locker:door:left', () =>
    mergeGeometries([
      makeBox(0.38, 1.72, 0.024, { tx: 0.19, ty: 0.91 }),
      // Louver vent ribs near top & bottom
      makeBox(0.26, 0.02, 0.032, { tx: 0.19, ty: 1.62 }),
      makeBox(0.26, 0.02, 0.032, { tx: 0.19, ty: 1.56 }),
      makeBox(0.26, 0.02, 0.032, { tx: 0.19, ty: 1.5 }),
      makeBox(0.26, 0.02, 0.032, { tx: 0.19, ty: 0.24 }),
      makeBox(0.26, 0.02, 0.032, { tx: 0.19, ty: 0.18 }),
    ])
  );
  const leftDoorHwGeo = getPooledGeometry('locker:door:left:hw', () =>
    mergeGeometries([
      makeBox(0.026, 0.14, 0.028, { tx: 0.34, ty: 0.96, tz: 0.02 }),
      makeBox(0.07, 0.04, 0.012, { tx: 0.19, ty: 1.38, tz: 0.015 }),
    ])
  );

  // Right door pivoted around its right hinge edge (local x = -0.38..0)
  const rightDoorGeo = getPooledGeometry('locker:door:right', () =>
    mergeGeometries([
      makeBox(0.38, 1.72, 0.024, { tx: -0.19, ty: 0.91 }),
      makeBox(0.26, 0.02, 0.032, { tx: -0.19, ty: 1.62 }),
      makeBox(0.26, 0.02, 0.032, { tx: -0.19, ty: 1.56 }),
      makeBox(0.26, 0.02, 0.032, { tx: -0.19, ty: 1.5 }),
      makeBox(0.26, 0.02, 0.032, { tx: -0.19, ty: 0.24 }),
      makeBox(0.26, 0.02, 0.032, { tx: -0.19, ty: 0.18 }),
    ])
  );
  const rightDoorHwGeo = getPooledGeometry('locker:door:right:hw', () =>
    mergeGeometries([
      makeBox(0.026, 0.14, 0.028, { tx: -0.34, ty: 0.96, tz: 0.02 }),
      makeBox(0.07, 0.04, 0.012, { tx: -0.19, ty: 1.38, tz: 0.015 }),
    ])
  );

  const parts = [
    {
      name: 'locker-carcass',
      geometry: carcassGeo,
      materialKey: 'lockerPaint',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'locker-interior',
      geometry: interiorGeo,
      materialKey: 'cardboardBox',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  const leftPresent = desc.leftDoorPresent !== false;
  const rightPresent = desc.rightDoorPresent !== false;
  const leftAngle = Number.isFinite(desc.leftDoorAngle) ? desc.leftDoorAngle : 0.28;
  const rightAngle = Number.isFinite(desc.rightDoorAngle) ? desc.rightDoorAngle : 0.04;

  if (leftPresent) {
    const lMat = makeLocalMat(
      -0.39,
      0,
      0.23,
      0,
      -leftAngle,
      desc.leftDoorCrooked ? -0.07 : 0
    );
    parts.push(
      {
        name: 'locker-door-left',
        geometry: leftDoorGeo,
        materialKey: 'lockerPaint',
        castShadow: true,
        localMatrix: lMat,
      },
      {
        name: 'locker-door-left-hw',
        geometry: leftDoorHwGeo,
        materialKey: 'metalChrome',
        castShadow: false,
        localMatrix: lMat,
      }
    );
  }
  if (rightPresent) {
    const rMat = makeLocalMat(
      0.39,
      0,
      0.23,
      0,
      rightAngle,
      desc.rightDoorCrooked ? 0.07 : 0
    );
    parts.push(
      {
        name: 'locker-door-right',
        geometry: rightDoorGeo,
        materialKey: 'lockerPaint',
        castShadow: true,
        localMatrix: rMat,
      },
      {
        name: 'locker-door-right-hw',
        geometry: rightDoorHwGeo,
        materialKey: 'metalChrome',
        castShadow: false,
        localMatrix: rMat,
      }
    );
  }

  return parts;
}

// ============================================================================
// 7. STORAGE SHELF (`storage_shelf`) — Ordinary environmental prop, NOT hiding spot
// ============================================================================
function getStorageShelfDescriptorParts(desc = {}) {
  const structuralPreset = desc.structuralPreset || 'intact_industrial';
  const contentDensity = desc.contentDensity || 'moderate';
  const contentTheme = desc.contentTheme || 'mixed_industrial';
  const spillArrangement = desc.spillArrangement || 'none';
  const tierHeights = [0.12, 0.56, 1.02, 1.48];

  const frameGeo = getPooledGeometry(`shelf:frame:${structuralPreset}`, () => {
    const tiltZ = structuralPreset === 'tilted_frame' ? 0.032 : 0;
    const geos = [
      // 4 slotted steel corner uprights
      makeBox(0.044, 1.72, 0.044, { tx: -0.57, ty: 0.86, tz: -0.22, rz: tiltZ }),
      makeBox(0.044, 1.72, 0.044, { tx: 0.57, ty: 0.86, tz: -0.22, rz: tiltZ }),
      makeBox(0.044, 1.72, 0.044, { tx: -0.57, ty: 0.86, tz: 0.22, rz: tiltZ }),
      makeBox(0.044, 1.72, 0.044, { tx: 0.57, ty: 0.86, tz: 0.22, rz: tiltZ }),
      // Rear diagonal X-bracing straps
      makeBox(1.48, 0.026, 0.012, { ty: 0.88, tz: -0.235, rz: 0.72 }),
      makeBox(1.48, 0.026, 0.012, { ty: 0.88, tz: -0.235, rz: -0.72 }),
    ];

    for (let t = 0; t < tierHeights.length; t += 1) {
      const y = tierHeights[t];
      const sag =
        (structuralPreset === 'sagging_mid_tier' && t === 2) ||
        (structuralPreset === 'partially_collapsed' && t >= 2);
      const rz =
        structuralPreset === 'partially_collapsed' && t === 3
          ? -0.14
          : sag
            ? 0.04
            : tiltZ;
      const yOff = structuralPreset === 'partially_collapsed' && t === 3 ? -0.08 : 0;
      geos.push(
        makeBox(1.16, 0.034, 0.46, { ty: y + yOff, rz })
      );
    }
    return mergeGeometries(geos);
  });

  const parts = [
    {
      name: 'shelf-frame',
      geometry: frameGeo,
      materialKey: desc.wearPreset === 'rusted_warehouse' ? 'rustyMetal' : 'shelfSteel',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (contentDensity !== 'empty_stripped') {
    const cargoGeo = getPooledGeometry(`shelf:cargo:${contentDensity}:${contentTheme}`, () => {
      const geos = [];
      // Bottom & lower-mid tier heavy archive boxes / bins
      geos.push(
        makeBox(0.36, 0.26, 0.34, { tx: -0.34, ty: tierHeights[0] + 0.145, ry: 0.08 }),
        makeBox(0.32, 0.22, 0.32, { tx: 0.08, ty: tierHeights[0] + 0.125, ry: -0.06 }),
        makeBox(0.28, 0.24, 0.3, { tx: 0.38, ty: tierHeights[1] + 0.135, ry: 0.12 }),
        makeBox(0.34, 0.2, 0.32, { tx: -0.24, ty: tierHeights[1] + 0.115, ry: -0.14 })
      );
      if (contentDensity === 'stocked' || contentDensity === 'moderate') {
        geos.push(
          makeBox(0.3, 0.24, 0.3, { tx: -0.32, ty: tierHeights[2] + 0.135, ry: 0.06 }),
          makeBox(0.26, 0.18, 0.28, { tx: 0.26, ty: tierHeights[2] + 0.105, ry: -0.18 })
        );
      }
      if (contentDensity === 'stocked') {
        geos.push(
          makeBox(0.34, 0.22, 0.32, { tx: -0.18, ty: tierHeights[3] + 0.125, ry: 0.1 }),
          makeBox(0.26, 0.18, 0.26, { tx: 0.3, ty: tierHeights[3] + 0.105, ry: -0.09 })
        );
      }
      return mergeGeometries(geos);
    });

    // Loose metal cans/parts on middle shelf (animatable micro-rattle!)
    const looseCargoGeo = getPooledGeometry(`shelf:loose:${contentTheme}`, () =>
      mergeGeometries([
        makeCyl(0.055, 0.055, 0.16, 8, { tx: -0.02, ty: 0.08, tz: 0.04 }),
        makeCyl(0.048, 0.048, 0.13, 8, { tx: 0.1, ty: 0.065, tz: -0.04 }),
        makeBox(0.14, 0.11, 0.12, { tx: -0.12, ty: 0.055, tz: -0.02, ry: 0.22 }),
      ])
    );

    parts.push(
      {
        name: 'shelf-cargo',
        geometry: cargoGeo,
        materialKey: contentTheme === 'crate_parts' ? 'crateWood' : 'cardboardBox',
        castShadow: true,
        localMatrix: IDENTITY_MATRIX,
      },
      {
        name: 'shelf-loose-cargo',
        geometry: looseCargoGeo,
        materialKey: 'darkSteel',
        castShadow: false,
        localMatrix: makeLocalMat(0.04, tierHeights[2] + 0.018, 0.02),
      }
    );
  }

  if (spillArrangement !== 'none') {
    const spillGeo = getPooledGeometry(`shelf:spill:${spillArrangement}`, () =>
      groundGeometryToFloor(
        spillArrangement === 'floor_boxes'
          ? mergeGeometries([
              makeBox(0.26, 0.18, 0.24, { tx: 0.16, ty: 0.09, tz: 0.34, ry: 0.42 }),
              makeBox(0.2, 0.14, 0.2, { tx: -0.18, ty: 0.07, tz: 0.32, ry: -0.35 }),
            ])
          : mergeGeometries([
              makeCyl(0.052, 0.052, 0.15, 8, { tx: 0.14, ty: 0.052, tz: 0.34, rx: Math.PI * 0.5, ry: 0.4 }),
              makeCyl(0.048, 0.048, 0.14, 8, { tx: -0.12, ty: 0.048, tz: 0.36, rx: Math.PI * 0.5, ry: -0.7 }),
            ])
      )
    );
    parts.push({
      name: 'shelf-spill',
      geometry: spillGeo,
      materialKey: spillArrangement === 'floor_boxes' ? 'cardboardBox' : 'rustyMetal',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

// ============================================================================
// 8. INDUSTRIAL BARREL (`industrial_barrel`)
// ============================================================================
function getIndustrialBarrelDescriptorParts(desc = {}) {
  const isOverturned = Boolean(desc.isOverturned);
  const finishPreset = desc.finishPreset || 'hazard_rust';
  const damagePreset = desc.damagePreset || 'intact_weathered';
  const lidState = desc.lidState || 'sealed';
  const leakagePreset = desc.leakagePreset || 'none';

  const bodyMatKey =
    finishPreset === 'slate_blue'
      ? 'barrelBlue'
      : finishPreset === 'oil_black'
        ? 'barrelDark'
        : finishPreset === 'olive_drab'
          ? 'barrelOlive'
          : finishPreset === 'yellow_caution'
            ? 'barrelHazard'
            : 'barrelPaint';

  const bodyKey = `barrel:body:${isOverturned ? 'ovt' : 'up'}:${damagePreset}:${lidState}`;
  const bodyGeo = getPooledGeometry(bodyKey, () => {
    const segs = 14;
    const h = 0.88;
    const r = 0.285;
    const cyl = new THREE.CylinderGeometry(r, r, h, segs, 4, lidState === 'open_top' || lidState === 'detached_lid');
    if (damagePreset !== 'intact_weathered') {
      const pos = cyl.attributes.position;
      const dentAmt =
        damagePreset === 'crushed_side_panel'
          ? 0.068
          : damagePreset === 'creased_body'
            ? 0.042
            : 0.025;
      for (let i = 0; i < pos.count; i += 1) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        if (vx > 0.08 && Math.abs(vy) < 0.34) {
          const factor = (1 - Math.abs(vy) / 0.36) * (vx / r);
          pos.setX(i, vx - dentAmt * factor);
        }
      }
      cyl.computeVertexNormals();
    }
    transformGeo(cyl, { ty: h * 0.5 });

    const geos = [cyl];
    // Top & bottom chime rims
    geos.push(
      makeCyl(r + 0.014, r + 0.014, 0.032, segs, { ty: 0.018 }),
      makeCyl(r + 0.014, r + 0.014, 0.032, segs, { ty: h - 0.016 })
    );
    if (lidState === 'sealed' || lidState === 'bung_open') {
      // Bung plugs on top deck
      geos.push(makeCyl(0.032, 0.032, 0.028, 8, { tx: 0.13, ty: h + 0.006, tz: 0.04 }));
      if (lidState === 'sealed') {
        geos.push(makeCyl(0.018, 0.018, 0.024, 6, { tx: -0.14, ty: h + 0.004, tz: -0.05 }));
      }
    } else if (lidState === 'cracked_lid') {
      geos.push(
        makeCyl(r - 0.008, r - 0.008, 0.018, segs, { tx: 0.03, ty: h + 0.01, rx: 0.09, rz: -0.06 })
      );
    }

    const merged = mergeGeometries(geos);
    if (isOverturned) {
      transformGeo(merged, { rz: Math.PI * 0.5, ry: 0.12 });
      return groundGeometryToFloor(merged);
    }
    return merged;
  });

  const hoopsGeo = getPooledGeometry(`barrel:hoops:${isOverturned ? 'ovt' : 'up'}`, () => {
    const r = 0.298;
    const geos = [
      makeCyl(r, r, 0.034, 14, { ty: 0.29 }),
      makeCyl(r, r, 0.034, 14, { ty: 0.59 }),
    ];
    const merged = mergeGeometries(geos);
    if (isOverturned) {
      transformGeo(merged, { rz: Math.PI * 0.5, ry: 0.12 });
      // Align with grounded overturned barrel center height
      merged.translate(0, 0.298, 0);
    }
    return merged;
  });

  const parts = [
    {
      name: 'barrel-body',
      geometry: bodyGeo,
      materialKey: bodyMatKey,
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'barrel-hoops',
      geometry: hoopsGeo,
      materialKey: 'rustyMetal',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (lidState === 'detached_lid') {
    const detLidGeo = getPooledGeometry('barrel:detached_lid', () =>
      groundGeometryToFloor(
        makeCyl(0.275, 0.275, 0.02, 12, { tx: 0.34, ty: 0.015, tz: 0.18, rz: 0.08 })
      )
    );
    parts.push({
      name: 'barrel-detached-lid',
      geometry: detLidGeo,
      materialKey: 'darkSteel',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  if (leakagePreset !== 'none') {
    const leakGeo = getPooledGeometry(`barrel:leakage:${leakagePreset}`, () => {
      const geos = [
        makeCyl(0.36, 0.38, 0.005, 10, { tx: 0.14, ty: 0.003, tz: 0.12, sx: 1.25, sz: 0.85 }),
        makeCyl(0.18, 0.2, 0.004, 8, { tx: 0.36, ty: 0.0025, tz: 0.24, sx: 1.1, sz: 0.9 }),
      ];
      return mergeGeometries(geos);
    });
    const leakMat =
      leakagePreset === 'rust_sludge_seep'
        ? 'rustLeak'
        : leakagePreset === 'chemical_stain'
          ? 'chemLeak'
          : 'oilLeak';
    parts.push({
      name: 'barrel-leakage',
      geometry: leakGeo,
      materialKey: leakMat,
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

// ============================================================================
// 9. WOODEN CRATE (`wooden_crate`)
// ============================================================================
function getWoodenCrateDescriptorParts(desc = {}) {
  const variant = desc.variant || 'intact_banded';
  const lidState = desc.lidState || 'nailed_shut';
  const cargoPreset = desc.cargoPreset || 'empty';

  const bodyGeo = getPooledGeometry(`crate:body:${variant}:${lidState}`, () => {
    const w = 0.66;
    const h = 0.58;
    const d = 0.62;
    const geos = [
      // Bottom floor slab
      makeBox(w - 0.02, 0.03, d - 0.02, { ty: 0.018 }),
      // 4 sturdy corner framing posts
      makeBox(0.065, h, 0.065, { tx: -w * 0.5 + 0.035, ty: h * 0.5, tz: -d * 0.5 + 0.035 }),
      makeBox(0.065, h, 0.065, { tx: w * 0.5 - 0.035, ty: h * 0.5, tz: -d * 0.5 + 0.035 }),
      makeBox(0.065, h, 0.065, { tx: -w * 0.5 + 0.035, ty: h * 0.5, tz: d * 0.5 - 0.035 }),
      makeBox(0.065, h, 0.065, { tx: w * 0.5 - 0.035, ty: h * 0.5, tz: d * 0.5 - 0.035 }),
    ];

    // Slatted walls (front, back, left, right) — omit 1 slat for broken_slats variant
    const slatYs = [0.11, 0.28, 0.46];
    for (let i = 0; i < slatYs.length; i += 1) {
      const sy = slatYs[i];
      // Back & side slats
      geos.push(
        makeBox(w - 0.02, 0.135, 0.024, { ty: sy, tz: -d * 0.5 + 0.012 }),
        makeBox(0.024, 0.135, d - 0.02, { tx: -w * 0.5 + 0.012, ty: sy }),
        makeBox(0.024, 0.135, d - 0.02, { tx: w * 0.5 - 0.012, ty: sy })
      );
      // Front slats (with broken gap if variant === 'broken_slats')
      if (variant === 'broken_slats' && i === 1) {
        geos.push(
          makeBox(w * 0.42, 0.125, 0.024, { tx: -0.17, ty: sy, tz: d * 0.5 - 0.012, rz: -0.09 })
        );
      } else {
        geos.push(makeBox(w - 0.02, 0.135, 0.024, { ty: sy, tz: d * 0.5 - 0.012 }));
      }
    }

    // Diagonal structural braces on front & sides
    geos.push(
      makeBox(0.72, 0.05, 0.02, { ty: h * 0.5, tz: d * 0.5 + 0.006, rz: 0.65 }),
      makeBox(0.02, 0.05, 0.68, { tx: -w * 0.5 - 0.006, ty: h * 0.5, rx: 0.65 }),
      makeBox(0.02, 0.05, 0.68, { tx: w * 0.5 + 0.006, ty: h * 0.5, rx: -0.65 })
    );

    // Lid geometry according to lidState
    if (lidState === 'nailed_shut') {
      geos.push(makeBox(w + 0.02, 0.032, d + 0.02, { ty: h + 0.016 }));
    } else if (lidState === 'ajar_angled') {
      geos.push(
        makeBox(w + 0.02, 0.032, d + 0.02, {
          tx: 0.08,
          ty: h + 0.03,
          tz: 0.05,
          ry: 0.28,
          rz: -0.06,
        })
      );
    } else if (lidState === 'detached_beside') {
      geos.push(
        makeBox(w, 0.03, d * 0.86, {
          tx: 0.44,
          ty: 0.24,
          tz: 0.04,
          rz: 1.18,
          ry: 0.18,
        })
      );
    }

    return groundGeometryToFloor(mergeGeometries(geos));
  });

  const hardwareGeo = getPooledGeometry('crate:hardware:bands', () =>
    mergeGeometries([
      makeBox(0.7, 0.028, 0.012, { ty: 0.06, tz: 0.315 }),
      makeBox(0.7, 0.028, 0.012, { ty: 0.52, tz: 0.315 }),
      makeBox(0.012, 0.028, 0.66, { tx: -0.335, ty: 0.06 }),
      makeBox(0.012, 0.028, 0.66, { tx: 0.335, ty: 0.06 }),
    ])
  );

  const parts = [
    {
      name: 'crate-body',
      geometry: bodyGeo,
      materialKey: 'crateWood',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'crate-hardware',
      geometry: hardwareGeo,
      materialKey: 'rustyMetal',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (lidState !== 'nailed_shut' && cargoPreset !== 'empty') {
    const cargoGeo = getPooledGeometry(`crate:cargo:${cargoPreset}`, () => {
      if (cargoPreset === 'metal_parts') {
        return mergeGeometries([
          makeCyl(0.04, 0.04, 0.48, 8, { tx: -0.1, ty: 0.36, rz: 0.35 }),
          makeCyl(0.045, 0.045, 0.44, 8, { tx: 0.08, ty: 0.34, rx: 0.25 }),
          makeBox(0.24, 0.16, 0.22, { tx: 0.02, ty: 0.22, ry: 0.22 }),
        ]);
      }
      if (cargoPreset === 'bottles_cans') {
        return mergeGeometries([
          makeCyl(0.055, 0.055, 0.2, 8, { tx: -0.12, ty: 0.24, tz: -0.06 }),
          makeCyl(0.055, 0.055, 0.2, 8, { tx: 0.04, ty: 0.24, tz: 0.08 }),
          makeCyl(0.055, 0.055, 0.18, 8, { tx: 0.14, ty: 0.23, tz: -0.08 }),
        ]);
      }
      return mergeGeometries([
        makeBox(0.38, 0.24, 0.34, { tx: -0.04, ty: 0.22, ry: 0.14 }),
        makeBox(0.28, 0.2, 0.26, { tx: 0.1, ty: 0.38, ry: -0.25 }),
      ]);
    });
    parts.push({
      name: 'crate-cargo',
      geometry: cargoGeo,
      materialKey: cargoPreset === 'metal_parts' ? 'darkSteel' : 'cardboardBox',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

// ============================================================================
// 10. TOOLBOX (`toolbox`)
// ============================================================================
function getToolboxDescriptorParts(desc = {}) {
  const finishPreset = desc.finishPreset || 'oxidized_red';
  const lidState = desc.lidState || 'ajar_cracked';
  const handleState = desc.handleState || 'folded';
  const hasSpilledTools = Boolean(desc.hasSpilledTools);

  const bodyMatKey =
    finishPreset === 'industrial_blue'
      ? 'toolboxBlue'
      : finishPreset === 'weathered_steel'
        ? 'toolboxSteel'
        : finishPreset === 'olive_metal'
          ? 'toolboxOlive'
          : 'toolboxRed';

  const bodyGeo = getPooledGeometry(`toolbox:body:${lidState}`, () => {
    const w = 0.48;
    const h = 0.16;
    const d = 0.23;
    const geos = [
      // Lower hollow-feel steel tub
      makeBox(w, 0.02, d, { ty: 0.01 }),
      makeBox(w, h, 0.018, { ty: h * 0.5, tz: d * 0.5 - 0.009 }),
      makeBox(w, h, 0.018, { ty: h * 0.5, tz: -d * 0.5 + 0.009 }),
      makeBox(0.018, h, d, { tx: -w * 0.5 + 0.009, ty: h * 0.5 }),
      makeBox(0.018, h, d, { tx: w * 0.5 - 0.009, ty: h * 0.5 }),
    ];

    // Hip-roof lid geometry positioned by lidState
    const lidPitch =
      lidState === 'closed_latched'
        ? 0
        : lidState === 'ajar_cracked'
          ? -0.28
          : lidState === 'open_hinged'
            ? -1.42
            : -0.62;
    const lidRoll = lidState === 'broken_lid' ? 0.12 : 0;

    // Build lid in local hinge frame at rear edge (0, h, -d/2)
    const lidMain = makeBox(w + 0.008, 0.058, d + 0.008, { ty: 0.03, tz: d * 0.5 });
    const lidRidge = makeBox(w - 0.02, 0.032, d * 0.56, { ty: 0.068, tz: d * 0.5 });
    transformGeo(lidMain, { tx: 0, ty: h, tz: -d * 0.5, rx: lidPitch, rz: lidRoll });
    transformGeo(lidRidge, { tx: 0, ty: h, tz: -d * 0.5, rx: lidPitch, rz: lidRoll });
    geos.push(lidMain, lidRidge);

    return groundGeometryToFloor(mergeGeometries(geos));
  });

  const hardwareGeo = getPooledGeometry(`toolbox:hw:${lidState}:${handleState}`, () => {
    const geos = [
      // Dual front clasp latches
      makeBox(0.038, 0.055, 0.016, { tx: -0.14, ty: 0.15, tz: 0.122 }),
      makeBox(0.038, 0.055, 0.016, { tx: 0.14, ty: 0.15, tz: 0.122 }),
    ];
    if (lidState === 'closed_latched' || lidState === 'ajar_cracked') {
      const hLift = handleState === 'upright' ? 0.052 : 0.02;
      const hTilt = handleState === 'bent' ? 0.22 : 0;
      geos.push(
        makeCyl(0.009, 0.009, 0.2, 6, { ty: 0.245 + hLift, rz: Math.PI * 0.5 + hTilt }),
        makeBox(0.014, hLift + 0.02, 0.014, { tx: -0.095, ty: 0.24 + hLift * 0.5 }),
        makeBox(0.014, hLift + 0.02, 0.014, { tx: 0.095, ty: 0.24 + hLift * 0.5 })
      );
    }
    return mergeGeometries(geos);
  });

  const parts = [
    {
      name: 'toolbox-body',
      geometry: bodyGeo,
      materialKey: bodyMatKey,
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'toolbox-hardware',
      geometry: hardwareGeo,
      materialKey: 'metalChrome',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  // Visible steel tools inside open/ajar toolbox or spilled on floor
  if (lidState !== 'closed_latched' || hasSpilledTools) {
    const toolsGeo = getPooledGeometry(`toolbox:tools:${hasSpilledTools ? 'spilled' : 'inside'}`, () => {
      const geos = [
        // Interior wrench + screwdriver resting in divider tray
        makeBox(0.24, 0.014, 0.028, { tx: -0.04, ty: 0.13, tz: 0.01, ry: 0.16 }),
        makeCyl(0.012, 0.012, 0.18, 6, { tx: 0.08, ty: 0.13, tz: -0.03, rz: Math.PI * 0.5, ry: -0.35 }),
      ];
      if (hasSpilledTools) {
        // Spilled wrench + hammer on floor beside toolbox
        geos.push(
          makeBox(0.24, 0.012, 0.028, { tx: 0.26, ty: 0.008, tz: 0.16, ry: 0.72 }),
          makeBox(0.042, 0.014, 0.042, { tx: 0.34, ty: 0.008, tz: 0.23, ry: 0.72 }),
          makeCyl(0.011, 0.011, 0.22, 6, { tx: -0.22, ty: 0.012, tz: 0.19, rx: Math.PI * 0.5, ry: -0.52 })
        );
      }
      return mergeGeometries(geos);
    });
    parts.push({
      name: 'toolbox-tools',
      geometry: toolsGeo,
      materialKey: 'metalChrome',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

// ============================================================================
// 11. ELECTRICAL PANEL (`electrical_panel`) — Wall-mounted decorative, NOT active hazard
// ============================================================================
function getElectricalPanelDescriptorParts(desc = {}) {
  const mountHeight = Number.isFinite(desc.mountHeight) ? desc.mountHeight : 1.52;
  const mountingState = desc.mountingState || 'flush_mounted';
  const doorPresent = desc.doorPresent !== false;
  const doorAngle = Number.isFinite(desc.doorAngle) ? desc.doorAngle : 0.38;
  const doorCrooked = Boolean(desc.doorCrooked);
  const wiringState = desc.wiringState || 'intact_conduit';
  const mountRz =
    mountingState === 'slightly_crooked'
      ? 0.045
      : mountingState === 'loose_bottom_anchor'
        ? -0.03
        : 0;

  const cabinetGeo = getPooledGeometry(`panel:carcass:${mountingState}`, () =>
    mergeGeometries([
      // Recessed steel backbox & perimeter rim
      makeBox(0.58, 0.76, 0.026, { ty: mountHeight, tz: -0.055, rz: mountRz }),
      makeBox(0.032, 0.76, 0.15, { tx: -0.274, ty: mountHeight, tz: 0.01, rz: mountRz }),
      makeBox(0.032, 0.76, 0.15, { tx: 0.274, ty: mountHeight, tz: 0.01, rz: mountRz }),
      makeBox(0.58, 0.032, 0.15, { ty: mountHeight + 0.364, tz: 0.01, rz: mountRz }),
      makeBox(0.58, 0.032, 0.15, { ty: mountHeight - 0.364, tz: 0.01, rz: mountRz }),
    ])
  );

  const interiorGeo = getPooledGeometry('panel:interior:breakers', () => {
    const geos = [
      // Dark recessed mounting backplate
      makeBox(0.5, 0.68, 0.02, { ty: mountHeight, tz: -0.03 }),
      // Main shutoff breaker block at top
      makeBox(0.18, 0.12, 0.055, { ty: mountHeight + 0.22, tz: 0.005 }),
    ];
    // Dual columns of molded circuit breakers
    for (let row = 0; row < 5; row += 1) {
      const by = mountHeight + 0.09 - row * 0.085;
      geos.push(
        makeBox(0.16, 0.055, 0.048, { tx: -0.11, ty: by, tz: 0.004 }),
        makeBox(0.16, 0.055, 0.048, { tx: 0.11, ty: by, tz: 0.004 })
      );
    }
    return mergeGeometries(geos);
  });

  const busbarGeo = getPooledGeometry('panel:accent:busbar', () =>
    mergeGeometries([
      makeBox(0.024, 0.44, 0.018, { ty: mountHeight - 0.06, tz: -0.005 }),
      // Caution placard badge on upper housing
      makeBox(0.14, 0.075, 0.01, { ty: mountHeight + 0.3, tz: 0.088 }),
    ])
  );

  const conduitGeo = getPooledGeometry(`panel:conduit:${wiringState}`, () => {
    const geos = [
      // Upper vertical rigid steel conduits rising cleanly toward ceiling (top <= 2.75m < WALL_HEIGHT 3.0m)
      makeCyl(0.022, 0.022, 0.72, 6, { tx: -0.16, ty: mountHeight + 0.74, tz: -0.02 }),
      makeCyl(0.018, 0.018, 0.68, 6, { tx: 0.14, ty: mountHeight + 0.72, tz: -0.02 }),
    ];
    if (wiringState !== 'sheared_bottom_conduit') {
      geos.push(
        makeCyl(0.02, 0.02, 0.56, 6, { tx: -0.12, ty: mountHeight - 0.66, tz: -0.02 })
      );
    } else {
      geos.push(
        makeCyl(0.02, 0.02, 0.22, 6, { tx: -0.12, ty: mountHeight - 0.49, tz: -0.01, rz: 0.14 })
      );
    }
    return mergeGeometries(geos);
  });

  const parts = [
    {
      name: 'panel-carcass',
      geometry: cabinetGeo,
      materialKey: 'panelPaint',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'panel-interior',
      geometry: interiorGeo,
      materialKey: 'panelInterior',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'panel-accent',
      geometry: busbarGeo,
      materialKey: 'hazardYellow',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'panel-conduit',
      geometry: conduitGeo,
      materialKey: 'darkSteel',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (doorPresent) {
    const doorGeo = getPooledGeometry('panel:door:cover', () =>
      mergeGeometries([
        makeBox(0.56, 0.74, 0.022, { tx: 0.28, ty: 0 }),
        // Front latch handle
        makeBox(0.03, 0.11, 0.032, { tx: 0.51, ty: 0, tz: 0.018 }),
      ])
    );
    const doorMat = makeLocalMat(
      -0.28,
      mountHeight,
      0.085,
      0,
      -doorAngle,
      mountRz + (doorCrooked ? -0.12 : 0)
    );
    parts.push({
      name: 'panel-door',
      geometry: doorGeo,
      materialKey: 'panelPaint',
      castShadow: true,
      localMatrix: doorMat,
    });
  }

  if (wiringState === 'dangling_wires' || wiringState === 'sheared_bottom_conduit') {
    const wiresGeo = getPooledGeometry('panel:wires:dangling', () => {
      const c1 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.08, mountHeight - 0.22, 0.02),
        new THREE.Vector3(-0.04, mountHeight - 0.42, 0.08),
        new THREE.Vector3(-0.11, mountHeight - 0.62, 0.04),
      ]);
      const c2 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.09, mountHeight - 0.18, 0.02),
        new THREE.Vector3(0.14, mountHeight - 0.36, 0.09),
        new THREE.Vector3(0.08, mountHeight - 0.54, 0.05),
      ]);
      return mergeGeometries([
        new THREE.TubeGeometry(c1, 6, 0.009, 5, false),
        new THREE.TubeGeometry(c2, 6, 0.008, 5, false),
      ]);
    });
    parts.push({
      name: 'panel-wires',
      geometry: wiresGeo,
      materialKey: 'cableBlack',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

// ============================================================================
// 12. DEBRIS PILE (`debris_pile`) — Grounded non-blocking floor rubble
// ============================================================================
function getDebrisPileDescriptorParts(desc = {}) {
  const theme = desc.compositionTheme || 'mixed_structural_scree';
  const density = desc.densityPreset || 'medium';
  const variant = Number.isInteger(desc.clusterVariant) ? desc.clusterVariant % 6 : 0;
  const turnSign = desc.turnSign === -1 ? -1 : 1;
  const cacheKey = `${theme}:${density}:${variant}:${turnSign}`;
  const baseSeed = 9100 + variant * 577 + (turnSign > 0 ? 19 : 73);

  const palettes = {
    broken_concrete_plaster: [0x6e7378, 0x848784, 0x5c6166, 0x79766f],
    rebar_reinforced_masonry: [0x63676c, 0x76594c, 0x55595e, 0x706b65],
    mixed_structural_scree: [0x666b70, 0x77736a, 0x595e64, 0x6f655c],
    crushed_cinderblock: [0x585e65, 0x686e74, 0x4d5258, 0x6e7275],
  };
  const pal = palettes[theme] || palettes.mixed_structural_scree;

  const chunkCount = density === 'heavy' ? 8 : density === 'light' ? 5 : 7;
  const screeCount = density === 'heavy' ? 14 : density === 'light' ? 8 : 11;

  const chunksGeo = getPooledGeometry(`debris:chunks:${cacheKey}`, () => {
    const geos = [];
    for (let i = 0; i < chunkCount; i += 1) {
      const s = baseSeed + i * 97;
      const rx = 0.08 + hash1i(i * 3 + 1, s) * 0.11;
      const ry = 0.055 + hash1i(i * 3 + 2, s) * 0.09;
      const rz = 0.07 + hash1i(i * 3 + 3, s) * 0.1;
      const angle = (i / chunkCount) * Math.PI * 2 + hash1i(i, s + 7) * 0.5;
      const rad = i < 2 ? 0.08 : 0.16 + hash1i(i, s + 13) * 0.24;
      const tx = Math.cos(angle) * rad * 1.15;
      const tz = Math.sin(angle) * rad * 0.72;
      const rock = createDeformedRock(s, rx, ry, rz, pal[i % pal.length]);
      transformGeo(rock, { ry: hash1i(i, s + 29) * Math.PI * 2 });
      groundGeometryToFloor(rock);
      rock.translate(tx, 0, tz);
      geos.push(rock);
    }
    return mergeGeometries(geos, true);
  });

  const slabsGeo = getPooledGeometry(`debris:slabs:${cacheKey}`, () => {
    const geos = [];
    for (let i = 0; i < 3; i += 1) {
      const s = baseSeed + 1200 + i * 113;
      const w = 0.16 + hash1i(i + 1, s) * 0.14;
      const d = 0.12 + hash1i(i + 2, s) * 0.12;
      const h = 0.032 + hash1i(i + 3, s) * 0.025;
      const slab = makeBox(w, h, d, {
        rx: (hash1i(i + 4, s) - 0.5) * 0.24,
        ry: hash1i(i + 5, s) * Math.PI,
        rz: (hash1i(i + 6, s) - 0.5) * 0.22,
      });
      const col = new THREE.Color(pal[(i + 1) % pal.length]);
      applyFlatVertexColor(slab, col.r, col.g, col.b);
      groundGeometryToFloor(slab);
      slab.translate(
        (hash1i(i + 7, s) - 0.5) * 0.55,
        0,
        (hash1i(i + 8, s) - 0.5) * 0.34
      );
      geos.push(slab);
    }
    return mergeGeometries(geos, true);
  });

  const screeGeo = getPooledGeometry(`debris:scree:${cacheKey}`, () => {
    const geos = [];
    for (let i = 0; i < screeCount; i += 1) {
      const s = baseSeed + 3400 + i * 71;
      const rx = 0.018 + hash1i(i + 1, s) * 0.032;
      const ry = 0.012 + hash1i(i + 2, s) * 0.022;
      const rz = 0.018 + hash1i(i + 3, s) * 0.03;
      const ang = (i / screeCount) * Math.PI * 2 + hash1i(i + 4, s) * 0.4;
      const rad = 0.26 + hash1i(i + 5, s) * 0.26;
      const chip = createDeformedRock(s, rx, ry, rz, pal[(i + 2) % pal.length]);
      groundGeometryToFloor(chip);
      chip.translate(Math.cos(ang) * rad * 1.15, 0, Math.sin(ang) * rad * 0.65);
      geos.push(chip);
    }
    return mergeGeometries(geos, true);
  });

  const rebarGeo = getPooledGeometry(`debris:rebar:${cacheKey}`, () => {
    const count = theme === 'rebar_reinforced_masonry' ? 4 : 2;
    const geos = [];
    for (let i = 0; i < count; i += 1) {
      const s = baseSeed + 5200 + i * 89;
      const len = 0.22 + hash1i(i + 1, s) * 0.16;
      const cyl = makeCyl(0.009, 0.009, len, 6, {
        rx: 1.25 + hash1i(i + 2, s) * 0.28,
        ry: hash1i(i + 3, s) * Math.PI * 2,
        rz: (hash1i(i + 4, s) - 0.5) * 0.35,
      });
      groundGeometryToFloor(cyl);
      cyl.translate(
        (hash1i(i + 5, s) - 0.5) * 0.44,
        0,
        (hash1i(i + 6, s) - 0.5) * 0.26
      );
      geos.push(cyl);
    }
    return mergeGeometries(geos);
  });

  const parts = [
    {
      name: 'debris-chunks',
      geometry: chunksGeo,
      materialKey: 'debrisMasonry',
      castShadow: true,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'debris-slabs',
      geometry: slabsGeo,
      materialKey: 'debrisMasonry',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'debris-scree',
      geometry: screeGeo,
      materialKey: 'debrisMasonry',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
    {
      name: 'debris-rebar',
      geometry: rebarGeo,
      materialKey: 'rustyMetal',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    },
  ];

  if (theme !== 'crushed_cinderblock') {
    const cableGeo = getPooledGeometry(`debris:cable:${turnSign}`, () => {
      const s = turnSign;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-s * 0.34, 0.012, -0.06),
        new THREE.Vector3(-s * 0.1, 0.014, 0.14),
        new THREE.Vector3(s * 0.14, 0.014, 0.19),
        new THREE.Vector3(s * 0.34, 0.012, 0.04),
      ]);
      const tube = new THREE.TubeGeometry(curve, 8, 0.01, 5, false);
      return groundGeometryToFloor(tube);
    });
    parts.push({
      name: 'debris-cable',
      geometry: cableGeo,
      materialKey: 'cableBlack',
      castShadow: false,
      localMatrix: IDENTITY_MATRIX,
    });
  }

  return parts;
}

function getPropDescriptorParts(type, desc) {
  switch (type) {
    case PROP_TYPES.DESK_BROKEN:
      return getBrokenDeskDescriptorParts(desc);
    case PROP_TYPES.CHAIR_BROKEN:
      return getBrokenChairDescriptorParts(desc);
    case PROP_TYPES.CHAIR_OVERTURNED:
      return getOverturnedChairDescriptorParts(desc);
    case PROP_TYPES.FILING_CABINET:
      return getFilingCabinetDescriptorParts(desc, false);
    case PROP_TYPES.FILING_CABINET_OVERTURNED:
      return getFilingCabinetDescriptorParts(desc, true);
    case PROP_TYPES.STORAGE_LOCKER:
      return getStorageLockerDescriptorParts(desc);
    case PROP_TYPES.STORAGE_SHELF:
      return getStorageShelfDescriptorParts(desc);
    case PROP_TYPES.INDUSTRIAL_BARREL:
      return getIndustrialBarrelDescriptorParts(desc);
    case PROP_TYPES.WOODEN_CRATE:
      return getWoodenCrateDescriptorParts(desc);
    case PROP_TYPES.TOOLBOX:
      return getToolboxDescriptorParts(desc);
    case PROP_TYPES.ELECTRICAL_PANEL:
      return getElectricalPanelDescriptorParts(desc);
    case PROP_TYPES.DEBRIS_PILE:
      return getDebrisPileDescriptorParts(desc);
    default:
      return getDebrisPileDescriptorParts(desc);
  }
}

function resolveInstanceTintForPart(desc, matKey) {
  if (
    (matKey === 'deskWood' || matKey === 'chairWood') &&
    Number.isFinite(desc.woodTint)
  ) {
    return desc.woodTint;
  }
  if (matKey === 'cabinetPaint' && Number.isFinite(desc.cabinetTint)) {
    return desc.cabinetTint;
  }
  if (matKey === 'lockerPaint' && Number.isFinite(desc.lockerTint)) {
    return desc.lockerTint;
  }
  if (matKey === 'shelfSteel' && Number.isFinite(desc.shelfTint)) {
    return desc.shelfTint;
  }
  if (
    (matKey === 'barrelPaint' ||
      matKey === 'barrelBlue' ||
      matKey === 'barrelOlive' ||
      matKey === 'barrelHazard') &&
    Number.isFinite(desc.barrelTint)
  ) {
    return desc.barrelTint;
  }
  if (matKey === 'crateWood' && Number.isFinite(desc.crateTint)) {
    return desc.crateTint;
  }
  if (
    (matKey === 'toolboxRed' ||
      matKey === 'toolboxBlue' ||
      matKey === 'toolboxSteel' ||
      matKey === 'toolboxOlive') &&
    Number.isFinite(desc.toolboxTint)
  ) {
    return desc.toolboxTint;
  }
  if (matKey === 'panelPaint' && Number.isFinite(desc.panelTint)) {
    return desc.panelTint;
  }
  if (matKey === 'debrisMasonry' && Number.isFinite(desc.debrisTint)) {
    return desc.debrisTint;
  }
  return 1.0;
}

/**
 * Builds and returns a `THREE.Group` containing spatially chunked
 * `THREE.InstancedMesh` batches for all placed environmental props (#1–12),
 * along with `userData.furnitureAnimTargets` for `EnvironmentalFurnitureController`.
 */
export function buildEnvironmentalProps(maze, options = {}) {
  if (!maze?.grid) return null;

  const propList = Array.isArray(options.placedProps)
    ? options.placedProps
    : Array.isArray(maze.environmentalProps)
      ? maze.environmentalProps
      : placeEnvironmentalProps(maze, options);

  if (!propList || propList.length === 0) {
    return null;
  }

  const qualityPreset = normalizeQualityPreset(
    options.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
  );
  const materials = getEnvironmentalPropMaterials({ qualityPreset });
  const rootGroup = new THREE.Group();
  rootGroup.name = 'maze-environmental-props';

  const propChunkLayout = createMazeChunkLayout(maze, { maxChunksPerAxis: 2 });
  const bucketsByGeometry = new Map();
  const animTargetsByBucketChunk = new Map();
  const furnitureAnimTargets = [];
  const placedMeta = [];
  let builtCount = 0;
  let totalSubInstances = 0;

  for (let i = 0; i < propList.length; i += 1) {
    const desc = propList[i];
    if (!desc || !desc.type) continue;
    const cellWorld = gridToWorld(desc.row, desc.col, maze);
    if (!cellWorld) continue;

    const px = cellWorld.x + (Number(desc.offsetX) || 0);
    const pz = cellWorld.z + (Number(desc.offsetZ) || 0);
    const yaw = Number(desc.rotationYaw) || 0;
    const scale = Number(desc.scale) > 0 ? Number(desc.scale) : 1;
    const chunkIdx = propChunkLayout.getChunkIndex(px, pz);

    _instPos.set(px, 0, pz);
    _instQuat.setFromAxisAngle(_instYAxis, yaw);
    _instScale.set(scale, scale, scale);
    _instPropMatrix.compose(_instPos, _instQuat, _instScale);

    const isAnimatable =
      desc.type === PROP_TYPES.DESK_BROKEN ||
      desc.type === PROP_TYPES.CHAIR_BROKEN ||
      (desc.type === PROP_TYPES.CHAIR_OVERTURNED &&
        (desc.stabilityProfile === 'fallen_rocking' ||
          (desc.stabilityProfile === 'fallen_unstable_settle' &&
            desc.slipConfig?.eligible === true))) ||
      desc.type === PROP_TYPES.FILING_CABINET ||
      (desc.type === PROP_TYPES.STORAGE_LOCKER &&
        desc.doorState !== 'both_closed' &&
        ((desc.leftDoorPresent && (desc.leftDoorAngle || 0) >= 0.2) ||
          (desc.rightDoorPresent && (desc.rightDoorAngle || 0) >= 0.2))) ||
      (desc.type === PROP_TYPES.STORAGE_SHELF &&
        desc.contentDensity !== 'empty_stripped' &&
        desc.structuralPreset !== 'partially_collapsed') ||
      (desc.type === PROP_TYPES.INDUSTRIAL_BARREL &&
        !desc.isOverturned &&
        desc.damagePreset !== 'crushed_side_panel');

    const hasDynamicTranslation =
      desc.type === PROP_TYPES.CHAIR_BROKEN ||
      (desc.type === PROP_TYPES.CHAIR_OVERTURNED &&
        desc.stabilityProfile === 'fallen_unstable_settle' &&
        desc.slipConfig?.eligible === true);

    const propId = desc.id || `prop-${desc.type}-${i}`;
    const animTargetEntry = isAnimatable
      ? {
          propId,
          propType: desc.type,
          row: desc.row,
          col: desc.col,
          worldPos: [px, 0, pz],
          rotationYaw: yaw,
          scale,
          baseWorldMatrix: _instPropMatrix.clone(),
          meta: desc,
          parts: [],
        }
      : null;

    const parts = getPropDescriptorParts(desc.type, desc);
    for (let p = 0; p < parts.length; p += 1) {
      const part = parts[p];
      if (!part || !part.geometry) continue;
      const matKey = materials[part.materialKey] ? part.materialKey : 'darkSteel';
      const mat = materials[matKey];

      let byMaterial = bucketsByGeometry.get(part.geometry);
      if (!byMaterial) {
        byMaterial = new Map();
        bucketsByGeometry.set(part.geometry, byMaterial);
      }

      let bucket = byMaterial.get(mat);
      if (!bucket) {
        const allowCastShadow =
          Boolean(part.castShadow) && !NON_SHADOW_CASTING_PROP_PARTS.has(part.name);
        bucket = {
          geometry: part.geometry,
          material: mat,
          materialKey: matKey,
          primaryPartName: part.name,
          castShadow: allowCastShadow,
          chunkMatrices: Array.from(
            { length: propChunkLayout.totalChunks },
            () => []
          ),
          chunkTints: Array.from(
            { length: propChunkLayout.totalChunks },
            () => []
          ),
          hasTint: Array.from(
            { length: propChunkLayout.totalChunks },
            () => false
          ),
          hasDynamicFurniture: Array.from(
            { length: propChunkLayout.totalChunks },
            () => false
          ),
        };
        byMaterial.set(mat, bucket);
      }

      const partWorldMatrix = new THREE.Matrix4().multiplyMatrices(
        _instPropMatrix,
        part.localMatrix || IDENTITY_MATRIX
      );
      const instanceIndex = bucket.chunkMatrices[chunkIdx].length;
      bucket.chunkMatrices[chunkIdx].push(partWorldMatrix);
      if (hasDynamicTranslation) {
        bucket.hasDynamicFurniture[chunkIdx] = true;
      }

      const tint = resolveInstanceTintForPart(desc, matKey);
      bucket.chunkTints[chunkIdx].push(tint);
      if (Math.abs(tint - 1.0) > 1e-3) {
        bucket.hasTint[chunkIdx] = true;
      }

      if (animTargetEntry) {
        const partRec = {
          name: part.name,
          instancedMesh: null,
          instanceIndex,
          baseLocalMatrix: (part.localMatrix || IDENTITY_MATRIX).clone(),
          baseWorldMatrix: partWorldMatrix,
        };
        animTargetEntry.parts.push(partRec);
        let bucketChunks = animTargetsByBucketChunk.get(bucket);
        if (!bucketChunks) {
          bucketChunks = Array.from(
            { length: propChunkLayout.totalChunks },
            () => []
          );
          animTargetsByBucketChunk.set(bucket, bucketChunks);
        }
        bucketChunks[chunkIdx].push(partRec);
      }

      totalSubInstances += 1;
    }

    placedMeta.push({
      propId,
      propType: desc.type,
      row: desc.row,
      col: desc.col,
      wallSide: desc.wallSide || null,
      wallMounted: Boolean(desc.wallMounted),
      position: [px, 0, pz],
      rotationYaw: yaw,
      scale,
    });

    if (animTargetEntry) {
      furnitureAnimTargets.push(animTargetEntry);
    }
    builtCount += 1;
  }

  if (builtCount === 0) {
    return null;
  }

  const shadowsAllowed = qualityPreset !== 'performance';
  let meshCount = 0;

  for (const byMaterial of bucketsByGeometry.values()) {
    for (const bucket of byMaterial.values()) {
      const nonEmptyChunks = [];
      let totalBucketInstances = 0;
      for (let cIdx = 0; cIdx < bucket.chunkMatrices.length; cIdx += 1) {
        const len = bucket.chunkMatrices[cIdx].length;
        if (len > 0) {
          totalBucketInstances += len;
          nonEmptyChunks.push({
            chunkIndex: cIdx,
            matrices: bucket.chunkMatrices[cIdx],
            tints: bucket.chunkTints[cIdx],
            hasTint: bucket.hasTint[cIdx],
            hasDynamicFurniture: bucket.hasDynamicFurniture[cIdx],
          });
        }
      }
      if (nonEmptyChunks.length === 0) continue;

      const animBucketChunks = animTargetsByBucketChunk.get(bucket);
      const shouldChunk =
        propChunkLayout.isChunked &&
        nonEmptyChunks.length > 1 &&
        totalBucketInstances >= 8;

      const renderGroups = shouldChunk
        ? nonEmptyChunks
        : (() => {
            if (nonEmptyChunks.length === 1) return nonEmptyChunks;
            const mergedMatrices = [];
            const mergedTints = [];
            let mergedHasTint = false;
            let mergedHasDynamic = false;
            const mergedAnimParts = [];
            for (let g = 0; g < nonEmptyChunks.length; g += 1) {
              const ch = nonEmptyChunks[g];
              const baseOffset = mergedMatrices.length;
              for (let k = 0; k < ch.matrices.length; k += 1) {
                mergedMatrices.push(ch.matrices[k]);
                mergedTints.push(ch.tints[k]);
              }
              if (ch.hasTint) mergedHasTint = true;
              if (ch.hasDynamicFurniture) mergedHasDynamic = true;
              if (animBucketChunks && animBucketChunks[ch.chunkIndex]) {
                const list = animBucketChunks[ch.chunkIndex];
                for (let aIdx = 0; aIdx < list.length; aIdx += 1) {
                  list[aIdx].instanceIndex += baseOffset;
                  mergedAnimParts.push(list[aIdx]);
                }
              }
            }
            return [
              {
                chunkIndex: -1,
                matrices: mergedMatrices,
                tints: mergedTints,
                hasTint: mergedHasTint,
                hasDynamicFurniture: mergedHasDynamic,
                mergedAnimParts,
              },
            ];
          })();

      for (let mIdx = 0; mIdx < renderGroups.length; mIdx += 1) {
        const entry = renderGroups[mIdx];
        const count = entry.matrices.length;
        const chunkMeta =
          entry.chunkIndex >= 0 ? propChunkLayout.chunks[entry.chunkIndex] : null;
        const instanced = new THREE.InstancedMesh(
          bucket.geometry,
          bucket.material,
          count
        );
        instanced.name =
          shouldChunk && chunkMeta
            ? `props-instanced-${bucket.primaryPartName}-chunk-${chunkMeta.cx}-${chunkMeta.cz}`
            : `props-instanced-${bucket.primaryPartName}`;
        instanced.castShadow = shadowsAllowed && Boolean(bucket.castShadow);
        instanced.receiveShadow = shadowsAllowed;
        instanced.frustumCulled = true;

        for (let k = 0; k < count; k += 1) {
          instanced.setMatrixAt(k, entry.matrices[k]);
          if (entry.hasTint) {
            const t = clamp(entry.tints[k], 0.72, 1.16);
            _instColor.setRGB(t, t * 0.99, t * 0.97, THREE.SRGBColorSpace);
            instanced.setColorAt(k, _instColor);
          }
        }
        instanced.instanceMatrix.needsUpdate = true;
        if (entry.hasTint && instanced.instanceColor) {
          instanced.instanceColor.needsUpdate = true;
        }

        instanced.computeBoundingBox();
        instanced.computeBoundingSphere();
        if (entry.hasDynamicFurniture) {
          if (instanced.boundingBox) {
            instanced.boundingBox.min.x -= 0.6;
            instanced.boundingBox.min.z -= 0.6;
            instanced.boundingBox.max.x += 0.6;
            instanced.boundingBox.max.z += 0.6;
          }
          if (instanced.boundingSphere) {
            instanced.boundingSphere.radius += 0.7;
          }
        }

        if (entry.mergedAnimParts) {
          for (let aIdx = 0; aIdx < entry.mergedAnimParts.length; aIdx += 1) {
            entry.mergedAnimParts[aIdx].instancedMesh = instanced;
          }
        } else if (animBucketChunks && animBucketChunks[entry.chunkIndex]) {
          const list = animBucketChunks[entry.chunkIndex];
          for (let aIdx = 0; aIdx < list.length; aIdx += 1) {
            list[aIdx].instancedMesh = instanced;
          }
        }

        instanced.userData = {
          partName: bucket.primaryPartName,
          materialKey: bucket.materialKey,
          baseCastShadow: Boolean(bucket.castShadow),
          instanceCount: count,
          isSpatialChunk: shouldChunk,
          chunkIndex: chunkMeta ? chunkMeta.index : -1,
        };
        rootGroup.add(instanced);
        meshCount += 1;
      }
    }
  }

  rootGroup.userData = {
    isEnvironmentalProps: true,
    qualityPreset,
    propCount: builtCount,
    meshCount,
    instanceCount: totalSubInstances,
    placedProps: placedMeta,
    furnitureAnimTargets,
    chunkLayout: {
      chunkCols: propChunkLayout.chunkCols,
      chunkRows: propChunkLayout.chunkRows,
      isChunked: propChunkLayout.isChunked,
    },
  };

  return rootGroup;
}

/**
 * Rebinds all environmental prop `InstancedMesh` materials and shadow-casting
 * flags live when the graphics quality preset changes without rebuilding geometry.
 */
export function syncEnvironmentalPropsQuality(
  propsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!propsGroup) return false;
  const presetId = normalizeQualityPreset(qualityPreset);
  const materials = getEnvironmentalPropMaterials({ qualityPreset: presetId });
  const shadowsAllowed = presetId !== 'performance';

  propsGroup.traverse((node) => {
    if (!node.isMesh) return;
    const key = node.userData?.materialKey;
    if (key && materials[key] && node.material !== materials[key]) {
      node.material = materials[key];
    }
    const baseCast =
      typeof node.userData?.baseCastShadow === 'boolean'
        ? node.userData.baseCastShadow
        : false;
    node.castShadow = shadowsAllowed && baseCast;
    node.receiveShadow = shadowsAllowed;
  });

  if (propsGroup.userData) {
    propsGroup.userData.qualityPreset = presetId;
  }
  return true;
}

/**
 * Disposes an environmental props group's per-scene InstancedMesh buffers and
 * detaches it cleanly from its parent without disposing shared pooled assets.
 */
export function disposeEnvironmentalProps(propsGroup) {
  if (!propsGroup) return false;
  propsGroup.traverse((node) => {
    if (node.isInstancedMesh && typeof node.dispose === 'function') {
      try {
        node.dispose();
      } catch {
        // Ignore already disposed InstancedMesh
      }
    }
  });
  if (propsGroup.parent) {
    propsGroup.parent.remove(propsGroup);
  }
  propsGroup.clear();
  if (propsGroup.userData) {
    propsGroup.userData.furnitureAnimTargets = [];
    propsGroup.userData.placedProps = [];
  }
  return true;
}
