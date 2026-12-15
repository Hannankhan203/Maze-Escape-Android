import * as THREE from 'three';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import { createRng, hashSeed } from '../../utils/rng';
import { MAZE_CEILING_CONFIG } from './buildMazeCeiling';
import { getGalvanizedMetalTextureSet } from './buildCeilingVents';
import { FACE_TOP } from './geometryOptimization';
import {
  bucketItemsByChunk,
  buildChunkedLayerNode,
  createMazeChunkLayout,
  shouldChunkLayer,
} from './spatialChunking';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import { shouldUseSurfaceDetailMaps } from './mazeSurfaceTextures';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';

/**
 * Overhead industrial ceiling electrical conduits, perforated ladder cable
 * trays, NEMA junction boxes, armored flex whips, and restrained damaged wire
 * loops for THE ABYSS Android (P03: Environmental Prop #19).
 *
 * Ported faithfully from the authoritative web reference into Android's native
 * Three.js / expo-gl architecture (zero CanvasTexture, zero onBeforeCompile,
 * zero dynamic lights, zero collision, zero electrical gameplay hazards):
 * - Reuses `getGalvanizedMetalTextureSet(qualityPreset)` from #18 without
 *   duplicating procedural textures.
 * - Extracts exact 3D obstacle AABBs from concrete beams (`ceilingGroup`),
 *   HVAC ductwork/grilles (`ceilingVentsGroup`), lighting housings
 *   (`ceilingLightsGroup`), elevator shaft cutouts, and P02 overhead hazard
 *   decoys so electrical runs never clip neighboring overhead systems.
 * - 4 structured industrial routing passes:
 *     1. Perforated ladder cable trays along girder flanks opposite HVAC
 *        X-trunks (side rails, rungs, end bulkheads, trapeze hangers, 4
 *        bundled multi-core cables, tie straps).
 *     2. Dual corridor backbone EMT steel conduits (`18mm` + `15mm`) mounted
 *        flush along alternating `oddRowZ` rib flanks (`y = 3.538m`) with
 *        compression couplings, Unistrut clamps, girder entry glands, feeder
 *        pull boxes, and occasional damaged split-pipe gaps with restrained
 *        sagging exposed wire loops strictly clamped `>= 3.05m`.
 *     3. Lighting fixture feeds (~82% of fixtures): NEMA junction box +
 *        orthogonal L-conduit with 3-segment 90-deg sweep elbow + termination
 *        sleeve (+ vertical EMT drop whip for `fluorescent_batten`) +
 *        T-condulet backbone tie-in.
 *     4. Ventilation power/actuator feeds (`damper_hatch` and selected grilles):
 *        NEMA control box + orthogonal conduit + curved armored flex whip &
 *        plenum entry gland.
 * - Merged into 3 spatially chunked layers (`maze-ceiling-conduits`,
 *   `maze-ceiling-electrical-hardware`, `maze-ceiling-cables`) with live
 *   quality-preset switching (`performance` / `balanced` / `high`).
 */

export const CEILING_ELECTRICAL_CLEARANCE_MIN_Y = 3.05;

export const CEILING_ELECTRICAL_CONDITIONS = Object.freeze([
  'intact',
  'aged',
  'damaged',
]);

export const CEILING_ELECTRICAL_PALETTE = Object.freeze({
  conduitSteel: 0x526173,
  hardwareSteel: 0x2d3a4b,
  cableMatte: 0xffffff,
  cableBlack: 0x181d25,
  cableSlate: 0x263140,
  cableJacketBlue: 0x243b52,
  cableJacketAmber: 0x6b4728,
  cableExposedCopper: 0x8a512d,
  agedRustTint: 0x6f5a49,
  damagedTint: 0x5d4436,
});

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function disposeCeilingElectricalPools() {
  // Shares `getGalvanizedMetalTextureSet` with #18; no standalone texture pool.
}

export function getCeilingElectricalPoolStats() {
  return { presets: 0, textures: 0 };
}

registerSharedPoolClearer(disposeCeilingElectricalPools);

// =============================================================================
// Obstacle AABB Extraction & Spatial Clearance Queries
// =============================================================================

function extractObstacleBoundsFromObject(rootObj, outBounds) {
  if (!rootObj) return;
  const collectFromMesh = (node) => {
    if (!node) return;
    if (node.isMesh && node.geometry?.userData?.boxBounds) {
      const bounds = node.geometry.userData.boxBounds;
      for (let i = 0; i < bounds.length; i += 1) {
        const b = bounds[i];
        if (!b) continue;
        // Only track overhead obstacles above 2.90m (ignore floor/lower wall geometry)
        if (b.maxY < 2.9) continue;
        outBounds.push(b);
      }
    }
  };
  if (typeof rootObj.traverse === 'function') {
    rootObj.traverse(collectFromMesh);
  } else {
    collectFromMesh(rootObj);
  }
}

function aabbsOverlap3D(
  aMinX,
  aMaxX,
  aMinY,
  aMaxY,
  aMinZ,
  aMaxZ,
  b,
  margin = 0.015
) {
  return (
    aMinX < b.maxX + margin &&
    aMaxX > b.minX - margin &&
    aMinY < b.maxY + margin &&
    aMaxY > b.minY - margin &&
    aMinZ < b.maxZ + margin &&
    aMaxZ > b.minZ - margin
  );
}

function boxIntersectsObstacles(
  cx,
  cy,
  cz,
  sx,
  sy,
  sz,
  obstacles,
  margin = 0.015
) {
  const minX = cx - sx * 0.5;
  const maxX = cx + sx * 0.5;
  const minY = cy - sy * 0.5;
  const maxY = cy + sy * 0.5;
  const minZ = cz - sz * 0.5;
  const maxZ = cz + sz * 0.5;

  for (let i = 0; i < obstacles.length; i += 1) {
    if (
      aabbsOverlap3D(minX, maxX, minY, maxY, minZ, maxZ, obstacles[i], margin)
    ) {
      return true;
    }
  }
  return false;
}

function segmentIntersectsObstacles(ax, ay, az, bx, by, bz, radius, obstacles, margin = 0.015) {
  const minX = Math.min(ax, bx) - radius;
  const maxX = Math.max(ax, bx) + radius;
  const minY = Math.min(ay, by) - radius;
  const maxY = Math.max(ay, by) + radius;
  const minZ = Math.min(az, bz) - radius;
  const maxZ = Math.max(az, bz) + radius;

  for (let i = 0; i < obstacles.length; i += 1) {
    if (
      aabbsOverlap3D(minX, maxX, minY, maxY, minZ, maxZ, obstacles[i], margin)
    ) {
      return true;
    }
  }
  return false;
}

function rectOverlapsAnyExclusion(minX, maxX, minZ, maxZ, exclusions, margin = 0.22) {
  if (!Array.isArray(exclusions) || exclusions.length === 0) return false;
  for (let i = 0; i < exclusions.length; i += 1) {
    const ex = exclusions[i];
    if (!ex) continue;
    if (
      minX < ex.maxX + margin &&
      maxX > ex.minX - margin &&
      minZ < ex.maxZ + margin &&
      maxZ > ex.minZ - margin
    ) {
      return true;
    }
  }
  return false;
}

function collectOverheadDecoyExclusions(maze, overheadDecoysOverride = null) {
  const source =
    overheadDecoysOverride && typeof overheadDecoysOverride === 'object'
      ? overheadDecoysOverride
      : maze?.hazardDecoys && typeof maze.hazardDecoys === 'object'
        ? maze.hazardDecoys
        : null;
  if (!source) return [];

  const rects = [];
  const addLayer = (list, halfExtent) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      if (!d) continue;
      let wx = Number.isFinite(d.x) ? d.x : null;
      let wz = Number.isFinite(d.z) ? d.z : null;
      if (
        (wx === null || wz === null) &&
        Number.isInteger(d.row) &&
        Number.isInteger(d.col)
      ) {
        const wp = gridToWorld(d.row, d.col, maze);
        if (wp) {
          wx = wp.x;
          wz = wp.z;
        }
      }
      if (!Number.isFinite(wx) || !Number.isFinite(wz)) continue;
      rects.push({
        minX: wx - halfExtent,
        maxX: wx + halfExtent,
        minZ: wz - halfExtent,
        maxZ: wz + halfExtent,
      });
    }
  };

  addLayer(source.waterTankDecoys, 0.96);
  addLayer(source.suspendedMachineryDecoys, 0.96);
  addLayer(source.ventilationDuctDecoys, 0.86);
  addLayer(source.ceilingCollapseDecoys, 0.96);
  addLayer(source.fallingPipesDecoys, 0.86);
  return rects;
}

function splitSpanAroundExclusions(
  start,
  end,
  fixedCenter,
  fixedHalfW,
  exclusions,
  margin,
  minLen
) {
  let intervals = [{ a: start, b: end }];
  for (let i = 0; i < exclusions.length; i += 1) {
    const ex = exclusions[i];
    if (!ex) continue;
    if (
      fixedCenter + fixedHalfW <= ex.minZ - margin ||
      fixedCenter - fixedHalfW >= ex.maxZ + margin
    ) {
      continue;
    }
    const cutA = ex.minX - margin;
    const cutB = ex.maxX + margin;
    const next = [];
    for (let j = 0; j < intervals.length; j += 1) {
      const iv = intervals[j];
      if (cutB <= iv.a || cutA >= iv.b) {
        next.push(iv);
      } else {
        if (cutA > iv.a + 0.04) next.push({ a: iv.a, b: cutA });
        if (cutB < iv.b - 0.04) next.push({ a: cutB, b: iv.b });
      }
    }
    intervals = next;
    if (intervals.length === 0) break;
  }
  return intervals.filter((iv) => iv.b - iv.a >= minLen);
}

// =============================================================================
// Pure-JS Merged Box + Cylindrical Tube Geometry Builder
// =============================================================================

const BOX_FACE_DEFS = [
  // +X
  {
    flag: 1 << 0,
    n: [1, 0, 0],
    verts: [
      [0.5, -0.5, 0.5],
      [0.5, -0.5, -0.5],
      [0.5, 0.5, -0.5],
      [0.5, 0.5, 0.5],
    ],
  },
  // -X
  {
    flag: 1 << 1,
    n: [-1, 0, 0],
    verts: [
      [-0.5, -0.5, -0.5],
      [-0.5, -0.5, 0.5],
      [-0.5, 0.5, 0.5],
      [-0.5, 0.5, -0.5],
    ],
  },
  // +Y (FACE_TOP = 1 << 2)
  {
    flag: 1 << 2,
    n: [0, 1, 0],
    verts: [
      [-0.5, 0.5, 0.5],
      [0.5, 0.5, 0.5],
      [0.5, 0.5, -0.5],
      [-0.5, 0.5, -0.5],
    ],
  },
  // -Y
  {
    flag: 1 << 3,
    n: [0, -1, 0],
    verts: [
      [-0.5, -0.5, -0.5],
      [0.5, -0.5, -0.5],
      [0.5, -0.5, 0.5],
      [-0.5, -0.5, 0.5],
    ],
  },
  // +Z
  {
    flag: 1 << 4,
    n: [0, 0, 1],
    verts: [
      [-0.5, -0.5, 0.5],
      [0.5, -0.5, 0.5],
      [0.5, 0.5, 0.5],
      [-0.5, 0.5, 0.5],
    ],
  },
  // -Z
  {
    flag: 1 << 5,
    n: [0, 0, -1],
    verts: [
      [0.5, -0.5, -0.5],
      [-0.5, -0.5, -0.5],
      [-0.5, 0.5, -0.5],
      [0.5, 0.5, -0.5],
    ],
  },
];

function decodeItemColor(item) {
  const shade = Number.isFinite(item.shade) ? item.shade : 1;
  if (typeof item.tint === 'number') {
    const tr = ((item.tint >> 16) & 255) / 255;
    const tg = ((item.tint >> 8) & 255) / 255;
    const tb = (item.tint & 255) / 255;
    return [
      clamp(tr * shade, 0, 1),
      clamp(tg * shade, 0, 1),
      clamp(tb * shade, 0, 1),
    ];
  }
  const s = clamp(shade, 0, 1);
  return [s, s, s];
}

function countElectricalPrimitives(items) {
  let vertCount = 0;
  let indexCount = 0;

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    if (it.kind === 'box') {
      const cull = it.cullFaces || 0;
      for (let f = 0; f < 6; f += 1) {
        if (cull & BOX_FACE_DEFS[f].flag) continue;
        vertCount += 4;
        indexCount += 6;
      }
    } else if (it.kind === 'tube') {
      const sides = it.sides || 6;
      vertCount += (sides + 1) * 2;
      indexCount += sides * 6;
    }
  }

  return { vertCount, indexCount };
}

/**
 * Pure-JS merged BufferGeometry builder combining face-culled axis-aligned
 * boxes and arbitrary 3D cylindrical tube segments (`kind: 'box' | 'tube'`).
 */
function buildMergedElectricalGeometry(items, tileUnits = 1.6) {
  if (!items || items.length === 0) return null;
  const { vertCount, indexCount } = countElectricalPrimitives(items);
  if (vertCount === 0 || indexCount === 0) return null;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices =
    vertCount > 65535
      ? new Uint32Array(indexCount)
      : new Uint16Array(indexCount);

  let vOff = 0;
  let iOff = 0;
  const invTile = 1 / Math.max(0.1, tileUnits);

  for (let idx = 0; idx < items.length; idx += 1) {
    const it = items[idx];
    const [cr, cg, cb] = decodeItemColor(it);

    if (it.kind === 'box') {
      const cull = it.cullFaces || 0;
      const { cx, cy, cz, sx, sy, sz } = it;
      const rotY = it.rotY || 0;
      const hasRot = Math.abs(rotY) > 1e-4;
      const cosR = hasRot ? Math.cos(rotY) : 1;
      const sinR = hasRot ? Math.sin(rotY) : 0;

      for (let f = 0; f < 6; f += 1) {
        const def = BOX_FACE_DEFS[f];
        if (cull & def.flag) continue;

        const baseV = vOff;
        let nx = def.n[0];
        const ny = def.n[1];
        let nz = def.n[2];
        if (hasRot) {
          const rnx = nx * cosR + nz * sinR;
          const rnz = -nx * sinR + nz * cosR;
          nx = rnx;
          nz = rnz;
        }

        for (let k = 0; k < 4; k += 1) {
          const lv = def.verts[k];
          const lx = lv[0] * sx;
          const ly = lv[1] * sy;
          const lz = lv[2] * sz;
          const wx = hasRot ? cx + lx * cosR + lz * sinR : cx + lx;
          const wy = cy + ly;
          const wz = hasRot ? cz - lx * sinR + lz * cosR : cz + lz;

          const p3 = vOff * 3;
          const p2 = vOff * 2;
          positions[p3] = wx;
          positions[p3 + 1] = wy;
          positions[p3 + 2] = wz;

          normals[p3] = nx;
          normals[p3 + 1] = ny;
          normals[p3 + 2] = nz;

          // World-projected planar UVs for seamless galvanized tiling
          if (Math.abs(def.n[1]) > 0.5) {
            uvs[p2] = wx * invTile;
            uvs[p2 + 1] = wz * invTile;
          } else if (Math.abs(def.n[0]) > 0.5) {
            uvs[p2] = wz * invTile;
            uvs[p2 + 1] = wy * invTile;
          } else {
            uvs[p2] = wx * invTile;
            uvs[p2 + 1] = wy * invTile;
          }

          colors[p3] = cr;
          colors[p3 + 1] = cg;
          colors[p3 + 2] = cb;
          vOff += 1;
        }

        indices[iOff++] = baseV;
        indices[iOff++] = baseV + 1;
        indices[iOff++] = baseV + 2;
        indices[iOff++] = baseV;
        indices[iOff++] = baseV + 2;
        indices[iOff++] = baseV + 3;
      }
    } else if (it.kind === 'tube') {
      const { ax, ay, az, bx, by, bz, radius } = it;
      const sides = it.sides || 6;
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-5) continue;

      const tx = dx / len;
      const ty = dy / len;
      const tz = dz / len;

      // Build orthonormal frame (u, v) perpendicular to tube axis t
      let upX = 0;
      let upY = 1;
      let upZ = 0;
      if (Math.abs(ty) > 0.92) {
        upX = 1;
        upY = 0;
        upZ = 0;
      }
      // u = normalize(cross(up, t))
      let ux = upY * tz - upZ * ty;
      let uy = upZ * tx - upX * tz;
      let uz = upX * ty - upY * tx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      // v = cross(t, u)
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;

      const ringStride = sides + 1;
      const baseV = vOff;

      for (let endIdx = 0; endIdx < 2; endIdx += 1) {
        const px = endIdx === 0 ? ax : bx;
        const py = endIdx === 0 ? ay : by;
        const pz = endIdx === 0 ? az : bz;
        const vCoord = (endIdx === 0 ? 0 : len) * invTile;

        for (let s = 0; s <= sides; s += 1) {
          const theta = (s / sides) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const nx = ux * cosT + vx * sinT;
          const ny = uy * cosT + vy * sinT;
          const nz = uz * cosT + vz * sinT;

          const p3 = vOff * 3;
          const p2 = vOff * 2;
          positions[p3] = px + nx * radius;
          positions[p3 + 1] = py + ny * radius;
          positions[p3 + 2] = pz + nz * radius;

          normals[p3] = nx;
          normals[p3 + 1] = ny;
          normals[p3 + 2] = nz;

          uvs[p2] = s / sides;
          uvs[p2 + 1] = vCoord;

          colors[p3] = cr;
          colors[p3 + 1] = cg;
          colors[p3 + 2] = cb;
          vOff += 1;
        }
      }

      for (let s = 0; s < sides; s += 1) {
        const a0 = baseV + s;
        const a1 = baseV + s + 1;
        const b0 = baseV + ringStride + s;
        const b1 = baseV + ringStride + s + 1;
        indices[iOff++] = a0;
        indices[iOff++] = b0;
        indices[iOff++] = b1;
        indices[iOff++] = a0;
        indices[iOff++] = b1;
        indices[iOff++] = a1;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function getItemCoordsXZ(item) {
  if (item.kind === 'tube') {
    return {
      x: (item.ax + item.bx) * 0.5,
      z: (item.az + item.bz) * 0.5,
    };
  }
  return { x: item.cx, z: item.cz };
}

function buildChunkedElectricalLayer(
  items,
  layerName,
  material,
  chunkLayout,
  tileUnits,
  receiveShadow
) {
  if (!items || items.length === 0) return null;

  const { buckets, occupiedChunks } = bucketItemsByChunk(
    items,
    getItemCoordsXZ,
    chunkLayout
  );

  // Estimate triangle count for chunking threshold
  let estTris = 0;
  for (let i = 0; i < items.length; i += 1) {
    estTris += items[i].kind === 'tube' ? (items[i].sides || 6) * 2 : 10;
  }

  const useChunks = shouldChunkLayer({
    layout: chunkLayout,
    triangleCount: estTris,
    occupiedChunks,
  });

  const chunkEntries = [];
  if (useChunks) {
    for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
      const bucket = buckets[cIdx];
      if (!bucket || bucket.length === 0) continue;
      // Android spatialChunking.bucketItemsByChunk stores `{ item, itemIndex }`
      const chunkItems = new Array(bucket.length);
      for (let j = 0; j < bucket.length; j += 1) {
        chunkItems[j] = bucket[j].item;
      }
      const geo = buildMergedElectricalGeometry(chunkItems, tileUnits);
      if (geo) {
        chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
      }
    }
  } else {
    const geo = buildMergedElectricalGeometry(items, tileUnits);
    if (geo) {
      chunkEntries.push({ chunkIndex: 0, geometry: geo });
    }
  }

  return buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow: false,
    receiveShadow,
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
}

// =============================================================================
// Electrical Component Primitive Appenders
// =============================================================================

function appendNemaJunctionBox({
  hardwareItems,
  x,
  z,
  soffitY,
  sizeX = 0.17,
  sizeZ = 0.17,
  height = 0.088,
  condition = 'intact',
  rng,
}) {
  const shade =
    condition === 'damaged' ? 0.72 : condition === 'aged' ? 0.84 : 0.95;
  const tint =
    condition === 'damaged'
      ? CEILING_ELECTRICAL_PALETTE.damagedTint
      : condition === 'aged'
        ? CEILING_ELECTRICAL_PALETTE.agedRustTint
        : null;

  const bottomY = Math.max(
    CEILING_ELECTRICAL_CLEARANCE_MIN_Y + 0.03,
    soffitY - height
  );
  const cy = bottomY + height * 0.5;

  // Soffit mounting flange ear plate
  hardwareItems.push({
    kind: 'box',
    cx: x,
    cy: soffitY - 0.01,
    cz: z,
    sx: sizeX + 0.055,
    sy: 0.02,
    sz: sizeZ + 0.02,
    shade: shade * 0.82,
    tint,
    cullFaces: FACE_TOP,
  });

  // Main NEMA steel enclosure body
  hardwareItems.push({
    kind: 'box',
    cx: x,
    cy,
    cz: z,
    sx: sizeX,
    sy: height,
    sz: sizeZ,
    shade,
    tint,
    cullFaces: FACE_TOP,
  });

  // Cover plate (slightly askew / cracked open on `damaged` boxes)
  const coverRotY = condition === 'damaged' ? (rng() < 0.5 ? 0.24 : -0.22) : 0;
  const coverDrop = condition === 'damaged' ? 0.012 : 0;
  hardwareItems.push({
    kind: 'box',
    cx: x + (condition === 'damaged' ? 0.018 : 0),
    cy: Math.max(CEILING_ELECTRICAL_CLEARANCE_MIN_Y + 0.015, bottomY - 0.008 - coverDrop),
    cz: z,
    sx: sizeX + 0.018,
    sy: 0.016,
    sz: sizeZ + 0.018,
    shade: shade * 0.9,
    tint,
    rotY: coverRotY,
    cullFaces: FACE_TOP,
  });

  return { bottomY, centerY: cy };
}

/**
 * Emits a 3-segment 90-degree EMT conduit sweep elbow turning smoothly from
 * `(cornerX - dirA * r, y, cornerZ - dirA_z * r)` to `(cornerX + dirB * r, y, ...)`.
 */
function appendSweepElbow90({
  conduitItems,
  x0,
  z0,
  cornerX,
  cornerZ,
  x1,
  z1,
  y,
  radius,
  shade,
  tint,
}) {
  const segs = 3;
  let prevX = x0;
  let prevZ = z0;
  for (let s = 1; s <= segs; s += 1) {
    const t = s / segs;
    const omt = 1 - t;
    // Quadratic Bezier sweep around corner
    const nx = omt * omt * x0 + 2 * omt * t * cornerX + t * t * x1;
    const nz = omt * omt * z0 + 2 * omt * t * cornerZ + t * t * z1;
    conduitItems.push({
      kind: 'tube',
      ax: prevX,
      ay: y,
      az: prevZ,
      bx: nx,
      by: y,
      bz: nz,
      radius,
      sides: 6,
      shade,
      tint,
    });
    prevX = nx;
    prevZ = nz;
  }
}

/**
 * Emits a restrained catenary sagging exposed wire loop between two points,
 * strictly clamped so the lowest vertex stays `>= CEILING_ELECTRICAL_CLEARANCE_MIN_Y`.
 */
function appendSaggingWireLoop({
  cableItems,
  ax,
  ay,
  az,
  bx,
  by,
  bz,
  sagMeters,
  radius,
  tint,
  segments = 5,
}) {
  let px = ax;
  let py = ay;
  let pz = az;
  const safeMinY = CEILING_ELECTRICAL_CLEARANCE_MIN_Y + radius + 0.015;

  for (let i = 1; i <= segments; i += 1) {
    const t = i / segments;
    const nx = ax + (bx - ax) * t;
    const nz = az + (bz - az) * t;
    const baseY = ay + (by - ay) * t;
    const sag = 4 * t * (1 - t) * sagMeters;
    const ny = Math.max(safeMinY, baseY - sag);

    cableItems.push({
      kind: 'tube',
      ax: px,
      ay: py,
      az: pz,
      bx: nx,
      by: ny,
      bz: nz,
      radius,
      sides: 4,
      shade: 0.94,
      tint,
    });
    px = nx;
    py = ny;
    pz = nz;
  }
}

function appendUnistrutClamp(hardwareItems, x, y, z, axis, shade) {
  hardwareItems.push({
    kind: 'box',
    cx: x,
    cy: y + 0.012,
    cz: z,
    sx: axis === 'x' ? 0.036 : 0.064,
    sy: 0.044,
    sz: axis === 'x' ? 0.064 : 0.036,
    shade: shade * 0.8,
    cullFaces: FACE_TOP,
  });
}

// =============================================================================
// Main Builder: buildCeilingElectrical (#19)
// =============================================================================

export function buildCeilingElectrical(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    chunkLayout: providedChunkLayout = null,
    ceilingGroup = null,
    ceilingVentsGroup = null,
    ceilingLightsGroup = null,
    hazardDecoysGroup = null,
    ventMetadata = null,
    ductTrunks = null,
    lightFixtures = null,
    excludedCutouts = [],
    overheadDecoys = null,
    worldSeed = null,
  } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) return null;
  const rows = grid.length;
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (cols === 0) return null;

  const topLeft = gridToWorld(0, 0, maze);
  const bottomRight = gridToWorld(rows - 1, cols - 1, maze);
  if (!topLeft || !bottomRight) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const galvSet = getGalvanizedMetalTextureSet(presetId);
  const chunkLayout = providedChunkLayout || createMazeChunkLayout(maze);

  // Isolated deterministic RNG stream derived solely from maze seed
  const resolvedSeed =
    maze?.seed !== undefined && maze?.seed !== null
      ? maze.seed
      : worldSeed !== undefined && worldSeed !== null
        ? worldSeed
        : `${rows}x${cols}`;
  const rng = createRng(`abyss:ceiling_electrical:v1:${hashSeed(resolvedSeed)}`);

  const cfg = MAZE_CEILING_CONFIG;
  const soffitY = cfg.soffitY; // 3.60m
  const beamHalf = cfg.beamWidth * 0.5; // 0.39m
  const ribHalf = cfg.ribWidth * 0.5; // 0.21m

  const floorWidth = cols * CELL_SIZE;
  const floorDepth = rows * CELL_SIZE;
  const centerX = (topLeft.x + bottomRight.x) * 0.5;
  const centerZ = (topLeft.z + bottomRight.z) * 0.5;
  const innerMinX = centerX - (floorWidth - 0.85) * 0.5;
  const innerMaxX = centerX + (floorWidth - 0.85) * 0.5;
  const innerMinZ = centerZ - (floorDepth - 0.85) * 0.5;
  const innerMaxZ = centerZ + (floorDepth - 0.85) * 0.5;

  const evenRowZs = [];
  for (let r = 2; r <= rows - 3; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (wp) evenRowZs.push(wp.z);
  }
  const evenColXs = [];
  for (let c = 2; c <= cols - 3; c += 2) {
    const wp = gridToWorld(0, c, maze);
    if (wp) evenColXs.push(wp.x);
  }
  const oddRowZs = [];
  for (let r = 1; r <= rows - 2; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (wp) oddRowZs.push(wp.z);
  }

  // Extract 3D obstacle AABBs from concrete beams, HVAC vents, and ceiling lights
  const obstacleBounds = [];
  if (ceilingGroup?.userData?.beamsMesh) {
    extractObstacleBoundsFromObject(ceilingGroup.userData.beamsMesh, obstacleBounds);
  } else if (ceilingGroup) {
    extractObstacleBoundsFromObject(ceilingGroup, obstacleBounds);
  }
  if (ceilingVentsGroup) {
    extractObstacleBoundsFromObject(ceilingVentsGroup, obstacleBounds);
  }
  if (ceilingLightsGroup?.userData?.housingsNode) {
    extractObstacleBoundsFromObject(
      ceilingLightsGroup.userData.housingsNode,
      obstacleBounds
    );
  }

  // Horizontal exclusions (elevator shafts + P02 overhead hazard decoys)
  const decoyExclusions = collectOverheadDecoyExclusions(maze, overheadDecoys);
  const allExclusions = [];
  if (Array.isArray(excludedCutouts)) {
    for (let i = 0; i < excludedCutouts.length; i += 1) {
      if (excludedCutouts[i]) allExclusions.push(excludedCutouts[i]);
    }
  }
  for (let i = 0; i < decoyExclusions.length; i += 1) {
    allExclusions.push(decoyExclusions[i]);
  }
  // Also add P02 overhead decoy bounding boxes into 3D obstacle check
  for (let i = 0; i < decoyExclusions.length; i += 1) {
    const d = decoyExclusions[i];
    obstacleBounds.push({
      minX: d.minX,
      maxX: d.maxX,
      minY: 2.8,
      maxY: soffitY,
      minZ: d.minZ,
      maxZ: d.maxZ,
    });
  }

  const resolvedTrunks = Array.isArray(ductTrunks)
    ? ductTrunks
    : ceilingVentsGroup?.userData?.ductTrunks || [];
  const resolvedVents = Array.isArray(ventMetadata)
    ? ventMetadata
    : ceilingVentsGroup?.userData?.ventMetadata ||
      ceilingVentsGroup?.userData?.vents ||
      [];
  const resolvedFixtures = Array.isArray(lightFixtures)
    ? lightFixtures
    : ceilingLightsGroup?.userData?.fixtures || [];

  // X bays between perpendicular concrete `evenColX` girders
  const xBays = [];
  let cursorX = innerMinX;
  for (let i = 0; i < evenColXs.length; i += 1) {
    const bMin = evenColXs[i] - beamHalf;
    const bMax = evenColXs[i] + beamHalf;
    if (bMin - cursorX > 0.55) {
      xBays.push({ a: cursorX, b: bMin, hasLeftBeam: i > 0, hasRightBeam: true });
    }
    cursorX = bMax;
  }
  if (innerMaxX - cursorX > 0.55) {
    xBays.push({
      a: cursorX,
      b: innerMaxX,
      hasLeftBeam: evenColXs.length > 0,
      hasRightBeam: false,
    });
  }

  // Collect Z-trunk cross exclusions so cable trays break cleanly around crossing Z-ducts
  const zTrunkExclusions = [];
  for (let i = 0; i < resolvedTrunks.length; i += 1) {
    const t = resolvedTrunks[i];
    if (t && t.axis === 'z') {
      zTrunkExclusions.push({
        minX: t.minX - 0.14,
        maxX: t.maxX + 0.14,
        minZ: t.minZ - 0.14,
        maxZ: t.maxZ + 0.14,
      });
    }
  }
  const trayExclusions = allExclusions.concat(zTrunkExclusions);

  const conduitItems = [];
  const hardwareItems = [];
  const cableItems = [];

  const stats = {
    cableTraySegments: 0,
    backboneRuns: 0,
    junctionBoxes: 0,
    lightFeeds: 0,
    ventFeeds: 0,
    damagedSplits: 0,
    saggingLoops: 0,
    minClearanceY: soffitY,
  };
  const trackMinY = (y) => {
    if (Number.isFinite(y) && y < stats.minClearanceY) {
      stats.minClearanceY = y;
    }
  };

  // =========================================================================
  // PASS 1: Perforated Ladder Cable Trays Along Unobstructed Girder Flanks
  // =========================================================================
  const trayW = 0.24;
  const trayH = 0.058;
  const trayBottomY = 3.24; // 3.24 .. 3.298m (clear of 3.36m drop panels & >= 3.05m)
  const trayCy = trayBottomY + trayH * 0.5;
  const railThick = 0.018;
  const cablePalette = [
    CEILING_ELECTRICAL_PALETTE.cableBlack,
    CEILING_ELECTRICAL_PALETTE.cableSlate,
    CEILING_ELECTRICAL_PALETTE.cableJacketBlue,
    CEILING_ELECTRICAL_PALETTE.cableJacketAmber,
  ];

  // Map girderZ -> occupied HVAC X-trunk side so trays sit on the OPPOSITE flank
  const hvacSideByGirder = new Map();
  for (let i = 0; i < resolvedTrunks.length; i += 1) {
    const t = resolvedTrunks[i];
    if (t && t.axis === 'x' && Number.isFinite(t.girderZ)) {
      hvacSideByGirder.set(Math.round(t.girderZ * 10), t.side || 1);
    }
  }

  for (let rIdx = 0; rIdx < evenRowZs.length; rIdx += 1) {
    if (evenRowZs.length >= 4 && rIdx % 2 === 1 && rng() > 0.45) continue;
    const girderZ = evenRowZs[rIdx];
    const hvacSide = hvacSideByGirder.get(Math.round(girderZ * 10));
    const side = hvacSide ? -hvacSide : rIdx % 2 === 0 ? -1 : 1;
    const trayZ = girderZ + side * (beamHalf + 0.16 + trayW * 0.5);
    if (trayZ - trayW * 0.5 < innerMinZ + 0.15) continue;
    if (trayZ + trayW * 0.5 > innerMaxZ - 0.15) continue;

    for (let bIdx = 0; bIdx < xBays.length; bIdx += 1) {
      const bay = xBays[bIdx];
      const safeSpans = splitSpanAroundExclusions(
        bay.a + 0.08,
        bay.b - 0.08,
        trayZ,
        trayW * 0.5 + 0.05,
        trayExclusions,
        0.18,
        0.85
      );

      for (let sIdx = 0; sIdx < safeSpans.length; sIdx += 1) {
        const seg = safeSpans[sIdx];
        const segLen = seg.b - seg.a;
        const segCx = (seg.a + seg.b) * 0.5;

        if (
          boxIntersectsObstacles(
            segCx,
            trayCy,
            trayZ,
            segLen,
            trayH + 0.02,
            trayW + 0.04,
            obstacleBounds,
            0.015
          )
        ) {
          continue;
        }

        const shade = 0.88 + (rng() - 0.5) * 0.1;
        stats.cableTraySegments += 1;
        trackMinY(trayBottomY - 0.015);

        // Twin side channel rails
        for (const rz of [-1, 1]) {
          conduitItems.push({
            kind: 'box',
            cx: segCx,
            cy: trayCy,
            cz: trayZ + rz * (trayW * 0.5 - railThick * 0.5),
            sx: segLen,
            sy: trayH,
            sz: railThick,
            shade,
          });
        }

        // End bulkhead closure plates
        for (const endX of [seg.a + 0.01, seg.b - 0.01]) {
          conduitItems.push({
            kind: 'box',
            cx: endX,
            cy: trayCy,
            cz: trayZ,
            sx: 0.02,
            sy: trayH,
            sz: trayW - railThick * 2,
            shade: shade * 0.86,
          });
        }

        // Perforated ladder transverse rungs every ~0.38m
        const rungCount = Math.max(2, Math.floor(segLen / 0.38));
        for (let rk = 1; rk <= rungCount; rk += 1) {
          const rx = seg.a + (rk * segLen) / (rungCount + 1);
          conduitItems.push({
            kind: 'box',
            cx: rx,
            cy: trayBottomY + 0.01,
            cz: trayZ,
            sx: 0.024,
            sy: 0.016,
            sz: trayW - railThick * 1.8,
            shade: shade * 0.84,
          });
        }

        // Trapeze ceiling hanger rods + bottom clevis crossbars
        const hangerCount = Math.max(1, Math.floor(segLen / 1.85));
        const hangerY = trayBottomY - 0.014;
        const rodH = soffitY - hangerY;
        for (let hk = 1; hk <= hangerCount; hk += 1) {
          const hx = seg.a + (hk * segLen) / (hangerCount + 1);
          hardwareItems.push(
            {
              kind: 'box',
              cx: hx,
              cy: hangerY + 0.008,
              cz: trayZ,
              sx: 0.032,
              sy: 0.016,
              sz: trayW + 0.06,
              shade: 0.74,
            },
            {
              kind: 'box',
              cx: hx,
              cy: hangerY + rodH * 0.5,
              cz: trayZ - trayW * 0.5 - 0.018,
              sx: 0.016,
              sy: rodH,
              sz: 0.016,
              shade: 0.72,
              cullFaces: FACE_TOP,
            },
            {
              kind: 'box',
              cx: hx,
              cy: hangerY + rodH * 0.5,
              cz: trayZ + trayW * 0.5 + 0.018,
              sx: 0.016,
              sy: rodH,
              sz: 0.016,
              shade: 0.72,
              cullFaces: FACE_TOP,
            },
            // Cable bundle tie strap clamping cables onto tray
            {
              kind: 'box',
              cx: hx,
              cy: trayBottomY + 0.036,
              cz: trayZ,
              sx: 0.022,
              sy: 0.012,
              sz: trayW - railThick * 2.2,
              shade: 0.68,
            }
          );
        }

        // 4 bundled multi-core cables lying inside the tray channel
        const cableY = trayBottomY + 0.028;
        for (let ck = 0; ck < 4; ck += 1) {
          const frac = (ck + 0.5) / 4 - 0.5;
          const czOff = frac * (trayW - 0.068);
          const cabRad = ck === 0 ? 0.014 : ck === 3 ? 0.011 : 0.0125;
          cableItems.push({
            kind: 'tube',
            ax: seg.a + 0.02,
            ay: cableY + (ck % 2) * 0.005,
            az: trayZ + czOff,
            bx: seg.b - 0.02,
            by: cableY + (ck % 2) * 0.005,
            bz: trayZ + czOff,
            radius: cabRad,
            sides: 4,
            shade: 0.96,
            tint: cablePalette[ck],
          });
        }
      }
    }
  }

  // =========================================================================
  // PASS 2: Corridor Backbone EMT Conduit Runs Along Odd-Row Rib Flanks
  // =========================================================================
  const backboneY = 3.538; // Flush along rib flank (rib is y = 3.38..3.60m)
  const primaryRad = 0.014; // ~18mm EMT
  const secondaryRad = 0.011; // ~15mm EMT
  const backboneLines = [];

  // Collect 2D footprints of overhead obstacles intersecting the backbone plane
  // (vents, hangers, light housings, decoys) while excluding the parallel ribs themselves
  const backboneExclusions = allExclusions.slice();
  for (let i = 0; i < obstacleBounds.length; i += 1) {
    const b = obstacleBounds[i];
    if (!b) continue;
    if (b.minY > backboneY + primaryRad + 0.02 || b.maxY < backboneY - primaryRad - 0.02) {
      continue;
    }
    // Skip parallel odd-row concrete ribs (we mount adjacent to their flank)
    const bCenterZ = (b.minZ + b.maxZ) * 0.5;
    const bDepthZ = b.maxZ - b.minZ;
    let isOddRowRib = false;
    if (Math.abs(bDepthZ - cfg.ribWidth) < 0.04) {
      for (let r = 0; r < oddRowZs.length; r += 1) {
        if (Math.abs(bCenterZ - oddRowZs[r]) < 0.05) {
          isOddRowRib = true;
          break;
        }
      }
    }
    if (isOddRowRib) continue;
    backboneExclusions.push({
      minX: b.minX,
      maxX: b.maxX,
      minZ: b.minZ,
      maxZ: b.maxZ,
    });
  }

  for (let rIdx = 0; rIdx < oddRowZs.length; rIdx += 1) {
    const ribZ = oddRowZs[rIdx];
    const side = rIdx % 2 === 0 ? 1 : -1;
    // Mount 48mm clear of the rib side face (held by Unistrut clamps) so the
    // 14mm pipe never clips the concrete rib AABB
    const pipeZ = ribZ + side * (ribHalf + 0.048);
    const pipe2Z = pipeZ + side * 0.044;
    if (pipe2Z < innerMinZ + 0.12 || pipe2Z > innerMaxZ - 0.12) continue;

    const lineSegs = [];
    for (let bIdx = 0; bIdx < xBays.length; bIdx += 1) {
      const bay = xBays[bIdx];
      const safeSpans = splitSpanAroundExclusions(
        bay.a + 0.04,
        bay.b - 0.04,
        pipeZ,
        primaryRad + 0.02,
        backboneExclusions,
        0.04,
        0.65
      );

      for (let sIdx = 0; sIdx < safeSpans.length; sIdx += 1) {
        const seg = safeSpans[sIdx];
        if (
          segmentIntersectsObstacles(
            seg.a,
            backboneY,
            pipeZ,
            seg.b,
            backboneY,
            pipeZ,
            primaryRad,
            obstacleBounds,
            0.008
          )
        ) {
          continue;
        }

        const condRoll = rng();
        const condition =
          condRoll < 0.62 ? 'intact' : condRoll < 0.86 ? 'aged' : 'damaged';
        const shade =
          condition === 'damaged' ? 0.76 : condition === 'aged' ? 0.86 : 0.96;
        const tint =
          condition === 'aged'
            ? CEILING_ELECTRICAL_PALETTE.agedRustTint
            : condition === 'damaged'
              ? CEILING_ELECTRICAL_PALETTE.damagedTint
              : null;

        const segLen = seg.b - seg.a;
        stats.backboneRuns += 1;
        lineSegs.push({ minX: seg.a, maxX: seg.b, z: pipeZ, y: backboneY, side });

        // Check for a damaged split-pipe gap with end bushings + restrained sagging wire loop
        const doSplit = condition === 'damaged' && segLen > 2.0 && rng() < 0.55;
        if (doSplit) {
          const gapCenter = seg.a + segLen * (0.35 + rng() * 0.3);
          const gapHalf = 0.24 + rng() * 0.1;
          const gA = gapCenter - gapHalf;
          const gB = gapCenter + gapHalf;

          conduitItems.push(
            {
              kind: 'tube',
              ax: seg.a,
              ay: backboneY,
              az: pipeZ,
              bx: gA,
              by: backboneY,
              bz: pipeZ,
              radius: primaryRad,
              sides: 6,
              shade,
              tint,
            },
            {
              kind: 'tube',
              ax: gB,
              ay: backboneY,
              az: pipeZ,
              bx: seg.b,
              by: backboneY,
              bz: pipeZ,
              radius: primaryRad,
              sides: 6,
              shade,
              tint,
            }
          );

          // Split-pipe end bushings
          for (const bxEnd of [gA, gB]) {
            hardwareItems.push({
              kind: 'box',
              cx: bxEnd,
              cy: backboneY,
              cz: pipeZ,
              sx: 0.036,
              sy: 0.044,
              sz: 0.044,
              shade: 0.72,
            });
          }

          // Restrained sagging exposed wire loop (strictly >= 3.05m clearance)
          const sagDepth = 0.14 + rng() * 0.11; // lowest ~3.29m >> 3.05m
          appendSaggingWireLoop({
            cableItems,
            ax: gA,
            ay: backboneY,
            az: pipeZ,
            bx: gB,
            by: backboneY,
            bz: pipeZ,
            sagMeters: sagDepth,
            radius: 0.0085,
            tint: CEILING_ELECTRICAL_PALETTE.cableBlack,
            segments: 5,
          });
          appendSaggingWireLoop({
            cableItems,
            ax: gA,
            ay: backboneY - 0.004,
            az: pipeZ + side * 0.008,
            bx: gB,
            by: backboneY - 0.004,
            bz: pipeZ + side * 0.008,
            sagMeters: sagDepth * 0.76,
            radius: 0.007,
            tint: CEILING_ELECTRICAL_PALETTE.cableExposedCopper,
            segments: 5,
          });
          trackMinY(Math.max(CEILING_ELECTRICAL_CLEARANCE_MIN_Y, backboneY - sagDepth));
          stats.damagedSplits += 1;
          stats.saggingLoops += 2;
        } else {
          // Intact / aged primary EMT conduit run
          conduitItems.push({
            kind: 'tube',
            ax: seg.a,
            ay: backboneY,
            az: pipeZ,
            bx: seg.b,
            by: backboneY,
            bz: pipeZ,
            radius: primaryRad,
            sides: 6,
            shade,
            tint,
          });
        }

        // Parallel secondary 15mm EMT conduit alongside primary where clear
        if (
          !segmentIntersectsObstacles(
            seg.a,
            backboneY,
            pipe2Z,
            seg.b,
            backboneY,
            pipe2Z,
            secondaryRad + 0.01,
            obstacleBounds,
            0.01
          )
        ) {
          conduitItems.push({
            kind: 'tube',
            ax: seg.a,
            ay: backboneY,
            az: pipe2Z,
            bx: seg.b,
            by: backboneY,
            bz: pipe2Z,
            radius: secondaryRad,
            sides: 6,
            shade: shade * 0.93,
            tint,
          });
        }

        // Girder-face entry glands where conduits meet concrete girders
        if (bay.hasLeftBeam && Math.abs(seg.a - (bay.a + 0.04)) < 0.06) {
          hardwareItems.push({
            kind: 'box',
            cx: seg.a,
            cy: backboneY,
            cz: pipeZ + side * 0.022,
            sx: 0.055,
            sy: 0.056,
            sz: 0.095,
            shade: 0.76,
          });
        }
        if (bay.hasRightBeam && Math.abs(seg.b - (bay.b - 0.04)) < 0.06) {
          hardwareItems.push({
            kind: 'box',
            cx: seg.b,
            cy: backboneY,
            cz: pipeZ + side * 0.022,
            sx: 0.055,
            sy: 0.056,
            sz: 0.095,
            shade: 0.76,
          });
        }

        // Compression couplings & Unistrut mounting clamps spaced every ~1.4m
        const clampCount = Math.max(1, Math.floor(segLen / 1.4));
        for (let k = 1; k <= clampCount; k += 1) {
          const cxPos = seg.a + (k * segLen) / (clampCount + 1);
          appendUnistrutClamp(hardwareItems, cxPos, backboneY, pipeZ, 'x', shade);
          if (k % 2 === 0) {
            conduitItems.push({
              kind: 'tube',
              ax: cxPos - 0.032,
              ay: backboneY,
              az: pipeZ,
              bx: cxPos + 0.032,
              by: backboneY,
              bz: pipeZ,
              radius: primaryRad + 0.0055,
              sides: 6,
              shade: shade * 0.88,
            });
          }
        }

        // Occasional feeder NEMA pull box mounted on the soffit near the backbone
        if (segLen >= 2.2 && rng() < 0.36) {
          const boxX = seg.a + segLen * (0.25 + rng() * 0.5);
          const boxZ = pipe2Z + side * 0.13;
          if (
            !rectOverlapsAnyExclusion(
              boxX - 0.14,
              boxX + 0.14,
              boxZ - 0.14,
              boxZ + 0.14,
              allExclusions,
              0.12
            ) &&
            !boxIntersectsObstacles(
              boxX,
              soffitY - 0.045,
              boxZ,
              0.2,
              0.09,
              0.2,
              obstacleBounds,
              0.018
            )
          ) {
            appendNemaJunctionBox({
              hardwareItems,
              x: boxX,
              z: boxZ,
              soffitY,
              sizeX: 0.17,
              sizeZ: 0.17,
              height: 0.088,
              condition,
              rng,
            });
            // Short stub conduit linking pull box to backbone
            conduitItems.push({
              kind: 'tube',
              ax: boxX,
              ay: backboneY,
              az: pipeZ,
              bx: boxX,
              by: backboneY,
              bz: boxZ,
              radius: secondaryRad,
              sides: 6,
              shade,
              tint,
            });
            stats.junctionBoxes += 1;
            trackMinY(soffitY - 0.1);
          }
        }
      }
    }

    if (lineSegs.length > 0) {
      backboneLines.push({ ribZ, side, z: pipeZ, segments: lineSegs });
    }
  }

  // Helper: find nearest backbone conduit segment along Z for a given `(x, z)`
  const findNearestBackbone = (x, z) => {
    let best = null;
    let bestDz = Infinity;
    for (let i = 0; i < backboneLines.length; i += 1) {
      const line = backboneLines[i];
      const dz = Math.abs(z - line.z);
      if (dz >= bestDz || dz > 2.4) continue;
      for (let j = 0; j < line.segments.length; j += 1) {
        const s = line.segments[j];
        if (x >= s.minX + 0.15 && x <= s.maxX - 0.15) {
          bestDz = dz;
          best = s;
          break;
        }
      }
    }
    return best;
  };

  // =========================================================================
  // PASS 3: Lighting Fixture Connections (~82% of Ceiling Light Fixtures)
  // =========================================================================
  const feedY = 3.552;
  const feedRad = 0.011;

  for (let i = 0; i < resolvedFixtures.length; i += 1) {
    const fx = resolvedFixtures[i];
    if (!fx || !Number.isFinite(fx.x) || !Number.isFinite(fx.z)) continue;
    if (rng() > 0.82) continue;

    const bb = findNearestBackbone(fx.x, fx.z);
    if (!bb) continue;

    const dirZ = fx.z >= bb.z ? 1 : -1;
    const jboxX = fx.x + (rng() < 0.5 ? 0.34 : -0.34);
    const jboxZ = bb.z + dirZ * Math.min(0.45, Math.abs(fx.z - bb.z) * 0.45);

    if (
      rectOverlapsAnyExclusion(
        jboxX - 0.14,
        jboxX + 0.14,
        jboxZ - 0.14,
        jboxZ + 0.14,
        allExclusions,
        0.12
      ) ||
      boxIntersectsObstacles(
        jboxX,
        soffitY - 0.044,
        jboxZ,
        0.18,
        0.088,
        0.18,
        obstacleBounds,
        0.016
      )
    ) {
      continue;
    }

    const cond =
      fx.condition === 'burned_out'
        ? rng() < 0.55
          ? 'damaged'
          : 'aged'
        : fx.condition === 'flickering'
          ? 'aged'
          : 'intact';
    const shade = cond === 'damaged' ? 0.78 : cond === 'aged' ? 0.88 : 0.96;
    const tint =
      cond === 'aged'
        ? CEILING_ELECTRICAL_PALETTE.agedRustTint
        : cond === 'damaged'
          ? CEILING_ELECTRICAL_PALETTE.damagedTint
          : null;

    // 1. T-condulet tee-fitting on the rib-flank backbone
    hardwareItems.push({
      kind: 'box',
      cx: jboxX,
      cy: backboneY,
      cz: bb.z,
      sx: 0.068,
      sy: 0.044,
      sz: 0.064,
      shade: 0.78,
    });

    // 2. NEMA light junction box
    appendNemaJunctionBox({
      hardwareItems,
      x: jboxX,
      z: jboxZ,
      soffitY,
      sizeX: 0.15,
      sizeZ: 0.15,
      height: 0.082,
      condition: cond,
      rng,
    });
    stats.junctionBoxes += 1;

    // 3. Backbone -> junction box stub
    conduitItems.push({
      kind: 'tube',
      ax: jboxX,
      ay: backboneY,
      az: bb.z,
      bx: jboxX,
      by: feedY,
      bz: jboxZ,
      radius: feedRad,
      sides: 6,
      shade,
      tint,
    });

    // 4. Orthogonal L-conduit from junction box -> 3-segment 90-deg sweep elbow -> fixture
    const cornerX = jboxX;
    const cornerZ = fx.z;
    const sweepR = 0.075;
    const dzRun = cornerZ - jboxZ;
    const dxRun = fx.x - cornerX;
    const sgnZ = dzRun >= 0 ? 1 : -1;
    const sgnX = dxRun >= 0 ? 1 : -1;

    if (Math.abs(dzRun) > sweepR + 0.04 && Math.abs(dxRun) > sweepR + 0.04) {
      const p0z = cornerZ - sgnZ * sweepR;
      const p1x = cornerX + sgnX * sweepR;
      conduitItems.push({
        kind: 'tube',
        ax: jboxX,
        ay: feedY,
        az: jboxZ,
        bx: cornerX,
        by: feedY,
        bz: p0z,
        radius: feedRad,
        sides: 6,
        shade,
        tint,
      });
      appendSweepElbow90({
        conduitItems,
        x0: cornerX,
        z0: p0z,
        cornerX,
        cornerZ,
        x1: p1x,
        z1: cornerZ,
        y: feedY,
        radius: feedRad,
        shade,
        tint,
      });
      conduitItems.push({
        kind: 'tube',
        ax: p1x,
        ay: feedY,
        az: cornerZ,
        bx: fx.x,
        by: feedY,
        bz: fx.z,
        radius: feedRad,
        sides: 6,
        shade,
        tint,
      });
    } else {
      conduitItems.push({
        kind: 'tube',
        ax: jboxX,
        ay: feedY,
        az: jboxZ,
        bx: fx.x,
        by: feedY,
        bz: fx.z,
        radius: feedRad,
        sides: 6,
        shade,
        tint,
      });
    }

    // 5. Fixture termination sleeve (+ vertical EMT drop whip for suspended fluorescent battens)
    hardwareItems.push({
      kind: 'box',
      cx: fx.x,
      cy: feedY,
      cz: fx.z,
      sx: 0.056,
      sy: 0.036,
      sz: 0.056,
      shade: 0.78,
      cullFaces: FACE_TOP,
    });

    if (fx.designType === 'fluorescent_batten') {
      const dropBottomY = Math.max(CEILING_ELECTRICAL_CLEARANCE_MIN_Y + 0.28, 3.43);
      conduitItems.push({
        kind: 'tube',
        ax: fx.x,
        ay: feedY,
        az: fx.z,
        bx: fx.x,
        by: dropBottomY,
        bz: fx.z,
        radius: 0.01,
        sides: 6,
        shade: shade * 0.9,
        tint,
      });
    }

    // Occasional short hanging wire loop on damaged burned-out light junction boxes
    if (cond === 'damaged' && rng() < 0.35) {
      const sag = 0.12 + rng() * 0.08;
      appendSaggingWireLoop({
        cableItems,
        ax: jboxX - 0.04,
        ay: soffitY - 0.085,
        az: jboxZ,
        bx: jboxX + 0.04,
        by: soffitY - 0.085,
        bz: jboxZ + 0.03,
        sagMeters: sag,
        radius: 0.007,
        tint: CEILING_ELECTRICAL_PALETTE.cableExposedCopper,
        segments: 4,
      });
      trackMinY(Math.max(CEILING_ELECTRICAL_CLEARANCE_MIN_Y, soffitY - 0.085 - sag));
      stats.saggingLoops += 1;
    }

    stats.lightFeeds += 1;
  }

  // =========================================================================
  // PASS 4: Ventilation Power / Actuator Feeds (Damper Hatches & Selected Grilles)
  // =========================================================================
  for (let i = 0; i < resolvedVents.length; i += 1) {
    const v = resolvedVents[i];
    if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.z)) continue;
    const isDamper = v.designType === 'damper_hatch';
    if (!isDamper && rng() > 0.36) continue;

    const bb = findNearestBackbone(v.x, v.z);
    if (!bb) continue;

    const dirX = rng() < 0.5 ? 1 : -1;
    const boxX = v.x + dirX * ((v.width || 0.7) * 0.5 + 0.24);
    const boxZ = v.z;

    if (
      rectOverlapsAnyExclusion(
        boxX - 0.14,
        boxX + 0.14,
        boxZ - 0.14,
        boxZ + 0.14,
        allExclusions,
        0.12
      ) ||
      boxIntersectsObstacles(
        boxX,
        soffitY - 0.046,
        boxZ,
        0.19,
        0.092,
        0.19,
        obstacleBounds,
        0.016
      )
    ) {
      continue;
    }

    const cond =
      v.condition === 'corroded' || v.condition === 'damaged'
        ? 'damaged'
        : v.condition === 'aged'
          ? 'aged'
          : 'intact';
    const shade = cond === 'damaged' ? 0.78 : cond === 'aged' ? 0.87 : 0.95;

    // Vent actuator control junction box
    appendNemaJunctionBox({
      hardwareItems,
      x: boxX,
      z: boxZ,
      soffitY,
      sizeX: 0.16,
      sizeZ: 0.16,
      height: 0.086,
      condition: cond,
      rng,
    });
    stats.junctionBoxes += 1;

    // T-condulet on backbone + conduit feed to vent control box
    hardwareItems.push({
      kind: 'box',
      cx: boxX,
      cy: backboneY,
      cz: bb.z,
      sx: 0.064,
      sy: 0.044,
      sz: 0.064,
      shade: 0.78,
    });
    conduitItems.push({
      kind: 'tube',
      ax: boxX,
      ay: backboneY,
      az: bb.z,
      bx: boxX,
      by: feedY,
      bz: boxZ,
      radius: feedRad,
      sides: 6,
      shade,
    });

    // Armored flexible cable whip dropping from control box to vent plenum casing
    const plenumEdgeX = v.x + dirX * ((v.width || 0.68) * 0.5);
    const plenumTargetY = Math.max(
      CEILING_ELECTRICAL_CLEARANCE_MIN_Y + 0.08,
      Math.min(soffitY - 0.14, (v.maxY || 3.45) - 0.02)
    );
    appendSaggingWireLoop({
      cableItems,
      ax: boxX,
      ay: soffitY - 0.075,
      az: boxZ,
      bx: plenumEdgeX,
      by: plenumTargetY,
      bz: v.z,
      sagMeters: 0.065,
      radius: 0.011,
      tint: CEILING_ELECTRICAL_PALETTE.cableSlate,
      segments: 5,
    });

    // Plenum side entry gland
    hardwareItems.push({
      kind: 'box',
      cx: plenumEdgeX,
      cy: plenumTargetY,
      cz: v.z,
      sx: 0.042,
      sy: 0.046,
      sz: 0.046,
      shade: 0.74,
    });

    trackMinY(Math.max(CEILING_ELECTRICAL_CLEARANCE_MIN_Y, plenumTargetY - 0.065));
    stats.ventFeeds += 1;
  }

  // =========================================================================
  // Build Tiered Materials & 3 Spatially Chunked Mesh Layers
  // =========================================================================
  const conduitMat = createTieredMaterial(
    {
      color: CEILING_ELECTRICAL_PALETTE.conduitSteel,
      map: galvSet.map,
      roughnessMap: useRoughness ? galvSet.roughnessMap : null,
      bumpMap: useBump ? galvSet.bumpMap : null,
      bumpScale: useBump ? 0.014 : 0,
      roughness: 0.58,
      metalness: 0.62,
      vertexColors: true,
    },
    { useLambert }
  );

  const hardwareMat = createTieredMaterial(
    {
      color: CEILING_ELECTRICAL_PALETTE.hardwareSteel,
      map: galvSet.map,
      roughnessMap: useRoughness ? galvSet.roughnessMap : null,
      bumpMap: useBump ? galvSet.bumpMap : null,
      bumpScale: useBump ? 0.012 : 0,
      roughness: 0.7,
      metalness: 0.48,
      vertexColors: true,
    },
    { useLambert }
  );

  const cableMat = createTieredMaterial(
    {
      color: CEILING_ELECTRICAL_PALETTE.cableMatte,
      roughness: 0.88,
      metalness: 0.06,
      vertexColors: true,
    },
    { useLambert }
  );

  const receiveShadow = !useLambert;
  const conduitsNode = buildChunkedElectricalLayer(
    conduitItems,
    'maze-ceiling-conduits',
    conduitMat,
    chunkLayout,
    1.6,
    receiveShadow
  );
  const hardwareNode = buildChunkedElectricalLayer(
    hardwareItems,
    'maze-ceiling-electrical-hardware',
    hardwareMat,
    chunkLayout,
    1.4,
    receiveShadow
  );
  const cablesNode = buildChunkedElectricalLayer(
    cableItems,
    'maze-ceiling-cables',
    cableMat,
    chunkLayout,
    1.2,
    false
  );

  const group = new THREE.Group();
  group.name = 'maze-ceiling-electrical-group';
  if (conduitsNode) group.add(conduitsNode);
  if (hardwareNode) group.add(hardwareNode);
  if (cablesNode) group.add(cablesNode);

  group.userData = {
    isCeilingElectrical: true,
    qualityPreset: presetId,
    clearanceMinY: CEILING_ELECTRICAL_CLEARANCE_MIN_Y,
    conduitsNode,
    conduitMesh: conduitsNode,
    hardwareNode,
    electricalHardwareMesh: hardwareNode,
    cablesNode,
    cablesMesh: cablesNode,
    conduitMat,
    hardwareMat,
    cableMat,
    stats,
    counts: {
      conduitPrimitives: conduitItems.length,
      hardwarePrimitives: hardwareItems.length,
      cablePrimitives: cableItems.length,
      ...stats,
    },
  };

  return group;
}

/**
 * Live quality-preset synchronization for ceiling electrical conduits, cable
 * trays, junction boxes, and cables without rebuilding geometry.
 */
export function syncCeilingElectricalQuality(
  electricalGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const ud = electricalGroup?.userData;
  if (!ud?.isCeilingElectrical) return false;

  const presetId = normalizeQualityPreset(qualityPreset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const galvSet = getGalvanizedMetalTextureSet(presetId);
  const updateMetalMat = (baseMat, bumpScale) => {
    if (!baseMat) return null;
    const activeMat = getMaterialForQualityTier(baseMat, useLambert);
    if (!activeMat) return null;
    if ('map' in activeMat) activeMat.map = galvSet.map;
    if ('roughnessMap' in activeMat) {
      activeMat.roughnessMap = useRoughness ? galvSet.roughnessMap : null;
    }
    if ('bumpMap' in activeMat) {
      activeMat.bumpMap = useBump ? galvSet.bumpMap : null;
      activeMat.bumpScale = useBump ? bumpScale : 0;
    }
    activeMat.needsUpdate = true;
    return activeMat;
  };

  const activeConduitMat = updateMetalMat(ud.conduitMat, 0.014);
  const activeHardwareMat = updateMetalMat(ud.hardwareMat, 0.012);
  const activeCableMat = ud.cableMat
    ? getMaterialForQualityTier(ud.cableMat, useLambert)
    : null;
  const wantReceiveShadow = !useLambert;

  if (ud.conduitsNode) {
    applyMaterialTierToObject3D(ud.conduitsNode, useLambert);
    ud.conduitsNode.traverse((child) => {
      if (child.isMesh) {
        if (activeConduitMat) child.material = activeConduitMat;
        child.receiveShadow = wantReceiveShadow;
      }
    });
  }
  if (ud.hardwareNode) {
    applyMaterialTierToObject3D(ud.hardwareNode, useLambert);
    ud.hardwareNode.traverse((child) => {
      if (child.isMesh) {
        if (activeHardwareMat) child.material = activeHardwareMat;
        child.receiveShadow = wantReceiveShadow;
      }
    });
  }
  if (ud.cablesNode) {
    applyMaterialTierToObject3D(ud.cablesNode, useLambert);
    ud.cablesNode.traverse((child) => {
      if (child.isMesh) {
        if (activeCableMat) child.material = activeCableMat;
        child.receiveShadow = false;
      }
    });
  }

  ud.qualityPreset = presetId;
  return true;
}

export function disposeCeilingElectrical(electricalGroup) {
  if (!electricalGroup) return;

  const disposedGeos = new Set();
  const disposedMats = new Set();
  const ud = electricalGroup.userData || {};

  electricalGroup.traverse((child) => {
    if (
      child.geometry &&
      !isSharedResource(child.geometry) &&
      !disposedGeos.has(child.geometry)
    ) {
      disposedGeos.add(child.geometry);
      child.geometry.dispose();
    }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (!m || isSharedResource(m) || disposedMats.has(m)) continue;
        disposedMats.add(m);
        disposeMaterialWithTierPeer(m);
      }
    }
  });

  for (const key of ['conduitMat', 'hardwareMat', 'cableMat']) {
    const m = ud[key];
    if (m && !isSharedResource(m) && !disposedMats.has(m)) {
      disposedMats.add(m);
      disposeMaterialWithTierPeer(m);
    }
  }

  if (electricalGroup.parent) {
    electricalGroup.parent.remove(electricalGroup);
  }
  electricalGroup.clear();

  ud.conduitsNode = null;
  ud.conduitMesh = null;
  ud.hardwareNode = null;
  ud.electricalHardwareMesh = null;
  ud.cablesNode = null;
  ud.cablesMesh = null;
  ud.conduitMat = null;
  ud.hardwareMat = null;
  ud.cableMat = null;
}
