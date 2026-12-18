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
export function computeMinGroundedCenterY(
  geometryOrHalfX,
  rxOrHalfY = 0,
  ryOrHalfZ = 0,
  rzOrRx = 0,
  floorYOrRy = 0,
  rzArg = 0,
  floorYArg = 0
) {
  if (typeof geometryOrHalfX === 'number') {
    const halfX = geometryOrHalfX;
    const halfY = Number(rxOrHalfY) || 0;
    const halfZ = Number(ryOrHalfZ) || 0;
    const rx = Number(rzOrRx) || 0;
    const ry = Number(floorYOrRy) || 0;
    const rz = Number(rzArg) || 0;
    const floorY = Number(floorYArg) || 0;
    const sinX = Math.sin(rx);
    const cosX = Math.cos(rx);
    const sinY = Math.sin(ry);
    const cosY = Math.cos(ry);
    const sinZ = Math.sin(rz);
    const cosZ = Math.cos(rz);
    const r21 = Math.abs(cosX * sinZ + sinX * sinY * cosZ);
    const r22 = Math.abs(cosX * cosZ - sinX * sinY * sinZ);
    const r23 = Math.abs(-sinX * cosY);
    return floorY + halfX * r21 + halfY * r22 + halfZ * r23 + 0.004;
  }

  const geometry = geometryOrHalfX;
  const rx = Number(rxOrHalfY) || 0;
  const ry = Number(ryOrHalfZ) || 0;
  const rz = Number(rzOrRx) || 0;
  const floorY = Number(floorYOrRy) || 0;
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
  rx,
  roll = 0,
  out = null
) {
  const cosP = Math.cos(rx);
  const sinP = Math.sin(rx);
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const x1 = localX * cosR - localY * sinR;
  const y1 = localX * sinR + localY * cosR;
  const z1 = localZ;
  const target = out || { x: 0, y: 0, z: 0 };
  target.x = pivotX + x1;
  target.y = pivotY + y1 * cosP - z1 * sinP;
  target.z = pivotZ + y1 * sinP + z1 * cosP;
  return target;
}

export const ROTTEN_FURNITURE_HANDLING_LIMITS = Object.freeze({
  minDispZ: -3.16,
  maxDispZ: 0.22,
  wallSlideThresholdZ: -0.64,
  clearedThresholdDispZ: -2.95,
});

export function computeRottenFurniturePose(
  params = {},
  dispLocalX = 0,
  dispLocalZ = 0
) {
  const pivotX = Number.isFinite(params.pivotX) ? params.pivotX : 0;
  const spanHalfW = Number.isFinite(params.spanHalfW) ? params.spanHalfW : 1.78;
  const rackHeight = Number.isFinite(params.rackHeight) ? params.rackHeight : 2.94;
  const rackDepth = Number.isFinite(params.rackDepth) ? params.rackDepth : 0.46;
  const fallenPivotZ = Number.isFinite(params.fallenPivotZ) ? params.fallenPivotZ : -1.26;
  const clearedPivotZ = Number.isFinite(params.clearedPivotZ) ? params.clearedPivotZ : -1.52;
  const collapsedPitch = Number.isFinite(params.collapsedPitch)
    ? params.collapsedPitch
    : Math.PI * 0.5;
  const fallenYaw = Number.isFinite(params.fallenYaw) ? params.fallenYaw : 0.014;
  const clearedPitch = Number.isFinite(params.clearedPitch) ? params.clearedPitch : 0.016;
  const clearedYaw = Number.isFinite(params.clearedYaw) ? params.clearedYaw : -0.006;
  const clearedRoll = Number.isFinite(params.clearedRoll) ? params.clearedRoll : -0.005;

  const clampedDispZ = Math.max(
    ROTTEN_FURNITURE_HANDLING_LIMITS.minDispZ,
    Math.min(ROTTEN_FURNITURE_HANDLING_LIMITS.maxDispZ, Number(dispLocalZ) || 0)
  );
  const clampedDispX = Number.isFinite(dispLocalX) ? dispLocalX : 0;
  const curPivotX = pivotX + clampedDispX;

  let compactionT = 0;
  let pitch = collapsedPitch;
  let yaw = fallenYaw;
  let roll = 0;
  let curPivotZ = fallenPivotZ + clampedDispZ;

  if (clampedDispZ < ROTTEN_FURNITURE_HANDLING_LIMITS.wallSlideThresholdZ) {
    const wallSpan =
      ROTTEN_FURNITURE_HANDLING_LIMITS.wallSlideThresholdZ -
      ROTTEN_FURNITURE_HANDLING_LIMITS.minDispZ;
    compactionT = Math.max(
      0,
      Math.min(
        1,
        (ROTTEN_FURNITURE_HANDLING_LIMITS.wallSlideThresholdZ - clampedDispZ) / wallSpan
      )
    );
    const sinCleared = Math.sin(clearedPitch);
    const sinPitch = Math.max(
      sinCleared,
      Math.min(1, 1 - compactionT * (1 - sinCleared))
    );
    pitch = Math.asin(sinPitch);
    const cosPitch = Math.cos(pitch);
    curPivotZ = -1.9 + (clearedPivotZ - -1.9) * cosPitch;
    yaw = fallenYaw + (clearedYaw - fallenYaw) * compactionT;
    roll = clearedRoll * compactionT;
  }

  const sinP = Math.sin(pitch);
  const cosP = Math.cos(pitch);
  const curPivotY =
    spanHalfW *
      (Math.abs(Math.sin(roll)) * Math.abs(cosP) +
        Math.abs(Math.sin(yaw)) * Math.abs(sinP)) +
    0.005 * Math.sin(Math.max(0, Math.min(Math.PI * 0.5, pitch)));

  const minLocalZ = Math.max(-1.98, curPivotZ - rackDepth * cosP);
  const maxLocalZ = Math.min(1.94, curPivotZ + rackHeight * sinP);
  const centerLocalZ = 0.5 * (minLocalZ + maxLocalZ);
  const halfD = Math.max(0.25, 0.5 * (maxLocalZ - minLocalZ));
  const centerLocalX = curPivotX;
  const halfW = spanHalfW;
  const minLocalX = centerLocalX - halfW;
  const maxLocalX = centerLocalX + halfW;
  const pushProgress = Math.max(
    0,
    Math.min(1, -clampedDispZ / -ROTTEN_FURNITURE_HANDLING_LIMITS.minDispZ)
  );
  const gripHeightY = Math.max(0.46, Math.min(1.06, 0.46 + 0.56 * compactionT));
  const corridorClearance = 2.0 - maxLocalZ;
  const maxY = curPivotY + rackHeight * cosP + rackDepth * sinP;

  return {
    dispLocalX: clampedDispX,
    dispLocalZ: clampedDispZ,
    curPivotX,
    curPivotY,
    curPivotZ,
    pivotX: curPivotX,
    pivotY: curPivotY,
    pivotZ: curPivotZ,
    rx: pitch,
    pitch,
    yaw,
    roll,
    compactionT,
    pushProgress,
    minLocalX,
    maxLocalX,
    minLocalZ,
    maxLocalZ,
    centerLocalX,
    centerLocalZ,
    halfW,
    halfD,
    spanHalfW,
    rackHeight,
    rackDepth,
    fallenPivotZ,
    clearedPivotZ,
    gripHeightY,
    corridorClearance,
    maxY,
  };
}

export const FALLING_PIPES_HANDLING_LIMITS = Object.freeze({
  minDispX: -1.7,
  maxDispX: 0.0,
  minDispZ: -1.65,
  maxDispZ: 0.0,
  wallSlideThresholdX: -1.2,
});

export function computeFallingPipesPose(
  params = {},
  dispLocalX = 0,
  dispLocalZ = 0
) {
  const spanHalfW = Number.isFinite(params.spanHalfW) ? params.spanHalfW : 1.08;
  const pipeRadius = Number.isFinite(params.pipeRadius) ? params.pipeRadius : 0.16;
  const restMinY = Number.isFinite(params.restMinY) ? params.restMinY : 0.16;
  const baseImpactZ = Number.isFinite(params.impactZ) ? params.impactZ : 0.0;
  const baseX = Number.isFinite(params.baseX) ? params.baseX : 0.0;

  const clampedDispX = Math.max(
    FALLING_PIPES_HANDLING_LIMITS.minDispX,
    Math.min(FALLING_PIPES_HANDLING_LIMITS.maxDispX, Number(dispLocalX) || 0)
  );
  const clampedDispZ = Math.max(
    FALLING_PIPES_HANDLING_LIMITS.minDispZ,
    Math.min(FALLING_PIPES_HANDLING_LIMITS.maxDispZ, Number(dispLocalZ) || 0)
  );

  const curX = baseX + clampedDispX;
  const curZ = baseImpactZ + clampedDispZ;

  let compactionT = 0;
  let yaw = 0;
  const pitch = 0;
  const roll = 0;

  if (clampedDispX < FALLING_PIPES_HANDLING_LIMITS.wallSlideThresholdX) {
    const xSpan =
      FALLING_PIPES_HANDLING_LIMITS.wallSlideThresholdX -
      FALLING_PIPES_HANDLING_LIMITS.minDispX;
    compactionT = Math.max(
      0,
      Math.min(
        1,
        (FALLING_PIPES_HANDLING_LIMITS.wallSlideThresholdX - clampedDispX) / xSpan
      )
    );
    yaw = (Math.PI * 0.5) * compactionT;
  }

  const minLocalX = -spanHalfW + curX;
  const maxLocalX = spanHalfW + curX;
  const minLocalZ = curZ - pipeRadius;
  const maxLocalZ = curZ + pipeRadius;
  const centerLocalX = curX;
  const centerLocalZ = curZ;
  const halfW = spanHalfW;
  const halfD = pipeRadius;
  const gripHeightY = Math.max(0.35, Math.min(0.95, restMinY + 0.25 * compactionT));
  const corridorClearance = 2.0 - maxLocalZ;
  const pushProgress = Math.max(
    0,
    Math.min(1, -clampedDispZ / -FALLING_PIPES_HANDLING_LIMITS.minDispZ)
  );

  return {
    dispLocalX: clampedDispX,
    dispLocalZ: clampedDispZ,
    curPivotX: curX,
    curPivotY: restMinY,
    curPivotZ: curZ,
    x: curX,
    y: restMinY,
    z: curZ,
    rx: pitch,
    ry: yaw,
    rz: roll,
    pitch,
    yaw,
    roll,
    compactionT,
    pushProgress,
    minLocalX,
    maxLocalX,
    minLocalZ,
    maxLocalZ,
    centerLocalX,
    centerLocalZ,
    halfW,
    halfD,
    gripHeightY,
    corridorClearance,
    maxY: restMinY + pipeRadius * 2,
    baseX,
    baseZ: baseImpactZ,
    cosYaw: Math.cos(params.pipeYaw || 0),
    sinYaw: Math.sin(params.pipeYaw || 0),
  };
}
