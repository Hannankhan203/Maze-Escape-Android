import * as THREE from 'three';
import { FLOOR_GRATE_CONSTANTS } from '../../generation/hazardPlacement';
import { HAZARD_TYPES, WALL_COLLAPSE_CONSTANTS } from '../../generation/hazardTypes';
import { CELL_SIZE } from '../../world/worldCoords';
import {
  buildMergedParts,
  computeBoxOrientedExtents,
  createFracturedConcreteGeometry,
  mergeBoxSpecs,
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
 * Builds `collapsing_floor_grate` recessed 0.68m concrete pit, flush curb frame,
 * corner bolts, twin hinged grating leaves, and pre-allocated dust burst buffer.
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildCollapsingFloorGrateMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const corridorAxis = hazardData.corridorAxis === 'ew' ? 'ew' : 'ns';
  const grateYaw = Number.isFinite(hazardData.grateYaw)
    ? hazardData.grateYaw
    : corridorAxis === 'ew'
      ? Math.PI * 0.5
      : 0;
  const localPitOffset = hazardData.localPitOffset || { x: 0, z: 0 };
  const ix = Number.isFinite(hazardData.pitInnerHalfW)
    ? hazardData.pitInnerHalfW
    : FLOOR_GRATE_CONSTANTS.pitInnerHalfW ?? 0.56;
  const iz = Number.isFinite(hazardData.pitInnerHalfD)
    ? hazardData.pitInnerHalfD
    : FLOOR_GRATE_CONSTANTS.pitInnerHalfD ?? 0.52;
  const ox = ix + 0.06;
  const pitDepth = Number.isFinite(hazardData.pitDepth)
    ? hazardData.pitDepth
    : FLOOR_GRATE_CONSTANTS.pitDepth ?? 0.68;

  const ironMat = bundle.grateIron;
  const rustMat = bundle.grateRust;
  const boltMat = bundle.grateBolt;
  const shaftWallMat = bundle.grateShaftWall;
  const pitMat = bundle.gratePitSump;
  const subPipeMat = bundle.grateSubPipe;

  const dustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'grateDust' }
  );

  const grateRoot = new THREE.Group();
  grateRoot.name = 'hazard-floor-grate-root';
  grateRoot.position.set(
    Number(localPitOffset.x) || 0,
    0,
    Number(localPitOffset.z) || 0
  );
  grateRoot.rotation.y = grateYaw;
  root.add(grateRoot);

  const pitKey = `${Math.round(ix * 100)}x${Math.round(iz * 100)}x${Math.round(pitDepth * 100)}`;

  // 1. Dark recessed pit sump + concrete pit shaft walls + sub-floor utility pipes
  const shaftConcreteGeo = getPooledHazardGeometry(
    `floor_grate:shaft:${pitKey}`,
    () =>
      mergeBoxSpecs([
        [ix * 2 + 0.08, pitDepth, 0.04, 0, -pitDepth * 0.5, -(iz + 0.02)],
        [ix * 2 + 0.08, pitDepth, 0.04, 0, -pitDepth * 0.5, iz + 0.02],
        [0.04, pitDepth, iz * 2, -(ix + 0.02), -pitDepth * 0.5, 0],
        [0.04, pitDepth, iz * 2, ix + 0.02, -pitDepth * 0.5, 0],
      ])
  );
  const pitSumpGeo = getPooledHazardGeometry(
    `floor_grate:sump:${pitKey}`,
    () => new THREE.PlaneGeometry(ix * 2, iz * 2)
  );
  const subPipeGeo = getPooledHazardGeometry(`floor_grate:sub_pipes:${pitKey}`, () =>
    buildMergedParts([
      [
        new THREE.CylinderGeometry(0.055, 0.055, ix * 1.92, 8),
        { x: 0, y: -(pitDepth * 0.56), z: -iz * 0.34, rz: Math.PI * 0.5 },
      ],
      [
        new THREE.CylinderGeometry(0.045, 0.045, ix * 1.92, 8),
        { x: 0, y: -(pitDepth * 0.68), z: iz * 0.3, rz: Math.PI * 0.5 },
      ],
    ])
  );

  const pitMesh = setSharedKey(new THREE.Mesh(pitSumpGeo, pitMat), 'gratePitSump');
  pitMesh.rotation.x = -Math.PI * 0.5;
  pitMesh.position.set(0, -pitDepth + 0.008, 0);
  grateRoot.add(pitMesh);

  const shaftMesh = setSharedKey(
    new THREE.Mesh(shaftConcreteGeo, shaftWallMat),
    'grateShaftWall'
  );
  shaftMesh.receiveShadow = true;
  grateRoot.add(shaftMesh);

  const subPipeMesh = setSharedKey(
    new THREE.Mesh(subPipeGeo, subPipeMat),
    'grateSubPipe'
  );
  grateRoot.add(subPipeMesh);

  // 2. Flush perimeter steel curb frame + 4 corner hex anchor bolts
  const curbFrameGeo = getPooledHazardGeometry(`floor_grate:curb:${pitKey}`, () =>
    mergeBoxSpecs([
      [ox * 2, 0.024, 0.064, 0, 0.012, -(iz + 0.028)],
      [ox * 2, 0.024, 0.064, 0, 0.012, iz + 0.028],
      [0.064, 0.024, iz * 2, -(ix + 0.028), 0.012, 0],
      [0.064, 0.024, iz * 2, ix + 0.028, 0.012, 0],
    ])
  );
  const curbMesh = setSharedKey(new THREE.Mesh(curbFrameGeo, ironMat), 'grateIron');
  curbMesh.receiveShadow = true;
  grateRoot.add(curbMesh);

  const boltGeo = getPooledHazardGeometry(
    'floor_grate:bolt',
    () => new THREE.CylinderGeometry(0.016, 0.016, 0.018, 6)
  );
  const bolts = [];
  const cornerCoords = [
    [-ix - 0.02, -iz - 0.02],
    [ix + 0.02, -iz - 0.02],
    [-ix - 0.02, iz + 0.02],
    [ix + 0.02, iz + 0.02],
  ];
  for (let i = 0; i < cornerCoords.length; i += 1) {
    const bolt = setSharedKey(new THREE.Mesh(boltGeo, boltMat), 'grateBolt');
    bolt.position.set(cornerCoords[i][0], 0.026, cornerCoords[i][1]);
    grateRoot.add(bolt);
    bolts.push(bolt);
  }

  // 3. Twin hinged industrial steel grating leaves (with rusted central stress seam)
  const leafSpanX = ix - 0.01;
  const leafSteelGeo = getPooledHazardGeometry(
    `floor_grate:leaf_steel:${pitKey}`,
    () => {
      const specs = [
        [0.036, 0.024, iz * 1.94, 0.018, 0, 0],
        [0.032, 0.024, iz * 1.94, leafSpanX - 0.016, 0, 0],
        [leafSpanX, 0.024, 0.036, leafSpanX * 0.5, 0, -(iz - 0.02)],
        [leafSpanX, 0.024, 0.036, leafSpanX * 0.5, 0, iz - 0.02],
      ];
      const barCount = 5;
      for (let i = 1; i < barCount; i += 1) {
        const bx = (leafSpanX / barCount) * i;
        specs.push([0.016, 0.02, iz * 1.9, bx, 0, 0]);
      }
      const crossCount = 5;
      for (let j = 1; j < crossCount; j += 1) {
        const bz = -iz + (iz * 2 / crossCount) * j;
        specs.push([leafSpanX - 0.02, 0.016, 0.016, leafSpanX * 0.5, 0, bz]);
      }
      return mergeBoxSpecs(specs);
    }
  );
  const seamRustGeo = getPooledHazardGeometry(
    `floor_grate:seam_rust:${pitKey}`,
    () => new THREE.BoxGeometry(0.032, 0.026, iz * 1.94)
  );

  const leftLeafGroup = new THREE.Group();
  leftLeafGroup.name = 'hazard-grate-left-leaf';
  leftLeafGroup.position.set(-ix, 0.01, 0);
  const leftLeafMesh = setSharedKey(
    new THREE.Mesh(leafSteelGeo, ironMat),
    'grateIron'
  );
  leftLeafMesh.castShadow = true;
  leftLeafMesh.receiveShadow = true;
  leftLeafGroup.add(leftLeafMesh);
  const leftSeam = setSharedKey(new THREE.Mesh(seamRustGeo, rustMat), 'grateRust');
  leftSeam.position.set(leafSpanX - 0.015, 0.002, 0);
  leftLeafGroup.add(leftSeam);
  grateRoot.add(leftLeafGroup);

  const rightLeafGroup = new THREE.Group();
  rightLeafGroup.name = 'hazard-grate-right-leaf';
  rightLeafGroup.position.set(ix, 0.01, 0);
  const rightLeafMesh = setSharedKey(
    new THREE.Mesh(leafSteelGeo, ironMat),
    'grateIron'
  );
  rightLeafMesh.scale.x = -1;
  rightLeafMesh.castShadow = true;
  rightLeafMesh.receiveShadow = true;
  rightLeafGroup.add(rightLeafMesh);
  const rightSeam = setSharedKey(new THREE.Mesh(seamRustGeo, rustMat), 'grateRust');
  rightSeam.position.set(-(leafSpanX - 0.015), 0.002, 0);
  rightLeafGroup.add(rightSeam);
  grateRoot.add(rightLeafGroup);

  // 4. Pre-allocated broken stubs & dust burst spheres (hidden in dormant P03)
  const brokenStubsGroup = new THREE.Group();
  brokenStubsGroup.name = 'hazard-grate-broken-stubs';
  brokenStubsGroup.visible = false;
  grateRoot.add(brokenStubsGroup);

  const dustGroup = new THREE.Group();
  dustGroup.name = 'hazard-grate-dust';
  dustGroup.visible = false;
  dustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'floor_grate:dust_puff',
    () => new THREE.DodecahedronGeometry(0.24, 0)
  );
  const dustMeshes = [];
  for (let i = 0; i < 6; i += 1) {
    const ang = (i / 6) * Math.PI * 2;
    const puff = new THREE.Mesh(dustGeo, dustMat);
    puff.position.set(Math.cos(ang) * 0.28, 0.14, Math.sin(ang) * 0.28);
    dustGroup.add(puff);
    dustMeshes.push(puff);
  }
  grateRoot.add(dustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.COLLAPSING_FLOOR_GRATE,
    qualityPreset,
    corridorAxis,
    grateYaw,
    localPitOffset,
    pitDepth,
    grateRoot,
    pitMesh,
    shaftMesh,
    subPipeMesh,
    curbMesh,
    leftLeafGroup,
    rightLeafGroup,
    bolts,
    brokenStubsGroup,
    dustGroup,
    dustMeshes,
    dustMat,
  };

  return root;
}

const WALL_COLLAPSE_SLAB_LAYOUT = Object.freeze([
  { restX: -0.49, restY: 1.76 },
  { restX: 0.49, restY: 1.76 },
  { restX: -0.49, restY: 0.68 },
  { restX: 0.49, restY: 0.68 },
]);

const WALL_COLLAPSE_CRACK_LAYOUT = Object.freeze([
  { x: 0.0, y: 0.12, sy: 1.15, rz: 0.08 },
  { x: -0.28, y: 0.42, sy: 0.62, rz: -0.58 },
  { x: 0.26, y: 0.34, sy: 0.68, rz: 0.64 },
  { x: -0.34, y: -0.36, sy: 0.58, rz: 0.48 },
  { x: 0.3, y: -0.32, sy: 0.64, rz: -0.52 },
  { x: 0.04, y: -0.54, sy: 0.55, rz: 1.48 },
]);

/**
 * Builds `wall_collapse` fractured masonry veneer bay, concealed interior cavity,
 * oxidized rebar stubs, 4 fractured slabs, hairline cracks, and pre-allocated dust.
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildWallCollapseMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const wallYaw = Number.isFinite(hazardData.wallYaw) ? hazardData.wallYaw : 0;
  const wallSide = hazardData.wallSide || 'north';
  const wallZ = -(CELL_SIZE * 0.5) + 0.005;
  const slabW = WALL_COLLAPSE_CONSTANTS.slabWidth ?? 0.94;
  const slabH = WALL_COLLAPSE_CONSTANTS.slabHeight ?? 1.04;
  const slabT = WALL_COLLAPSE_CONSTANTS.slabThickness ?? 0.044;
  const slabRestZ = wallZ + slabT * 0.5;

  const concreteMat = bundle.wallConcrete;
  const rubbleMat = bundle.wallRubble;
  const cavityMat = bundle.wallCavity;
  const crackMat = bundle.wallCrack;
  const rebarMat = bundle.wallRebar;

  const dustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.wallDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'wallDust' }
  );

  const wallMountGroup = new THREE.Group();
  wallMountGroup.name = `hazard-wall-collapse-${wallSide}`;
  wallMountGroup.rotation.y = wallYaw;
  root.add(wallMountGroup);

  const cavityGeo = getPooledHazardGeometry(
    'wall_collapse:cavity',
    () => new THREE.BoxGeometry(1.94, 2.24, 0.012)
  );
  const rimFrameGeo = getPooledHazardGeometry('wall_collapse:rim_frame', () =>
    mergeBoxSpecs([
      [2.06, 0.06, 0.036, 0, 2.34, wallZ + 0.018],
      [2.06, 0.06, 0.036, 0, 0.08, wallZ + 0.018],
      [0.06, 2.22, 0.036, -1.0, 1.21, wallZ + 0.018],
      [0.06, 2.22, 0.036, 1.0, 1.21, wallZ + 0.018],
    ])
  );
  const rebarGeo = getPooledHazardGeometry(
    'wall_collapse:rebar',
    () => new THREE.CylinderGeometry(0.013, 0.013, 1.68, 6)
  );
  const slabGeo = getPooledHazardGeometry('wall_collapse:slab', () =>
    createFracturedConcreteGeometry(slabW, slabH, slabT, 4)
  );
  const crackGeo = getPooledHazardGeometry(
    'wall_collapse:crack',
    () => new THREE.BoxGeometry(0.022, 0.72, 0.008)
  );

  // Hidden interior cavity + rebar (revealed upon fracture in P04+)
  const cavityMesh = setSharedKey(
    new THREE.Mesh(cavityGeo, cavityMat),
    'wallCavity'
  );
  cavityMesh.position.set(0, 1.24, wallZ + 0.003);
  cavityMesh.receiveShadow = true;
  cavityMesh.visible = false;
  wallMountGroup.add(cavityMesh);

  const rimGroup = setSharedKey(
    new THREE.Mesh(rimFrameGeo, concreteMat),
    'wallConcrete'
  );
  rimGroup.name = 'hazard-wall-fracture-rim';
  rimGroup.receiveShadow = true;
  wallMountGroup.add(rimGroup);

  const rebarGroup = new THREE.Group();
  rebarGroup.name = 'hazard-wall-rebar';
  rebarGroup.visible = false;
  for (const x of [-0.58, -0.18, 0.24, 0.62]) {
    const rod = setSharedKey(new THREE.Mesh(rebarGeo, rebarMat), 'wallRebar');
    rod.position.set(x, 1.26, wallZ + 0.018);
    rebarGroup.add(rod);
  }
  wallMountGroup.add(rebarGroup);

  // Flush fractured masonry veneer slabs
  const slabGroup = new THREE.Group();
  slabGroup.name = 'hazard-wall-slabs';
  const slabMeshes = [];
  for (let i = 0; i < WALL_COLLAPSE_SLAB_LAYOUT.length; i += 1) {
    const sl = WALL_COLLAPSE_SLAB_LAYOUT[i];
    const slab = setSharedKey(
      new THREE.Mesh(slabGeo, i % 2 === 0 ? concreteMat : rubbleMat),
      i % 2 === 0 ? 'wallConcrete' : 'wallRubble'
    );
    slab.position.set(sl.restX, sl.restY, slabRestZ);
    slab.receiveShadow = true;
    slabGroup.add(slab);
    slabMeshes.push(slab);
  }
  wallMountGroup.add(slabGroup);

  // Surface stress crack strips across slab veneer
  const crackGroup = new THREE.Group();
  crackGroup.name = 'hazard-wall-cracks';
  crackGroup.position.set(0, 1.22, wallZ + slabT);
  crackGroup.scale.set(0.95, 0.95, 1);
  for (let i = 0; i < WALL_COLLAPSE_CRACK_LAYOUT.length; i += 1) {
    const cs = WALL_COLLAPSE_CRACK_LAYOUT[i];
    const strip = setSharedKey(new THREE.Mesh(crackGeo, crackMat), 'wallCrack');
    strip.position.set(cs.x, cs.y, 0);
    strip.rotation.z = cs.rz;
    strip.scale.set(1, cs.sy, 1);
    crackGroup.add(strip);
  }
  wallMountGroup.add(crackGroup);

  // Pre-allocated dust cloud (hidden in dormant)
  const wallDustGroup = new THREE.Group();
  wallDustGroup.name = 'hazard-wall-dust';
  wallDustGroup.visible = false;
  wallDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'wall_collapse:dust_puff',
    () => new THREE.DodecahedronGeometry(0.28, 0)
  );
  const wallDustMeshes = [];
  for (let i = 0; i < 6; i += 1) {
    const puff = new THREE.Mesh(dustGeo, dustMat);
    puff.position.set((i - 2.5) * 0.44, 0.24, wallZ + 0.52);
    wallDustGroup.add(puff);
    wallDustMeshes.push(puff);
  }
  wallMountGroup.add(wallDustGroup);

  const sampleExt = computeBoxOrientedExtents(slabW * 0.5, slabH * 0.5, slabT * 0.5, 1.48, 0, 0);

  root.userData = {
    hazardType: HAZARD_TYPES.WALL_COLLAPSE,
    qualityPreset,
    wallYaw,
    wallSide,
    wallZ,
    slabRestZ,
    sampleFallenExtY: sampleExt.extentY,
    wallMountGroup,
    cavityMesh,
    rimGroup,
    rebarGroup,
    slabGroup,
    slabMeshes,
    crackGroup,
    wallDustGroup,
    wallDustMeshes,
    dustMat,
  };

  return root;
}
