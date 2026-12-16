import * as THREE from 'three';

/**
 * Pure Three.js BufferGeometry optimization utilities for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/three/geometryOptimization.js
 * with zero external addon dependencies so all static maze floor, wall, wall-cap,
 * and ceiling meshes build directly into compact, face-culled indexed typed arrays.
 */

// Face bitmask flags matching local box axes
export const FACE_TOP = 1; // +Y
export const FACE_BOT = 2; // -Y
export const FACE_POS_Z = 4; // +Z
export const FACE_NEG_Z = 8; // -Z
export const FACE_POS_X = 16; // +X
export const FACE_NEG_X = 32; // -X
export const FACE_ALL =
  FACE_TOP | FACE_BOT | FACE_POS_Z | FACE_NEG_Z | FACE_POS_X | FACE_NEG_X;

export function countKeptFaces(cullFaces = 0) {
  let mask = FACE_ALL & ~cullFaces;
  let count = 0;
  while (mask) {
    count += mask & 1;
    mask >>= 1;
  }
  return count;
}

export function countKeptBoxTriangles(boxes) {
  if (!Array.isArray(boxes) || boxes.length === 0) return 0;
  let faces = 0;
  for (let i = 0; i < boxes.length; i += 1) {
    faces += countKeptFaces(boxes[i]?.cullFaces || 0);
  }
  return faces * 2;
}

export function computeBoxBounds(b) {
  const hx = b.sx * 0.5;
  const hy = b.sy * 0.5;
  const hz = b.sz * 0.5;
  return {
    minX: b.cx - hx,
    maxX: b.cx + hx,
    minY: b.cy - hy,
    maxY: b.cy + hy,
    minZ: b.cz - hz,
    maxZ: b.cz + hz,
  };
}

/**
 * Builds a single indexed BufferGeometry from axis-aligned box specs while
 * omitting any face flagged in `box.cullFaces`.
 *
 * Modes:
 * - `worldTileUVs: true`: continuous world-planar concrete UVs + subtle
 *   directional shading (`1.02` top, `0.94` soffit, `1.0` Z sides, `0.97` X sides).
 * - `worldTileUVs: false`: local box-dimension UVs + standard face contrast
 *   (`0.88` top, `0.94` bottom, `1.0` Z sides, `0.96` X sides) multiplied by
 *   per-box RGB tints (`r, g, b`). When `fitVerticalUV: true`, vertical side
 *   UVs normalize cleanly to `[0, 1]` across `sy` so horizontal concrete lift
 *   bands and cap-overhang shading align with the full wall height.
 */
export function buildMergedBoxesWithCulling(
  boxes,
  {
    tileUnits = 1.6,
    worldTileUVs = false,
    fitVerticalUV = false,
    storeBoxBounds = false,
    includeVertexColors = true,
  } = {}
) {
  if (!Array.isArray(boxes) || boxes.length === 0) {
    return null;
  }

  let keptFaceCount = 0;
  for (let i = 0; i < boxes.length; i += 1) {
    keptFaceCount += countKeptFaces(boxes[i]?.cullFaces || 0);
  }
  if (keptFaceCount === 0) {
    return null;
  }

  const vertCount = keptFaceCount * 4;
  const idxCount = keptFaceCount * 6;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = includeVertexColors ? new Float32Array(vertCount * 3) : null;
  const indices =
    vertCount > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);

  let vCursor = 0;
  let iCursor = 0;
  const invTile = 1 / tileUnits;
  const rotMat = new THREE.Matrix3();
  const rotMat4 = new THREE.Matrix4();
  const rotEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  for (let bIdx = 0; bIdx < boxes.length; bIdx += 1) {
    const b = boxes[bIdx];
    const cull = b.cullFaces || 0;
    if ((cull & FACE_ALL) === FACE_ALL) continue;

    const hx = b.sx * 0.5;
    const hy = b.sy * 0.5;
    const hz = b.sz * 0.5;
    const cx = b.cx;
    const cy = b.cy;
    const cz = b.cz;
    const rx = b.rx || 0;
    const ry = b.ry || 0;
    const rz = b.rz || 0;
    const hasRot = rx !== 0 || ry !== 0 || rz !== 0;

    let r00 = 1; let r01 = 0; let r02 = 0;
    let r10 = 0; let r11 = 1; let r12 = 0;
    let r20 = 0; let r21 = 0; let r22 = 1;
    if (hasRot) {
      rotEuler.set(rx, ry, rz, 'XYZ');
      rotMat4.makeRotationFromEuler(rotEuler);
      rotMat.setFromMatrix4(rotMat4);
      const te = rotMat.elements;
      r00 = te[0]; r10 = te[1]; r20 = te[2];
      r01 = te[3]; r11 = te[4]; r21 = te[5];
      r02 = te[6]; r12 = te[7]; r22 = te[8];
    }

    const cr = b.r ?? b.shade ?? 1.0;
    const cg = b.g ?? b.shade ?? 1.0;
    const cb = b.b ?? b.shade ?? 1.0;

    const writeQuad = (
      x0, y0, z0, u0, v0,
      x1, y1, z1, u1, v1,
      x2, y2, z2, u2, v2,
      x3, y3, z3, u3, v3,
      nx, ny, nz,
      shade
    ) => {
      const base = vCursor;
      const fr = cr * shade;
      const fg = cg * shade;
      const fb = cb * shade;

      const tnx = hasRot ? r00 * nx + r01 * ny + r02 * nz : nx;
      const tny = hasRot ? r10 * nx + r11 * ny + r12 * nz : ny;
      const tnz = hasRot ? r20 * nx + r21 * ny + r22 * nz : nz;

      const ptsX0 = hasRot ? r00 * x0 + r01 * y0 + r02 * z0 : x0;
      const ptsY0 = hasRot ? r10 * x0 + r11 * y0 + r12 * z0 : y0;
      const ptsZ0 = hasRot ? r20 * x0 + r21 * y0 + r22 * z0 : z0;

      const ptsX1 = hasRot ? r00 * x1 + r01 * y1 + r02 * z1 : x1;
      const ptsY1 = hasRot ? r10 * x1 + r11 * y1 + r12 * z1 : y1;
      const ptsZ1 = hasRot ? r20 * x1 + r21 * y1 + r22 * z1 : z1;

      const ptsX2 = hasRot ? r00 * x2 + r01 * y2 + r02 * z2 : x2;
      const ptsY2 = hasRot ? r10 * x2 + r11 * y2 + r12 * z2 : y2;
      const ptsZ2 = hasRot ? r20 * x2 + r21 * y2 + r22 * z2 : z2;

      const ptsX3 = hasRot ? r00 * x3 + r01 * y3 + r02 * z3 : x3;
      const ptsY3 = hasRot ? r10 * x3 + r11 * y3 + r12 * z3 : y3;
      const ptsZ3 = hasRot ? r20 * x3 + r21 * y3 + r22 * z3 : z3;

      // Vertex 0
      let p = base * 3;
      let up = base * 2;
      positions[p] = cx + ptsX0;
      positions[p + 1] = cy + ptsY0;
      positions[p + 2] = cz + ptsZ0;
      normals[p] = tnx;
      normals[p + 1] = tny;
      normals[p + 2] = tnz;
      if (colors) {
        colors[p] = fr;
        colors[p + 1] = fg;
        colors[p + 2] = fb;
      }
      uvs[up] = u0;
      uvs[up + 1] = v0;

      // Vertex 1
      p += 3;
      up += 2;
      positions[p] = cx + ptsX1;
      positions[p + 1] = cy + ptsY1;
      positions[p + 2] = cz + ptsZ1;
      normals[p] = tnx;
      normals[p + 1] = tny;
      normals[p + 2] = tnz;
      if (colors) {
        colors[p] = fr;
        colors[p + 1] = fg;
        colors[p + 2] = fb;
      }
      uvs[up] = u1;
      uvs[up + 1] = v1;

      // Vertex 2
      p += 3;
      up += 2;
      positions[p] = cx + ptsX2;
      positions[p + 1] = cy + ptsY2;
      positions[p + 2] = cz + ptsZ2;
      normals[p] = tnx;
      normals[p + 1] = tny;
      normals[p + 2] = tnz;
      if (colors) {
        colors[p] = fr;
        colors[p + 1] = fg;
        colors[p + 2] = fb;
      }
      uvs[up] = u2;
      uvs[up + 1] = v2;

      // Vertex 3
      p += 3;
      up += 2;
      positions[p] = cx + ptsX3;
      positions[p + 1] = cy + ptsY3;
      positions[p + 2] = cz + ptsZ3;
      normals[p] = tnx;
      normals[p + 1] = tny;
      normals[p + 2] = tnz;
      if (colors) {
        colors[p] = fr;
        colors[p + 1] = fg;
        colors[p + 2] = fb;
      }
      uvs[up] = u3;
      uvs[up + 1] = v3;

      indices[iCursor] = base;
      indices[iCursor + 1] = base + 1;
      indices[iCursor + 2] = base + 2;
      indices[iCursor + 3] = base;
      indices[iCursor + 4] = base + 2;
      indices[iCursor + 5] = base + 3;
      vCursor += 4;
      iCursor += 6;
    };

    if (worldTileUVs) {
      const uX0 = (cx - hx) * invTile;
      const uX1 = (cx + hx) * invTile;
      const uZ0 = (cz - hz) * invTile;
      const uZ1 = (cz + hz) * invTile;
      const vY0 = (cy - hy) * invTile;
      const vY1 = (cy + hy) * invTile;

      if (!(cull & FACE_TOP)) {
        writeQuad(
          -hx, hy, hz, uX0, uZ1,
          hx, hy, hz, uX1, uZ1,
          hx, hy, -hz, uX1, uZ0,
          -hx, hy, -hz, uX0, uZ0,
          0, 1, 0,
          1.02
        );
      }
      if (!(cull & FACE_BOT)) {
        writeQuad(
          -hx, -hy, -hz, uX0, uZ0,
          hx, -hy, -hz, uX1, uZ0,
          hx, -hy, hz, uX1, uZ1,
          -hx, -hy, hz, uX0, uZ1,
          0, -1, 0,
          0.94
        );
      }
      if (!(cull & FACE_POS_Z)) {
        writeQuad(
          -hx, -hy, hz, uX0, vY0,
          hx, -hy, hz, uX1, vY0,
          hx, hy, hz, uX1, vY1,
          -hx, hy, hz, uX0, vY1,
          0, 0, 1,
          1.0
        );
      }
      if (!(cull & FACE_NEG_Z)) {
        writeQuad(
          hx, -hy, -hz, uX1, vY0,
          -hx, -hy, -hz, uX0, vY0,
          -hx, hy, -hz, uX0, vY1,
          hx, hy, -hz, uX1, vY1,
          0, 0, -1,
          1.0
        );
      }
      if (!(cull & FACE_POS_X)) {
        writeQuad(
          hx, -hy, hz, uZ1, vY0,
          hx, -hy, -hz, uZ0, vY0,
          hx, hy, -hz, uZ0, vY1,
          hx, hy, hz, uZ1, vY1,
          1, 0, 0,
          0.97
        );
      }
      if (!(cull & FACE_NEG_X)) {
        writeQuad(
          -hx, -hy, -hz, uZ0, vY0,
          -hx, -hy, hz, uZ1, vY0,
          -hx, hy, hz, uZ1, vY1,
          -hx, hy, -hz, uZ0, vY1,
          -1, 0, 0,
          0.97
        );
      }
    } else {
      const sxT = b.sx * invTile;
      const syT = fitVerticalUV ? 1.0 : b.sy * invTile;
      const szT = b.sz * invTile;

      if (!(cull & FACE_TOP)) {
        writeQuad(
          -hx, hy, hz, 0, szT,
          hx, hy, hz, sxT, szT,
          hx, hy, -hz, sxT, 0,
          -hx, hy, -hz, 0, 0,
          0, 1, 0,
          0.88
        );
      }
      if (!(cull & FACE_BOT)) {
        writeQuad(
          -hx, -hy, -hz, 0, 0,
          hx, -hy, -hz, sxT, 0,
          hx, -hy, hz, sxT, szT,
          -hx, -hy, hz, 0, szT,
          0, -1, 0,
          0.94
        );
      }
      if (!(cull & FACE_POS_Z)) {
        writeQuad(
          -hx, -hy, hz, 0, 0,
          hx, -hy, hz, sxT, 0,
          hx, hy, hz, sxT, syT,
          -hx, hy, hz, 0, syT,
          0, 0, 1,
          1.0
        );
      }
      if (!(cull & FACE_NEG_Z)) {
        writeQuad(
          hx, -hy, -hz, sxT, 0,
          -hx, -hy, -hz, 0, 0,
          -hx, hy, -hz, 0, syT,
          hx, hy, -hz, sxT, syT,
          0, 0, -1,
          1.0
        );
      }
      if (!(cull & FACE_POS_X)) {
        writeQuad(
          hx, -hy, hz, szT, 0,
          hx, -hy, -hz, 0, 0,
          hx, hy, -hz, 0, syT,
          hx, hy, hz, szT, syT,
          1, 0, 0,
          0.96
        );
      }
      if (!(cull & FACE_NEG_X)) {
        writeQuad(
          -hx, -hy, -hz, 0, 0,
          -hx, -hy, hz, szT, 0,
          -hx, hy, hz, szT, syT,
          -hx, hy, -hz, 0, syT,
          -1, 0, 0,
          0.96
        );
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  if (storeBoxBounds) {
    geometry.userData.boxBounds = boxes.map(computeBoxBounds);
  }

  return geometry;
}

function subtractCutoutsFromFloorRect(baseRect, cutouts) {
  let rects = [baseRect];
  for (let c = 0; c < cutouts.length; c += 1) {
    const cut = cutouts[c];
    const next = [];
    for (let i = 0; i < rects.length; i += 1) {
      const r = rects[i];
      const ox0 = Math.max(r.x0, cut.x0);
      const ox1 = Math.min(r.x1, cut.x1);
      const oz0 = Math.max(r.z0, cut.z0);
      const oz1 = Math.min(r.z1, cut.z1);
      if (ox1 - ox0 <= 1e-4 || oz1 - oz0 <= 1e-4) {
        next.push(r);
        continue;
      }
      if (ox0 - r.x0 > 1e-4) {
        next.push({ x0: r.x0, x1: ox0, z0: r.z0, z1: r.z1 });
      }
      if (r.x1 - ox1 > 1e-4) {
        next.push({ x0: ox1, x1: r.x1, z0: r.z0, z1: r.z1 });
      }
      if (oz0 - r.z0 > 1e-4) {
        next.push({ x0: ox0, x1: ox1, z0: r.z0, z1: oz0 });
      }
      if (r.z1 - oz1 > 1e-4) {
        next.push({ x0: ox0, x1: ox1, z0: oz1, z1: r.z1 });
      }
    }
    rects = next;
    if (rects.length === 0) break;
  }
  return rects;
}

/**
 * Builds an optimized indexed floor slab geometry preserving the `(segX + 1) × (segZ + 1)`
 * subdivided top (+Y) grid required for smooth per-vertex wall-contact AO and macro concrete
 * shading, while collapsing outer perimeter skirts to single quads, omitting hidden
 * underside or interior chunk-seam faces via `skipFaces`, and slicing around world-space
 * `cutouts` (such as `floor_hatch` maintenance pit openings).
 */
export function buildOptimizedFloorGeometry({
  width,
  depth,
  thickness,
  segX,
  segZ,
  skipFaces = FACE_BOT,
  cutouts = null,
  offsetX = 0,
  offsetZ = 0,
}) {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const ht = thickness * 0.5;

  const cols = Math.max(1, Math.floor(segX));
  const rows = Math.max(1, Math.floor(segZ));
  const rowStride = cols + 1;
  const topVertCount = rowStride * (rows + 1);

  const localCutouts = [];
  if (Array.isArray(cutouts) && cutouts.length > 0) {
    for (let i = 0; i < cutouts.length; i += 1) {
      const cut = cutouts[i];
      if (!cut) continue;
      const x0 = cut.minX - offsetX;
      const x1 = cut.maxX - offsetX;
      const z0 = cut.minZ - offsetZ;
      const z1 = cut.maxZ - offsetZ;
      if (x1 > -hw + 1e-4 && x0 < hw - 1e-4 && z1 > -hd + 1e-4 && z0 < hd - 1e-4) {
        localCutouts.push({
          x0: Math.max(-hw, x0),
          x1: Math.min(hw, x1),
          z0: Math.max(-hd, z0),
          z1: Math.min(hd, z1),
        });
      }
    }
  }

  let cutCellQuads = null;
  let topFullCells = cols * rows;
  let topCutQuads = 0;

  if (localCutouts.length > 0) {
    cutCellQuads = new Map();
    topFullCells = 0;
    for (let iz = 0; iz < rows; iz += 1) {
      const cz0 = -hd + (iz / rows) * depth;
      const cz1 = -hd + ((iz + 1) / rows) * depth;
      for (let ix = 0; ix < cols; ix += 1) {
        const cx0 = -hw + (ix / cols) * width;
        const cx1 = -hw + ((ix + 1) / cols) * width;
        const overlapping = [];
        for (let c = 0; c < localCutouts.length; c += 1) {
          const cut = localCutouts[c];
          if (
            cut.x1 > cx0 + 1e-4 &&
            cut.x0 < cx1 - 1e-4 &&
            cut.z1 > cz0 + 1e-4 &&
            cut.z0 < cz1 - 1e-4
          ) {
            overlapping.push(cut);
          }
        }
        if (overlapping.length === 0) {
          topFullCells += 1;
        } else if (overlapping.length === 1) {
          const cut = overlapping[0];
          let ox0 = Math.max(cx0, cut.x0);
          let ox1 = Math.min(cx1, cut.x1);
          let oz0 = Math.max(cz0, cut.z0);
          let oz1 = Math.min(cz1, cut.z1);
          if (ox0 - cx0 <= 1e-4) ox0 = cx0;
          if (cx1 - ox1 <= 1e-4) ox1 = cx1;
          if (oz0 - cz0 <= 1e-4) oz0 = cz0;
          if (cz1 - oz1 <= 1e-4) oz1 = cz1;
          const quads = [];
          if (ox1 > ox0 + 1e-4 && oz1 > oz0 + 1e-4) {
            if (oz0 > cz0) {
              quads.push([
                [cx0, cz0],
                [ox0, oz0],
                [ox1, oz0],
                [cx1, cz0],
              ]);
            }
            if (cz1 > oz1) {
              quads.push([
                [ox0, oz1],
                [cx0, cz1],
                [cx1, cz1],
                [ox1, oz1],
              ]);
            }
            if (ox0 > cx0) {
              quads.push([
                [cx0, cz0],
                [cx0, cz1],
                [ox0, oz1],
                [ox0, oz0],
              ]);
            }
            if (cx1 > ox1) {
              quads.push([
                [ox1, oz0],
                [ox1, oz1],
                [cx1, cz1],
                [cx1, cz0],
              ]);
            }
          } else {
            quads.push([
              [cx0, cz0],
              [cx0, cz1],
              [cx1, cz1],
              [cx1, cz0],
            ]);
          }
          cutCellQuads.set(iz * cols + ix, quads);
          topCutQuads += quads.length;
        } else {
          const strips = subtractCutoutsFromFloorRect(
            { x0: cx0, x1: cx1, z0: cz0, z1: cz1 },
            overlapping
          );
          const quads = strips.map((st) => [
            [st.x0, st.z0],
            [st.x0, st.z1],
            [st.x1, st.z1],
            [st.x1, st.z0],
          ]);
          cutCellQuads.set(iz * cols + ix, quads);
          topCutQuads += quads.length;
        }
      }
    }
  }

  const sideFlags = [
    FACE_BOT,
    FACE_POS_Z,
    FACE_NEG_Z,
    FACE_POS_X,
    FACE_NEG_X,
  ];
  let extraQuads = 0;
  for (let i = 0; i < sideFlags.length; i += 1) {
    if (!(skipFaces & sideFlags[i])) {
      extraQuads += 1;
    }
  }

  const vertCount = topVertCount + (topCutQuads + extraQuads) * 4;
  const idxCount = (topFullCells * 2 + (topCutQuads + extraQuads) * 2) * 3;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices =
    vertCount > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);

  // 1. Subdivided top (+Y) grid
  let vCursor = 0;
  for (let iz = 0; iz <= rows; iz += 1) {
    const z = -hd + (iz / rows) * depth;
    const vCoord = 1 - iz / rows;
    for (let ix = 0; ix <= cols; ix += 1) {
      const x = -hw + (ix / cols) * width;
      const p = vCursor * 3;
      const up = vCursor * 2;
      positions[p] = x;
      positions[p + 1] = ht;
      positions[p + 2] = z;
      normals[p] = 0;
      normals[p + 1] = 1;
      normals[p + 2] = 0;
      uvs[up] = ix / cols;
      uvs[up + 1] = vCoord;
      vCursor += 1;
    }
  }

  let iCursor = 0;
  const pushQuad = (pts, nx, ny, nz) => {
    const base = vCursor;
    for (let k = 0; k < 4; k += 1) {
      const p = vCursor * 3;
      const up = vCursor * 2;
      positions[p] = pts[k][0];
      positions[p + 1] = pts[k][1];
      positions[p + 2] = pts[k][2];
      normals[p] = nx;
      normals[p + 1] = ny;
      normals[p + 2] = nz;
      uvs[up] = pts[k][3];
      uvs[up + 1] = pts[k][4];
      vCursor += 1;
    }
    indices[iCursor] = base;
    indices[iCursor + 1] = base + 1;
    indices[iCursor + 2] = base + 2;
    indices[iCursor + 3] = base;
    indices[iCursor + 4] = base + 2;
    indices[iCursor + 5] = base + 3;
    iCursor += 6;
  };

  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const quads = cutCellQuads ? cutCellQuads.get(iz * cols + ix) : null;
      if (!quads) {
        const a = ix + iz * rowStride;
        const b = a + 1;
        const c = a + rowStride;
        const d = b + rowStride;
        indices[iCursor] = a;
        indices[iCursor + 1] = c;
        indices[iCursor + 2] = b;
        indices[iCursor + 3] = c;
        indices[iCursor + 4] = d;
        indices[iCursor + 5] = b;
        iCursor += 6;
      } else {
        for (let q = 0; q < quads.length; q += 1) {
          const pts = quads[q];
          pushQuad(
            [
              [pts[0][0], ht, pts[0][1], (pts[0][0] + hw) / width, 1 - (pts[0][1] + hd) / depth],
              [pts[1][0], ht, pts[1][1], (pts[1][0] + hw) / width, 1 - (pts[1][1] + hd) / depth],
              [pts[2][0], ht, pts[2][1], (pts[2][0] + hw) / width, 1 - (pts[2][1] + hd) / depth],
              [pts[3][0], ht, pts[3][1], (pts[3][0] + hw) / width, 1 - (pts[3][1] + hd) / depth],
            ],
            0,
            1,
            0
          );
        }
      }
    }
  }

  if (!(skipFaces & FACE_BOT)) {
    pushQuad(
      [
        [-hw, -ht, -hd, 0, 1],
        [hw, -ht, -hd, 1, 1],
        [hw, -ht, hd, 1, 0],
        [-hw, -ht, hd, 0, 0],
      ],
      0,
      -1,
      0
    );
  }

  if (!(skipFaces & FACE_POS_Z)) {
    pushQuad(
      [
        [-hw, -ht, hd, 0, 0],
        [hw, -ht, hd, 1, 0],
        [hw, ht, hd, 1, 1],
        [-hw, ht, hd, 0, 1],
      ],
      0,
      0,
      1
    );
  }
  if (!(skipFaces & FACE_NEG_Z)) {
    pushQuad(
      [
        [hw, -ht, -hd, 1, 0],
        [-hw, -ht, -hd, 0, 0],
        [-hw, ht, -hd, 0, 1],
        [hw, ht, -hd, 1, 1],
      ],
      0,
      0,
      -1
    );
  }
  if (!(skipFaces & FACE_POS_X)) {
    pushQuad(
      [
        [hw, -ht, hd, 1, 0],
        [hw, -ht, -hd, 0, 0],
        [hw, ht, -hd, 0, 1],
        [hw, ht, hd, 1, 1],
      ],
      1,
      0,
      0
    );
  }
  if (!(skipFaces & FACE_NEG_X)) {
    pushQuad(
      [
        [-hw, -ht, -hd, 0, 0],
        [-hw, -ht, hd, 1, 0],
        [-hw, ht, hd, 1, 1],
        [-hw, ht, -hd, 0, 1],
      ],
      -1,
      0,
      0
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Pure-JS indexed BufferGeometry merger with zero Three.js addon imports.
 * Normalizes position, normal, uv, and optional vertex color attributes across
 * arbitrary source geometries (e.g., tubes, cylinders, and merged boxes).
 */
export function mergeIndexedGeometries(
  geometries,
  { includeVertexColors = false, disposeInputs = false } = {}
) {
  if (!Array.isArray(geometries) || geometries.length === 0) {
    return null;
  }

  const valid = geometries.filter(
    (g) => g && g.attributes && g.attributes.position && g.attributes.position.count > 0
  );
  if (valid.length === 0) {
    return null;
  }

  let totalVerts = 0;
  let totalIndices = 0;
  let anyHasColor = includeVertexColors;

  for (let i = 0; i < valid.length; i += 1) {
    const g = valid[i];
    const vCount = g.attributes.position.count;
    totalVerts += vCount;
    totalIndices += g.index ? g.index.count : vCount;
    if (g.attributes.color) {
      anyHasColor = true;
    }
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = anyHasColor ? new Float32Array(totalVerts * 3) : null;
  const indices =
    totalVerts > 65535
      ? new Uint32Array(totalIndices)
      : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let i = 0; i < valid.length; i += 1) {
    const g = valid[i];
    const posAttr = g.attributes.position;
    const normAttr = g.attributes.normal;
    const uvAttr = g.attributes.uv;
    const colAttr = g.attributes.color;
    const vCount = posAttr.count;

    for (let v = 0; v < vCount; v += 1) {
      const p3 = (vOffset + v) * 3;
      const p2 = (vOffset + v) * 2;
      positions[p3] = posAttr.getX(v);
      positions[p3 + 1] = posAttr.getY(v);
      positions[p3 + 2] = posAttr.getZ(v);

      if (normAttr) {
        normals[p3] = normAttr.getX(v);
        normals[p3 + 1] = normAttr.getY(v);
        normals[p3 + 2] = normAttr.getZ(v);
      } else {
        normals[p3] = 0;
        normals[p3 + 1] = 1;
        normals[p3 + 2] = 0;
      }

      if (uvAttr) {
        uvs[p2] = uvAttr.getX(v);
        uvs[p2 + 1] = uvAttr.getY(v);
      } else {
        uvs[p2] = 0;
        uvs[p2 + 1] = 0;
      }

      if (colors) {
        if (colAttr) {
          colors[p3] = colAttr.getX(v);
          colors[p3 + 1] = colAttr.getY(v);
          colors[p3 + 2] = colAttr.getZ(v);
        } else {
          colors[p3] = 1;
          colors[p3 + 1] = 1;
          colors[p3 + 2] = 1;
        }
      }
    }

    if (g.index) {
      const srcIdx = g.index.array;
      for (let k = 0; k < srcIdx.length; k += 1) {
        indices[iOffset + k] = srcIdx[k] + vOffset;
      }
      iOffset += srcIdx.length;
    } else {
      for (let k = 0; k < vCount; k += 1) {
        indices[iOffset + k] = vOffset + k;
      }
      iOffset += vCount;
    }

    vOffset += vCount;
    if (disposeInputs) {
      g.dispose?.();
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
