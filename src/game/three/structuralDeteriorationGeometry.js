import * as THREE from 'three';

/**
 * Pure procedural 3D geometry primitives and damage-family emitters for
 * Prop #20 — Structural Concrete Deterioration (THE ABYSS Android).
 *
 * Implements all 13 authoritative concrete deterioration families:
 * - Walls (5): angular_slab_peel, formwork_seam_delamination, corner_shear_fracture,
 *   terraced_multi_depth_spall, multi_branch_crack_network
 * - Ceilings (4 across soffit/beam/rib): soffit_slab_delamination, beam_edge_spall,
 *   rib_shear_fracture, ceiling_branch_crack_network
 * - Floors (4): slab_expansion_joint_spall, floor_flake_pockmark,
 *   corridor_corner_impact_fracture, floor_settlement_crack
 */

export const MAX_WALL_PROTRUSION = 0.042;
export const MAX_FLOOR_CHIP_REACH = 0.135;
export const MAX_CEILING_SOFFIT_PROTRUSION = 0.032;
export const MAX_CEILING_BEAM_PROTRUSION = 0.026;
export const CEILING_MIN_CLEAR_HEIGHT = 3.01;
export const FLOOR_RELIEF_MIN_Y = 0.002;
export const FLOOR_RELIEF_MAX_Y = 0.014;
export const FLOOR_CRACK_Y = 0.0036;
export const WORLD_UV_SCALE = 0.25;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clampFloorY(y) {
  return clamp(y, FLOOR_RELIEF_MIN_Y, FLOOR_RELIEF_MAX_Y);
}

export function createGeometryAccumulator() {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
  };
}

export function createGeometryAccumulatorArray(count) {
  const n = Math.max(1, count || 1);
  return Array.from({ length: n }, () => createGeometryAccumulator());
}

export function finalizeAccumulatorGeometry(acc) {
  if (!acc || acc.positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(acc.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.colors, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function addTriangle(
  acc,
  ax,
  ay,
  az,
  bx,
  by,
  bz,
  cx,
  cy,
  cz,
  uvA,
  uvB,
  uvC,
  colA,
  colB,
  colC,
  outwardHint = null
) {
  let x1 = bx;
  let y1 = by;
  let z1 = bz;
  let x2 = cx;
  let y2 = cy;
  let z2 = cz;
  let u1 = uvB;
  let u2 = uvC;
  let c1 = colB;
  let c2 = colC;

  const ux = x1 - ax;
  const uy = y1 - ay;
  const uz = z1 - az;
  const vx = x2 - ax;
  const vy = y2 - ay;
  const vz = z2 - az;

  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8) return;
  nx /= len;
  ny /= len;
  nz /= len;

  if (outwardHint) {
    const dot = nx * outwardHint.x + ny * outwardHint.y + nz * outwardHint.z;
    if (dot < 0) {
      x1 = cx;
      y1 = cy;
      z1 = cz;
      x2 = bx;
      y2 = by;
      z2 = bz;
      u1 = uvC;
      u2 = uvB;
      c1 = colC;
      c2 = colB;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
  }

  acc.positions.push(ax, ay, az, x1, y1, z1, x2, y2, z2);
  acc.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  acc.uvs.push(uvA[0], uvA[1], u1[0], u1[1], u2[0], u2[1]);
  acc.colors.push(
    colA[0],
    colA[1],
    colA[2],
    c1[0],
    c1[1],
    c1[2],
    c2[0],
    c2[1],
    c2[2]
  );
}

export function addQuad(
  acc,
  p0,
  p1,
  p2,
  p3,
  uv0,
  uv1,
  uv2,
  uv3,
  c0,
  c1,
  c2,
  c3,
  outwardHint = null
) {
  addTriangle(
    acc,
    p0[0],
    p0[1],
    p0[2],
    p1[0],
    p1[1],
    p1[2],
    p2[0],
    p2[1],
    p2[2],
    uv0,
    uv1,
    uv2,
    c0,
    c1,
    c2,
    outwardHint
  );
  addTriangle(
    acc,
    p0[0],
    p0[1],
    p0[2],
    p2[0],
    p2[1],
    p2[2],
    p3[0],
    p3[1],
    p3[2],
    uv0,
    uv2,
    uv3,
    c0,
    c2,
    c3,
    outwardHint
  );
}

// ---------------------------------------------------------------------------
// Wall & Arbitrary Plane Coordinate Frames
// ---------------------------------------------------------------------------

export function toWallWorld(face, t, y, d) {
  const dc = clamp(d, 0.001, MAX_WALL_PROTRUSION);
  return [
    face.originX + face.tx * t + face.nx * dc,
    y,
    face.originZ + face.tz * t + face.nz * dc,
  ];
}

export function computeWallWorldUv(p, face) {
  const horiz = Math.abs(face.nx) > 0.5 ? p[2] : p[0];
  return [horiz * WORLD_UV_SCALE, p[1] * WORLD_UV_SCALE];
}

export function createPlaneFrame(ox, oy, oz, ux, uy, uz, vx, vy, vz, nx, ny, nz) {
  return { ox, oy, oz, ux, uy, uz, vx, vy, vz, nx, ny, nz };
}

export function toPlaneWorld(plane, u, v, d) {
  return [
    plane.ox + plane.ux * u + plane.vx * v + plane.nx * d,
    plane.oy + plane.uy * u + plane.vy * v + plane.ny * d,
    plane.oz + plane.uz * u + plane.vz * v + plane.nz * d,
  ];
}

export function computePlaneWorldUv(p, plane) {
  if (Math.abs(plane.ny) > 0.5) {
    return [p[0] * WORLD_UV_SCALE, p[2] * WORLD_UV_SCALE];
  }
  const horiz = Math.abs(plane.nx) > 0.5 ? p[2] : p[0];
  return [horiz * WORLD_UV_SCALE, p[1] * WORLD_UV_SCALE];
}

// ---------------------------------------------------------------------------
// 2D Polygon Utilities & Concave Ear-Clipping Triangulation
// ---------------------------------------------------------------------------

export function computePolygonArea2D(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.t * b.y - b.t * a.y;
  }
  return area * 0.5;
}

export function ensureCCW2D(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const cleaned = [];
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.t - prev.t, p.y - prev.y) > 1e-4) {
      cleaned.push({ t: p.t, y: p.y });
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first.t - last.t, first.y - last.y) <= 1e-4) {
      cleaned.pop();
    }
  }
  if (cleaned.length < 3) return [];
  if (computePolygonArea2D(cleaned) < 0) {
    cleaned.reverse();
  }
  return cleaned;
}

export function getPolygonBounds2D(pts) {
  let minT = Infinity;
  let maxT = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    if (p.t < minT) minT = p.t;
    if (p.t > maxT) maxT = p.t;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minT, maxT, minY, maxY };
}

export function fitPolygonInBounds(pts, minT, maxT, minY, maxY) {
  if (!pts || pts.length < 3) return [];
  const clipped = pts.map((p) => ({
    t: clamp(p.t, minT, maxT),
    y: clamp(p.y, minY, maxY),
  }));
  return ensureCCW2D(clipped);
}

function pointInTri2D(px, py, ax, ay, bx, by, cx, cy) {
  const c1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const c2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  const c3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
}

export function triangulatePolygon2D(pts) {
  const poly = ensureCCW2D(pts);
  if (poly.length < 3) return [];
  if (poly.length === 3) return [[0, 1, 2]];

  const indices = poly.map((_, i) => i);
  const tris = [];
  let guard = 0;
  const maxGuard = poly.length * poly.length * 2;

  while (indices.length > 3 && guard < maxGuard) {
    guard += 1;
    let earFound = false;
    const len = indices.length;
    for (let i = 0; i < len; i += 1) {
      const iPrev = indices[(i - 1 + len) % len];
      const iCurr = indices[i];
      const iNext = indices[(i + 1) % len];
      const a = poly[iPrev];
      const b = poly[iCurr];
      const c = poly[iNext];
      const cross = (b.t - a.t) * (c.y - a.y) - (b.y - a.y) * (c.t - a.t);
      if (cross <= 1e-7) continue;

      let containsOther = false;
      for (let j = 0; j < len; j += 1) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        const p = poly[idx];
        if (pointInTri2D(p.t, p.y, a.t, a.y, b.t, b.y, c.t, c.y)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        tris.push([iPrev, iCurr, iNext]);
        indices.splice(i, 1);
        earFound = true;
        break;
      }
    }
    if (!earFound) {
      tris.push([indices[0], indices[1], indices[2]]);
      indices.splice(1, 1);
    }
  }
  if (indices.length === 3) {
    tris.push([indices[0], indices[1], indices[2]]);
  }
  return tris;
}

export function buildAngularBreakoutPolygon(
  rng,
  centerT,
  centerY,
  halfW,
  halfH,
  tiltAngle = 0,
  opts = {}
) {
  const mode = opts.mode || 'notched_slab';
  const cosA = Math.cos(tiltAngle);
  const sinA = Math.sin(tiltAngle);
  const rot = (x, y) => ({
    t: centerT + x * cosA - y * sinA,
    y: centerY + x * sinA + y * cosA,
  });

  if (mode === 'notched_slab') {
    const pts = [];
    const topL = rot(-halfW * (0.72 + rng() * 0.34), halfH * (0.68 + rng() * 0.34));
    const topM = rot(halfW * (-0.25 + rng() * 0.55), halfH * (0.82 + rng() * 0.25));
    const topR = rot(halfW * (0.68 + rng() * 0.38), halfH * (0.58 + rng() * 0.38));
    const midR = rot(halfW * (0.74 + rng() * 0.34), halfH * (-0.15 + rng() * 0.38));
    const botR = rot(halfW * (0.58 + rng() * 0.42), -halfH * (0.66 + rng() * 0.36));
    const botM = rot(halfW * (-0.28 + rng() * 0.56), -halfH * (0.78 + rng() * 0.28));
    const botL = rot(-halfW * (0.66 + rng() * 0.38), -halfH * (0.58 + rng() * 0.38));
    const midL = rot(-halfW * (0.78 + rng() * 0.28), halfH * (-0.25 + rng() * 0.42));

    const notchIdx = Math.floor(rng() * 4);
    const raw = [botL, botM, botR, midR, topR, topM, topL, midL];
    for (let i = 0; i < raw.length; i += 1) {
      pts.push(raw[i]);
      if (i === notchIdx * 2 + 1) {
        const next = raw[(i + 1) % raw.length];
        const mx = (raw[i].t + next.t) * 0.5;
        const my = (raw[i].y + next.y) * 0.5;
        pts.push({
          t: lerp(mx, centerT, 0.26 + rng() * 0.24),
          y: lerp(my, centerY, 0.26 + rng() * 0.24),
        });
      }
    }
    return ensureCCW2D(pts);
  }

  // Sheared irregular polygon (7..10 angular fracture nodes)
  const count = 7 + Math.floor(rng() * 4);
  const angles = [];
  for (let i = 0; i < count; i += 1) {
    const base = (i / count) * Math.PI * 2;
    angles.push(base + (rng() - 0.5) * (Math.PI / count) * 0.82);
  }
  angles.sort((a, b) => a - b);

  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const a = angles[i];
    const isNotch = i % 3 === 1 && rng() < 0.48;
    const radMul = isNotch ? 0.54 + rng() * 0.24 : 0.78 + rng() * 0.38;
    const lx = Math.cos(a) * halfW * radMul;
    const ly = Math.sin(a) * halfH * radMul;
    pts.push(rot(lx, ly));
  }
  return ensureCCW2D(pts);
}

export function buildCornerShearWedgePolygon(
  rng,
  anchorT,
  anchorY,
  dirSignT,
  dirSignY,
  width,
  height,
  mode = 'l_step'
) {
  const sT = dirSignT >= 0 ? 1 : -1;
  const sY = dirSignY >= 0 ? 1 : -1;
  const pts = [{ t: anchorT, y: anchorY }];

  if (mode === 'l_step') {
    pts.push({ t: anchorT + sT * width * (0.9 + rng() * 0.14), y: anchorY + sY * height * 0.04 });
    pts.push({
      t: anchorT + sT * width * (0.82 + rng() * 0.12),
      y: anchorY + sY * height * (0.34 + rng() * 0.16),
    });
    pts.push({
      t: anchorT + sT * width * (0.42 + rng() * 0.16),
      y: anchorY + sY * height * (0.44 + rng() * 0.14),
    });
    pts.push({
      t: anchorT + sT * width * (0.34 + rng() * 0.14),
      y: anchorY + sY * height * (0.82 + rng() * 0.16),
    });
    pts.push({ t: anchorT + sT * width * 0.05, y: anchorY + sY * height * (0.92 + rng() * 0.12) });
  } else if (mode === 'diagonal_wedge') {
    pts.push({ t: anchorT + sT * width * (0.94 + rng() * 0.1), y: anchorY + sY * height * 0.03 });
    pts.push({
      t: anchorT + sT * width * (0.64 + rng() * 0.16),
      y: anchorY + sY * height * (0.38 + rng() * 0.16),
    });
    pts.push({
      t: anchorT + sT * width * (0.34 + rng() * 0.16),
      y: anchorY + sY * height * (0.68 + rng() * 0.14),
    });
    pts.push({ t: anchorT + sT * width * 0.04, y: anchorY + sY * height * (0.94 + rng() * 0.1) });
  } else {
    pts.push({ t: anchorT + sT * width * (0.76 + rng() * 0.16), y: anchorY + sY * height * 0.04 });
    pts.push({
      t: anchorT + sT * width * (0.58 + rng() * 0.18),
      y: anchorY + sY * height * (0.46 + rng() * 0.18),
    });
    pts.push({
      t: anchorT + sT * width * (0.48 + rng() * 0.16),
      y: anchorY + sY * height * (0.84 + rng() * 0.12),
    });
    pts.push({ t: anchorT + sT * width * 0.06, y: anchorY + sY * height * (0.96 + rng() * 0.08) });
  }

  return ensureCCW2D(pts);
}

export function buildEccentricContainedPolygon(
  outerPoly,
  rng,
  focalFracT = 0.45,
  focalFracY = 0.45,
  minScale = 0.44,
  maxScale = 0.74
) {
  const bb = getPolygonBounds2D(outerPoly);
  const anchor = {
    t: lerp(bb.minT, bb.maxT, clamp(focalFracT, 0.2, 0.8)),
    y: lerp(bb.minY, bb.maxY, clamp(focalFracY, 0.2, 0.8)),
  };
  const inner = outerPoly.map((p) => {
    const s = lerp(minScale, maxScale, rng());
    return {
      t: lerp(anchor.t, p.t, s),
      y: lerp(anchor.y, p.y, s),
    };
  });
  return { anchor, inner };
}

// ---------------------------------------------------------------------------
// Wall & Plane Surface / Ring / Nodule / Rebar / Chip Emitters
// ---------------------------------------------------------------------------

export function emitPolygonSurface(
  acc,
  poly,
  face,
  depthCenter,
  depthEdge,
  centerColor,
  edgeColor
) {
  const ccw = ensureCCW2D(poly);
  if (ccw.length < 3) return;
  const tris = triangulatePolygon2D(ccw);
  const outHint = { x: face.nx, y: 0, z: face.nz };
  const worldPts = ccw.map((p) => toWallWorld(face, p.t, p.y, depthCenter));
  const uvs = worldPts.map((wp) => computeWallWorldUv(wp, face));
  const col = centerColor || [0.7, 0.72, 0.76];

  for (let i = 0; i < tris.length; i += 1) {
    const [a, b, c] = tris[i];
    addTriangle(
      acc,
      worldPts[a][0],
      worldPts[a][1],
      worldPts[a][2],
      worldPts[b][0],
      worldPts[b][1],
      worldPts[b][2],
      worldPts[c][0],
      worldPts[c][1],
      worldPts[c][2],
      uvs[a],
      uvs[b],
      uvs[c],
      col,
      col,
      col,
      outHint
    );
  }

  if (typeof depthEdge === 'number' && Math.abs(depthEdge - depthCenter) > 1e-4) {
    const skirtCol = edgeColor || col;
    for (let i = 0; i < ccw.length; i += 1) {
      const iNext = (i + 1) % ccw.length;
      const p0 = worldPts[i];
      const p1 = worldPts[iNext];
      const p2 = toWallWorld(face, ccw[iNext].t, ccw[iNext].y, depthEdge);
      const p3 = toWallWorld(face, ccw[i].t, ccw[i].y, depthEdge);
      addQuad(
        acc,
        p0,
        p1,
        p2,
        p3,
        computeWallWorldUv(p0, face),
        computeWallWorldUv(p1, face),
        computeWallWorldUv(p2, face),
        computeWallWorldUv(p3, face),
        col,
        col,
        skirtCol,
        skirtCol,
        outHint
      );
    }
  }
}

export function emitPolygonRingBridge(
  acc,
  outerPoly,
  innerPoly,
  face,
  outerDepths,
  innerDepths,
  outerColor,
  innerColor
) {
  if (!outerPoly || !innerPoly || outerPoly.length !== innerPoly.length || outerPoly.length < 3) {
    return;
  }
  const outHint = { x: face.nx, y: 0, z: face.nz };
  const n = outerPoly.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const dO0 = Array.isArray(outerDepths) ? outerDepths[i] : outerDepths;
    const dO1 = Array.isArray(outerDepths) ? outerDepths[j] : outerDepths;
    const dI0 = Array.isArray(innerDepths) ? innerDepths[i] : innerDepths;
    const dI1 = Array.isArray(innerDepths) ? innerDepths[j] : innerDepths;
    const p0 = toWallWorld(face, outerPoly[i].t, outerPoly[i].y, dO0);
    const p1 = toWallWorld(face, outerPoly[j].t, outerPoly[j].y, dO1);
    const p2 = toWallWorld(face, innerPoly[j].t, innerPoly[j].y, dI1);
    const p3 = toWallWorld(face, innerPoly[i].t, innerPoly[i].y, dI0);
    addQuad(
      acc,
      p0,
      p1,
      p2,
      p3,
      computeWallWorldUv(p0, face),
      computeWallWorldUv(p1, face),
      computeWallWorldUv(p2, face),
      computeWallWorldUv(p3, face),
      outerColor,
      outerColor,
      innerColor,
      innerColor,
      outHint
    );
  }
}

export function emitPlanePolygonSurface(
  acc,
  poly,
  plane,
  depthCenter,
  depthEdge,
  centerColor,
  edgeColor
) {
  const ccw = ensureCCW2D(poly);
  if (ccw.length < 3) return;
  const tris = triangulatePolygon2D(ccw);
  const outHint = { x: plane.nx, y: plane.ny, z: plane.nz };
  const worldPts = ccw.map((p) => toPlaneWorld(plane, p.t, p.y, depthCenter));
  const uvs = worldPts.map((wp) => computePlaneWorldUv(wp, plane));
  const col = centerColor || [0.65, 0.68, 0.73];

  for (let i = 0; i < tris.length; i += 1) {
    const [a, b, c] = tris[i];
    addTriangle(
      acc,
      worldPts[a][0],
      worldPts[a][1],
      worldPts[a][2],
      worldPts[b][0],
      worldPts[b][1],
      worldPts[b][2],
      worldPts[c][0],
      worldPts[c][1],
      worldPts[c][2],
      uvs[a],
      uvs[b],
      uvs[c],
      col,
      col,
      col,
      outHint
    );
  }

  if (typeof depthEdge === 'number' && Math.abs(depthEdge - depthCenter) > 1e-4) {
    const skirtCol = edgeColor || col;
    for (let i = 0; i < ccw.length; i += 1) {
      const iNext = (i + 1) % ccw.length;
      const p0 = worldPts[i];
      const p1 = worldPts[iNext];
      const p2 = toPlaneWorld(plane, ccw[iNext].t, ccw[iNext].y, depthEdge);
      const p3 = toPlaneWorld(plane, ccw[i].t, ccw[i].y, depthEdge);
      addQuad(
        acc,
        p0,
        p1,
        p2,
        p3,
        computePlaneWorldUv(p0, plane),
        computePlaneWorldUv(p1, plane),
        computePlaneWorldUv(p2, plane),
        computePlaneWorldUv(p3, plane),
        col,
        col,
        skirtCol,
        skirtCol,
        outHint
      );
    }
  }
}

export function emitPlanePolygonRingBridge(
  acc,
  outerPoly,
  innerPoly,
  plane,
  outerDepths,
  innerDepths,
  outerColor,
  innerColor
) {
  if (!outerPoly || !innerPoly || outerPoly.length !== innerPoly.length || outerPoly.length < 3) {
    return;
  }
  const outHint = { x: plane.nx, y: plane.ny, z: plane.nz };
  const n = outerPoly.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const dO0 = Array.isArray(outerDepths) ? outerDepths[i] : outerDepths;
    const dO1 = Array.isArray(outerDepths) ? outerDepths[j] : outerDepths;
    const dI0 = Array.isArray(innerDepths) ? innerDepths[i] : innerDepths;
    const dI1 = Array.isArray(innerDepths) ? innerDepths[j] : innerDepths;
    const p0 = toPlaneWorld(plane, outerPoly[i].t, outerPoly[i].y, dO0);
    const p1 = toPlaneWorld(plane, outerPoly[j].t, outerPoly[j].y, dO1);
    const p2 = toPlaneWorld(plane, innerPoly[j].t, innerPoly[j].y, dI1);
    const p3 = toPlaneWorld(plane, innerPoly[i].t, innerPoly[i].y, dI0);
    addQuad(
      acc,
      p0,
      p1,
      p2,
      p3,
      computePlaneWorldUv(p0, plane),
      computePlaneWorldUv(p1, plane),
      computePlaneWorldUv(p2, plane),
      computePlaneWorldUv(p3, plane),
      outerColor,
      outerColor,
      innerColor,
      innerColor,
      outHint
    );
  }
}

export function emitAggregateNodules(
  acc,
  centerT,
  centerY,
  spanT,
  spanY,
  baseDepth,
  peakDepth,
  face,
  rng,
  count = 3
) {
  let emitted = 0;
  const outHint = { x: face.nx, y: 0, z: face.nz };
  for (let i = 0; i < count; i += 1) {
    const nt = centerT + (rng() - 0.5) * spanT * 0.68;
    const ny = centerY + (rng() - 0.5) * spanY * 0.68;
    const rad = clamp(0.014 + rng() * 0.022, 0.012, Math.min(spanT, spanY) * 0.3);
    const dPeak = clamp(lerp(baseDepth + 0.004, peakDepth, rng()), 0.004, MAX_WALL_PROTRUSION);
    const apex = toWallWorld(face, nt + (rng() - 0.5) * rad * 0.3, ny + (rng() - 0.5) * rad * 0.3, dPeak);
    const shade = 0.56 + rng() * 0.24;
    const cApex = [shade * 1.1, shade * 1.12, shade * 1.16];
    const cBase = [shade * 0.72, shade * 0.75, shade * 0.8];
    const sides = 4;
    const ring = [];
    const rot = rng() * Math.PI * 2;
    for (let s = 0; s < sides; s += 1) {
      const a = rot + (s / sides) * Math.PI * 2;
      const r = rad * (0.76 + rng() * 0.42);
      ring.push(toWallWorld(face, nt + Math.cos(a) * r, ny + Math.sin(a) * r, baseDepth));
    }
    for (let s = 0; s < sides; s += 1) {
      const a = ring[s];
      const b = ring[(s + 1) % sides];
      addTriangle(
        acc,
        a[0],
        a[1],
        a[2],
        b[0],
        b[1],
        b[2],
        apex[0],
        apex[1],
        apex[2],
        computeWallWorldUv(a, face),
        computeWallWorldUv(b, face),
        computeWallWorldUv(apex, face),
        cBase,
        cBase,
        cApex,
        outHint
      );
    }
    emitted += 1;
  }
  return emitted;
}

export function emitPlaneAggregateNodules(
  acc,
  centerU,
  centerV,
  spanU,
  spanV,
  baseDepth,
  peakDepth,
  plane,
  rng,
  count = 2,
  isFloor = false
) {
  let emitted = 0;
  const outHint = { x: plane.nx, y: plane.ny, z: plane.nz };
  for (let i = 0; i < count; i += 1) {
    const nu = centerU + (rng() - 0.5) * spanU * 0.65;
    const nv = centerV + (rng() - 0.5) * spanV * 0.65;
    const rad = clamp(0.012 + rng() * 0.018, 0.01, Math.min(spanU, spanV) * 0.3);
    const rawPeak = lerp(baseDepth + 0.0025, peakDepth, rng());
    const dPeak = isFloor ? clampFloorY(rawPeak) : clamp(rawPeak, 0.004, MAX_CEILING_SOFFIT_PROTRUSION);
    const dBase = isFloor ? clampFloorY(baseDepth) : baseDepth;
    const apex = toPlaneWorld(plane, nu, nv, dPeak);
    const shade = 0.54 + rng() * 0.22;
    const cApex = [shade * 1.1, shade * 1.12, shade * 1.16];
    const cBase = [shade * 0.72, shade * 0.75, shade * 0.8];
    const sides = 4;
    const ring = [];
    const rot = rng() * Math.PI * 2;
    for (let s = 0; s < sides; s += 1) {
      const a = rot + (s / sides) * Math.PI * 2;
      const r = rad * (0.78 + rng() * 0.36);
      ring.push(toPlaneWorld(plane, nu + Math.cos(a) * r, nv + Math.sin(a) * r, dBase));
    }
    for (let s = 0; s < sides; s += 1) {
      const a = ring[s];
      const b = ring[(s + 1) % sides];
      addTriangle(
        acc,
        a[0],
        a[1],
        a[2],
        b[0],
        b[1],
        b[2],
        apex[0],
        apex[1],
        apex[2],
        computePlaneWorldUv(a, plane),
        computePlaneWorldUv(b, plane),
        computePlaneWorldUv(apex, plane),
        cBase,
        cBase,
        cApex,
        outHint
      );
    }
    emitted += 1;
  }
  return emitted;
}

export function emitRebarSegment(acc, pStart, pEnd, radius = 0.01, sides = 5) {
  const dx = pEnd[0] - pStart[0];
  const dy = pEnd[1] - pStart[1];
  const dz = pEnd[2] - pStart[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;

  const ax = dx / len;
  const ay = dy / len;
  const az = dz / len;

  // Orthonormal basis around rod axis
  let ux = Math.abs(ay) < 0.9 ? 0 : 1;
  let uy = Math.abs(ay) < 0.9 ? 1 : 0;
  let uz = 0;
  let bx = ay * uz - az * uy;
  let by = az * ux - ax * uz;
  let bz = ax * uy - ay * ux;
  const bLen = Math.hypot(bx, by, bz) || 1;
  bx /= bLen;
  by /= bLen;
  bz /= bLen;
  const cx = by * az - bz * ay;
  const cy = bz * ax - bx * az;
  const cz = bx * ay - by * ax;

  const ring0 = [];
  const ring1 = [];
  for (let s = 0; s < sides; s += 1) {
    const a = (s / sides) * Math.PI * 2;
    const ca = Math.cos(a) * radius;
    const sa = Math.sin(a) * radius;
    const ox = bx * ca + cx * sa;
    const oy = by * ca + cy * sa;
    const oz = bz * ca + cz * sa;
    ring0.push([pStart[0] + ox, pStart[1] + oy, pStart[2] + oz]);
    ring1.push([pEnd[0] + ox, pEnd[1] + oy, pEnd[2] + oz]);
  }

  const colA = [0.95, 0.86, 0.8];
  const colB = [0.76, 0.68, 0.62];
  for (let s = 0; s < sides; s += 1) {
    const sn = (s + 1) % sides;
    const a0 = ring0[s];
    const b0 = ring0[sn];
    const b1 = ring1[sn];
    const a1 = ring1[s];
    const midX = (a0[0] + b0[0] + b1[0] + a1[0]) * 0.25;
    const midY = (a0[1] + b0[1] + b1[1] + a1[1]) * 0.25;
    const midZ = (a0[2] + b0[2] + b1[2] + a1[2]) * 0.25;
    const cMidX = (pStart[0] + pEnd[0]) * 0.5;
    const cMidY = (pStart[1] + pEnd[1]) * 0.5;
    const cMidZ = (pStart[2] + pEnd[2]) * 0.5;
    const outHint = { x: midX - cMidX, y: midY - cMidY, z: midZ - cMidZ };
    const u0 = s / sides;
    const u1 = (s + 1) / sides;
    addQuad(
      acc,
      a0,
      b0,
      b1,
      a1,
      [u0, 0],
      [u1, 0],
      [u1, len * 3],
      [u0, len * 3],
      colA,
      colB,
      colB,
      colA,
      outHint
    );
  }
}

export function emitGroundedWallFootChip(acc, face, tPos, rng, baseTone, sizeScale = 1) {
  const reach = clamp((0.048 + rng() * 0.068) * sizeScale, 0.032, MAX_FLOOR_CHIP_REACH);
  const halfW = clamp((0.024 + rng() * 0.032) * sizeScale, 0.018, 0.064);
  const height = clamp((0.018 + rng() * 0.024) * sizeScale, 0.014, 0.048);
  const distOut = clamp(0.024 + rng() * (reach - 0.024), 0.024, MAX_FLOOR_CHIP_REACH - halfW * 0.35);

  const cx = face.originX + face.tx * tPos + face.nx * distOut;
  const cz = face.originZ + face.tz * tPos + face.nz * distOut;
  const yaw = rng() * Math.PI * 2;
  const sides = 4;
  const basePts = [];
  for (let i = 0; i < sides; i += 1) {
    const a = yaw + (i / sides) * Math.PI * 2 + (rng() - 0.5) * 0.32;
    const rx = halfW * (0.65 + rng() * 0.55);
    const rz = halfW * (0.65 + rng() * 0.55);
    const wx = cx + Math.cos(a) * rx;
    const wz = cz + Math.sin(a) * rz;
    basePts.push([wx, 0.002, wz]);
  }
  const apex = [cx + (rng() - 0.5) * halfW * 0.3, height, cz + (rng() - 0.5) * halfW * 0.3];
  const colTop = [baseTone[0] * 1.04, baseTone[1] * 1.03, baseTone[2] * 1.01];
  const colBot = [baseTone[0] * 0.72, baseTone[1] * 0.74, baseTone[2] * 0.78];

  for (let i = 0; i < sides; i += 1) {
    const a = basePts[i];
    const b = basePts[(i + 1) % sides];
    const outHint = {
      x: (a[0] + b[0]) * 0.5 - cx,
      y: 0.6,
      z: (a[2] + b[2]) * 0.5 - cz,
    };
    addTriangle(
      acc,
      a[0],
      a[1],
      a[2],
      b[0],
      b[1],
      b[2],
      apex[0],
      apex[1],
      apex[2],
      [a[0] * WORLD_UV_SCALE, a[2] * WORLD_UV_SCALE],
      [b[0] * WORLD_UV_SCALE, b[2] * WORLD_UV_SCALE],
      [apex[0] * WORLD_UV_SCALE, apex[2] * WORLD_UV_SCALE],
      colBot,
      colBot,
      colTop,
      outHint
    );
  }
  return 1;
}

// ---------------------------------------------------------------------------
// Crack Path Emitters (Wall, Ceiling Plane, Floor Plane)
// ---------------------------------------------------------------------------

export function emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, spec) {
  const {
    startT,
    startY,
    angle,
    segments = 6,
    stepLenMin = 0.07,
    stepLenMax = 0.16,
    baseHalfW = 0.01,
    minT,
    maxT,
    minY,
    maxY,
    kinkStrength = 0.78,
    chipProbability = 0.25,
    interruptionChance = 0.08,
  } = spec;

  const outHint = { x: face.nx, y: 0, z: face.nz };
  const pts = [{ t: clamp(startT, minT, maxT), y: clamp(startY, minY, maxY) }];
  let curT = pts[0].t;
  let curY = pts[0].y;
  let curAng = angle;

  for (let s = 0; s < segments; s += 1) {
    curAng += (rng() - 0.5) * kinkStrength;
    const step = lerp(stepLenMin, stepLenMax, rng());
    const nt = clamp(curT + Math.cos(curAng) * step, minT, maxT);
    const ny = clamp(curY + Math.sin(curAng) * step, minY, maxY);
    if (Math.hypot(nt - curT, ny - curY) < 0.025) break;
    curT = nt;
    curY = ny;
    pts.push({ t: curT, y: curY });
  }

  if (pts.length < 2) return pts;

  const crackCol = [0.46, 0.5, 0.56];
  const lipCol = [baseTone[0] * 1.05, baseTone[1] * 1.04, baseTone[2] * 1.02];

  for (let i = 0; i < pts.length - 1; i += 1) {
    if (i > 0 && i < pts.length - 2 && rng() < interruptionChance) continue;
    const a = pts[i];
    const b = pts[i + 1];
    const dt = b.t - a.t;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dt, dy);
    if (segLen < 1e-4) continue;
    const pt = -dy / segLen;
    const py = dt / segLen;

    const fracA = 1 - (i / pts.length) * 0.7;
    const fracB = 1 - ((i + 1) / pts.length) * 0.7;
    const hwA = Math.max(0.0028, baseHalfW * fracA * (0.75 + rng() * 0.45));
    const hwB = Math.max(0.0022, baseHalfW * fracB * (0.75 + rng() * 0.45));

    const p0 = toWallWorld(face, a.t + pt * hwA, a.y + py * hwA, 0.0072);
    const p1 = toWallWorld(face, b.t + pt * hwB, b.y + py * hwB, 0.0072);
    const p2 = toWallWorld(face, b.t - pt * hwB, b.y - py * hwB, 0.0072);
    const p3 = toWallWorld(face, a.t - pt * hwA, a.y - py * hwA, 0.0072);
    addQuad(
      crackAcc,
      p0,
      p1,
      p2,
      p3,
      computeWallWorldUv(p0, face),
      computeWallWorldUv(p1, face),
      computeWallWorldUv(p2, face),
      computeWallWorldUv(p3, face),
      crackCol,
      crackCol,
      crackCol,
      crackCol,
      outHint
    );

    // Chipped concrete lip flakes along wider crack segments
    if (spallAcc && rng() < chipProbability) {
      const side = rng() < 0.5 ? 1 : -1;
      const midT = (a.t + b.t) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const chipW = hwA * (2.4 + rng() * 2.1);
      const q0 = toWallWorld(face, a.t + pt * hwA * side, a.y + py * hwA * side, 0.0095);
      const q1 = toWallWorld(face, b.t + pt * hwB * side, b.y + py * hwB * side, 0.0095);
      const q2 = toWallWorld(
        face,
        clamp(midT + pt * chipW * side, minT, maxT),
        clamp(midY + py * chipW * side, minY, maxY),
        0.003
      );
      addTriangle(
        spallAcc,
        q0[0],
        q0[1],
        q0[2],
        q1[0],
        q1[1],
        q1[2],
        q2[0],
        q2[1],
        q2[2],
        computeWallWorldUv(q0, face),
        computeWallWorldUv(q1, face),
        computeWallWorldUv(q2, face),
        lipCol,
        lipCol,
        baseTone,
        outHint
      );
    }
  }

  return pts;
}

export function emitPlaneCrackPath(
  crackAcc,
  spallAcc,
  plane,
  rng,
  baseTone,
  spec,
  isFloor = false
) {
  const {
    startU,
    startV,
    angle,
    segments = 5,
    stepLenMin = 0.055,
    stepLenMax = 0.135,
    baseHalfW = 0.008,
    minU,
    maxU,
    minV,
    maxV,
    kinkStrength = 0.78,
    chipProbability = 0.22,
    interruptionChance = 0.08,
  } = spec;

  const outHint = { x: plane.nx, y: plane.ny, z: plane.nz };
  const pts = [{ t: clamp(startU, minU, maxU), y: clamp(startV, minV, maxV) }];
  let curU = pts[0].t;
  let curV = pts[0].y;
  let curAng = angle;

  for (let s = 0; s < segments; s += 1) {
    curAng += (rng() - 0.5) * kinkStrength;
    const step = lerp(stepLenMin, stepLenMax, rng());
    const nu = clamp(curU + Math.cos(curAng) * step, minU, maxU);
    const nv = clamp(curV + Math.sin(curAng) * step, minV, maxV);
    if (Math.hypot(nu - curU, nv - curV) < 0.02) break;
    curU = nu;
    curV = nv;
    pts.push({ t: curU, y: curV });
  }

  if (pts.length < 2) return pts;

  const crackDepth = isFloor ? FLOOR_CRACK_Y : 0.0062;
  const chipPeakDepth = isFloor ? clampFloorY(0.0072) : 0.009;
  const chipOuterDepth = isFloor ? FLOOR_RELIEF_MIN_Y : 0.0025;
  const crackCol = [0.46, 0.5, 0.56];
  const lipCol = [baseTone[0] * 1.04, baseTone[1] * 1.03, baseTone[2] * 1.01];

  for (let i = 0; i < pts.length - 1; i += 1) {
    if (i > 0 && i < pts.length - 2 && rng() < interruptionChance) continue;
    const a = pts[i];
    const b = pts[i + 1];
    const du = b.t - a.t;
    const dv = b.y - a.y;
    const segLen = Math.hypot(du, dv);
    if (segLen < 1e-4) continue;
    const pu = -dv / segLen;
    const pv = du / segLen;

    const fracA = 1 - (i / pts.length) * 0.68;
    const fracB = 1 - ((i + 1) / pts.length) * 0.68;
    const hwA = Math.max(0.0024, baseHalfW * fracA * (0.76 + rng() * 0.44));
    const hwB = Math.max(0.002, baseHalfW * fracB * (0.76 + rng() * 0.44));

    const p0 = toPlaneWorld(plane, a.t + pu * hwA, a.y + pv * hwA, crackDepth);
    const p1 = toPlaneWorld(plane, b.t + pu * hwB, b.y + pv * hwB, crackDepth);
    const p2 = toPlaneWorld(plane, b.t - pu * hwB, b.y - pv * hwB, crackDepth);
    const p3 = toPlaneWorld(plane, a.t - pu * hwA, a.y - pv * hwA, crackDepth);
    addQuad(
      crackAcc,
      p0,
      p1,
      p2,
      p3,
      computePlaneWorldUv(p0, plane),
      computePlaneWorldUv(p1, plane),
      computePlaneWorldUv(p2, plane),
      computePlaneWorldUv(p3, plane),
      crackCol,
      crackCol,
      crackCol,
      crackCol,
      outHint
    );

    if (spallAcc && rng() < chipProbability) {
      const side = rng() < 0.5 ? 1 : -1;
      const midU = (a.t + b.t) * 0.5;
      const midV = (a.y + b.y) * 0.5;
      const chipW = hwA * (2.2 + rng() * 1.9);
      const q0 = toPlaneWorld(plane, a.t + pu * hwA * side, a.y + pv * hwA * side, chipPeakDepth);
      const q1 = toPlaneWorld(plane, b.t + pu * hwB * side, b.y + pv * hwB * side, chipPeakDepth);
      const q2 = toPlaneWorld(
        plane,
        clamp(midU + pu * chipW * side, minU, maxU),
        clamp(midV + pv * chipW * side, minV, maxV),
        chipOuterDepth
      );
      addTriangle(
        spallAcc,
        q0[0],
        q0[1],
        q0[2],
        q1[0],
        q1[1],
        q1[2],
        q2[0],
        q2[1],
        q2[2],
        computePlaneWorldUv(q0, plane),
        computePlaneWorldUv(q1, plane),
        computePlaneWorldUv(q2, plane),
        lipCol,
        lipCol,
        baseTone,
        outHint
      );
    }
  }

  return pts;
}

// ===========================================================================
// STAGE 1: WALL DAMAGE FAMILY EMITTERS (5 FAMILIES)
// ===========================================================================

/**
 * Wall Family 1: Angular Slab Peel & Delamination
 */
export function emitWallAngularSlabPeel(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  face,
  rng,
  baseTone,
  spec
) {
  const { centerT, centerY, halfW, halfH, tiltAngle, minT, maxT, minY, maxY, includeRebar, nearFloor } = spec;
  const rawOuter = buildAngularBreakoutPolygon(rng, centerT, centerY, halfW, halfH, tiltAngle, {
    mode: rng() < 0.56 ? 'notched_slab' : 'sheared_poly',
  });
  const outerPoly = fitPolygonInBounds(rawOuter, minT, maxT, minY, maxY);
  if (outerPoly.length < 4) return { nodules: 0, rods: 0, chips: 0 };

  const rimTone = [baseTone[0] * 1.07, baseTone[1] * 1.06, baseTone[2] * 1.03];
  const shelfTone = [baseTone[0] * 0.72, baseTone[1] * 0.75, baseTone[2] * 0.8];
  const coreTone = [0.58, 0.62, 0.68];

  const { inner: midPoly } = buildEccentricContainedPolygon(
    outerPoly,
    rng,
    0.28 + rng() * 0.44,
    0.28 + rng() * 0.44,
    0.58,
    0.82
  );
  const { inner: corePoly } = buildEccentricContainedPolygon(
    midPoly,
    rng,
    0.32 + rng() * 0.36,
    0.32 + rng() * 0.36,
    0.38,
    0.68
  );

  const midValid = ensureCCW2D(midPoly);
  const coreValid = ensureCCW2D(corePoly);
  let nodules = 0;
  let rods = 0;
  let chips = 0;

  const dOuter = outerPoly.map(() => 0.0028);
  const dRidge = outerPoly.map(() => clamp(0.017 + rng() * 0.016, 0.014, MAX_WALL_PROTRUSION * 0.88));
  const dCoreEdge = outerPoly.map(() => 0.0068 + rng() * 0.0028);
  const dCoreFloor = 0.0052;

  if (midValid.length === outerPoly.length && coreValid.length === midPoly.length) {
    emitPolygonRingBridge(spallAcc, outerPoly, midValid, face, dOuter, dRidge, shelfTone, rimTone);
    emitPolygonRingBridge(spallAcc, midValid, coreValid, face, dRidge, dCoreEdge, rimTone, shelfTone);
    emitPolygonSurface(cavityAcc, coreValid, face, dCoreFloor, null, coreTone, shelfTone);

    const bb = getPolygonBounds2D(coreValid);
    const cW = Math.max(0.08, bb.maxT - bb.minT);
    const cH = Math.max(0.08, bb.maxY - bb.minY);
    const cT = (bb.minT + bb.maxT) * 0.5;
    const cY = (bb.minY + bb.maxY) * 0.5;
    nodules += emitAggregateNodules(
      cavityAcc,
      cT,
      cY,
      cW,
      cH,
      dCoreFloor + 0.001,
      dCoreFloor + 0.014,
      face,
      rng,
      2 + Math.floor(rng() * 3)
    );

    if (includeRebar && rebarAcc && cW > 0.16 && cH > 0.16) {
      const verticalBars = cH >= cW ? rng() < 0.72 : rng() < 0.34;
      const barCount = 2 + (rng() < 0.4 ? 1 : 0);
      const bowD = clamp(0.019 + rng() * 0.012, 0.016, MAX_WALL_PROTRUSION * 0.86);
      for (let b = 0; b < barCount; b += 1) {
        const frac = barCount === 1 ? 0 : (b / (barCount - 1) - 0.5) * 0.7;
        if (verticalBars) {
          const tBar = clamp(cT + frac * cW * 0.62, minT + 0.04, maxT - 0.04);
          const y0 = clamp(bb.minY + 0.02, minY + 0.02, maxY - 0.02);
          const y1 = clamp(bb.maxY - 0.02, minY + 0.02, maxY - 0.02);
          if (y1 - y0 > 0.12) {
            const yM = lerp(y0, y1, 0.36 + rng() * 0.28);
            emitRebarSegment(rebarAcc, toWallWorld(face, tBar, y0, dCoreFloor + 0.002), toWallWorld(face, tBar, yM, bowD), 0.0095, 5);
            emitRebarSegment(rebarAcc, toWallWorld(face, tBar, yM, bowD), toWallWorld(face, tBar, y1, dCoreFloor + 0.002), 0.0095, 5);
            rods += 1;
          }
        } else {
          const yBar = clamp(cY + frac * cH * 0.62, minY + 0.04, maxY - 0.04);
          const t0 = clamp(bb.minT + 0.02, minT + 0.02, maxT - 0.02);
          const t1 = clamp(bb.maxT - 0.02, minT + 0.02, maxT - 0.02);
          if (t1 - t0 > 0.12) {
            const tM = lerp(t0, t1, 0.36 + rng() * 0.28);
            emitRebarSegment(rebarAcc, toWallWorld(face, t0, yBar, dCoreFloor + 0.002), toWallWorld(face, tM, yBar, bowD), 0.0095, 5);
            emitRebarSegment(rebarAcc, toWallWorld(face, tM, yBar, bowD), toWallWorld(face, t1, yBar, dCoreFloor + 0.002), 0.0095, 5);
            rods += 1;
          }
        }
      }
      // Cross tie bar when large cavity exposes rebar grid
      if (rods >= 2 && rng() < 0.6) {
        const yTie = clamp(cY + (rng() - 0.5) * cH * 0.25, minY + 0.03, maxY - 0.03);
        const tL = clamp(bb.minT + 0.03, minT + 0.03, maxT - 0.03);
        const tR = clamp(bb.maxT - 0.03, minT + 0.03, maxT - 0.03);
        if (tR - tL > 0.12) {
          emitRebarSegment(rebarAcc, toWallWorld(face, tL, yTie, dCoreFloor + 0.006), toWallWorld(face, tR, yTie, dCoreFloor + 0.011), 0.007, 5);
          rods += 1;
        }
      }
    }
  } else {
    emitPolygonSurface(spallAcc, outerPoly, face, 0.018, 0.003, shelfTone, rimTone);
  }

  // Radiating edge cracks
  const branchCount = 1 + (rng() < 0.62 ? 1 : 0);
  for (let b = 0; b < branchCount; b += 1) {
    const corner = outerPoly[Math.floor(rng() * outerPoly.length)];
    const dirAng = Math.atan2(corner.y - centerY, corner.t - centerT) + (rng() - 0.5) * 0.55;
    emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
      startT: corner.t,
      startY: corner.y,
      angle: dirAng,
      segments: 3 + Math.floor(rng() * 4),
      stepLenMin: 0.06,
      stepLenMax: 0.15,
      baseHalfW: 0.009 + rng() * 0.006,
      minT,
      maxT,
      minY,
      maxY,
      kinkStrength: 0.85,
      chipProbability: 0.28,
    });
  }

  if (nearFloor) {
    const chipCount = 2 + Math.floor(rng() * 3);
    for (let c = 0; c < chipCount; c += 1) {
      const ct = clamp(centerT + (rng() - 0.5) * halfW * 1.4, minT + 0.05, maxT - 0.05);
      chips += emitGroundedWallFootChip(spallAcc, face, ct, rng, baseTone, 0.85 + rng() * 0.45);
    }
  }

  return { nodules, rods, chips };
}

/**
 * Wall Family 2: Formwork Seam & Horizontal Lift-Line Delamination
 */
export function emitWallFormworkSeamDelamination(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  face,
  rng,
  baseTone,
  spec
) {
  const { centerT, seamY, totalLen, halfBand, minT, maxT, minY, maxY, includeRebar, nearFloor } = spec;
  const lobeCount = clamp(Math.floor(totalLen / 0.55), 2, 4);
  const rimTone = [baseTone[0] * 1.06, baseTone[1] * 1.05, baseTone[2] * 1.02];
  const shelfTone = [baseTone[0] * 0.72, baseTone[1] * 0.75, baseTone[2] * 0.8];
  const coreTone = [0.57, 0.61, 0.67];

  let nodules = 0;
  let rods = 0;
  let chips = 0;
  let prevEndT = null;

  for (let l = 0; l < lobeCount; l += 1) {
    const f0 = l / lobeCount - 0.5;
    const f1 = (l + 1) / lobeCount - 0.5;
    const lcT = centerT + (f0 + f1) * 0.5 * totalLen + (rng() - 0.5) * 0.08;
    const lcY = clamp(seamY + (rng() - 0.5) * 0.04, minY + 0.08, maxY - 0.08);
    const lHalfW = (totalLen / lobeCount) * (0.36 + rng() * 0.14);
    const lHalfH = halfBand * (0.68 + rng() * 0.52);

    const rawOuter = buildAngularBreakoutPolygon(rng, lcT, lcY, lHalfW, lHalfH, (rng() - 0.5) * 0.18, {
      mode: 'notched_slab',
    });
    const outerPoly = fitPolygonInBounds(rawOuter, minT, maxT, minY, maxY);
    if (outerPoly.length < 4) continue;

    const { inner } = buildEccentricContainedPolygon(outerPoly, rng, 0.42 + rng() * 0.16, 0.45 + rng() * 0.14, 0.44, 0.72);
    const innerValid = ensureCCW2D(inner);
    const dRidge = outerPoly.map(() => clamp(0.016 + rng() * 0.014, 0.013, MAX_WALL_PROTRUSION * 0.85));

    if (innerValid.length === outerPoly.length) {
      emitPolygonRingBridge(spallAcc, outerPoly, innerValid, face, outerPoly.map(() => 0.0026), dRidge, shelfTone, rimTone);
      emitPolygonSurface(cavityAcc, innerValid, face, 0.0052, null, coreTone, shelfTone);
      const bb = getPolygonBounds2D(innerValid);
      nodules += emitAggregateNodules(
        cavityAcc,
        (bb.minT + bb.maxT) * 0.5,
        (bb.minY + bb.maxY) * 0.5,
        Math.max(0.08, bb.maxT - bb.minT),
        Math.max(0.06, bb.maxY - bb.minY),
        0.0056,
        0.017,
        face,
        rng,
        2
      );

      if (includeRebar && rebarAcc && l === 0 && bb.maxT - bb.minT > 0.24) {
        const yBar = (bb.minY + bb.maxY) * 0.5;
        const tM = lerp(bb.minT + 0.03, bb.maxT - 0.03, 0.45 + rng() * 0.2);
        emitRebarSegment(rebarAcc, toWallWorld(face, bb.minT + 0.03, yBar, 0.0065), toWallWorld(face, tM, yBar, 0.022), 0.009, 5);
        emitRebarSegment(rebarAcc, toWallWorld(face, tM, yBar, 0.022), toWallWorld(face, bb.maxT - 0.03, yBar, 0.0065), 0.009, 5);
        rods += 1;
      }
    } else {
      emitPolygonSurface(spallAcc, outerPoly, face, 0.016, 0.003, shelfTone, rimTone);
    }

    const startT = clamp(lcT - lHalfW, minT, maxT);
    const endT = clamp(lcT + lHalfW, minT, maxT);
    if (prevEndT !== null) {
      emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
        startT: prevEndT,
        startY: lcY,
        angle: (rng() - 0.5) * 0.24,
        segments: 3,
        stepLenMin: 0.05,
        stepLenMax: 0.12,
        baseHalfW: 0.0085,
        minT,
        maxT,
        minY,
        maxY,
        kinkStrength: 0.45,
        chipProbability: 0.22,
      });
    }
    prevEndT = endT;

    // Cross-seam vertical shrinkage crack
    if (rng() < 0.65) {
      emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
        startT: clamp(lcT + (rng() - 0.5) * lHalfW, minT, maxT),
        startY: lcY,
        angle: (rng() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5) + (rng() - 0.5) * 0.4,
        segments: 3 + Math.floor(rng() * 3),
        stepLenMin: 0.05,
        stepLenMax: 0.12,
        baseHalfW: 0.007,
        minT,
        maxT,
        minY,
        maxY,
        kinkStrength: 0.72,
        chipProbability: 0.18,
      });
    }
  }

  if (nearFloor) {
    chips += emitGroundedWallFootChip(spallAcc, face, clamp(centerT, minT + 0.05, maxT - 0.05), rng, baseTone, 0.9);
  }
  return { nodules, rods, chips };
}

/**
 * Wall Family 3: Corner & Edge Shear Fracture
 */
export function emitWallCornerShearFracture(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  face,
  rng,
  baseTone,
  spec
) {
  const { anchorT, anchorY, dirSignT, dirSignY, width, height, minT, maxT, minY, maxY, includeRebar, nearFloor } = spec;
  const modeRoll = rng();
  const mode = modeRoll < 0.4 ? 'l_step' : modeRoll < 0.76 ? 'diagonal_wedge' : 'vertical_corner_peel';
  const rawPoly = buildCornerShearWedgePolygon(rng, anchorT, anchorY, dirSignT, dirSignY, width, height, mode);
  const wedgePoly = fitPolygonInBounds(rawPoly, minT, maxT, minY, maxY);
  if (wedgePoly.length < 3) return { nodules: 0, rods: 0, chips: 0 };

  const rimTone = [baseTone[0] * 1.07, baseTone[1] * 1.05, baseTone[2] * 1.02];
  const wedgeTone = [baseTone[0] * 0.74, baseTone[1] * 0.77, baseTone[2] * 0.82];
  const coreTone = [0.56, 0.6, 0.66];

  const { anchor, inner } = buildEccentricContainedPolygon(
    wedgePoly,
    rng,
    dirSignT > 0 ? 0.3 : 0.7,
    dirSignY > 0 ? 0.3 : 0.7,
    0.4,
    0.68
  );
  const innerValid = ensureCCW2D(inner);
  let nodules = 0;
  let rods = 0;
  let chips = 0;

  if (innerValid.length === wedgePoly.length) {
    emitPolygonRingBridge(
      spallAcc,
      wedgePoly,
      innerValid,
      face,
      wedgePoly.map(() => 0.0028),
      innerValid.map(() => clamp(0.018 + rng() * 0.016, 0.015, MAX_WALL_PROTRUSION * 0.88)),
      wedgeTone,
      rimTone
    );
    emitPolygonSurface(cavityAcc, innerValid, face, 0.0054, null, coreTone, wedgeTone);
    const bb = getPolygonBounds2D(innerValid);
    nodules += emitAggregateNodules(
      cavityAcc,
      (bb.minT + bb.maxT) * 0.5,
      (bb.minY + bb.maxY) * 0.5,
      Math.max(0.06, bb.maxT - bb.minT),
      Math.max(0.06, bb.maxY - bb.minY),
      0.0058,
      0.019,
      face,
      rng,
      2 + Math.floor(rng() * 2)
    );
    if (includeRebar && rebarAcc && bb.maxY - bb.minY > 0.18) {
      const tBar = lerp(bb.minT, bb.maxT, 0.45);
      const yM = lerp(bb.minY, bb.maxY, 0.5);
      emitRebarSegment(rebarAcc, toWallWorld(face, tBar, bb.minY + 0.02, 0.007), toWallWorld(face, tBar, yM, 0.024), 0.0095, 5);
      emitRebarSegment(rebarAcc, toWallWorld(face, tBar, yM, 0.024), toWallWorld(face, tBar, bb.maxY - 0.02, 0.007), 0.0095, 5);
      rods += 1;
    }
  } else {
    emitPolygonSurface(spallAcc, wedgePoly, face, 0.017, 0.003, wedgeTone, rimTone);
  }

  // Diagonal stress-relief cracks radiating away from corner
  const mainAng = Math.atan2(dirSignY * height, dirSignT * width);
  for (let r = 0; r < 2; r += 1) {
    emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
      startT: clamp(anchor.t + dirSignT * width * 0.18, minT, maxT),
      startY: clamp(anchor.y + dirSignY * height * 0.18, minY, maxY),
      angle: mainAng + (r === 0 ? 0.25 : -0.35) + (rng() - 0.5) * 0.25,
      segments: 3 + Math.floor(rng() * 3),
      stepLenMin: 0.06,
      stepLenMax: 0.14,
      baseHalfW: 0.009,
      minT,
      maxT,
      minY,
      maxY,
      kinkStrength: 0.85,
      chipProbability: 0.26,
    });
  }

  if (nearFloor) {
    const count = 2 + Math.floor(rng() * 2);
    for (let c = 0; c < count; c += 1) {
      const ct = clamp(anchorT + dirSignT * (0.08 + rng() * width * 0.8), minT + 0.04, maxT - 0.04);
      chips += emitGroundedWallFootChip(spallAcc, face, ct, rng, baseTone, 0.9 + rng() * 0.4);
    }
  }

  return { nodules, rods, chips };
}

/**
 * Wall Family 4: Terraced Multi-Depth Spall (Heavy Structural Break + Exposed Rebar Grid)
 */
export function emitWallTerracedMultiDepthSpall(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  face,
  rng,
  baseTone,
  spec
) {
  const { centerT, centerY, halfW, halfH, tiltAngle, minT, maxT, minY, maxY, includeRebar, nearFloor } = spec;
  const rawOuter = buildAngularBreakoutPolygon(rng, centerT, centerY, halfW, halfH, tiltAngle, {
    mode: 'sheared_poly',
  });
  const outerPoly = fitPolygonInBounds(rawOuter, minT, maxT, minY, maxY);
  if (outerPoly.length < 5) return { nodules: 0, rods: 0, chips: 0 };

  const rimTone = [baseTone[0] * 1.09, baseTone[1] * 1.07, baseTone[2] * 1.04];
  const midTone = [baseTone[0] * 0.78, baseTone[1] * 0.8, baseTone[2] * 0.84];
  const deepStepTone = [baseTone[0] * 0.62, baseTone[1] * 0.65, baseTone[2] * 0.71];
  const coreTone = [0.52, 0.56, 0.63];

  const { inner: t1 } = buildEccentricContainedPolygon(outerPoly, rng, 0.32 + rng() * 0.36, 0.34 + rng() * 0.32, 0.68, 0.86);
  const { inner: t2 } = buildEccentricContainedPolygon(t1, rng, 0.35 + rng() * 0.3, 0.35 + rng() * 0.3, 0.52, 0.74);
  const { inner: core } = buildEccentricContainedPolygon(t2, rng, 0.4 + rng() * 0.2, 0.4 + rng() * 0.2, 0.42, 0.68);

  const t1Valid = ensureCCW2D(t1);
  const t2Valid = ensureCCW2D(t2);
  const coreValid = ensureCCW2D(core);
  let nodules = 0;
  let rods = 0;
  let chips = 0;

  if (
    t1Valid.length === outerPoly.length &&
    t2Valid.length === outerPoly.length &&
    coreValid.length === outerPoly.length
  ) {
    const d0 = outerPoly.map(() => 0.0028);
    const d1 = outerPoly.map(() => clamp(0.024 + rng() * 0.015, 0.02, MAX_WALL_PROTRUSION * 0.94));
    const d2 = outerPoly.map(() => clamp(0.013 + rng() * 0.007, 0.011, 0.022));
    const d3 = outerPoly.map(() => 0.0056);

    emitPolygonRingBridge(spallAcc, outerPoly, t1Valid, face, d0, d1, midTone, rimTone);
    emitPolygonRingBridge(spallAcc, t1Valid, t2Valid, face, d1, d2, rimTone, midTone);
    emitPolygonRingBridge(spallAcc, t2Valid, coreValid, face, d2, d3, midTone, deepStepTone);
    emitPolygonSurface(cavityAcc, coreValid, face, 0.0048, null, coreTone, deepStepTone);

    const bb = getPolygonBounds2D(coreValid);
    const cW = Math.max(0.08, bb.maxT - bb.minT);
    const cH = Math.max(0.08, bb.maxY - bb.minY);
    const cT = (bb.minT + bb.maxT) * 0.5;
    const cY = (bb.minY + bb.maxY) * 0.5;
    nodules += emitAggregateNodules(
      cavityAcc,
      cT,
      cY,
      cW,
      cH,
      0.0054,
      0.022,
      face,
      rng,
      3 + Math.floor(rng() * 3)
    );

    if (includeRebar && rebarAcc && cW > 0.14 && cH > 0.14) {
      const vCount = 2 + (cW > 0.34 ? 1 : 0);
      for (let v = 0; v < vCount; v += 1) {
        const frac = vCount === 1 ? 0 : (v / (vCount - 1) - 0.5) * 0.68;
        const tBar = clamp(cT + frac * cW * 0.65, minT + 0.03, maxT - 0.03);
        const y0 = clamp(bb.minY + 0.015, minY + 0.02, maxY - 0.02);
        const y1 = clamp(bb.maxY - 0.015, minY + 0.02, maxY - 0.02);
        if (y1 - y0 > 0.12) {
          const yMid = lerp(y0, y1, 0.35 + rng() * 0.3);
          const bow = clamp(0.021 + rng() * 0.014, 0.018, MAX_WALL_PROTRUSION * 0.88);
          emitRebarSegment(rebarAcc, toWallWorld(face, tBar, y0, 0.0065), toWallWorld(face, tBar, yMid, bow), 0.0105, 5);
          emitRebarSegment(rebarAcc, toWallWorld(face, tBar, yMid, bow), toWallWorld(face, tBar, y1, 0.0065), 0.0105, 5);
          rods += 1;
        }
      }
      const hCount = cH > 0.32 ? 2 : 1;
      for (let h = 0; h < hCount; h += 1) {
        const frac = hCount === 1 ? 0 : h === 0 ? -0.26 : 0.26;
        const yTie = clamp(cY + frac * cH, minY + 0.03, maxY - 0.03);
        const tL = clamp(bb.minT + 0.015, minT + 0.02, maxT - 0.02);
        const tR = clamp(bb.maxT - 0.015, minT + 0.02, maxT - 0.02);
        if (tR - tL > 0.12) {
          emitRebarSegment(rebarAcc, toWallWorld(face, tL, yTie, 0.0075), toWallWorld(face, tR, yTie, 0.014), 0.0075, 5);
          rods += 1;
        }
      }
    }
  } else {
    emitPolygonSurface(spallAcc, outerPoly, face, 0.022, 0.003, midTone, rimTone);
  }

  for (let c = 0; c < 2; c += 1) {
    const corner = outerPoly[Math.floor(rng() * outerPoly.length)];
    emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
      startT: corner.t,
      startY: corner.y,
      angle: Math.atan2(corner.y - centerY, corner.t - centerT) + (rng() - 0.5) * 0.5,
      segments: 4 + Math.floor(rng() * 4),
      stepLenMin: 0.06,
      stepLenMax: 0.16,
      baseHalfW: 0.01 + rng() * 0.006,
      minT,
      maxT,
      minY,
      maxY,
      kinkStrength: 0.9,
      chipProbability: 0.32,
    });
  }

  if (nearFloor) {
    const count = 3 + Math.floor(rng() * 3);
    for (let c = 0; c < count; c += 1) {
      const ct = clamp(centerT + (rng() - 0.5) * halfW * 1.5, minT + 0.05, maxT - 0.05);
      chips += emitGroundedWallFootChip(spallAcc, face, ct, rng, baseTone, 0.95 + rng() * 0.45);
    }
  }

  return { nodules, rods, chips };
}

/**
 * Wall Family 5: Multi-Branch Jagged Crack Network
 */
export function emitWallBranchCrackNetwork(crackAcc, spallAcc, cavityAcc, face, rng, baseTone, spec) {
  const { minT, maxT, minY, maxY, scaleMul = 1 } = spec;
  const spanT = maxT - minT;
  const spanY = maxY - minY;
  const startVertical = rng() < 0.55;
  const startT = startVertical
    ? lerp(minT + spanT * 0.2, maxT - spanT * 0.2, rng())
    : rng() < 0.5
      ? minT + 0.06
      : maxT - 0.06;
  const startY = startVertical
    ? rng() < 0.5
      ? minY + 0.08
      : maxY - 0.08
    : lerp(minY + spanY * 0.22, maxY - spanY * 0.22, rng());
  const trunkAngle = startVertical
    ? (startY < (minY + maxY) * 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5) + (rng() - 0.5) * 0.65
    : (startT < (minT + maxT) * 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.65;

  const trunkPts = emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
    startT,
    startY,
    angle: trunkAngle,
    segments: Math.round(lerp(7, 13, clamp((scaleMul - 0.5) * 0.7, 0, 1))),
    stepLenMin: 0.075,
    stepLenMax: 0.18,
    baseHalfW: (0.009 + rng() * 0.008) * Math.min(1.25, scaleMul),
    minT,
    maxT,
    minY,
    maxY,
    kinkStrength: 0.92,
    chipProbability: 0.3,
    interruptionChance: 0.12,
  });

  if (trunkPts.length < 3) return { nodules: 0, rods: 0, chips: 0 };

  let nodules = 0;
  const branches = 2 + Math.floor(rng() * 3);
  for (let b = 0; b < branches; b += 1) {
    const idx = clamp(Math.floor((0.18 + rng() * 0.68) * (trunkPts.length - 1)), 1, trunkPts.length - 2);
    const o = trunkPts[idx];
    const nxt = trunkPts[idx + 1];
    const baseAng = Math.atan2(nxt.y - o.y, nxt.t - o.t);
    const forkAng = baseAng + (rng() < 0.5 ? 1 : -1) * (0.48 + rng() * 0.82);
    const subPts = emitWallCrackPath(crackAcc, spallAcc, face, rng, baseTone, {
      startT: o.t,
      startY: o.y,
      angle: forkAng,
      segments: 3 + Math.floor(rng() * 4),
      stepLenMin: 0.055,
      stepLenMax: 0.14,
      baseHalfW: 0.006 + rng() * 0.005,
      minT,
      maxT,
      minY,
      maxY,
      kinkStrength: 0.85,
      chipProbability: 0.22,
    });

    // Small angular spall pocket at primary fork vertex
    if (b === 0 && cavityAcc && rng() < 0.58 && spanT > 0.35 && spanY > 0.35) {
      const pPoly = fitPolygonInBounds(
        buildAngularBreakoutPolygon(rng, o.t, o.y, 0.08 + rng() * 0.06, 0.07 + rng() * 0.06, rng() * Math.PI, {
          mode: 'notched_slab',
        }),
        minT,
        maxT,
        minY,
        maxY
      );
      if (pPoly.length >= 4) {
        const { inner } = buildEccentricContainedPolygon(pPoly, rng, 0.45, 0.45, 0.38, 0.64);
        const coreV = ensureCCW2D(inner);
        if (coreV.length === pPoly.length) {
          emitPolygonRingBridge(spallAcc, pPoly, coreV, face, 0.0026, 0.013, baseTone, [
            baseTone[0] * 1.06,
            baseTone[1] * 1.05,
            baseTone[2] * 1.02,
          ]);
          emitPolygonSurface(cavityAcc, coreV, face, 0.0052, null, [0.56, 0.6, 0.66], baseTone);
          nodules += emitAggregateNodules(cavityAcc, o.t, o.y, 0.08, 0.07, 0.0056, 0.014, face, rng, 1);
        }
      }
    }

    // Secondary twig
    if (subPts.length >= 3 && rng() < 0.5) {
      const sn = subPts[1 + Math.floor(rng() * (subPts.length - 2))];
      emitWallCrackPath(crackAcc, null, face, rng, baseTone, {
        startT: sn.t,
        startY: sn.y,
        angle: forkAng + (rng() < 0.5 ? 0.72 : -0.72),
        segments: 2 + Math.floor(rng() * 3),
        stepLenMin: 0.04,
        stepLenMax: 0.09,
        baseHalfW: 0.0038,
        minT,
        maxT,
        minY,
        maxY,
        kinkStrength: 0.65,
        chipProbability: 0,
      });
    }
  }

  return { nodules, rods: 0, chips: 0 };
}

// ===========================================================================
// STAGE 2: CEILING DAMAGE FAMILY EMITTERS (4 FAMILIES ACROSS SOFFIT/BEAM/RIB)
// ===========================================================================

function buildBeamBasis(beamSpec) {
  const isX = beamSpec.alongAxis === 'x';
  const uDir = isX ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const latDir = isX ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const halfW = isX ? beamSpec.sz * 0.5 : beamSpec.sx * 0.5;
  const halfAlong = (isX ? beamSpec.sx : beamSpec.sz) * 0.5;
  const toPoint = (alongOffset, latOffset, yVal) => [
    beamSpec.cx + uDir.x * alongOffset + latDir.x * latOffset,
    Math.max(CEILING_MIN_CLEAR_HEIGHT, yVal),
    beamSpec.cz + uDir.z * alongOffset + latDir.z * latOffset,
  ];
  return {
    cx: beamSpec.cx,
    cz: beamSpec.cz,
    isX,
    uDir,
    latDir,
    halfW,
    bottomY: beamSpec.minY,
    topY: beamSpec.maxY,
    halfAlong,
    toPoint,
  };
}

/**
 * Ceiling Family 1: Soffit Slab Delamination & Concrete Spalling
 */
export function emitSoffitSlabDelamination(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  plane,
  rng,
  baseTone,
  spec
) {
  const { centerU, centerV, halfU, halfV, tiltAngle, minU, maxU, minV, maxV, includeRebar } = spec;
  const rawOuter = buildAngularBreakoutPolygon(rng, centerU, centerV, halfU, halfV, tiltAngle, {
    mode: rng() < 0.58 ? 'notched_slab' : 'sheared_poly',
  });
  const outerPoly = fitPolygonInBounds(rawOuter, minU, maxU, minV, maxV);
  if (outerPoly.length < 4) return { nodules: 0, rods: 0 };

  const outerBedTone = [baseTone[0] * 0.78, baseTone[1] * 0.8, baseTone[2] * 0.84];
  const outerRimTone = [baseTone[0] * 1.04, baseTone[1] * 1.03, baseTone[2] * 1.01];
  const midStepTone = [baseTone[0] * 0.64, baseTone[1] * 0.66, baseTone[2] * 0.71];
  const coreTone = [0.64, 0.67, 0.72];

  const { inner: shelfOuter } = buildEccentricContainedPolygon(outerPoly, rng, 0.3 + rng() * 0.4, 0.3 + rng() * 0.4, 0.58, 0.82);
  const { inner: corePoly } = buildEccentricContainedPolygon(shelfOuter, rng, 0.34 + rng() * 0.32, 0.34 + rng() * 0.32, 0.36, 0.68);
  const shelfValid = ensureCCW2D(shelfOuter);
  const coreValid = ensureCCW2D(corePoly);
  let nodules = 0;
  let rods = 0;

  const dLipOuter = outerPoly.map(() => 0.0022);
  const dRidge = shelfOuter.map(() => clamp(0.014 + rng() * 0.012, 0.011, MAX_CEILING_SOFFIT_PROTRUSION * 0.82));
  const dCoreEdge = corePoly.map(() => 0.0055 + rng() * 0.002);
  const dCoreFloor = 0.0042;

  if (shelfValid.length === outerPoly.length && coreValid.length === shelfOuter.length) {
    emitPlanePolygonRingBridge(spallAcc, outerPoly, shelfValid, plane, dLipOuter, dRidge, outerBedTone, outerRimTone);
    emitPlanePolygonRingBridge(spallAcc, shelfValid, coreValid, plane, dRidge, dCoreEdge, outerRimTone, midStepTone);
    emitPlanePolygonSurface(cavityAcc, coreValid, plane, dCoreFloor, null, coreTone, midStepTone);

    const coreBb = getPolygonBounds2D(coreValid);
    const coreW = Math.max(0.08, coreBb.maxT - coreBb.minT);
    const coreH = Math.max(0.08, coreBb.maxY - coreBb.minY);
    const coreCu = (coreBb.minT + coreBb.maxT) * 0.5;
    const coreCv = (coreBb.minY + coreBb.maxY) * 0.5;
    nodules += emitPlaneAggregateNodules(
      cavityAcc,
      coreCu,
      coreCv,
      coreW,
      coreH,
      dCoreFloor + 0.0005,
      dCoreFloor + 0.009,
      plane,
      rng,
      2 + Math.floor(rng() * 2),
      false
    );

    if (includeRebar && rebarAcc && coreW > 0.12 && coreH > 0.1) {
      const alongU = coreW >= coreH ? rng() < 0.7 : rng() < 0.3;
      const rodCount = 2 + (rng() < 0.35 ? 1 : 0);
      const bowMax = clamp(0.022, 0.012, MAX_CEILING_SOFFIT_PROTRUSION * 0.8);
      for (let b = 0; b < rodCount; b += 1) {
        const frac = rodCount === 1 ? 0 : (b / (rodCount - 1) - 0.5) * 0.64;
        const bendOut = clamp(0.011 + rng() * 0.008, 0.01, bowMax);
        if (alongU) {
          const vBar = clamp(coreCv + frac * coreH * 0.52, minV + 0.025, maxV - 0.025);
          const uL = clamp(coreCu - coreW * 0.44, minU + 0.025, maxU - 0.025);
          const uR = clamp(coreCu + coreW * 0.44, minU + 0.025, maxU - 0.025);
          if (uR - uL > 0.08) {
            const uMid = lerp(uL, uR, 0.36 + rng() * 0.28);
            emitRebarSegment(rebarAcc, toPlaneWorld(plane, uL, vBar, dCoreFloor + 0.002), toPlaneWorld(plane, uMid, vBar, bendOut), 0.0085, 5);
            emitRebarSegment(rebarAcc, toPlaneWorld(plane, uMid, vBar, bendOut), toPlaneWorld(plane, uR, vBar, dCoreFloor + 0.002), 0.0085, 5);
            rods += 1;
          }
        } else {
          const uBar = clamp(coreCu + frac * coreW * 0.52, minU + 0.025, maxU - 0.025);
          const vB = clamp(coreCv - coreH * 0.44, minV + 0.025, maxV - 0.025);
          const vT = clamp(coreCv + coreH * 0.44, minV + 0.025, maxV - 0.025);
          if (vT - vB > 0.08) {
            const vMid = lerp(vB, vT, 0.36 + rng() * 0.28);
            emitRebarSegment(rebarAcc, toPlaneWorld(plane, uBar, vB, dCoreFloor + 0.002), toPlaneWorld(plane, uBar, vMid, bendOut), 0.0085, 5);
            emitRebarSegment(rebarAcc, toPlaneWorld(plane, uBar, vMid, bendOut), toPlaneWorld(plane, uBar, vT, dCoreFloor + 0.002), 0.0085, 5);
            rods += 1;
          }
        }
      }
    }
  } else {
    emitPlanePolygonSurface(spallAcc, outerPoly, plane, 0.015, 0.002, outerBedTone, outerRimTone);
  }

  // Radiating tension cracks
  const crackBranches = rng() < 0.55 ? 2 : 1;
  for (let c = 0; c < crackBranches; c += 1) {
    const corner = outerPoly[Math.floor(rng() * outerPoly.length)];
    emitPlaneCrackPath(
      crackAcc,
      spallAcc,
      plane,
      rng,
      baseTone,
      {
        startU: corner.t,
        startV: corner.y,
        angle: Math.atan2(corner.y - centerV, corner.t - centerU) + (rng() - 0.5) * 0.55,
        segments: 3 + Math.floor(rng() * 3),
        stepLenMin: 0.06,
        stepLenMax: 0.135,
        baseHalfW: 0.009 + rng() * 0.005,
        minU,
        maxU,
        minV,
        maxV,
        kinkStrength: 0.8,
        chipProbability: 0.24,
      },
      false
    );
  }

  return { nodules, rods };
}

/**
 * Ceiling Family 2: Precast Beam Edge & Arris Spalling
 */
export function emitBeamEdgeSpall(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  beamSpec,
  rng,
  baseTone,
  spec
) {
  const { alongStart, alongEnd, sideSign, inwardReach, upReach, mode, includeRebar } = spec;
  const basis = buildBeamBasis(beamSpec);
  const spallLen = alongEnd - alongStart;
  if (spallLen < 0.24) return { nodules: 0, rods: 0 };

  const rimTone = [baseTone[0] * 1.05, baseTone[1] * 1.04, baseTone[2] * 1.01];
  const stepTone = [baseTone[0] * 0.72, baseTone[1] * 0.74, baseTone[2] * 0.78];
  const coreTone = [0.62, 0.65, 0.71];
  let nodules = 0;
  let rods = 0;

  if (mode === 'soffit_breakout') {
    const plane = createPlaneFrame(
      basis.cx,
      basis.bottomY,
      basis.cz,
      basis.uDir.x,
      0,
      basis.uDir.z,
      -basis.latDir.x,
      0,
      -basis.latDir.z,
      0,
      -1,
      0
    );
    const midU = (alongStart + alongEnd) * 0.5;
    const halfU = spallLen * 0.46;
    const halfV = clamp(inwardReach * 0.5, 0.12, basis.halfW * 0.82);
    const outerPoly = fitPolygonInBounds(
      buildAngularBreakoutPolygon(rng, midU, (rng() - 0.5) * (basis.halfW - halfV) * 0.6, halfU, halfV, (rng() - 0.5) * 0.25, {
        mode: 'notched_slab',
      }),
      alongStart,
      alongEnd,
      -basis.halfW + 0.03,
      basis.halfW - 0.03
    );
    if (outerPoly.length < 4) return { nodules: 0, rods: 0 };

    const { inner } = buildEccentricContainedPolygon(outerPoly, rng, 0.35 + rng() * 0.3, 0.35 + rng() * 0.3, 0.42, 0.7);
    const innerValid = ensureCCW2D(inner);
    const maxBeamD = Math.min(MAX_CEILING_BEAM_PROTRUSION * 0.85, Math.max(0.008, basis.bottomY - CEILING_MIN_CLEAR_HEIGHT));

    if (innerValid.length === outerPoly.length) {
      emitPlanePolygonRingBridge(
        spallAcc,
        outerPoly,
        innerValid,
        plane,
        outerPoly.map(() => 0.002),
        outerPoly.map(() => clamp(0.012 + rng() * 0.008, 0.008, maxBeamD)),
        stepTone,
        rimTone
      );
      emitPlanePolygonSurface(cavityAcc, innerValid, plane, 0.004, null, coreTone, stepTone);
      const bb = getPolygonBounds2D(innerValid);
      nodules += emitPlaneAggregateNodules(
        cavityAcc,
        (bb.minT + bb.maxT) * 0.5,
        (bb.minY + bb.maxY) * 0.5,
        Math.max(0.08, bb.maxT - bb.minT),
        Math.max(0.06, bb.maxY - bb.minY),
        0.0045,
        Math.min(0.012, maxBeamD),
        plane,
        rng,
        2,
        false
      );
      if (includeRebar && rebarAcc && bb.maxT - bb.minT > 0.22) {
        const barV = clamp((bb.minY + bb.maxY) * 0.5, -basis.halfW + 0.07, basis.halfW - 0.07);
        const u0 = bb.minT + 0.03;
        const u1 = bb.maxT - 0.03;
        const uM = lerp(u0, u1, 0.4 + rng() * 0.2);
        const sagD = Math.min(0.016, maxBeamD);
        emitRebarSegment(rebarAcc, toPlaneWorld(plane, u0, barV, 0.0055), toPlaneWorld(plane, uM, barV, sagD), 0.008, 5);
        emitRebarSegment(rebarAcc, toPlaneWorld(plane, uM, barV, sagD), toPlaneWorld(plane, u1, barV, 0.0055), 0.008, 5);
        rods += 1;
      }
    } else {
      emitPlanePolygonSurface(spallAcc, outerPoly, plane, Math.min(0.013, maxBeamD), 0.002, stepTone, rimTone);
    }

    const corner = outerPoly[Math.floor(rng() * outerPoly.length)];
    emitPlaneCrackPath(
      crackAcc,
      spallAcc,
      plane,
      rng,
      baseTone,
      {
        startU: corner.t,
        startV: corner.y,
        angle: rng() < 0.5 ? (rng() - 0.5) * 0.4 : Math.PI + (rng() - 0.5) * 0.4,
        segments: 3 + Math.floor(rng() * 3),
        stepLenMin: 0.055,
        stepLenMax: 0.125,
        baseHalfW: 0.008,
        minU: alongStart - 0.25,
        maxU: alongEnd + 0.25,
        minV: -basis.halfW + 0.03,
        maxV: basis.halfW - 0.03,
        kinkStrength: 0.76,
        chipProbability: 0.22,
      },
      false
    );
    return { nodules, rods };
  }

  // Arris Corner Wrap Spall across underside + lateral cheek of precast girder
  const segCount = 5 + Math.floor(rng() * 3);
  const latOutHint = { x: basis.latDir.x * sideSign, y: 0, z: basis.latDir.z * sideSign };
  const botOutHint = { x: 0, y: -1, z: 0 };
  const cornerBevelHint = { x: basis.latDir.x * sideSign * 0.7, y: -0.7, z: basis.latDir.z * sideSign * 0.7 };
  const maxBeamD = Math.min(MAX_CEILING_BEAM_PROTRUSION * 0.85, Math.max(0.008, basis.bottomY - CEILING_MIN_CLEAR_HEIGHT));

  const stations = [];
  for (let s = 0; s <= segCount; s += 1) {
    const frac = s / segCount;
    const u = lerp(alongStart, alongEnd, frac);
    const isEnd = s === 0 || s === segCount;
    const endTaper = isEnd ? 0.08 : Math.sin(frac * Math.PI) * (0.68 + rng() * 0.48);
    const botReach = clamp(inwardReach * endTaper, 0.035, basis.halfW * 1.1);
    const sideReach = clamp(upReach * endTaper, 0.035, (basis.topY - basis.bottomY) * 0.72);
    const rimD = isEnd ? 0.0022 : clamp(0.011 + rng() * 0.008, 0.008, maxBeamD);
    const coreD = isEnd ? 0.0022 : 0.0045;

    const pBotOuter = basis.toPoint(u, sideSign * (basis.halfW - botReach), basis.bottomY - 0.0022);
    const pBotRidge = basis.toPoint(u, sideSign * (basis.halfW - botReach * 0.48), basis.bottomY - rimD);
    const pArrisCore = basis.toPoint(u, sideSign * (basis.halfW + coreD), basis.bottomY - coreD);
    const pSideRidge = basis.toPoint(u, sideSign * (basis.halfW + rimD), basis.bottomY + sideReach * 0.48);
    const pSideOuter = basis.toPoint(u, sideSign * (basis.halfW + 0.0022), basis.bottomY + sideReach);

    stations.push({ u, pBotOuter, pBotRidge, pArrisCore, pSideRidge, pSideOuter, sideReach });
  }

  for (let s = 0; s < segCount; s += 1) {
    const a = stations[s];
    const b = stations[s + 1];
    const uv = (p) => [p[0] * WORLD_UV_SCALE, (p[1] + p[2]) * WORLD_UV_SCALE];
    addQuad(spallAcc, a.pBotOuter, b.pBotOuter, b.pBotRidge, a.pBotRidge, uv(a.pBotOuter), uv(b.pBotOuter), uv(b.pBotRidge), uv(a.pBotRidge), stepTone, stepTone, rimTone, rimTone, botOutHint);
    addQuad(cavityAcc, a.pBotRidge, b.pBotRidge, b.pArrisCore, a.pArrisCore, uv(a.pBotRidge), uv(b.pBotRidge), uv(b.pArrisCore), uv(a.pArrisCore), rimTone, rimTone, coreTone, coreTone, cornerBevelHint);
    addQuad(cavityAcc, a.pArrisCore, b.pArrisCore, b.pSideRidge, a.pSideRidge, uv(a.pArrisCore), uv(b.pArrisCore), uv(b.pSideRidge), uv(a.pSideRidge), coreTone, coreTone, rimTone, rimTone, cornerBevelHint);
    addQuad(spallAcc, a.pSideRidge, b.pSideRidge, b.pSideOuter, a.pSideOuter, uv(a.pSideRidge), uv(b.pSideRidge), uv(b.pSideOuter), uv(a.pSideOuter), rimTone, rimTone, stepTone, stepTone, latOutHint);
  }

  if (includeRebar && rebarAcc && spallLen > 0.36) {
    const stA = stations[1];
    const stMid = stations[Math.floor(segCount * 0.5)];
    const stB = stations[segCount - 1];
    const p0 = basis.toPoint(stA.u, sideSign * (basis.halfW + 0.004), basis.bottomY + 0.02);
    const pM = basis.toPoint(stMid.u, sideSign * (basis.halfW + Math.min(0.018, maxBeamD)), basis.bottomY + 0.012);
    const p1 = basis.toPoint(stB.u, sideSign * (basis.halfW + 0.004), basis.bottomY + 0.02);
    emitRebarSegment(rebarAcc, p0, pM, 0.0085, 5);
    emitRebarSegment(rebarAcc, pM, p1, 0.0085, 5);
    rods += 1;
  }

  // Diagonal cheek shear crack climbing up the girder side
  const cheekPlane = createPlaneFrame(
    basis.cx + basis.latDir.x * sideSign * basis.halfW,
    basis.bottomY,
    basis.cz + basis.latDir.z * sideSign * basis.halfW,
    basis.uDir.x,
    0,
    basis.uDir.z,
    0,
    1,
    0,
    basis.latDir.x * sideSign,
    0,
    basis.latDir.z * sideSign
  );
  const midSt = stations[Math.floor(segCount * 0.5)];
  emitPlaneCrackPath(
    crackAcc,
    spallAcc,
    cheekPlane,
    rng,
    baseTone,
    {
      startU: midSt.u,
      startV: Math.min(midSt.sideReach * 0.85, basis.topY - basis.bottomY - 0.06),
      angle: Math.PI * 0.5 + (rng() - 0.5) * 0.75,
      segments: 3 + Math.floor(rng() * 3),
      stepLenMin: 0.045,
      stepLenMax: 0.095,
      baseHalfW: 0.007,
      minU: alongStart - 0.15,
      maxU: alongEnd + 0.15,
      minV: 0.03,
      maxV: basis.topY - basis.bottomY - 0.03,
      kinkStrength: 0.78,
      chipProbability: 0.2,
    },
    false
  );

  return { nodules, rods };
}

/**
 * Ceiling Family 3: Transverse Coffer Rib Shear Fracture
 */
export function emitRibShearFracture(
  spallAcc,
  cavityAcc,
  crackAcc,
  rebarAcc,
  ribSpec,
  rng,
  baseTone,
  spec
) {
  return emitBeamEdgeSpall(spallAcc, cavityAcc, crackAcc, rebarAcc, ribSpec, rng, baseTone, {
    ...spec,
    inwardReach: Math.min(spec.inwardReach, (ribSpec.alongAxis === 'x' ? ribSpec.sz : ribSpec.sx) * 0.45),
    upReach: Math.min(spec.upReach, (ribSpec.maxY - ribSpec.minY) * 0.72),
    mode: rng() < 0.74 ? 'arris_wrap' : 'soffit_breakout',
  });
}

/**
 * Ceiling Family 4: Overhead Multi-Branch Crack Network
 */
export function emitCeilingBranchCrackNetwork(
  crackAcc,
  spallAcc,
  cavityAcc,
  plane,
  rng,
  baseTone,
  spec
) {
  const { minU, maxU, minV, maxV, scaleMul = 1 } = spec;
  const spanU = maxU - minU;
  const spanV = maxV - minV;
  const horiz = rng() < 0.5;
  const startU = horiz ? minU + 0.06 : lerp(minU + spanU * 0.2, maxU - spanU * 0.2, rng());
  const startV = horiz ? lerp(minV + spanV * 0.2, maxV - spanV * 0.2, rng()) : minV + 0.06;
  const trunkAngle = (horiz ? 0 : Math.PI * 0.5) + (rng() - 0.5) * 0.6;

  const trunkPts = emitPlaneCrackPath(
    crackAcc,
    spallAcc,
    plane,
    rng,
    baseTone,
    {
      startU,
      startV,
      angle: trunkAngle,
      segments: Math.round(lerp(6, 12, clamp((scaleMul - 0.5) * 0.7, 0, 1))),
      stepLenMin: 0.065,
      stepLenMax: 0.15,
      baseHalfW: (0.008 + rng() * 0.007) * Math.min(1.2, scaleMul),
      minU,
      maxU,
      minV,
      maxV,
      kinkStrength: 0.9,
      chipProbability: 0.26,
      interruptionChance: 0.12,
    },
    false
  );

  if (trunkPts.length < 3) return { nodules: 0 };

  let nodules = 0;
  const branchCount = 2 + Math.floor(rng() * 3);
  for (let b = 0; b < branchCount; b += 1) {
    const idx = clamp(Math.floor((0.18 + rng() * 0.68) * (trunkPts.length - 1)), 1, trunkPts.length - 2);
    const o = trunkPts[idx];
    const nxt = trunkPts[idx + 1];
    const baseAng = Math.atan2(nxt.y - o.y, nxt.t - o.t);
    const forkAng = baseAng + (rng() < 0.5 ? 1 : -1) * (0.5 + rng() * 0.8);
    emitPlaneCrackPath(
      crackAcc,
      spallAcc,
      plane,
      rng,
      baseTone,
      {
        startU: o.t,
        startV: o.y,
        angle: forkAng,
        segments: 3 + Math.floor(rng() * 4),
        stepLenMin: 0.05,
        stepLenMax: 0.12,
        baseHalfW: 0.0055 + rng() * 0.0045,
        minU,
        maxU,
        minV,
        maxV,
        kinkStrength: 0.82,
        chipProbability: 0.2,
      },
      false
    );

    if (b === 0 && cavityAcc && rng() < 0.48 && spanU > 0.35 && spanV > 0.35) {
      const pPoly = fitPolygonInBounds(
        buildAngularBreakoutPolygon(rng, o.t, o.y, 0.075 + rng() * 0.05, 0.065 + rng() * 0.05, rng() * Math.PI, {
          mode: 'notched_slab',
        }),
        minU,
        maxU,
        minV,
        maxV
      );
      if (pPoly.length >= 4) {
        const { inner } = buildEccentricContainedPolygon(pPoly, rng, 0.45, 0.45, 0.4, 0.65);
        const coreV = ensureCCW2D(inner);
        if (coreV.length === pPoly.length) {
          emitPlanePolygonRingBridge(spallAcc, pPoly, coreV, plane, 0.0022, 0.011, baseTone, [
            baseTone[0] * 1.04,
            baseTone[1] * 1.03,
            baseTone[2] * 1.01,
          ]);
          emitPlanePolygonSurface(cavityAcc, coreV, plane, 0.0042, null, [0.6, 0.63, 0.68], baseTone);
          nodules += emitPlaneAggregateNodules(cavityAcc, o.t, o.y, 0.07, 0.06, 0.0046, 0.011, plane, rng, 1, false);
        }
      }
    }
  }

  return { nodules };
}

// ===========================================================================
// STAGE 3: FLOOR DAMAGE FAMILY EMITTERS (4 FAMILIES, RELIEF IN [0.002, 0.014])
// ===========================================================================

/**
 * Floor Family 1: Slab Expansion-Joint Spalling
 */
export function emitFloorSlabExpansionJointSpall(
  spallAcc,
  cavityAcc,
  crackAcc,
  floorPlane,
  rng,
  baseTone,
  spec
) {
  const { centerU, centerV, totalLen, halfBand, alongU, minU, maxU, minV, maxV } = spec;
  const dirU = alongU ? 1 : 0;
  const dirV = alongU ? 0 : 1;
  const latU = alongU ? 0 : 1;
  const latV = alongU ? 1 : 0;

  const lobeCount = clamp(Math.floor(totalLen / 0.52), 2, 4);
  const rimTone = [baseTone[0] * 1.03, baseTone[1] * 1.03, baseTone[2] * 1.02];
  const bedTone = [baseTone[0] * 0.72, baseTone[1] * 0.75, baseTone[2] * 0.8];
  const coreTone = [0.58, 0.61, 0.67];
  let nodules = 0;
  let prevEnd = null;

  for (let lIdx = 0; lIdx < lobeCount; lIdx += 1) {
    const fracA = lIdx / lobeCount - 0.5;
    const fracB = (lIdx + 1) / lobeCount - 0.5;
    const alongC = (fracA + fracB) * 0.5 * totalLen + (rng() - 0.5) * 0.08;
    const lobeHalfLen = (totalLen / lobeCount) * (0.33 + rng() * 0.13);
    const lobeHalfW = halfBand * (0.64 + rng() * 0.52);
    const sideBias = (rng() - 0.5) * halfBand * 0.28;
    const lcU = centerU + alongC * dirU + sideBias * latU;
    const lcV = centerV + alongC * dirV + sideBias * latV;

    const rawOuter = buildAngularBreakoutPolygon(
      rng,
      lcU,
      lcV,
      alongU ? lobeHalfLen : lobeHalfW,
      alongU ? lobeHalfW : lobeHalfLen,
      (rng() - 0.5) * 0.16,
      { mode: 'notched_slab' }
    );
    const lobePoly = fitPolygonInBounds(rawOuter, minU, maxU, minV, maxV);
    if (lobePoly.length < 4) continue;

    const { inner } = buildEccentricContainedPolygon(lobePoly, rng, 0.34 + rng() * 0.32, rng() < 0.5 ? 0.34 : 0.66, 0.42, 0.72);
    const innerValid = ensureCCW2D(inner);
    const outerY = lobePoly.map(() => clampFloorY(0.0022));
    const ridgeY = lobePoly.map(() => clampFloorY(0.0086 + rng() * 0.0046));

    if (innerValid.length === lobePoly.length) {
      emitPlanePolygonRingBridge(spallAcc, lobePoly, innerValid, floorPlane, outerY, ridgeY, bedTone, rimTone);
      emitPlanePolygonSurface(cavityAcc, innerValid, floorPlane, clampFloorY(0.0054), null, coreTone, bedTone);
      const bb = getPolygonBounds2D(innerValid);
      nodules += emitPlaneAggregateNodules(
        cavityAcc,
        (bb.minT + bb.maxT) * 0.5,
        (bb.minY + bb.maxY) * 0.5,
        Math.max(0.06, bb.maxT - bb.minT),
        Math.max(0.06, bb.maxY - bb.minY),
        0.0056,
        0.0124,
        floorPlane,
        rng,
        1 + Math.floor(rng() * 2),
        true
      );
    } else {
      emitPlanePolygonSurface(spallAcc, lobePoly, floorPlane, clampFloorY(0.0078), null, bedTone, rimTone);
    }

    const curStart = { t: clamp(lcU - lobeHalfLen * dirU, minU, maxU), y: clamp(lcV - lobeHalfLen * dirV, minV, maxV) };
    const curEnd = { t: clamp(lcU + lobeHalfLen * dirU, minU, maxU), y: clamp(lcV + lobeHalfLen * dirV, minV, maxV) };
    if (prevEnd) {
      emitPlaneCrackPath(
        crackAcc,
        spallAcc,
        floorPlane,
        rng,
        baseTone,
        {
          startU: prevEnd.t,
          startV: prevEnd.y,
          angle: Math.atan2(curStart.y - prevEnd.y, curStart.t - prevEnd.t),
          segments: 3,
          stepLenMin: 0.055,
          stepLenMax: 0.12,
          baseHalfW: 0.0085 + rng() * 0.0045,
          minU,
          maxU,
          minV,
          maxV,
          kinkStrength: 0.5,
          chipProbability: 0.2,
        },
        true
      );
    }
    prevEnd = curEnd;

    if (rng() < 0.7) {
      const sideSign = rng() < 0.5 ? 1 : -1;
      const baseAngle = alongU ? sideSign * Math.PI * 0.5 : sideSign > 0 ? 0 : Math.PI;
      emitPlaneCrackPath(
        crackAcc,
        spallAcc,
        floorPlane,
        rng,
        baseTone,
        {
          startU: clamp(lcU + (rng() - 0.5) * lobeHalfLen * dirU, minU, maxU),
          startV: clamp(lcV + (rng() - 0.5) * lobeHalfLen * dirV, minV, maxV),
          angle: baseAngle + (rng() - 0.5) * 0.6,
          segments: 3 + Math.floor(rng() * 3),
          stepLenMin: 0.05,
          stepLenMax: 0.115,
          baseHalfW: 0.007 + rng() * 0.004,
          minU,
          maxU,
          minV,
          maxV,
          kinkStrength: 0.72,
          chipProbability: 0.16,
        },
        true
      );
    }
  }

  return { nodules };
}

/**
 * Floor Family 2: Angular Surface Flake & Pockmark Pockets
 */
export function emitFloorFlakePockmark(
  spallAcc,
  cavityAcc,
  crackAcc,
  floorPlane,
  rng,
  baseTone,
  spec
) {
  const { centerU, centerV, halfU, halfV, tiltAngle, minU, maxU, minV, maxV, allowSatellite = false } = spec;
  const rimTone = [baseTone[0] * 1.04, baseTone[1] * 1.04, baseTone[2] * 1.02];
  const shelfTone = [baseTone[0] * 0.76, baseTone[1] * 0.78, baseTone[2] * 0.82];
  const coreTone = [0.57, 0.6, 0.66];
  let nodules = 0;

  const emitSingle = (cu, cv, hu, hv, ang, withExtras) => {
    const outerPoly = fitPolygonInBounds(
      buildAngularBreakoutPolygon(rng, cu, cv, hu, hv, ang, {
        mode: rng() < 0.55 ? 'notched_slab' : 'sheared_poly',
      }),
      minU,
      maxU,
      minV,
      maxV
    );
    if (outerPoly.length < 4) return;

    const { inner: shelfPoly } = buildEccentricContainedPolygon(outerPoly, rng, 0.3 + rng() * 0.4, 0.3 + rng() * 0.4, 0.56, 0.82);
    const { inner: corePoly } = buildEccentricContainedPolygon(shelfPoly, rng, 0.35 + rng() * 0.3, 0.35 + rng() * 0.3, 0.34, 0.66);
    const shelfValid = ensureCCW2D(shelfPoly);
    const coreValid = ensureCCW2D(corePoly);

    if (shelfValid.length === outerPoly.length && coreValid.length === shelfPoly.length) {
      const yOuter = outerPoly.map(() => clampFloorY(0.0022));
      const yRidge = outerPoly.map(() => clampFloorY(0.0088 + rng() * 0.0046));
      const yCoreEdge = outerPoly.map(() => clampFloorY(0.0056 + rng() * 0.0018));
      emitPlanePolygonRingBridge(spallAcc, outerPoly, shelfValid, floorPlane, yOuter, yRidge, shelfTone, rimTone);
      emitPlanePolygonRingBridge(spallAcc, shelfValid, coreValid, floorPlane, yRidge, yCoreEdge, rimTone, shelfTone);
      emitPlanePolygonSurface(cavityAcc, coreValid, floorPlane, clampFloorY(0.0052), null, coreTone, shelfTone);

      const bb = getPolygonBounds2D(coreValid);
      nodules += emitPlaneAggregateNodules(
        cavityAcc,
        (bb.minT + bb.maxT) * 0.5,
        (bb.minY + bb.maxY) * 0.5,
        Math.max(0.06, bb.maxT - bb.minT),
        Math.max(0.06, bb.maxY - bb.minY),
        0.0055,
        0.0126,
        floorPlane,
        rng,
        withExtras ? 2 : 1,
        true
      );
    } else {
      emitPlanePolygonSurface(spallAcc, outerPoly, floorPlane, clampFloorY(0.0078), null, shelfTone, rimTone);
    }

    if (withExtras) {
      const branches = rng() < 0.65 ? 2 : 1;
      for (let b = 0; b < branches; b += 1) {
        const corner = outerPoly[Math.floor(rng() * outerPoly.length)];
        emitPlaneCrackPath(
          crackAcc,
          spallAcc,
          floorPlane,
          rng,
          baseTone,
          {
            startU: corner.t,
            startV: corner.y,
            angle: Math.atan2(corner.y - cv, corner.t - cu) + (rng() - 0.5) * 0.5,
            segments: 3 + Math.floor(rng() * 3),
            stepLenMin: 0.05,
            stepLenMax: 0.115,
            baseHalfW: 0.007 + rng() * 0.0045,
            minU,
            maxU,
            minV,
            maxV,
            kinkStrength: 0.78,
            chipProbability: 0.2,
          },
          true
        );
      }
    }
  };

  emitSingle(centerU, centerV, halfU, halfV, tiltAngle, true);

  if (allowSatellite) {
    const satAng = rng() * Math.PI * 2;
    const satDist = Math.max(halfU, halfV) * 0.78 + 0.08;
    const satU = clamp(centerU + Math.cos(satAng) * satDist, minU + 0.09, maxU - 0.09);
    const satV = clamp(centerV + Math.sin(satAng) * satDist, minV + 0.09, maxV - 0.09);
    if (Math.hypot(satU - centerU, satV - centerV) > 0.14) {
      emitSingle(
        satU,
        satV,
        clamp(halfU * 0.42, 0.07, 0.16),
        clamp(halfV * 0.42, 0.07, 0.16),
        tiltAngle + (rng() - 0.5) * 1.1,
        false
      );
    }
  }

  return { nodules };
}

/**
 * Floor Family 3: Corridor-Corner Impact Fractures
 */
export function emitFloorCornerImpactFracture(
  spallAcc,
  cavityAcc,
  crackAcc,
  floorPlane,
  rng,
  baseTone,
  spec
) {
  const { anchorU, anchorV, dirSignU, dirSignV, width, height, minU, maxU, minV, maxV } = spec;
  const modeRoll = rng();
  const mode = modeRoll < 0.4 ? 'l_step' : modeRoll < 0.75 ? 'diagonal_wedge' : 'vertical_corner_peel';
  const wedgePoly = fitPolygonInBounds(
    buildCornerShearWedgePolygon(rng, anchorU, anchorV, dirSignU, dirSignV, width, height, mode),
    minU,
    maxU,
    minV,
    maxV
  );
  if (wedgePoly.length < 3) return { nodules: 0 };

  const rimTone = [baseTone[0] * 1.04, baseTone[1] * 1.03, baseTone[2] * 1.01];
  const wedgeTone = [baseTone[0] * 0.78, baseTone[1] * 0.8, baseTone[2] * 0.84];
  const coreTone = [0.56, 0.59, 0.65];

  const { anchor, inner } = buildEccentricContainedPolygon(
    wedgePoly,
    rng,
    dirSignU > 0 ? 0.3 : 0.7,
    dirSignV > 0 ? 0.3 : 0.7,
    0.38,
    0.66
  );
  const innerValid = ensureCCW2D(inner);
  let nodules = 0;

  if (innerValid.length === wedgePoly.length) {
    emitPlanePolygonRingBridge(
      spallAcc,
      wedgePoly,
      innerValid,
      floorPlane,
      wedgePoly.map(() => clampFloorY(0.0022)),
      innerValid.map(() => clampFloorY(0.0088 + rng() * 0.0044)),
      wedgeTone,
      rimTone
    );
    emitPlanePolygonSurface(cavityAcc, innerValid, floorPlane, clampFloorY(0.0053), null, coreTone, wedgeTone);
    const bb = getPolygonBounds2D(innerValid);
    nodules += emitPlaneAggregateNodules(
      cavityAcc,
      (bb.minT + bb.maxT) * 0.5,
      (bb.minY + bb.maxY) * 0.5,
      Math.max(0.05, bb.maxT - bb.minT),
      Math.max(0.05, bb.maxY - bb.minY),
      0.0056,
      0.0122,
      floorPlane,
      rng,
      1 + Math.floor(rng() * 2),
      true
    );
  } else {
    emitPlanePolygonSurface(spallAcc, wedgePoly, floorPlane, clampFloorY(0.0078), null, wedgeTone, rimTone);
  }

  const mainAng = Math.atan2(dirSignV * height, dirSignU * width);
  const rayCount = 2 + Math.floor(rng() * 2);
  for (let r = 0; r < rayCount; r += 1) {
    const angOffset = r === 0 ? (rng() - 0.5) * 0.24 : (r === 1 ? 0.42 : -0.45) + (rng() - 0.5) * 0.22;
    const rayPts = emitPlaneCrackPath(
      crackAcc,
      spallAcc,
      floorPlane,
      rng,
      baseTone,
      {
        startU: clamp(anchor.t + dirSignU * width * 0.16, minU, maxU),
        startV: clamp(anchor.y + dirSignV * height * 0.16, minV, maxV),
        angle: mainAng + angOffset,
        segments: 3 + Math.floor(rng() * 3),
        stepLenMin: 0.055,
        stepLenMax: 0.13,
        baseHalfW: 0.0085 + rng() * 0.0045,
        minU,
        maxU,
        minV,
        maxV,
        kinkStrength: 0.82,
        chipProbability: 0.24,
      },
      true
    );

    if (rayPts.length >= 3 && rng() < 0.6) {
      const node = rayPts[1];
      emitPlaneCrackPath(
        crackAcc,
        spallAcc,
        floorPlane,
        rng,
        baseTone,
        {
          startU: node.t,
          startV: node.y,
          angle: mainAng + angOffset + (rng() < 0.5 ? 1.25 : -1.25),
          segments: 2 + Math.floor(rng() * 2),
          stepLenMin: 0.045,
          stepLenMax: 0.095,
          baseHalfW: 0.0055,
          minU,
          maxU,
          minV,
          maxV,
          kinkStrength: 0.65,
          chipProbability: 0,
        },
        true
      );
    }
  }

  return { nodules };
}

/**
 * Floor Family 4: Long Meandering Floor Settlement Cracks
 */
export function emitFloorSettlementCrack(
  crackAcc,
  spallAcc,
  cavityAcc,
  floorPlane,
  rng,
  baseTone,
  spec
) {
  const { minU, maxU, minV, maxV, scaleMul, preferHorizontal } = spec;
  const spanU = maxU - minU;
  const spanV = maxV - minV;

  let startU;
  let startV;
  let trunkAngle;
  if (preferHorizontal) {
    const leftToRight = rng() < 0.5;
    startU = leftToRight ? lerp(minU + 0.08, minU + spanU * 0.25, rng()) : lerp(maxU - spanU * 0.25, maxU - 0.08, rng());
    startV = lerp(minV + spanV * 0.22, maxV - spanV * 0.22, rng());
    trunkAngle = (leftToRight ? 0 : Math.PI) + (rng() - 0.5) * 0.55;
  } else {
    const botToTop = rng() < 0.5;
    startU = lerp(minU + spanU * 0.22, maxU - spanU * 0.22, rng());
    startV = botToTop ? lerp(minV + 0.08, minV + spanV * 0.25, rng()) : lerp(maxV - spanV * 0.25, maxV - 0.08, rng());
    trunkAngle = (botToTop ? Math.PI * 0.5 : -Math.PI * 0.5) + (rng() - 0.5) * 0.55;
  }

  const trunkPts = emitPlaneCrackPath(
    crackAcc,
    spallAcc,
    floorPlane,
    rng,
    baseTone,
    {
      startU,
      startV,
      angle: trunkAngle,
      segments: Math.round(lerp(8, 15, clamp((scaleMul - 0.5) * 0.72, 0, 1))),
      stepLenMin: 0.08 * Math.min(1.25, scaleMul),
      stepLenMax: 0.19 * Math.min(1.3, scaleMul),
      baseHalfW: (0.009 + rng() * 0.01) * Math.min(1.25, scaleMul),
      minU,
      maxU,
      minV,
      maxV,
      kinkStrength: 0.95,
      chipProbability: 0.28,
      interruptionChance: 0.16,
    },
    true
  );

  if (trunkPts.length < 3) return { nodules: 0 };

  let nodules = 0;
  const branchCount = 2 + Math.floor(rng() * (scaleMul > 1.0 ? 4 : 3));
  for (let b = 0; b < branchCount; b += 1) {
    const nodeIdx = clamp(Math.floor((0.15 + rng() * 0.72) * (trunkPts.length - 1)), 1, trunkPts.length - 2);
    const origin = trunkPts[nodeIdx];
    const nextPt = trunkPts[nodeIdx + 1];
    const segAngle = Math.atan2(nextPt.y - origin.y, nextPt.t - origin.t);
    const isTJunc = rng() < 0.45;
    const sign = rng() < 0.5 ? -1 : 1;
    const forkAngle = isTJunc
      ? segAngle + sign * (1.28 + (rng() - 0.5) * 0.42)
      : segAngle + sign * (0.42 + rng() * 0.55);

    const branchPts = emitPlaneCrackPath(
      crackAcc,
      spallAcc,
      floorPlane,
      rng,
      baseTone,
      {
        startU: origin.t,
        startV: origin.y,
        angle: forkAngle,
        segments: 3 + Math.floor(rng() * 5),
        stepLenMin: 0.055 * Math.min(1.2, scaleMul),
        stepLenMax: 0.14 * Math.min(1.2, scaleMul),
        baseHalfW: 0.006 + rng() * 0.0055,
        minU,
        maxU,
        minV,
        maxV,
        kinkStrength: 0.85,
        chipProbability: 0.22,
        interruptionChance: 0.1,
      },
      true
    );

    if (b === 0 && rng() < 0.44 && spanU > 0.4 && spanV > 0.35) {
      const pSizeU = clamp(0.075 + rng() * 0.065, 0.065, spanU * 0.24);
      const pSizeV = clamp(0.065 + rng() * 0.06, 0.055, spanV * 0.24);
      const juncPoly = fitPolygonInBounds(
        buildAngularBreakoutPolygon(rng, origin.t, origin.y, pSizeU, pSizeV, rng() * Math.PI, {
          mode: 'notched_slab',
        }),
        minU,
        maxU,
        minV,
        maxV
      );
      if (juncPoly.length >= 4) {
        const { inner: juncCore } = buildEccentricContainedPolygon(juncPoly, rng, 0.45, 0.45, 0.38, 0.66);
        const coreValid = ensureCCW2D(juncCore);
        if (coreValid.length === juncPoly.length) {
          emitPlanePolygonRingBridge(
            spallAcc,
            juncPoly,
            coreValid,
            floorPlane,
            juncPoly.map(() => clampFloorY(0.0022)),
            coreValid.map(() => clampFloorY(0.0086 + rng() * 0.0038)),
            [baseTone[0] * 0.74, baseTone[1] * 0.76, baseTone[2] * 0.8],
            [baseTone[0] * 1.02, baseTone[1] * 1.02, baseTone[2] * 1.0]
          );
          emitPlanePolygonSurface(cavityAcc, coreValid, floorPlane, clampFloorY(0.0052), null, [0.57, 0.6, 0.66], baseTone);
          nodules += emitPlaneAggregateNodules(
            cavityAcc,
            origin.t,
            origin.y,
            pSizeU,
            pSizeV,
            0.0055,
            0.0118,
            floorPlane,
            rng,
            1,
            true
          );
        }
      }
    }

    if (branchPts.length >= 3 && rng() < 0.56) {
      const subNode = branchPts[1 + Math.floor(rng() * (branchPts.length - 2))];
      emitPlaneCrackPath(
        crackAcc,
        spallAcc,
        floorPlane,
        rng,
        baseTone,
        {
          startU: subNode.t,
          startV: subNode.y,
          angle: forkAngle + (rng() < 0.5 ? 0.68 : -0.68),
          segments: 2 + Math.floor(rng() * 3),
          stepLenMin: 0.045,
          stepLenMax: 0.095,
          baseHalfW: 0.0038 + rng() * 0.0025,
          minU,
          maxU,
          minV,
          maxV,
          kinkStrength: 0.65,
          chipProbability: 0,
        },
        true
      );
    }
  }

  return { nodules };
}
