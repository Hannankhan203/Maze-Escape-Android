import * as THREE from 'three';
import { CELL_SIZE } from '../world/worldCoords';
import {
  FACE_BOT,
  FACE_TOP,
  buildMergedBoxesWithCulling,
  mergeIndexedGeometries,
} from './geometryOptimization';
import {
  getMazeSurfaceTextureSet,
  resolveTextureQualityPreset,
  syncMaterialSurfaceBundle,
} from './mazeSurfaceTextures';
import { DEFAULT_RENDER_QUALITY_PRESET } from './renderConfig';
import {
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';

/**
 * Procedural underground facility backdrop for THE ABYSS Android.
 *
 * Surrounds the maze with an expansive subterranean industrial cavern:
 * - Midnight-slate cavern sky dome (fog-free, horizon matched to 0x0b111b)
 * - Extended dark concrete sub-facility floor apron (y = -0.72m)
 * - Instanced outer concrete support piers with footings, collars & capitals
 * - High-clearance upper cavern roof deck & transfer girders (cutout-aware)
 * - Overhead steel gantries, suspended HVAC ducts, and draped catenary cables
 * - Dim distant industrial warning beacons (emissive + radial DataTexture halo)
 *
 * Uses pure Uint8Array DataTextures, zero CanvasTexture, zero custom GLSL
 * shaders, zero shadow maps, and zero PointLights/SpotLights.
 */

export const BACKDROP_PALETTE = Object.freeze({
  skyZenith: 0x050810,
  skyMid: 0x080d17,
  skyHorizon: 0x0b111b,
  skyNadir: 0x04070d,
  apron: 0x121b29,
  pierConcrete: 0x1c2739,
  pierHardware: 0x151e2c,
  vaultDeck: 0x141d2c,
  gantrySteel: 0x202d42,
  hvacDuct: 0x26354c,
  cableSheath: 0x141b26,
  beaconAmber: 0xd98a36,
  beaconCrimson: 0xc2483c,
});

const backdropPool = new Map();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hashFloat(i, seed = 101) {
  let h = (i * 374761393 + seed * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function rectsOverlap(ax0, ax1, az0, az1, bx0, bx1, bz0, bz1, margin = 0) {
  return (
    ax0 < bx1 + margin &&
    ax1 > bx0 - margin &&
    az0 < bz1 + margin &&
    az1 > bz0 - margin
  );
}

function subtractCutoutsFromAxisBox(box, cutouts, margin = 0.25) {
  if (!Array.isArray(cutouts) || cutouts.length === 0) {
    return [box];
  }

  let pieces = [box];
  for (let c = 0; c < cutouts.length; c += 1) {
    const cut = cutouts[c];
    if (!cut) continue;
    const cMinX = cut.minX - margin;
    const cMaxX = cut.maxX + margin;
    const cMinZ = cut.minZ - margin;
    const cMaxZ = cut.maxZ + margin;

    const next = [];
    for (let i = 0; i < pieces.length; i += 1) {
      const p = pieces[i];
      const pMinX = p.cx - p.sx * 0.5;
      const pMaxX = p.cx + p.sx * 0.5;
      const pMinZ = p.cz - p.sz * 0.5;
      const pMaxZ = p.cz + p.sz * 0.5;

      if (!rectsOverlap(pMinX, pMaxX, pMinZ, pMaxZ, cMinX, cMaxX, cMinZ, cMaxZ, 0)) {
        next.push(p);
        continue;
      }

      const ix0 = Math.max(pMinX, cMinX);
      const ix1 = Math.min(pMaxX, cMaxX);
      const iz0 = Math.max(pMinZ, cMinZ);
      const iz1 = Math.min(pMaxZ, cMaxZ);

      // Left strip
      if (ix0 - pMinX > 0.15) {
        next.push({
          ...p,
          cx: (pMinX + ix0) * 0.5,
          sx: ix0 - pMinX,
        });
      }
      // Right strip
      if (pMaxX - ix1 > 0.15) {
        next.push({
          ...p,
          cx: (ix1 + pMaxX) * 0.5,
          sx: pMaxX - ix1,
        });
      }
      // Front (-Z) middle strip
      if (iz0 - pMinZ > 0.15 && ix1 - ix0 > 0.15) {
        next.push({
          ...p,
          cx: (ix0 + ix1) * 0.5,
          cz: (pMinZ + iz0) * 0.5,
          sx: ix1 - ix0,
          sz: iz0 - pMinZ,
        });
      }
      // Back (+Z) middle strip
      if (pMaxZ - iz1 > 0.15 && ix1 - ix0 > 0.15) {
        next.push({
          ...p,
          cx: (ix0 + ix1) * 0.5,
          cz: (iz1 + pMaxZ) * 0.5,
          sx: ix1 - ix0,
          sz: pMaxZ - iz1,
        });
      }
    }
    pieces = next;
  }

  return pieces;
}

function getPooledBeaconHaloTexture() {
  const key = 'backdrop:beacon-halo:64';
  let tex = backdropPool.get(key);
  if (tex) return tex;

  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    const dy = (y - half) / half;
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const r = Math.hypot(dx, dy);
      const core = Math.exp(-r * r * 7.2);
      const outer = Math.max(0, 1 - r) ** 2.6 * 0.45;
      const alpha = clamp(core + outer, 0, 1);
      const p = (y * size + x) * 4;
      data[p] = 255;
      data[p + 1] = 255;
      data[p + 2] = 255;
      data[p + 3] = Math.round(alpha * 255);
    }
  }

  tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  markSharedResource(tex);
  backdropPool.set(key, tex);
  return tex;
}

function getPooledBeaconUnitGeometries() {
  const key = 'backdrop:beacon-geos';
  let entry = backdropPool.get(key);
  if (entry) return entry;

  const bulbGeo = new THREE.BoxGeometry(0.32, 0.24, 0.32);
  const haloGeo = new THREE.PlaneGeometry(2.6, 2.6);
  markSharedResource(bulbGeo);
  markSharedResource(haloGeo);

  entry = { bulbGeo, haloGeo };
  backdropPool.set(key, entry);
  return entry;
}

function buildCavernSkyDome(radius) {
  const geo = new THREE.SphereGeometry(radius, 20, 14);
  const posAttr = geo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const cZenith = new THREE.Color(BACKDROP_PALETTE.skyZenith);
  const cMid = new THREE.Color(BACKDROP_PALETTE.skyMid);
  const cHorizon = new THREE.Color(BACKDROP_PALETTE.skyHorizon);
  const cNadir = new THREE.Color(BACKDROP_PALETTE.skyNadir);
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i += 1) {
    const ny = clamp(posAttr.getY(i) / radius, -1, 1);
    if (ny >= 0) {
      if (ny < 0.28) {
        tmp.copy(cHorizon).lerp(cMid, ny / 0.28);
      } else {
        tmp.copy(cMid).lerp(cZenith, (ny - 0.28) / 0.72);
      }
    } else {
      tmp.copy(cHorizon).lerp(cNadir, Math.min(1, -ny * 1.8));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'backdrop-cavern-sky-dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

function buildInstancedConcretePiers(positions, height, baseY, material, name) {
  if (!positions || positions.length === 0) return null;

  // Compact multi-part pier silhouette merged into a single prototype geometry
  // (footing + main shaft + mid collar + flared capital) -> 1 draw call per ring.
  const footH = 1.1;
  const capH = 1.15;
  const shaftH = Math.max(2, height - footH - capH);
  const protoGeo = buildMergedBoxesWithCulling(
    [
      {
        cx: 0,
        cy: baseY + footH * 0.5,
        cz: 0,
        sx: 2.35,
        sy: footH,
        sz: 2.35,
        shade: 0.84,
        cullFaces: FACE_BOT,
      },
      {
        cx: 0,
        cy: baseY + footH + shaftH * 0.5,
        cz: 0,
        sx: 1.65,
        sy: shaftH,
        sz: 1.65,
        shade: 0.96,
        cullFaces: FACE_TOP | FACE_BOT,
      },
      {
        cx: 0,
        cy: baseY + footH + shaftH * 0.52,
        cz: 0,
        sx: 1.92,
        sy: 0.42,
        sz: 1.92,
        shade: 0.88,
        cullFaces: 0,
      },
      {
        cx: 0,
        cy: baseY + footH + shaftH + capH * 0.5,
        cz: 0,
        sx: 2.45,
        sy: capH,
        sz: 2.45,
        shade: 0.9,
        cullFaces: FACE_TOP,
      },
    ],
    { tileUnits: 3.2, worldTileUVs: false, includeVertexColors: true }
  );

  if (!protoGeo) return null;

  const mesh = new THREE.InstancedMesh(protoGeo, material, positions.length);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = true;

  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const color = new THREE.Color();

  for (let i = 0; i < positions.length; i += 1) {
    const p = positions[i];
    const s = p.scale ?? 1;
    pos.set(p.x, 0, p.z);
    quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.rotY || 0);
    scale.set(s, 1, s);
    mat4.compose(pos, quat, scale);
    mesh.setMatrixAt(i, mat4);

    const tone = 0.86 + hashFloat(i, 401) * 0.22;
    color.setRGB(tone, tone, tone * 1.03);
    mesh.setColorAt(i, color);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  return mesh;
}

function buildPerimeterRingPositions(halfW, halfD, margin, spacing, seedOffset = 0) {
  const rx = halfW + margin;
  const rz = halfD + margin;
  const countX = Math.max(3, Math.round((rx * 2) / spacing));
  const countZ = Math.max(3, Math.round((rz * 2) / spacing));
  const out = [];

  for (let i = 0; i <= countX; i += 1) {
    const t = i / countX;
    const x = -rx + t * rx * 2;
    out.push({ x, z: -rz, scale: 0.95 + hashFloat(i + seedOffset, 17) * 0.14 });
    out.push({ x, z: rz, scale: 0.95 + hashFloat(i + seedOffset, 31) * 0.14 });
  }
  for (let j = 1; j < countZ; j += 1) {
    const t = j / countZ;
    const z = -rz + t * rz * 2;
    out.push({ x: -rx, z, scale: 0.95 + hashFloat(j + seedOffset, 53) * 0.14 });
    out.push({ x: rx, z, scale: 0.95 + hashFloat(j + seedOffset, 71) * 0.14 });
  }

  return out;
}

function createBackdropContext(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    shaftCutouts = [],
    surfaceSet = null,
  } = {}
) {
  const rows = maze?.grid?.length || maze?.rows || 13;
  const cols = maze?.grid?.[0]?.length || maze?.cols || 13;
  const mazeWidth = cols * CELL_SIZE;
  const mazeDepth = rows * CELL_SIZE;
  const halfW = mazeWidth * 0.5;
  const halfD = mazeDepth * 0.5;
  const maxSpan = Math.max(mazeWidth, mazeDepth);

  const preset = resolveTextureQualityPreset(qualityPreset);
  const resolvedSurfaceSet =
    surfaceSet || getMazeSurfaceTextureSet({ qualityPreset: preset });

  const root = new THREE.Group();
  root.name = 'underground-backdrop-root';

  const coreGroup = new THREE.Group();
  coreGroup.name = 'backdrop-core-layer';
  const extendedGroup = new THREE.Group();
  extendedGroup.name = 'backdrop-extended-layer';
  root.add(coreGroup, extendedGroup);

  return {
    mazeWidth,
    mazeDepth,
    halfW,
    halfD,
    maxSpan,
    preset,
    resolvedSurfaceSet,
    shaftCutouts,
    root,
    coreGroup,
    extendedGroup,
    vaultDeckY: 14.2,
    pierBaseY: -0.72,
    apronMesh: null,
    apronMat: null,
    pierMat: null,
    innerPierPositions: [],
    outerPierPositions: [],
    innerPiersMesh: null,
    outerPiersMesh: null,
    vaultMesh: null,
    vaultMat: null,
    gantryMat: null,
    ductMat: null,
    cableMat: null,
  };
}

function addBackdropSkyAndApron(ctx) {
  const {
    maxSpan,
    resolvedSurfaceSet,
    coreGroup,
    pierBaseY,
  } = ctx;

  // -------------------------------------------------------------------------
  // 1. Cavern Sky Dome (always visible, fog-free horizon match to 0x0b111b)
  // -------------------------------------------------------------------------
  const skyRadius = Math.max(110, Math.min(340, maxSpan * 0.88 + 64));
  const skyDome = buildCavernSkyDome(skyRadius);
  coreGroup.add(skyDome);

  // -------------------------------------------------------------------------
  // 2. Extended Dark Concrete Sub-Facility Floor Apron (y = -0.72m)
  // -------------------------------------------------------------------------
  const apronSize = Math.max(120, maxSpan + 72);
  const apronGeo = new THREE.PlaneGeometry(apronSize, apronSize);
  apronGeo.rotateX(-Math.PI / 2);
  const apronUv = apronGeo.attributes.uv;
  const apronRepeat = Math.max(6, Math.round(apronSize / (CELL_SIZE * 2)));
  for (let i = 0; i < apronUv.count; i += 1) {
    apronUv.setXY(i, apronUv.getX(i) * apronRepeat, apronUv.getY(i) * apronRepeat);
  }
  apronUv.needsUpdate = true;

  const apronMat = createTieredMaterial(
    {
      color: BACKDROP_PALETTE.apron,
      map: resolvedSurfaceSet.floor.map,
    },
    { useLambert: true, lambertColorLift: 0.03 }
  );
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.name = 'backdrop-subfloor-apron';
  apronMesh.position.y = pierBaseY;
  apronMesh.castShadow = false;
  apronMesh.receiveShadow = false;
  coreGroup.add(apronMesh);

  ctx.apronMesh = apronMesh;
  ctx.apronMat = apronMat;
}

function addBackdropPiers(ctx) {
  const {
    halfW,
    halfD,
    maxSpan,
    resolvedSurfaceSet,
    coreGroup,
    extendedGroup,
    vaultDeckY,
    pierBaseY,
  } = ctx;

  // -------------------------------------------------------------------------
  // 3. Instanced Outer Concrete Cavern Support Piers (Inner + Outer Rings)
  // -------------------------------------------------------------------------
  const pierHeight = vaultDeckY - pierBaseY;

  const innerSpacing = Math.max(16, Math.min(26, maxSpan * 0.28));
  const innerPierPositions = buildPerimeterRingPositions(
    halfW,
    halfD,
    7.5,
    innerSpacing,
    10
  );
  const outerSpacing = Math.max(22, Math.min(34, maxSpan * 0.36));
  const outerPierPositions = buildPerimeterRingPositions(
    halfW,
    halfD,
    22.5,
    outerSpacing,
    110
  );

  let pierMat = null;
  let innerPiersMesh = null;
  let outerPiersMesh = null;

  if (innerPierPositions.length > 0 || outerPierPositions.length > 0) {
    pierMat = createTieredMaterial(
      {
        color: BACKDROP_PALETTE.pierConcrete,
        map: resolvedSurfaceSet.wall.map,
        vertexColors: true,
      },
      { useLambert: true, lambertColorLift: 0.03 }
    );

    innerPiersMesh = buildInstancedConcretePiers(
      innerPierPositions,
      pierHeight,
      pierBaseY,
      pierMat,
      'backdrop-inner-piers'
    );
    if (innerPiersMesh) {
      coreGroup.add(innerPiersMesh);
    }

    outerPiersMesh = buildInstancedConcretePiers(
      outerPierPositions,
      pierHeight,
      pierBaseY,
      pierMat,
      'backdrop-outer-piers'
    );
    if (outerPiersMesh) {
      extendedGroup.add(outerPiersMesh);
    }
  }

  ctx.pierMat = pierMat;
  ctx.innerPierPositions = innerPierPositions;
  ctx.outerPierPositions = outerPierPositions;
  ctx.innerPiersMesh = innerPiersMesh;
  ctx.outerPiersMesh = outerPiersMesh;
}

function addBackdropVaultRoof(ctx) {
  const {
    mazeWidth,
    mazeDepth,
    shaftCutouts,
    resolvedSurfaceSet,
    coreGroup,
    vaultDeckY,
  } = ctx;

  // -------------------------------------------------------------------------
  // 4. Upper Cavern Concrete Roof Deck & Transfer Girders (Cutout-Aware)
  // -------------------------------------------------------------------------
  const vaultSpanW = mazeWidth + 56;
  const vaultSpanD = mazeDepth + 56;
  const vaultBoxes = subtractCutoutsFromAxisBox(
    {
      cx: 0,
      cy: vaultDeckY + 0.55,
      cz: 0,
      sx: vaultSpanW,
      sy: 1.1,
      sz: vaultSpanD,
      shade: 0.9,
      cullFaces: FACE_TOP,
    },
    shaftCutouts,
    0.45
  );

  // Primary vault concrete transfer ribs spanning X every ~18m
  const transferCount = Math.max(3, Math.min(8, Math.round(vaultSpanD / 18)));
  for (let i = 0; i < transferCount; i += 1) {
    const t = (i + 0.5) / transferCount;
    const z = -vaultSpanD * 0.5 + t * vaultSpanD;
    const girderPieces = subtractCutoutsFromAxisBox(
      {
        cx: 0,
        cy: vaultDeckY - 0.65,
        cz: z,
        sx: vaultSpanW,
        sy: 1.3,
        sz: 1.1,
        shade: 0.96,
        cullFaces: FACE_TOP,
      },
      shaftCutouts,
      0.55
    );
    for (let k = 0; k < girderPieces.length; k += 1) {
      vaultBoxes.push(girderPieces[k]);
    }
  }

  const vaultGeo = buildMergedBoxesWithCulling(vaultBoxes, {
    tileUnits: CELL_SIZE * 3,
    worldTileUVs: true,
    includeVertexColors: true,
  });
  let vaultMat = null;
  let vaultMesh = null;
  if (vaultGeo) {
    vaultMat = createTieredMaterial(
      {
        color: BACKDROP_PALETTE.vaultDeck,
        map: resolvedSurfaceSet.ceiling.map,
        vertexColors: true,
      },
      { useLambert: true, lambertColorLift: 0.03 }
    );
    vaultMesh = new THREE.Mesh(vaultGeo, vaultMat);
    vaultMesh.name = 'backdrop-cavern-vault-roof';
    vaultMesh.castShadow = false;
    vaultMesh.receiveShadow = false;
    coreGroup.add(vaultMesh);
  }

  ctx.vaultMat = vaultMat;
  ctx.vaultMesh = vaultMesh;
}

function addBackdropGantries(ctx) {
  const {
    mazeWidth,
    mazeDepth,
    shaftCutouts,
    extendedGroup,
  } = ctx;

  // -------------------------------------------------------------------------
  // 5. Overhead Steel Gantries & Cross-Trusses (Extended Layer, y = 11.4..13.5m)
  // -------------------------------------------------------------------------
  const gantryBoxes = [];
  const gantrySpanX = mazeWidth + 32;
  const gantrySpanZ = mazeDepth + 32;
  const gantryLines = Math.max(2, Math.min(5, Math.round(gantrySpanZ / 22)));
  const gantryY = 11.8;

  for (let i = 0; i < gantryLines; i += 1) {
    const z =
      gantryLines === 1
        ? 0
        : -gantrySpanZ * 0.36 + (i / (gantryLines - 1)) * gantrySpanZ * 0.72;

    const topChordPieces = subtractCutoutsFromAxisBox(
      {
        cx: 0,
        cy: gantryY + 0.72,
        cz: z,
        sx: gantrySpanX,
        sy: 0.24,
        sz: 0.42,
        shade: 1.0,
      },
      shaftCutouts,
      0.7
    );
    const botChordPieces = subtractCutoutsFromAxisBox(
      {
        cx: 0,
        cy: gantryY - 0.56,
        cz: z,
        sx: gantrySpanX,
        sy: 0.22,
        sz: 0.42,
        shade: 0.9,
      },
      shaftCutouts,
      0.7
    );
    for (let k = 0; k < topChordPieces.length; k += 1) gantryBoxes.push(topChordPieces[k]);
    for (let k = 0; k < botChordPieces.length; k += 1) gantryBoxes.push(botChordPieces[k]);

    // Vertical truss struts along each chord
    const strutStep = Math.max(6.5, gantrySpanX / 12);
    for (let x = -gantrySpanX * 0.46; x <= gantrySpanX * 0.46; x += strutStep) {
      let overlapsShaft = false;
      for (let c = 0; c < shaftCutouts.length; c += 1) {
        const cut = shaftCutouts[c];
        if (rectsOverlap(x - 0.3, x + 0.3, z - 0.3, z + 0.3, cut.minX, cut.maxX, cut.minZ, cut.maxZ, 0.7)) {
          overlapsShaft = true;
          break;
        }
      }
      if (overlapsShaft) continue;
      gantryBoxes.push({
        cx: x,
        cy: gantryY + 0.08,
        cz: z,
        sx: 0.16,
        sy: 1.1,
        sz: 0.24,
        shade: 0.94,
      });
    }
  }

  const gantryGeo = buildMergedBoxesWithCulling(gantryBoxes, {
    tileUnits: 2.5,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  let gantryMat = null;
  if (gantryGeo) {
    gantryMat = createTieredMaterial(
      {
        color: BACKDROP_PALETTE.gantrySteel,
        roughness: 0.72,
        metalness: 0.52,
        vertexColors: true,
      },
      { useLambert: true, lambertColorLift: 0.04 }
    );
    const gantryMesh = new THREE.Mesh(gantryGeo, gantryMat);
    gantryMesh.name = 'backdrop-overhead-gantries';
    gantryMesh.castShadow = false;
    gantryMesh.receiveShadow = false;
    extendedGroup.add(gantryMesh);
  }

  ctx.gantryMat = gantryMat;
}

function addBackdropDucts(ctx) {
  const {
    mazeWidth,
    mazeDepth,
    halfW,
    halfD,
    pierBaseY,
    extendedGroup,
  } = ctx;

  // -------------------------------------------------------------------------
  // 6. Suspended Industrial HVAC Trunk Ducts & Perimeter Risers (Extended)
  // -------------------------------------------------------------------------
  const ductBoxes = [];
  const ductY = 10.9;
  const ductSideX = halfW + 9.5;
  const ductSideZ = halfD + 9.5;

  // Perimeter horizontal main exhaust manifolds around the cavern gallery
  ductBoxes.push(
    {
      cx: -ductSideX,
      cy: ductY,
      cz: 0,
      sx: 1.45,
      sy: 1.25,
      sz: mazeDepth + 20,
      shade: 0.96,
    },
    {
      cx: ductSideX,
      cy: ductY,
      cz: 0,
      sx: 1.45,
      sy: 1.25,
      sz: mazeDepth + 20,
      shade: 0.96,
    },
    {
      cx: 0,
      cy: ductY,
      cz: -ductSideZ,
      sx: mazeWidth + 20,
      sy: 1.25,
      sz: 1.45,
      shade: 0.93,
    },
    {
      cx: 0,
      cy: ductY,
      cz: ductSideZ,
      sx: mazeWidth + 20,
      sy: 1.25,
      sz: 1.45,
      shade: 0.93,
    }
  );

  // Corner vertical exhaust risers connecting manifolds to sub-floor apron
  const cornerSigns = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  const riserH = ductY - pierBaseY;
  for (let i = 0; i < cornerSigns.length; i += 1) {
    const [sx, sz] = cornerSigns[i];
    ductBoxes.push({
      cx: sx * ductSideX,
      cy: pierBaseY + riserH * 0.5,
      cz: sz * ductSideZ,
      sx: 1.55,
      sy: riserH,
      sz: 1.55,
      shade: 0.88,
      cullFaces: FACE_BOT,
    });
  }

  const ductGeo = buildMergedBoxesWithCulling(ductBoxes, {
    tileUnits: 3.0,
    worldTileUVs: false,
    includeVertexColors: true,
  });
  let ductMat = null;
  if (ductGeo) {
    ductMat = createTieredMaterial(
      {
        color: BACKDROP_PALETTE.hvacDuct,
        roughness: 0.62,
        metalness: 0.48,
        vertexColors: true,
      },
      { useLambert: true, lambertColorLift: 0.04 }
    );
    const ductMesh = new THREE.Mesh(ductGeo, ductMat);
    ductMesh.name = 'backdrop-cavern-hvac-ducts';
    ductMesh.castShadow = false;
    ductMesh.receiveShadow = false;
    extendedGroup.add(ductMesh);
  }

  ctx.ductMat = ductMat;
}

function addBackdropCables(ctx) {
  const {
    halfW,
    halfD,
    extendedGroup,
  } = ctx;

  // -------------------------------------------------------------------------
  // 7. Draped Catenary Power Cables (Extended Layer, y >= 8.6m, Cutout-Safe)
  // -------------------------------------------------------------------------
  const ductSideX = halfW + 9.5;
  const ductSideZ = halfD + 9.5;
  const cableGeos = [];
  const cablePerimeterPairs = [
    [new THREE.Vector3(-ductSideX, 11.4, -ductSideZ * 0.7), new THREE.Vector3(-ductSideX, 11.4, ductSideZ * 0.7)],
    [new THREE.Vector3(ductSideX, 11.4, -ductSideZ * 0.7), new THREE.Vector3(ductSideX, 11.4, ductSideZ * 0.7)],
    [new THREE.Vector3(-ductSideX * 0.7, 11.4, -ductSideZ), new THREE.Vector3(ductSideX * 0.7, 11.4, -ductSideZ)],
    [new THREE.Vector3(-ductSideX * 0.7, 11.4, ductSideZ), new THREE.Vector3(ductSideX * 0.7, 11.4, ductSideZ)],
  ];

  for (let i = 0; i < cablePerimeterPairs.length; i += 1) {
    const [a, b] = cablePerimeterPairs[i];
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    mid.y = 9.15 + hashFloat(i, 811) * 0.75;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const tubeGeo = new THREE.TubeGeometry(curve, 12, 0.085, 5, false);
    cableGeos.push(tubeGeo);
  }

  const mergedCableGeo = mergeIndexedGeometries(cableGeos, {
    includeVertexColors: false,
    disposeInputs: true,
  });
  let cableMat = null;
  if (mergedCableGeo) {
    cableMat = createTieredMaterial(
      {
        color: BACKDROP_PALETTE.cableSheath,
        roughness: 0.84,
        metalness: 0.18,
      },
      { useLambert: true, lambertColorLift: 0.03 }
    );
    const cableMesh = new THREE.Mesh(mergedCableGeo, cableMat);
    cableMesh.name = 'backdrop-catenary-cables';
    cableMesh.castShadow = false;
    cableMesh.receiveShadow = false;
    extendedGroup.add(cableMesh);
  }

  ctx.cableMat = cableMat;
}

function addBackdropBeaconsAndFinalize(ctx) {
  const {
    preset,
    root,
    coreGroup,
    extendedGroup,
    apronMesh,
    innerPiersMesh,
    outerPiersMesh,
    vaultMesh,
    apronMat,
    pierMat,
    vaultMat,
    gantryMat,
    ductMat,
    cableMat,
    innerPierPositions,
    outerPierPositions,
  } = ctx;

  // -------------------------------------------------------------------------
  // 8. Dim Distant Industrial Warning Beacons (Emissive + Optional Halo)
  // -------------------------------------------------------------------------
  const beaconPositions = [];
  for (let i = 0; i < innerPierPositions.length; i += 2) {
    const p = innerPierPositions[i];
    beaconPositions.push({
      x: p.x,
      y: 8.6 + (i % 3) * 0.65,
      z: p.z,
      phase: hashFloat(i, 929) * Math.PI * 2,
      speed: 0.9 + hashFloat(i, 953) * 0.8,
      isCrimson: i % 4 === 0,
    });
  }

  let beaconBulbMat = null;
  let beaconHaloMat = null;
  let beaconBulbMesh = null;
  let beaconHaloMesh = null;

  if (beaconPositions.length > 0) {
    const beaconUnit = getPooledBeaconUnitGeometries();
    beaconBulbMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: true,
    });
    beaconHaloMat = new THREE.MeshBasicMaterial({
      map: getPooledBeaconHaloTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });

    beaconBulbMesh = new THREE.InstancedMesh(
      beaconUnit.bulbGeo,
      beaconBulbMat,
      beaconPositions.length
    );
    beaconBulbMesh.name = 'backdrop-warning-beacons';
    beaconBulbMesh.castShadow = false;
    beaconBulbMesh.receiveShadow = false;

    beaconHaloMesh = new THREE.InstancedMesh(
      beaconUnit.haloGeo,
      beaconHaloMat,
      beaconPositions.length
    );
    beaconHaloMesh.name = 'backdrop-warning-beacon-halos';
    beaconHaloMesh.castShadow = false;
    beaconHaloMesh.receiveShadow = false;

    const m4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const col = new THREE.Color();
    const centerLook = new THREE.Vector3(0, 8.8, 0);
    const lookMat = new THREE.Matrix4();

    for (let i = 0; i < beaconPositions.length; i += 1) {
      const b = beaconPositions[i];
      pos.set(b.x, b.y, b.z);
      m4.compose(pos, quat, scl);
      beaconBulbMesh.setMatrixAt(i, m4);

      lookMat.lookAt(pos, centerLook, THREE.Object3D.DEFAULT_UP);
      quat.setFromRotationMatrix(lookMat);
      m4.compose(pos, quat, scl);
      beaconHaloMesh.setMatrixAt(i, m4);

      col.setHex(b.isCrimson ? BACKDROP_PALETTE.beaconCrimson : BACKDROP_PALETTE.beaconAmber);
      beaconBulbMesh.setColorAt(i, col);
      beaconHaloMesh.setColorAt(i, col);
    }

    beaconBulbMesh.instanceMatrix.needsUpdate = true;
    beaconHaloMesh.instanceMatrix.needsUpdate = true;
    if (beaconBulbMesh.instanceColor) beaconBulbMesh.instanceColor.needsUpdate = true;
    if (beaconHaloMesh.instanceColor) beaconHaloMesh.instanceColor.needsUpdate = true;
    beaconBulbMesh.computeBoundingBox();
    beaconBulbMesh.computeBoundingSphere();
    beaconHaloMesh.computeBoundingBox();
    beaconHaloMesh.computeBoundingSphere();

    extendedGroup.add(beaconBulbMesh);
    extendedGroup.add(beaconHaloMesh);
  }

  root.userData = {
    isUndergroundBackdrop: true,
    coreGroup,
    extendedGroup,
    apronMesh,
    innerPiersMesh,
    outerPiersMesh,
    vaultMesh,
    apronMat,
    pierMat,
    vaultMat,
    gantryMat,
    ductMat,
    cableMat,
    beaconBulbMat,
    beaconHaloMat,
    beaconBulbMesh,
    beaconHaloMesh,
    beaconPositions,
    pierCount: innerPierPositions.length + outerPierPositions.length,
    innerPierCount: innerPierPositions.length,
    outerPierCount: outerPierPositions.length,
    beaconCount: beaconPositions.length,
    activeDetail: preset,
    tempColor: new THREE.Color(),
  };

  syncUndergroundBackdropQuality(root, preset);
  return root;
}

/**
 * Builds the procedural underground facility backdrop scaled to the active maze.
 * Detailed outer infrastructure lives in `extendedGroup` and beacon halos in
 * `beaconHaloMesh` so quality presets toggle detail live without rebuilding.
 */
export function buildUndergroundBackdrop(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    shaftCutouts = [],
    surfaceSet = null,
  } = {}
) {
  const ctx = createBackdropContext(maze, {
    qualityPreset,
    shaftCutouts,
    surfaceSet,
  });
  addBackdropSkyAndApron(ctx);
  addBackdropPiers(ctx);
  addBackdropVaultRoof(ctx);
  addBackdropGantries(ctx);
  addBackdropDucts(ctx);
  addBackdropCables(ctx);
  return addBackdropBeaconsAndFinalize(ctx);
}

/**
 * Cancellable, time-sliced async variant of `buildUndergroundBackdrop` so the
 * High-preset cavern backdrop yields to the JS event loop via `checkpoint`
 * between geometry/cutout stages.
 */
export async function buildUndergroundBackdropAsync(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    shaftCutouts = [],
    surfaceSet = null,
    checkpoint = null,
  } = {}
) {
  const ctx = createBackdropContext(maze, {
    qualityPreset,
    shaftCutouts,
    surfaceSet,
  });
  const stages = [
    addBackdropSkyAndApron,
    addBackdropPiers,
    addBackdropVaultRoof,
    addBackdropGantries,
    addBackdropDucts,
    addBackdropCables,
    addBackdropBeaconsAndFinalize,
  ];

  for (let i = 0; i < stages.length; i += 1) {
    if (checkpoint && !(await checkpoint())) {
      disposeUndergroundBackdrop(ctx.root);
      return null;
    }
    stages[i](ctx);
  }

  return ctx.root;
}

/**
 * Updates backdrop visibility and surface texture bindings in place when the
 * graphics quality preset changes — without rebuilding any geometry.
 */
export function syncUndergroundBackdropQuality(
  backdropGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!backdropGroup || !backdropGroup.userData?.isUndergroundBackdrop) return;
  const preset = resolveTextureQualityPreset(qualityPreset);
  const ud = backdropGroup.userData;
  const showBackdrop = preset === 'high';

  backdropGroup.visible = showBackdrop;
  if (ud.coreGroup) {
    ud.coreGroup.visible = showBackdrop;
  }
  if (ud.extendedGroup) {
    ud.extendedGroup.visible = showBackdrop;
  }
  if (ud.beaconHaloMesh) {
    ud.beaconHaloMesh.visible = showBackdrop;
  }

  if (showBackdrop) {
    const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset: preset });
    if (ud.apronMat) {
      syncMaterialSurfaceBundle(ud.apronMat, surfaceSet.floor, false, false, false);
    }
    if (ud.pierMat) {
      syncMaterialSurfaceBundle(ud.pierMat, surfaceSet.wall, false, false, false);
    }
    if (ud.vaultMat) {
      syncMaterialSurfaceBundle(ud.vaultMat, surfaceSet.ceiling, false, false, false);
    }
  }
  ud.activeDetail = preset;
}

/**
 * Applies a subtle, zero-allocation industrial pulse to distant cavern warning
 * beacons. Skips animation automatically on performance preset or reducedMotion.
 */
export function updateUndergroundBackdrop(
  backdropGroup,
  elapsedSec,
  { reducedMotion = false, qualityPreset = DEFAULT_RENDER_QUALITY_PRESET } = {}
) {
  if (!backdropGroup || !backdropGroup.userData?.isUndergroundBackdrop) return;
  const ud = backdropGroup.userData;
  if (!ud.extendedGroup?.visible || !ud.beaconBulbMesh) return;
  if (reducedMotion || qualityPreset === 'performance') return;

  // Distant cavern warning beacons pulse slowly; updating at ~15 Hz with a
  // change epsilon eliminates ~75% of per-frame instanceColor GPU uploads.
  const lastSec = ud.lastBeaconUpdateSec;
  if (
    Number.isFinite(lastSec) &&
    elapsedSec >= lastSec &&
    elapsedSec - lastSec < 0.066
  ) {
    return;
  }
  ud.lastBeaconUpdateSec = elapsedSec;

  const beacons = ud.beaconPositions;
  const col = ud.tempColor;
  const bulbMesh = ud.beaconBulbMesh;
  const haloMesh = ud.beaconHaloMesh;
  const halosVisible = Boolean(haloMesh && haloMesh.visible);
  let anyChanged = false;

  for (let i = 0; i < beacons.length; i += 1) {
    const b = beacons[i];
    const wave = 0.65 + 0.35 * Math.sin(elapsedSec * b.speed + b.phase);
    if (Number.isFinite(b.lastWave) && Math.abs(wave - b.lastWave) < 0.012) {
      continue;
    }
    b.lastWave = wave;
    anyChanged = true;
    col
      .setHex(b.isCrimson ? BACKDROP_PALETTE.beaconCrimson : BACKDROP_PALETTE.beaconAmber)
      .multiplyScalar(wave);
    bulbMesh.setColorAt(i, col);
    if (halosVisible) {
      haloMesh.setColorAt(i, col);
    }
  }

  if (anyChanged) {
    if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
    if (halosVisible && haloMesh.instanceColor) {
      haloMesh.instanceColor.needsUpdate = true;
    }
  }
}

export function disposeUndergroundBackdrop(backdropGroup) {
  if (!backdropGroup) return false;

  const disposedGeos = new Set();
  const disposedMats = new Set();

  backdropGroup.traverse((node) => {
    if (node.geometry && !isSharedResource(node.geometry) && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore teardown errors on lost context.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (m && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          if (m.userData?.tierPeer) {
            disposedMats.add(m.userData.tierPeer);
          }
          disposeMaterialWithTierPeer(m);
        }
      }
    }
  });

  if (backdropGroup.parent) {
    backdropGroup.parent.remove(backdropGroup);
  }
  backdropGroup.clear();
  return true;
}

export function disposeBackdropSharedPools() {
  for (const entry of backdropPool.values()) {
    if (!entry) continue;
    if (typeof entry.dispose === 'function') {
      entry.dispose();
    } else if (typeof entry === 'object') {
      entry.bulbGeo?.dispose?.();
      entry.haloGeo?.dispose?.();
    }
  }
  backdropPool.clear();
}

export function getBackdropPoolStats() {
  return {
    entries: backdropPool.size,
  };
}

registerSharedPoolClearer(disposeBackdropSharedPools);
