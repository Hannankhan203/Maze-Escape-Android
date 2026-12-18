import * as THREE from 'three';
import { CEILING_COLLAPSE_CONSTANTS } from '../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../generation/hazardTypes';
import { MAZE_CEILING_CONFIG } from '../buildMazeCeiling';
import {
  buildMergedParts,
  createFracturedConcreteGeometry,
} from './hazardGeometryHelpers';
import {
  HAZARD_PALETTE,
  createHazardInstanceMaterial,
  getPooledHazardGeometry,
} from './hazardPools';

function setSharedKey(mesh, sharedMaterialKey) {
  mesh.userData = {
    ...(mesh.userData || {}),
    sharedMaterialKey,
  };
  return mesh;
}

/**
 * Builds the `ceiling_collapse` overhead soffit failure assembly.
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`
 * (`CEILING_COLLAPSE`).
 *
 * Android adaptation:
 * - Zero `CanvasTexture`, zero `onBeforeCompile`, zero `PointLight`.
 * - Pre-allocated dust puff meshes are tagged `hazardParticleBuffer` and gated
 *   on `particlesEnabled && !reducedMotion`.
 * - Renders a subtle flush precast soffit inspection rim (`ceilingSoffitRimMesh`)
 *   with `polygonOffset` at `soffitY - 0.006` so dormant `ceiling_collapse` has
 *   non-empty visible structural triangles in P03 while fractured cracks, cavity,
 *   rebar, rubble slabs, and dust puffs remain staged (`visible: false`) for
 *   future runtime state transitions.
 */
export function buildCeilingCollapseMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const soffitY = Number.isFinite(hazardData.ceilingSoffitY)
    ? hazardData.ceilingSoffitY
    : MAZE_CEILING_CONFIG.soffitY;
  const patchOffsetX = Number.isFinite(hazardData.localPatchOffset?.x)
    ? hazardData.localPatchOffset.x
    : 0;
  const patchOffsetZ = Number.isFinite(hazardData.localPatchOffset?.z)
    ? hazardData.localPatchOffset.z
    : 0;
  const collapseYaw = Number.isFinite(hazardData.collapseYaw)
    ? hazardData.collapseYaw
    : 0;
  const rubbleHalfW = Number.isFinite(hazardData.rubbleHalfW)
    ? Math.max(0.44, hazardData.rubbleHalfW)
    : CEILING_COLLAPSE_CONSTANTS.rubbleHalfW;
  const defaultHalfD = Number.isFinite(hazardData.rubbleHalfD)
    ? Math.max(0.44, hazardData.rubbleHalfD)
    : CEILING_COLLAPSE_CONSTANTS.rubbleHalfD;
  const rubbleMinLocalZ = Number.isFinite(hazardData.rubbleMinLocalZ)
    ? hazardData.rubbleMinLocalZ
    : -defaultHalfD;
  const rubbleMaxLocalZ = Number.isFinite(hazardData.rubbleMaxLocalZ)
    ? hazardData.rubbleMaxLocalZ
    : defaultHalfD;
  const rubbleCenterLocalZ = Number.isFinite(hazardData.rubbleCenterLocalZ)
    ? hazardData.rubbleCenterLocalZ
    : (rubbleMinLocalZ + rubbleMaxLocalZ) * 0.5;
  const rubbleHalfD = Math.max(0.44, (rubbleMaxLocalZ - rubbleMinLocalZ) * 0.5);

  const clampLocalX = (val, halfExtent) => {
    const lim = rubbleHalfW - halfExtent;
    if (lim <= 0) return 0;
    return Math.max(-lim, Math.min(lim, val));
  };
  const clampLocalZ = (val, halfExtent) => {
    const minZ = rubbleMinLocalZ + halfExtent;
    const maxZ = rubbleMaxLocalZ - halfExtent;
    if (minZ > maxZ) return rubbleCenterLocalZ;
    return Math.max(minZ, Math.min(maxZ, val));
  };

  const ceilingPatchGroup = new THREE.Group();
  ceilingPatchGroup.name = 'hazard-ceiling-patch';
  ceilingPatchGroup.position.set(patchOffsetX, 0, patchOffsetZ);
  ceilingPatchGroup.rotation.y = collapseYaw;
  root.add(ceilingPatchGroup);

  const soffitMat = bundle.ceilingSoffit;
  const spallMat = bundle.ceilingSpall;
  const cavityMat = bundle.ceilingCavity;
  const crackMat = bundle.ceilingCrack;
  const rebarMat = bundle.ceilingRebar;
  const woodMat = bundle['env:weatheredTimber'] || bundle['env:weatheredWood'];
  const rustMat = bundle['env:rustyMetal'];

  const ceilingDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.98,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'ceilingDust' }
  );

  const ceilingOverheadGroup = new THREE.Group();
  ceilingOverheadGroup.name = 'hazard-ceiling-overhead';
  ceilingPatchGroup.add(ceilingOverheadGroup);

  // Flush precast soffit bay collar + structural seam fasteners (visible flush
  // on ceiling deck with polygonOffset so zero z-fighting occurs).
  const rimGeo = getPooledHazardGeometry('ceiling_collapse:soffit_bay_rim', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(1.74, 0.012, 0.045), { x: 0, y: 0, z: -0.84 }],
      [new THREE.BoxGeometry(1.74, 0.012, 0.045), { x: 0, y: 0, z: 0.84 }],
      [new THREE.BoxGeometry(0.045, 0.012, 1.64), { x: -0.848, y: 0, z: 0 }],
      [new THREE.BoxGeometry(0.045, 0.012, 1.64), { x: 0.848, y: 0, z: 0 }],
    ])
  );
  const ceilingSoffitRimMesh = setSharedKey(
    new THREE.Mesh(rimGeo, soffitMat),
    'ceilingSoffit'
  );
  ceilingSoffitRimMesh.name = 'hazard-ceiling-soffit-bay-rim';
  ceilingSoffitRimMesh.position.set(0, soffitY - 0.006, rubbleCenterLocalZ);
  ceilingSoffitRimMesh.scale.set(
    Math.max(0.5, Math.min(1.15, rubbleHalfW / CEILING_COLLAPSE_CONSTANTS.rubbleHalfW)),
    1,
    Math.max(0.5, Math.min(1.15, rubbleHalfD / CEILING_COLLAPSE_CONSTANTS.rubbleHalfD))
  );
  ceilingSoffitRimMesh.castShadow = false;
  ceilingSoffitRimMesh.receiveShadow = true;
  ceilingSoffitRimMesh.visible = true;
  ceilingOverheadGroup.add(ceilingSoffitRimMesh);

  // 1. Twelve branching stress cracks (hidden until WARNING in P04)
  const ceilingCrackGroup = new THREE.Group();
  ceilingCrackGroup.name = 'hazard-ceiling-cracks';
  ceilingCrackGroup.visible = false;
  ceilingOverheadGroup.add(ceilingCrackGroup);

  const crackStripGeo = getPooledHazardGeometry(
    'ceiling_collapse:crack_strip',
    () => new THREE.BoxGeometry(1, 0.008, 1)
  );
  const widthScale = Math.min(1, rubbleHalfW / CEILING_COLLAPSE_CONSTANTS.rubbleHalfW);
  const lengthScale = Math.min(1, rubbleHalfD / CEILING_COLLAPSE_CONSTANTS.rubbleHalfD);
  const rawCrackSpecs = [
    { nx: -0.05, nz: 0.0, len: 2.15, w: 0.022, rotY: 1.52 },
    { nx: 0.06, nz: -0.46, len: 1.85, w: 0.02, rotY: 0.24 },
    { nx: -0.08, nz: 0.46, len: 1.9, w: 0.02, rotY: -0.28 },
    { nx: -0.54, nz: -0.58, len: 1.35, w: 0.018, rotY: 1.18 },
    { nx: 0.54, nz: -0.52, len: 1.32, w: 0.018, rotY: -1.12 },
    { nx: -0.56, nz: 0.04, len: 1.48, w: 0.019, rotY: 0.48 },
    { nx: 0.56, nz: -0.04, len: 1.44, w: 0.019, rotY: -0.52 },
    { nx: -0.52, nz: 0.58, len: 1.28, w: 0.018, rotY: -1.24 },
    { nx: 0.52, nz: 0.54, len: 1.3, w: 0.018, rotY: 1.26 },
    { nx: -0.24, nz: -0.22, len: 1.2, w: 0.016, rotY: 0.92 },
    { nx: 0.26, nz: 0.24, len: 1.18, w: 0.016, rotY: -0.88 },
    { nx: 0.0, nz: -0.78, len: 1.42, w: 0.017, rotY: 0.14 },
  ];
  const ceilingCrackMeshes = [];
  const ceilingCrackConfigs = [];
  for (let i = 0; i < rawCrackSpecs.length; i += 1) {
    const cs = rawCrackSpecs[i];
    const cosR = Math.abs(Math.cos(cs.rotY));
    const sinR = Math.abs(Math.sin(cs.rotY));
    const scaledLen = cs.len * (0.45 + 0.55 * Math.min(widthScale, lengthScale));
    const maxLenX = cosR > 1e-3 ? (rubbleHalfW * 1.72) / cosR : scaledLen;
    const maxLenZ = sinR > 1e-3 ? (rubbleHalfD * 1.72) / sinR : scaledLen;
    const len = Math.max(0.24, Math.min(scaledLen, maxLenX, maxLenZ));
    const halfExtentX = len * 0.52 * cosR + cs.w;
    const halfExtentZ = len * 0.52 * sinR + cs.w;
    const cx = clampLocalX(cs.nx * rubbleHalfW, halfExtentX);
    const cz = clampLocalZ(rubbleCenterLocalZ + cs.nz * rubbleHalfD, halfExtentZ);
    const cfg = { x: cx, z: cz, len, w: cs.w, rotY: cs.rotY };
    const strip = setSharedKey(
      new THREE.Mesh(crackStripGeo, crackMat),
      'ceilingCrack'
    );
    strip.position.set(cx, soffitY - 0.005, cz);
    strip.rotation.y = cs.rotY;
    strip.scale.set(len, 1, cs.w);
    strip.receiveShadow = true;
    ceilingCrackGroup.add(strip);
    ceilingCrackMeshes.push(strip);
    ceilingCrackConfigs.push(cfg);
  }

  // 2. Spalled concrete cavity + 8 oxidized rebar stubs (hidden until WARNING/ACTIVE)
  const ceilingCavityGroup = new THREE.Group();
  ceilingCavityGroup.name = 'hazard-ceiling-cavity';
  ceilingCavityGroup.position.set(0, 0, rubbleCenterLocalZ);
  ceilingCavityGroup.visible = false;
  ceilingOverheadGroup.add(ceilingCavityGroup);

  const cavityCoreGeo = getPooledHazardGeometry(
    'ceiling_collapse:cavity_core',
    () => new THREE.CylinderGeometry(0.39, 0.43, 0.022, 9)
  );
  const cavityScaleX = Math.max(0.95, (rubbleHalfW * 0.92) / 0.43);
  const cavityScaleZ = Math.max(0.95, (rubbleHalfD * 0.92) / 0.43);
  const cavityCore = setSharedKey(
    new THREE.Mesh(cavityCoreGeo, cavityMat),
    'ceilingCavity'
  );
  cavityCore.position.set(0, soffitY - 0.011, 0);
  cavityCore.scale.set(cavityScaleX, 1, cavityScaleZ);
  cavityCore.receiveShadow = true;
  ceilingCavityGroup.add(cavityCore);

  const cavityCoreInner = setSharedKey(
    new THREE.Mesh(cavityCoreGeo, cavityMat),
    'ceilingCavity'
  );
  cavityCoreInner.position.set(0, soffitY - 0.014, 0);
  cavityCoreInner.rotation.y = 0.56;
  cavityCoreInner.scale.set(cavityScaleX * 0.78, 1, cavityScaleZ * 0.8);
  cavityCoreInner.receiveShadow = true;
  ceilingCavityGroup.add(cavityCoreInner);

  const rebarGeo = getPooledHazardGeometry(
    'ceiling_collapse:rebar_rod',
    () => new THREE.CylinderGeometry(0.011, 0.011, 0.36, 6)
  );
  const rebarScaleLen = Math.max(1.0, Math.min(2.2, rubbleHalfW * 1.05));
  const rebarSpecs = [
    { nx: -0.62, nz: -0.58, rx: 0.22, ry: 0.34, rz: 1.48 },
    { nx: 0.58, nz: -0.52, rx: -0.26, ry: -0.42, rz: 1.44 },
    { nx: -0.18, nz: -0.26, rx: 1.38, ry: 0.22, rz: -0.28 },
    { nx: 0.22, nz: -0.12, rx: -1.36, ry: -0.24, rz: 0.3 },
    { nx: -0.64, nz: 0.14, rx: 0.28, ry: -0.36, rz: 1.46 },
    { nx: 0.62, nz: 0.2, rx: -0.24, ry: 0.4, rz: 1.5 },
    { nx: -0.48, nz: 0.62, rx: 1.4, ry: -0.18, rz: 0.24 },
    { nx: 0.48, nz: 0.56, rx: -1.42, ry: 0.26, rz: -0.22 },
  ];
  for (let i = 0; i < rebarSpecs.length; i += 1) {
    const rb = rebarSpecs[i];
    const rod = setSharedKey(new THREE.Mesh(rebarGeo, rebarMat), 'ceilingRebar');
    rod.position.set(
      rb.nx * rubbleHalfW * 0.85,
      soffitY - 0.014,
      rb.nz * rubbleHalfD * 0.82
    );
    rod.rotation.set(rb.rx, rb.ry, rb.rz);
    rod.scale.set(1, rebarScaleLen, 1);
    ceilingCavityGroup.add(rod);
  }

  // 3. Staged rubble mound (hidden until ACTIVE)
  const ceilingRubbleGroup = new THREE.Group();
  ceilingRubbleGroup.name = 'hazard-ceiling-rubble';
  ceilingRubbleGroup.visible = false;
  ceilingPatchGroup.add(ceilingRubbleGroup);

  const slabGeoA = getPooledHazardGeometry('ceiling_collapse:slab_a', () =>
    createFracturedConcreteGeometry(0.56, 0.2, 0.44, 1)
  );
  const slabGeoB = getPooledHazardGeometry('ceiling_collapse:slab_b', () =>
    createFracturedConcreteGeometry(0.46, 0.16, 0.38, 2)
  );
  const chunkGeo = getPooledHazardGeometry('ceiling_collapse:chunk', () =>
    createFracturedConcreteGeometry(0.24, 0.13, 0.21, 3)
  );
  const beamGeo = getPooledHazardGeometry(
    'ceiling_collapse:broken_beam',
    () => new THREE.BoxGeometry(0.95, 0.09, 0.14)
  );
  const slabSpecs = [
    { nx: -0.58, nz: -0.18, y: soffitY - 0.12, endY: 0.1, endZ: -0.16, rx: 0.08, ry: 0.18, rz: -0.12, geo: slabGeoA, mat: spallMat, key: 'ceilingSpall' },
    { nx: 0.56, nz: 0.16, y: soffitY - 0.12, endY: 0.1, endZ: 0.14, rx: -0.1, ry: -0.22, rz: 0.14, geo: slabGeoA, mat: spallMat, key: 'ceilingSpall' },
    { nx: 0.02, nz: -0.04, y: soffitY - 0.1, endY: 0.16, endZ: -0.02, rx: 0.12, ry: 0.08, rz: 0.06, geo: slabGeoB, mat: soffitMat, key: 'ceilingSoffit' },
    { nx: -0.34, nz: 0.42, y: soffitY - 0.14, endY: 0.08, endZ: 0.4, rx: 0.06, ry: -0.3, rz: -0.08, geo: chunkGeo, mat: spallMat, key: 'ceilingSpall' },
    { nx: 0.38, nz: -0.4, y: soffitY - 0.14, endY: 0.08, endZ: -0.38, rx: -0.08, ry: 0.32, rz: 0.1, geo: chunkGeo, mat: spallMat, key: 'ceilingSpall' },
    { nx: 0.08, nz: 0.12, y: soffitY - 0.16, endY: 0.22, endZ: 0.12, rx: 0.18, ry: -0.16, rz: -0.18, geo: beamGeo, mat: woodMat, key: 'env:weatheredTimber' },
    { nx: -0.12, nz: -0.32, y: soffitY - 0.14, endY: 0.14, endZ: -0.3, rx: -0.14, ry: 0.48, rz: 0.22, geo: rebarGeo, mat: rustMat, key: 'env:rustyMetal' },
  ];
  const rubbleSlabs = [];
  for (let i = 0; i < slabSpecs.length; i += 1) {
    const s = slabSpecs[i];
    const m = setSharedKey(new THREE.Mesh(s.geo, s.mat), s.key);
    const sx = clampLocalX(s.nx * rubbleHalfW * 0.72, 0.24);
    const sz = clampLocalZ(rubbleCenterLocalZ + s.nz * rubbleHalfD * 0.72, 0.22);
    m.position.set(sx, s.endY, sz);
    m.rotation.set(s.rx, s.ry, s.rz);
    m.castShadow = true;
    m.receiveShadow = true;
    ceilingRubbleGroup.add(m);
    rubbleSlabs.push({ mesh: m, startX: sx, startY: s.y, startZ: sz, endY: s.endY });
  }

  // 4. Pre-allocated bounded dust burst spheres (hidden & gated on particlesEnabled && !reducedMotion)
  const ceilingDustGroup = new THREE.Group();
  ceilingDustGroup.name = 'hazard-ceiling-dust';
  ceilingDustGroup.visible = false;
  ceilingDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'ceiling_collapse:dust_puff',
    () => new THREE.DodecahedronGeometry(0.32, 0)
  );
  const dustMeshes = [];
  for (let i = 0; i < 6; i += 1) {
    const puff = new THREE.Mesh(dustGeo, ceilingDustMat);
    const ang = (i / 6) * Math.PI * 2;
    puff.position.set(
      Math.cos(ang) * 0.36,
      0.22 + (i % 2) * 0.14,
      rubbleCenterLocalZ + Math.sin(ang) * 0.32
    );
    ceilingDustGroup.add(puff);
    dustMeshes.push(puff);
  }
  ceilingPatchGroup.add(ceilingDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.CEILING_COLLAPSE,
    qualityPreset,
    ceilingPatchGroup,
    ceilingOverheadGroup,
    ceilingSoffitRimMesh,
    ceilingCrackGroup,
    ceilingCrackMeshes,
    ceilingCrackConfigs,
    ceilingCavityGroup,
    ceilingRubbleGroup,
    rubbleSlabs,
    ceilingDustGroup,
    dustMeshes,
    ceilingDustMat,
    soffitY,
    collapseYaw,
    patchOffsetX,
    patchOffsetZ,
    rubbleHalfW,
    rubbleHalfD,
    rubbleCenterLocalZ,
  };

  return root;
}
