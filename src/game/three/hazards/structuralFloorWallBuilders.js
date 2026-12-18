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
 * corner bolts, twin hinged grating leaves, broken stubs, warning fragments,
 * debris shards, bolted steel recovery cover, and pre-allocated dust burst buffer.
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
  const localPitOffset = hazardData.localPitOffset
    ? {
        x: Number(hazardData.localPitOffset.x) || 0,
        y: 0,
        z: Number(hazardData.localPitOffset.z) || 0,
      }
    : { x: 0, y: 0, z: 0 };
  const ix = Number.isFinite(hazardData.pitInnerHalfW)
    ? hazardData.pitInnerHalfW
    : FLOOR_GRATE_CONSTANTS.pitInnerHalfW ?? 0.58;
  const iz = Number.isFinite(hazardData.pitInnerHalfD)
    ? hazardData.pitInnerHalfD
    : FLOOR_GRATE_CONSTANTS.pitInnerHalfD ?? 0.64;
  const ox = ix + 0.06;
  const oz = iz + 0.06;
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
  grateRoot.position.set(localPitOffset.x, 0, localPitOffset.z);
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
  pitMesh.position.set(0, -(pitDepth - 0.006), 0);
  pitMesh.receiveShadow = true;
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
    () => new THREE.CylinderGeometry(0.02, 0.02, 0.018, 6)
  );
  const bx = ox - 0.04;
  const bz = oz - 0.04;
  const boltRestPositions = [
    { x: -bx, y: 0.019, z: -bz, sx: -(ox + 0.08), sy: 0.011, sz: -(oz + 0.06), inPit: false },
    { x: bx, y: 0.019, z: -bz, sx: 0.24, sy: -0.654, sz: -0.28, inPit: true },
    { x: -bx, y: 0.019, z: bz, sx: -(ox + 0.06), sy: 0.011, sz: oz + 0.08, inPit: false },
    { x: bx, y: 0.019, z: bz, sx: -0.22, sy: -0.654, sz: 0.31, inPit: true },
  ];
  const bolts = [];
  for (let i = 0; i < boltRestPositions.length; i += 1) {
    const bp = boltRestPositions[i];
    const bolt = setSharedKey(new THREE.Mesh(boltGeo, boltMat), 'grateBolt');
    bolt.position.set(bp.x, bp.y, bp.z);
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
        const bxPos = (leafSpanX / barCount) * i;
        specs.push([0.016, 0.02, iz * 1.9, bxPos, 0, 0]);
      }
      const crossCount = 5;
      for (let j = 1; j < crossCount; j += 1) {
        const bzPos = -iz + ((iz * 2) / crossCount) * j;
        specs.push([leafSpanX - 0.02, 0.016, 0.016, leafSpanX * 0.5, 0, bzPos]);
      }
      return mergeBoxSpecs(specs);
    }
  );
  const seamRustGeo = getPooledHazardGeometry(
    `floor_grate:seam_rust:${pitKey}`,
    () => new THREE.BoxGeometry(0.032, 0.026, iz * 1.94)
  );

  const grateRestY = 0.009;
  const hingeOffsetX = Math.max(0.54, ix - 0.02);
  const leftLeafGroup = new THREE.Group();
  leftLeafGroup.name = 'hazard-grate-left-leaf';
  leftLeafGroup.position.set(-hingeOffsetX, grateRestY, 0);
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
  rightLeafGroup.position.set(hingeOffsetX, grateRestY, 0);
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

  // 4. Jagged bent perimeter fracture stubs shown once grate breaks open
  const stubGeo = getPooledHazardGeometry(
    'floor_grate:stub',
    () => new THREE.BoxGeometry(0.15, 0.018, 0.034)
  );
  const brokenStubsGroup = new THREE.Group();
  brokenStubsGroup.name = 'hazard-grate-broken-stubs';
  brokenStubsGroup.visible = false;
  const stubSpecs = [
    { x: -(ix - 0.04), z: -0.34, rz: -0.62, ry: 0.14 },
    { x: -(ix - 0.04), z: 0.17, rz: -0.74, ry: -0.18 },
    { x: ix - 0.04, z: -0.17, rz: 0.66, ry: 0.12 },
    { x: ix - 0.04, z: 0.34, rz: 0.56, ry: -0.16 },
  ];
  for (let i = 0; i < stubSpecs.length; i += 1) {
    const st = stubSpecs[i];
    const stub = setSharedKey(
      new THREE.Mesh(stubGeo, i % 2 === 0 ? rustMat : ironMat),
      i % 2 === 0 ? 'grateRust' : 'grateIron'
    );
    stub.position.set(st.x, 0.008, st.z);
    stub.rotation.set(0, st.ry, st.rz);
    brokenStubsGroup.add(stub);
  }
  grateRoot.add(brokenStubsGroup);

  // 5. Bounded warning falling fragments (6 rust/mortar chips falling INTO the 0.68m pit)
  const fragGeo = getPooledHazardGeometry(
    'floor_grate:warn_frag',
    () => new THREE.BoxGeometry(0.042, 0.018, 0.042)
  );
  const warningFragGroup = new THREE.Group();
  warningFragGroup.name = 'hazard-grate-warning-fragments';
  warningFragGroup.visible = false;
  warningFragGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const warningFragments = [];
  const warningFragConfigs = [];
  const MAX_WARNING_FRAGS = 6;
  for (let i = 0; i < MAX_WARNING_FRAGS; i += 1) {
    const sx = (i % 2 === 0 ? -1 : 1) * (0.04 + (i % 3) * 0.09);
    const sz = -0.44 + i * 0.176;
    warningFragConfigs.push({
      x: sx,
      z: sz,
      phase: (i * 0.29) % 1,
      speed: 1.7 + (i % 3) * 0.35,
    });
    const chip = setSharedKey(
      new THREE.Mesh(fragGeo, i % 2 === 0 ? rustMat : shaftWallMat),
      i % 2 === 0 ? 'grateRust' : 'grateShaftWall'
    );
    chip.position.set(sx, 0.01, sz);
    warningFragGroup.add(chip);
    warningFragments.push(chip);
  }
  grateRoot.add(warningFragGroup);

  // 6. Bounded collapse debris shards (4 settle into the 0.68m sump, 4 scatter cleanly near rim)
  const debrisGeo = getPooledHazardGeometry(
    'floor_grate:debris',
    () => new THREE.BoxGeometry(0.11, 0.024, 0.042)
  );
  const debrisGroup = new THREE.Group();
  debrisGroup.name = 'hazard-grate-debris';
  debrisGroup.visible = false;
  const debrisMeshes = [];
  const debrisConfigs = [];
  const MAX_DEBRIS = 8;
  for (let i = 0; i < MAX_DEBRIS; i += 1) {
    const inPit = i % 2 === 0;
    const angle = (i / MAX_DEBRIS) * Math.PI * 2 + 0.32;
    const startX = Math.cos(angle) * 0.18;
    const startZ = Math.sin(angle) * 0.16;
    const endX = inPit
      ? Math.cos(angle) * (0.18 + (i % 3) * 0.08)
      : Math.cos(angle) * (ox + 0.12);
    const endZ = inPit
      ? Math.sin(angle) * (0.18 + (i % 3) * 0.08)
      : Math.sin(angle) * (oz + 0.12);
    debrisConfigs.push({
      inPit,
      startX,
      startZ,
      endX,
      endZ,
      endY: inPit ? -(pitDepth - 0.028) : 0.014,
      arcH: inPit ? 0.05 : 0.18 + (i % 3) * 0.05,
      rotY: angle + i * 0.45,
    });
    const shard = setSharedKey(
      new THREE.Mesh(debrisGeo, i % 3 === 0 ? rustMat : ironMat),
      i % 3 === 0 ? 'grateRust' : 'grateIron'
    );
    debrisGroup.add(shard);
    debrisMeshes.push(shard);
  }
  grateRoot.add(debrisGroup);

  // 7. Bounded dust burst puffs (6 lightweight spheres rising & fading during collapse)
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
    () => new THREE.DodecahedronGeometry(0.22, 0)
  );
  const dustMeshes = [];
  const dustConfigs = [];
  const MAX_DUST = 6;
  for (let i = 0; i < MAX_DUST; i += 1) {
    const angle = (i / MAX_DUST) * Math.PI * 2;
    dustConfigs.push({
      dx: Math.cos(angle) * (0.28 + (i % 2) * 0.14),
      dz: Math.sin(angle) * (0.28 + (i % 2) * 0.14),
      riseY: 0.34 + (i % 3) * 0.14,
      baseScale: 0.58 + (i % 3) * 0.16,
    });
    const puff = new THREE.Mesh(dustGeo, dustMat);
    dustGroup.add(puff);
    dustMeshes.push(puff);
  }
  grateRoot.add(dustGroup);

  // 8. Bolted steel trench recovery cover ("Secure Floor Opening" interaction)
  const coverPlateGeo = getPooledHazardGeometry(`floor_grate:cover_plate:${pitKey}`, () =>
    mergeBoxSpecs([
      [ox * 2 + 0.04, 0.02, oz * 2 + 0.04, 0, 0.012, 0],
      [ox * 1.88, 0.012, 0.05, 0, 0.024, -0.38],
      [ox * 1.88, 0.012, 0.05, 0, 0.024, 0],
      [ox * 1.88, 0.012, 0.05, 0, 0.024, 0.38],
    ])
  );
  const securedCoverGroup = new THREE.Group();
  securedCoverGroup.name = 'hazard-grate-secured-cover';
  securedCoverGroup.visible = false;
  const coverPlateMesh = setSharedKey(
    new THREE.Mesh(coverPlateGeo, ironMat),
    'grateIron'
  );
  coverPlateMesh.receiveShadow = true;
  securedCoverGroup.add(coverPlateMesh);
  for (const cz of [-oz + 0.06, 0, oz - 0.06]) {
    for (const cx of [-ox + 0.06, ox - 0.06]) {
      const bMesh = setSharedKey(new THREE.Mesh(boltGeo, boltMat), 'grateBolt');
      bMesh.position.set(cx, 0.025, cz);
      securedCoverGroup.add(bMesh);
    }
  }
  grateRoot.add(securedCoverGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.COLLAPSING_FLOOR_GRATE,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    floorY: 0,
    corridorAxis,
    grateYaw,
    localPitOffset,
    pitDepth,
    grateRestY,
    grateSecureProgress: 0,
    isPermanentlyCollapsed: false,
    isAftermathCleared: false,
    grateRoot,
    pitMesh,
    shaftMesh,
    subPipeMesh,
    curbMesh,
    leftLeafGroup,
    rightLeafGroup,
    bolts,
    boltRestPositions,
    brokenStubsGroup,
    warningFragGroup,
    warningFragments,
    warningFragConfigs,
    debrisGroup,
    debrisMeshes,
    debrisConfigs,
    dustGroup,
    dustMeshes,
    dustConfigs,
    dustMat,
    securedCoverGroup,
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
 * oxidized rebar stubs, 4 fractured slabs, hairline cracks, warning masonry chips,
 * 22 multi-tier rubble blocks/rebar shards, and pre-allocated dust cloud.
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
  const wallZ = -(CELL_SIZE * 0.5);
  const slabW = WALL_COLLAPSE_CONSTANTS.slabWidth ?? 0.94;
  const slabH = WALL_COLLAPSE_CONSTANTS.slabHeight ?? 1.04;
  const slabT = WALL_COLLAPSE_CONSTANTS.slabThickness ?? 0.044;
  const slabHalfX = slabW * 0.5;
  const slabHalfY = slabH * 0.5;
  const slabHalfZ = slabT * 0.5;
  const slabRestZ = wallZ + slabHalfZ;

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
    () => new THREE.PlaneGeometry(1.94, 2.24)
  );
  const rimFrameGeo = getPooledHazardGeometry('wall_collapse:rim_frame', () =>
    mergeBoxSpecs([
      [0.08, 2.28, 0.012, -1.01, 1.22, wallZ + 0.006],
      [0.08, 2.28, 0.012, 1.01, 1.22, wallZ + 0.006],
      [2.1, 0.09, 0.014, 0, 2.38, wallZ + 0.007],
      [2.1, 0.12, 0.012, 0, 0.06, wallZ + 0.006],
      [1.92, 0.032, 0.01, 0, 1.22, wallZ + 0.005],
    ])
  );
  const rebarGeo = getPooledHazardGeometry(
    'wall_collapse:rebar',
    () => new THREE.CylinderGeometry(0.012, 0.012, 1.88, 5)
  );
  const slabGeo = getPooledHazardGeometry(
    'wall_collapse:slab',
    () => new THREE.BoxGeometry(slabW, slabH, slabT)
  );
  const crackGeo = getPooledHazardGeometry(
    'wall_collapse:crack',
    () => new THREE.BoxGeometry(0.008, 0.56, 0.002)
  );
  const warnChipGeo = getPooledHazardGeometry('wall_collapse:warn_chip', () =>
    createFracturedConcreteGeometry(1, 1, 1, 701)
  );
  const rubbleBlockGeo = getPooledHazardGeometry('wall_collapse:rubble_block', () =>
    createFracturedConcreteGeometry(1, 1, 1, 709)
  );
  const brokenMasonryGeo = getPooledHazardGeometry('wall_collapse:broken_masonry', () =>
    createFracturedConcreteGeometry(1, 1, 1, 719)
  );
  const rebarShardGeo = getPooledHazardGeometry('wall_collapse:rebar_shard', () => {
    const geo = mergeBoxSpecs([
      [0.64, 0.04, 0.04, -0.18, 0.0, 0.0],
      [0.44, 0.036, 0.036, 0.26, 0.015, 0.12],
      [0.036, 0.036, 0.28, 0.02, -0.01, -0.12],
    ]);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (bb) {
      const cx = (bb.min.x + bb.max.x) * 0.5;
      const cy = (bb.min.y + bb.max.y) * 0.5;
      const cz = (bb.min.z + bb.max.z) * 0.5;
      geo.translate(-cx, -cy, -cz);
      geo.scale(
        1 / Math.max(1e-4, bb.max.x - bb.min.x),
        1 / Math.max(1e-4, bb.max.y - bb.min.y),
        1 / Math.max(1e-4, bb.max.z - bb.min.z)
      );
    }
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  });

  // 1. Recessed fractured cavity backing flush on wall face (hidden while dormant)
  const cavityMesh = setSharedKey(
    new THREE.Mesh(cavityGeo, cavityMat),
    'wallCavity'
  );
  cavityMesh.position.set(0, 1.24, wallZ + 0.003);
  cavityMesh.castShadow = false;
  cavityMesh.receiveShadow = true;
  cavityMesh.visible = false;
  wallMountGroup.add(cavityMesh);

  const rimGroup = setSharedKey(
    new THREE.Mesh(rimFrameGeo, concreteMat),
    'wallConcrete'
  );
  rimGroup.name = 'hazard-wall-fracture-rim';
  rimGroup.castShadow = false;
  rimGroup.receiveShadow = true;
  wallMountGroup.add(rimGroup);

  // 2. Concealed oxidized structural rebar revealed inside broken cavity on rupture
  const rebarGroup = new THREE.Group();
  rebarGroup.name = 'hazard-wall-rebar';
  rebarGroup.visible = false;
  const rebarSpecs = [
    { x: -0.58, y: 1.28, rz: 0.08, rx: 0.014 },
    { x: -0.18, y: 1.24, rz: -0.1, rx: 0.015 },
    { x: 0.24, y: 1.3, rz: 0.06, rx: -0.014 },
    { x: 0.62, y: 1.24, rz: -0.08, rx: 0.014 },
    { x: 0.0, y: 1.42, rz: Math.PI * 0.5 + 0.05, rx: 0.012 },
  ];
  for (let i = 0; i < rebarSpecs.length; i += 1) {
    const rb = rebarSpecs[i];
    const rod = setSharedKey(new THREE.Mesh(rebarGeo, rebarMat), 'wallRebar');
    rod.position.set(rb.x, rb.y, wallZ + 0.018);
    rod.rotation.set(rb.rx, 0, rb.rz);
    rebarGroup.add(rod);
  }
  wallMountGroup.add(rebarGroup);

  // 3. Flush fractured masonry veneer slabs
  const slabGroup = new THREE.Group();
  slabGroup.name = 'hazard-wall-slabs';
  const rawSlabTargets = [
    {
      warnDropY: 0.024,
      warnRx: 0.075,
      bulgeZ: 0.072,
      detachDelay: 0.0,
      tImpact: 0.58,
      tSettle: 0.86,
      bounceH: 0.036,
      impactX: -0.84,
      impactZ: wallZ + 1.18,
      endX: -0.9,
      baseStackY: 0.092,
      endZ: wallZ + 1.28,
      endRx: 1.42,
      endRy: 0.24,
      endRz: -0.18,
      clearedX: -0.58,
      clearedZ: wallZ + 0.21,
      clearedRx: 0.08,
      clearedRy: 0.02,
      clearedRz: -0.03,
    },
    {
      warnDropY: 0.026,
      warnRx: 0.08,
      bulgeZ: 0.076,
      detachDelay: 0.04,
      tImpact: 0.6,
      tSettle: 0.88,
      bounceH: 0.034,
      impactX: 0.36,
      impactZ: wallZ + 1.54,
      endX: 0.42,
      baseStackY: 0.062,
      endZ: wallZ + 1.62,
      endRx: 1.5,
      endRy: -0.16,
      endRz: 0.14,
      clearedX: 0.58,
      clearedZ: wallZ + 0.21,
      clearedRx: 0.08,
      clearedRy: -0.02,
      clearedRz: 0.03,
    },
    {
      warnDropY: 0.012,
      warnRx: 0.055,
      bulgeZ: 0.058,
      detachDelay: 0.07,
      tImpact: 0.52,
      tSettle: 0.8,
      bounceH: 0.022,
      impactX: -0.34,
      impactZ: wallZ + 1.48,
      endX: -0.38,
      baseStackY: 0.012,
      endZ: wallZ + 1.56,
      endRx: 1.54,
      endRy: -0.12,
      endRz: 0.09,
      clearedX: -0.52,
      clearedZ: wallZ + 0.07,
      clearedRx: 0.05,
      clearedRy: -0.02,
      clearedRz: 0.02,
    },
    {
      warnDropY: 0.014,
      warnRx: 0.06,
      bulgeZ: 0.062,
      detachDelay: 0.06,
      tImpact: 0.54,
      tSettle: 0.82,
      bounceH: 0.024,
      impactX: 0.94,
      impactZ: wallZ + 0.82,
      endX: 1.0,
      baseStackY: 0.016,
      endZ: wallZ + 0.88,
      endRx: 1.48,
      endRy: 0.26,
      endRz: -0.14,
      clearedX: 0.52,
      clearedZ: wallZ + 0.07,
      clearedRx: 0.05,
      clearedRy: 0.02,
      clearedRz: -0.02,
    },
  ];
  const slabConfigs = [];
  const slabMeshes = [];
  for (let i = 0; i < WALL_COLLAPSE_SLAB_LAYOUT.length; i += 1) {
    const sl = WALL_COLLAPSE_SLAB_LAYOUT[i];
    const tgt = rawSlabTargets[i];
    const endExt = computeBoxOrientedExtents(
      slabHalfX,
      slabHalfY,
      slabHalfZ,
      tgt.endRx,
      tgt.endRy,
      tgt.endRz
    );
    const clearedExt = computeBoxOrientedExtents(
      slabHalfX,
      slabHalfY,
      slabHalfZ,
      tgt.clearedRx,
      tgt.clearedRy,
      tgt.clearedRz
    );
    const sc = {
      restX: sl.restX,
      restY: sl.restY,
      restZ: slabRestZ,
      warnDropY: tgt.warnDropY,
      warnRx: tgt.warnRx,
      bulgeZ: tgt.bulgeZ,
      warnEndY: sl.restY - tgt.warnDropY,
      warnEndZ: slabRestZ + tgt.bulgeZ,
      detachDelay: tgt.detachDelay,
      tImpact: tgt.tImpact,
      tSettle: tgt.tSettle,
      bounceH: tgt.bounceH,
      impactX: tgt.impactX,
      impactZ: Math.max(wallZ + endExt.extentZ + 0.004, tgt.impactZ),
      endX: tgt.endX,
      endY: endExt.extentY + tgt.baseStackY,
      endZ: Math.max(wallZ + endExt.extentZ + 0.004, tgt.endZ),
      endRx: tgt.endRx,
      endRy: tgt.endRy,
      endRz: tgt.endRz,
      clearedX: tgt.clearedX,
      clearedY: clearedExt.extentY + 0.004,
      clearedZ: Math.max(wallZ + clearedExt.extentZ + 0.006, tgt.clearedZ),
      clearedRx: tgt.clearedRx,
      clearedRy: tgt.clearedRy,
      clearedRz: tgt.clearedRz,
    };
    slabConfigs.push(sc);
    const slab = setSharedKey(
      new THREE.Mesh(slabGeo, i % 2 === 0 ? concreteMat : rubbleMat),
      i % 2 === 0 ? 'wallConcrete' : 'wallRubble'
    );
    slab.castShadow = false;
    slab.receiveShadow = true;
    slab.position.set(sc.restX, sc.restY, sc.restZ);
    slabGroup.add(slab);
    slabMeshes.push(slab);
  }
  wallMountGroup.add(slabGroup);

  // 4. Surface stress crack strips across slab veneer
  const crackGroup = new THREE.Group();
  crackGroup.name = 'hazard-wall-cracks';
  const crackBaseZ = wallZ + slabT;
  crackGroup.position.set(0, 1.22, crackBaseZ);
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

  // 5. Bounded warning mortar chips & masonry flakes (6 pieces)
  const warningGroup = new THREE.Group();
  warningGroup.name = 'hazard-wall-warning-masonry';
  warningGroup.visible = false;
  warningGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const warningChunks = [];
  const warningChunkConfigs = [];
  const MAX_WALL_WARN_CHIPS = 6;
  for (let i = 0; i < MAX_WALL_WARN_CHIPS; i += 1) {
    const wx = -0.76 + i * 0.3;
    const startY = 1.48 + (i % 3) * 0.28;
    const endX = wx + (i % 2 === 0 ? -0.08 : 0.08);
    warningChunkConfigs.push({
      x: wx,
      endX,
      startY,
      z: wallZ + slabT + 0.01 + (i % 2) * 0.015,
      endZ: wallZ + 0.24 + (i % 3) * 0.09,
      startFrac: (i * 0.09) % 0.42,
      endFrac: Math.min(0.96, ((i * 0.09) % 0.42) + 0.52),
      sx: 0.068,
      sy: 0.056,
      sz: 0.048,
    });
    const chip = setSharedKey(
      new THREE.Mesh(warnChipGeo, i % 2 === 0 ? rubbleMat : concreteMat),
      i % 2 === 0 ? 'wallRubble' : 'wallConcrete'
    );
    chip.scale.set(0.068, 0.056, 0.048);
    warningGroup.add(chip);
    warningChunks.push(chip);
  }
  wallMountGroup.add(warningGroup);

  // 6. Bounded multi-tier fractured masonry wall sections, concrete rubble & torn rebar (22 pieces)
  const wallRubbleGroup = new THREE.Group();
  wallRubbleGroup.name = 'hazard-wall-rubble';
  wallRubbleGroup.visible = false;
  const wallRubbleMeshes = [];
  const wallRubbleConfigs = [];
  const wallRubbleSpecs = [
    // Tier A: 6 heavy fractured wall-section & lintel blocks
    { kind: 'masonry', endX: -1.26, endZ: wallZ + 0.52, scaleX: 0.62, scaleY: 0.22, scaleZ: 0.50, endRx: 0.14, endRy: 0.34, endRz: -0.15, clearedX: -1.24, arcH: 0.24 },
    { kind: 'masonry', endX: -0.66, endZ: wallZ + 0.58, scaleX: 0.70, scaleY: 0.22, scaleZ: 0.54, endRx: 0.16, endRy: -0.28, endRz: 0.12, clearedX: -0.56, arcH: 0.28 },
    { kind: 'masonry', endX: 0.04, endZ: wallZ + 0.48, scaleX: 0.74, scaleY: 0.22, scaleZ: 0.52, endRx: 0.12, endRy: 0.22, endRz: 0.08, clearedX: 0.02, arcH: 0.26 },
    { kind: 'masonry', endX: 0.72, endZ: wallZ + 0.56, scaleX: 0.68, scaleY: 0.22, scaleZ: 0.52, endRx: 0.16, endRy: 0.42, endRz: -0.12, clearedX: 0.62, arcH: 0.28 },
    { kind: 'masonry', endX: 1.26, endZ: wallZ + 0.50, scaleX: 0.58, scaleY: 0.21, scaleZ: 0.48, endRx: 0.15, endRy: -0.36, endRz: 0.14, clearedX: 1.24, arcH: 0.24 },
    { kind: 'masonry', endX: -0.54, endZ: wallZ + 1.64, scaleX: 0.64, scaleY: 0.20, scaleZ: 0.44, endRx: 0.09, endRy: -0.18, endRz: 0.07, clearedX: -0.92, arcH: 0.34 },
    // Tier B: 12 medium angular concrete blocks & forward leading-edge chunks
    { kind: 'rubble', endX: -1.34, endZ: wallZ + 1.08, scaleX: 0.42, scaleY: 0.18, scaleZ: 0.36, endRx: 0.16, endRy: 0.65, endRz: -0.14, clearedX: -1.34, arcH: 0.3 },
    { kind: 'rubble', endX: -1.00, endZ: wallZ + 1.76, scaleX: 0.40, scaleY: 0.17, scaleZ: 0.34, endRx: 0.12, endRy: 0.38, endRz: 0.10, clearedX: -1.06, arcH: 0.38 },
    { kind: 'rubble', endX: -0.52, endZ: wallZ + 2.01, scaleX: 0.36, scaleY: 0.16, scaleZ: 0.28, endRx: 0.10, endRy: -0.42, endRz: -0.08, clearedX: -0.78, arcH: 0.42 },
    { kind: 'rubble', endX: 0.02, endZ: wallZ + 1.98, scaleX: 0.40, scaleY: 0.17, scaleZ: 0.30, endRx: 0.14, endRy: 0.52, endRz: 0.09, clearedX: -0.32, arcH: 0.44 },
    { kind: 'rubble', endX: 0.58, endZ: wallZ + 2.00, scaleX: 0.38, scaleY: 0.16, scaleZ: 0.28, endRx: 0.12, endRy: 0.28, endRz: -0.10, clearedX: 0.32, arcH: 0.42 },
    { kind: 'rubble', endX: 1.02, endZ: wallZ + 1.72, scaleX: 0.40, scaleY: 0.17, scaleZ: 0.34, endRx: 0.15, endRy: -0.50, endRz: 0.12, clearedX: 0.88, arcH: 0.38 },
    { kind: 'rubble', endX: 1.36, endZ: wallZ + 1.16, scaleX: 0.42, scaleY: 0.18, scaleZ: 0.36, endRx: 0.18, endRy: -0.60, endRz: 0.11, clearedX: 1.36, arcH: 0.3 },
    { kind: 'rubble', endX: -0.92, endZ: wallZ + 1.38, scaleX: 0.44, scaleY: 0.19, scaleZ: 0.36, endRx: 0.18, endRy: 1.10, endRz: -0.12, clearedX: -0.68, arcH: 0.34 },
    { kind: 'rubble', endX: -0.06, endZ: wallZ + 1.12, scaleX: 0.46, scaleY: 0.20, scaleZ: 0.38, endRx: 0.14, endRy: -0.75, endRz: 0.10, clearedX: 0.06, arcH: 0.32 },
    { kind: 'rubble', endX: 0.84, endZ: wallZ + 1.34, scaleX: 0.44, scaleY: 0.19, scaleZ: 0.36, endRx: 0.16, endRy: 0.88, endRz: -0.14, clearedX: 0.72, arcH: 0.34 },
    { kind: 'rubble', endX: -1.22, endZ: wallZ + 1.54, scaleX: 0.28, scaleY: 0.14, scaleZ: 0.24, endRx: 0.18, endRy: 0.86, endRz: 0.14, clearedX: -1.16, arcH: 0.36 },
    { kind: 'rubble', endX: 1.22, endZ: wallZ + 1.52, scaleX: 0.28, scaleY: 0.14, scaleZ: 0.24, endRx: 0.16, endRy: -0.90, endRz: -0.14, clearedX: 1.16, arcH: 0.36 },
    // Tier C: 4 torn structural steel rebar fragments
    { kind: 'rebar', endX: -0.76, endZ: wallZ + 1.06, scaleX: 0.84, scaleY: 0.05, scaleZ: 0.12, endRx: 0.04, endRy: 0.32, endRz: 0.05, clearedX: -0.82, arcH: 0.3 },
    { kind: 'rebar', endX: 0.14, endZ: wallZ + 1.38, scaleX: 0.90, scaleY: 0.05, scaleZ: 0.13, endRx: 0.05, endRy: -0.26, endRz: -0.04, clearedX: 0.14, arcH: 0.34 },
    { kind: 'rebar', endX: 0.82, endZ: wallZ + 0.98, scaleX: 0.80, scaleY: 0.05, scaleZ: 0.12, endRx: 0.05, endRy: -0.38, endRz: 0.06, clearedX: 0.84, arcH: 0.28 },
    { kind: 'rebar', endX: -0.20, endZ: wallZ + 1.82, scaleX: 0.74, scaleY: 0.045, scaleZ: 0.11, endRx: 0.03, endRy: 0.18, endRz: -0.04, clearedX: -0.24, arcH: 0.38 },
  ];

  for (let i = 0; i < wallRubbleSpecs.length; i += 1) {
    const rs = wallRubbleSpecs[i];
    const rubExt = computeBoxOrientedExtents(
      rs.scaleX * 0.5,
      rs.scaleY * 0.5,
      rs.scaleZ * 0.5,
      rs.endRx,
      rs.endRy,
      rs.endRz
    );
    const isRebar = rs.kind === 'rebar';
    const clearedRx = isRebar ? 0.05 : Math.PI * 0.5;
    const clearedRy = (i % 2 === 0 ? 1 : -1) * 0.04;
    const clearedRz = isRebar
      ? i % 2 === 0
        ? 0.04
        : -0.04
      : i % 2 === 0
        ? 0.05
        : -0.05;
    const rubClearedExt = computeBoxOrientedExtents(
      rs.scaleX * 0.5,
      rs.scaleY * 0.5,
      rs.scaleZ * 0.5,
      clearedRx,
      clearedRy,
      clearedRz
    );
    const clearedZ = Math.max(
      wallZ + rubClearedExt.extentZ + 0.006,
      wallZ + 0.12 + (i % 2) * 0.02
    );
    wallRubbleConfigs.push({
      startX: Math.max(-0.98, Math.min(0.98, rs.endX * 0.64)),
      startY: 0.62 + (i % 4) * 0.42,
      startZ: wallZ + 0.14,
      endX: rs.endX,
      endY: rubExt.extentY + 0.004,
      endZ: Math.max(wallZ + rubExt.extentZ + 0.006, rs.endZ),
      arcH: rs.arcH,
      scaleX: rs.scaleX,
      scaleY: rs.scaleY,
      scaleZ: rs.scaleZ,
      endRx: rs.endRx,
      endRy: rs.endRy,
      endRz: rs.endRz,
      clearedX: rs.clearedX,
      clearedY: rubClearedExt.extentY + 0.004,
      clearedZ,
      clearedRx,
      clearedRy,
      clearedRz,
    });
    const geo = isRebar
      ? rebarShardGeo
      : rs.kind === 'masonry'
        ? brokenMasonryGeo
        : rubbleBlockGeo;
    const matKey = isRebar
      ? 'wallRebar'
      : i % 2 === 0
        ? 'wallRubble'
        : 'wallConcrete';
    const mat = isRebar ? rebarMat : i % 2 === 0 ? rubbleMat : concreteMat;
    const block = setSharedKey(new THREE.Mesh(geo, mat), matKey);
    block.castShadow = false;
    block.receiveShadow = true;
    block.scale.set(rs.scaleX, rs.scaleY, rs.scaleZ);
    wallRubbleGroup.add(block);
    wallRubbleMeshes.push(block);
  }
  wallMountGroup.add(wallRubbleGroup);

  // 7. Bounded mortar dust cloud puffs (8 spheres spanning expanded width & forward reach)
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
    () => new THREE.DodecahedronGeometry(0.32, 0)
  );
  const wallDustMeshes = [];
  const wallDustConfigs = [];
  const MAX_WALL_DUST = 8;
  for (let i = 0; i < MAX_WALL_DUST; i += 1) {
    const startY = 0.44 + (i % 3) * 0.42;
    const warnEndY = Math.max(0.22, startY - 0.2);
    wallDustConfigs.push({
      x: -1.16 + (i / (MAX_WALL_DUST - 1)) * 2.32,
      startY,
      warnEndY,
      riseY: 0.52 + (i % 3) * 0.22,
      reachZ: 0.72 + (i % 4) * 0.34,
      baseScale: 0.82 + (i % 3) * 0.24,
    });
    const puff = new THREE.Mesh(dustGeo, dustMat);
    wallDustGroup.add(puff);
    wallDustMeshes.push(puff);
  }
  wallMountGroup.add(wallDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.WALL_COLLAPSE,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    wallYaw,
    wallSide,
    wallZ,
    slabHalfX,
    slabHalfY,
    slabHalfZ,
    slabRestZ,
    crackBaseZ,
    wallClearProgress: 0,
    isPermanentlyCollapsed: false,
    isAftermathCleared: false,
    wallMountGroup,
    cavityMesh,
    rimGroup,
    rebarGroup,
    slabGroup,
    slabMeshes,
    slabConfigs,
    crackGroup,
    warningGroup,
    warningChunks,
    warningChunkConfigs,
    wallRubbleGroup,
    wallRubbleMeshes,
    wallRubbleConfigs,
    wallDustGroup,
    wallDustMeshes,
    wallDustConfigs,
    dustMat,
  };

  return root;
}
