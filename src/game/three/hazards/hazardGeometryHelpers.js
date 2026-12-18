import * as THREE from 'three';
import { mergeIndexedGeometries } from '../geometryOptimization';

/**
 * Shared pure-JS BufferGeometry builders, vertex-color helpers, strut aligners,
 * and pose evaluators for THE ABYSS Android Active Hazards (P03).
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`
 */

const _boxCornersScratch = new THREE.Vector3();
const _strutDirVec = new THREE.Vector3();
const _strutUpVec = new THREE.Vector3(0, 1, 0);
const _strutQuat = new THREE.Quaternion();

/**
 * Applies baked uniform vertex color across a BufferGeometry so geometries
 * merged into a vertex-colored material receive deterministic shading.
 */
export function applyUniformVertexColor(geo, hexColor) {
  const pos = geo?.attributes?.position;
  if (!pos) return geo;
  const col = new THREE.Color(hexColor);
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/**
 * Applies vertical rot gradient vertex colors across a timber/wood geometry
 * matching Web rotten_furniture_collapse shading.
 */
export function applyRottenWoodVertexColors(
  geo,
  minY = -0.02,
  maxY = 0.02,
  darkHex = 0x3b2618,
  midHex = 0x5c3e26
) {
  const pos = geo?.attributes?.position;
  if (!pos) return geo;
  const darkCol = new THREE.Color(darkHex);
  const midCol = new THREE.Color(midHex);
  const arr = new Float32Array(pos.count * 3);
  const span = Math.max(1e-4, maxY - minY);
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - minY) / span));
    const x = pos.getX(i);
    const rotDip = Math.abs(x) < 0.14 ? 0.72 : 1.0;
    const r = THREE.MathUtils.lerp(darkCol.r, midCol.r, t) * rotDip;
    const g = THREE.MathUtils.lerp(darkCol.g, midCol.g, t) * rotDip;
    const b = THREE.MathUtils.lerp(darkCol.b, midCol.b, t) * rotDip;
    arr[i * 3] = r;
    arr[i * 3 + 1] = g;
    arr[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/**
 * Merges `[geometry, transformSpec]` tuples into one non-indexed geometry
 * while disposing all source scratch geometries.
 *
 * `transformSpec` accepts `{ x, y, z, rx, ry, rz, sx, sy, sz, vertexColor }`.
 */
export function buildMergedParts(parts = []) {
  const transformed = [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (!entry) continue;
    const raw = Array.isArray(entry) ? entry[0] : entry.geo;
    const spec = (Array.isArray(entry) ? entry[1] : entry) || {};
    if (!raw) continue;

    if (
      (spec.sx !== undefined && spec.sx !== 1) ||
      (spec.sy !== undefined && spec.sy !== 1) ||
      (spec.sz !== undefined && spec.sz !== 1)
    ) {
      raw.scale(spec.sx ?? 1, spec.sy ?? 1, spec.sz ?? 1);
    }
    if (spec.rx) raw.rotateX(spec.rx);
    if (spec.ry) raw.rotateY(spec.ry);
    if (spec.rz) raw.rotateZ(spec.rz);
    if (spec.x || spec.y || spec.z) {
      raw.translate(spec.x || 0, spec.y || 0, spec.z || 0);
    }
    if (spec.vertexColor !== undefined) {
      applyUniformVertexColor(raw, spec.vertexColor);
    }
    transformed.push(raw);
  }
  if (transformed.length === 0) return null;
  return mergeIndexedGeometries(transformed, { disposeInputs: true });
}

/**
 * Builds and merges lightweight axis-aligned / rotated `BoxGeometry` specs
 * `[w, h, d, x, y, z, ry?]`.
 */
export function mergeBoxSpecs(specs = []) {
  const parts = [];
  for (let i = 0; i < specs.length; i += 1) {
    const s = specs[i];
    if (!s) continue;
    const geo = new THREE.BoxGeometry(s[0], s[1], s[2]);
    parts.push([
      geo,
      {
        x: s[3] || 0,
        y: s[4] || 0,
        z: s[5] || 0,
        ry: s[6] || 0,
      },
    ]);
  }
  return buildMergedParts(parts);
}

/**
 * Creates a cylinder strut aligned directly between `startPos` and `endPos`
 * in local space, disposing the temporary untransformed cylinder automatically.
 */
export function createEndpointAlignedStrut(radius, startPos, endPos, radialSegments = 6) {
  const p1 = new THREE.Vector3(startPos.x, startPos.y, startPos.z);
  const p2 = new THREE.Vector3(endPos.x, endPos.y, endPos.z);
  _strutDirVec.subVectors(p2, p1);
  const len = Math.max(0.02, _strutDirVec.length());
  _strutDirVec.normalize();

  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegments);
  _strutQuat.setFromUnitVectors(_strutUpVec, _strutDirVec);
  const mat = new THREE.Matrix4().compose(
    p1.clone().add(p2).multiplyScalar(0.5),
    _strutQuat,
    new THREE.Vector3(1, 1, 1)
  );
  geo.applyMatrix4(mat);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Creates a fractured, organically chipped masonry/concrete chunk geometry for
 * `wall_collapse`, `ceiling_collapse`, and rubble debris.
 */
export function createFracturedConcreteGeometry(w, h, d, seed = 1) {
  const geo = new THREE.BoxGeometry(w, h, d, 3, 2, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hVal = Math.sin(x * 19.3 + y * 31.7 + z * 43.1 + seed * 11.7) * 43758.5453;
    const f = hVal - Math.floor(hVal);
    const edgeFactor =
      (Math.abs(x) / Math.max(1e-4, w * 0.5)) * 0.5 +
      (Math.abs(y) / Math.max(1e-4, h * 0.5)) * 0.5;
    const jx = (f - 0.5) * w * 0.14 * edgeFactor;
    const jy = (((f * 1.7) % 1) - 0.5) * h * 0.14 * edgeFactor;
    const jz = (((f * 2.9) % 1) - 0.5) * d * 0.18 * edgeFactor;
    pos.setXYZ(i, x + jx, y + jy, z + jz);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Computes the world-space minimum grounded center Y for an oriented mesh box
 * with local bounds `(min/max)` rotated by `(rx, ry, rz)` above `floorY`.
 */
export function computeMinGroundedCenterY(geometry, rx = 0, ry = 0, rz = 0, floorY = 0) {
  if (!geometry) return floorY;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  if (!bb) return floorY;
  const euler = new THREE.Euler(rx, ry, rz, 'XYZ');
  let minY = Infinity;
  const xs = [bb.min.x, bb.max.x];
  const ys = [bb.min.y, bb.max.y];
  const zs = [bb.min.z, bb.max.z];
  for (let ix = 0; ix < 2; ix += 1) {
    for (let iy = 0; iy < 2; iy += 1) {
      for (let iz = 0; iz < 2; iz += 1) {
        _boxCornersScratch.set(xs[ix], ys[iy], zs[iz]).applyEuler(euler);
        if (_boxCornersScratch.y < minY) minY = _boxCornersScratch.y;
      }
    }
  }
  return floorY - minY;
}

/**
 * Computes axis-aligned world-space half extents `(extentX, extentY, extentZ)`
 * of an oriented box with half-dims `(hx, hy, hz)` rotated by `(rx, ry, rz)`.
 */
export function computeBoxOrientedExtents(hx, hy, hz, rx = 0, ry = 0, rz = 0) {
  const euler = new THREE.Euler(rx, ry, rz, 'XYZ');
  let maxX = 0;
  let maxY = 0;
  let maxZ = 0;
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        _boxCornersScratch.set(sx * hx, sy * hy, sz * hz).applyEuler(euler);
        maxX = Math.max(maxX, Math.abs(_boxCornersScratch.x));
        maxY = Math.max(maxY, Math.abs(_boxCornersScratch.y));
        maxZ = Math.max(maxZ, Math.abs(_boxCornersScratch.z));
      }
    }
  }
  return { extentX: maxX, extentY: maxY, extentZ: maxZ };
}

/**
 * Evaluates a point in rotten furniture shelf local space after `rx` tip and
 * vertical ground placement.
 */
export function evalFurnitureShelfPoint(
  localX,
  localY,
  localZ,
  pivotX,
  pivotY,
  pivotZ,
  rx
) {
  const c = Math.cos(rx);
  const s = Math.sin(rx);
  return {
    x: pivotX + localX,
    y: pivotY + localY * c - localZ * s,
    z: pivotZ + localY * s + localZ * c,
  };
}

export const ROTTEN_FURNITURE_HANDLING_LIMITS = Object.freeze({
  minXOffset: -0.34,
  maxXOffset: 0.34,
  minZOffset: -0.42,
  maxZOffset: 0.42,
});

export function computeRottenFurniturePose(
  {
    pivotX = 0.46,
    spanHalfW = 0.46,
    rackHeight = 1.88,
    rackDepth = 0.46,
    fallenPivotZ = -0.34,
    clearedPivotZ = -1.28,
  } = {},
  dispLocalX = 0,
  dispLocalZ = 0
) {
  const clampedDispX = Math.max(
    ROTTEN_FURNITURE_HANDLING_LIMITS.minXOffset,
    Math.min(ROTTEN_FURNITURE_HANDLING_LIMITS.maxXOffset, Number(dispLocalX) || 0)
  );
  const clampedDispZ = Math.max(
    ROTTEN_FURNITURE_HANDLING_LIMITS.minZOffset,
    Math.min(ROTTEN_FURNITURE_HANDLING_LIMITS.maxZOffset, Number(dispLocalZ) || 0)
  );
  const finalX = pivotX + clampedDispX;
  const finalZ = clearedPivotZ + clampedDispZ;
  const rx = -Math.PI * 0.5 + 0.04;
  return {
    pivotX: finalX,
    pivotY: rackDepth * 0.5 + 0.04,
    pivotZ: finalZ,
    rx,
    spanHalfW,
    rackHeight,
    rackDepth,
    fallenPivotZ,
    clearedPivotZ,
    dispLocalX: clampedDispX,
    dispLocalZ: clampedDispZ,
  };
}

export const FALLING_PIPES_HANDLING_LIMITS = Object.freeze({
  minXOffset: -0.42,
  maxXOffset: 0.42,
  minZOffset: -0.52,
  maxZOffset: 0.52,
});

export function computeFallingPipesPose(
  {
    restX = 0,
    restZ = -0.18,
    fallenY = 0.14,
  } = {},
  dispLocalX = 0,
  dispLocalZ = 0
) {
  const clampedDispX = Math.max(
    FALLING_PIPES_HANDLING_LIMITS.minXOffset,
    Math.min(FALLING_PIPES_HANDLING_LIMITS.maxXOffset, Number(dispLocalX) || 0)
  );
  const clampedDispZ = Math.max(
    FALLING_PIPES_HANDLING_LIMITS.minZOffset,
    Math.min(FALLING_PIPES_HANDLING_LIMITS.maxZOffset, Number(dispLocalZ) || 0)
  );
  return {
    x: restX + clampedDispX,
    y: fallenY,
    z: restZ + clampedDispZ,
    rx: 0.14,
    ry: 0.08,
    rz: 0.06,
    dispLocalX: clampedDispX,
    dispLocalZ: clampedDispZ,
  };
}
