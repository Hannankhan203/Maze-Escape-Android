import * as THREE from 'three';
import {
  SUSPENDED_MACHINERY_CONSTANTS,
  VENTILATION_DUCT_CONSTANTS,
} from '../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../generation/hazardTypes';
import { MAZE_CEILING_CONFIG } from '../buildMazeCeiling';
import {
  buildMergedParts,
  createEndpointAlignedStrut,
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
 * Builds `falling_suspended_machinery` ceiling gantry, suspension chains,
 * industrial motor/gearbox housing, and pre-allocated impact dust puffs.
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildSuspendedMachineryMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const mountType = hazardData.mountType || 'ceiling_rib';
  const ceilingStructureType = hazardData.ceilingStructureType || 'rib_hanger';
  const machineryYaw = Number.isFinite(hazardData.machineryYaw)
    ? hazardData.machineryYaw
    : 0;
  const sideSign =
    Number.isFinite(hazardData.sideSign) && hazardData.sideSign !== 0
      ? Math.sign(hazardData.sideSign)
      : 1;
  const hasSideWall = Boolean(hazardData.hasSideWall);
  const ceilingAnchorY = Number.isFinite(hazardData.ceilingAnchorY)
    ? hazardData.ceilingAnchorY
    : SUSPENDED_MACHINERY_CONSTANTS.ceilingAnchorY ?? MAZE_CEILING_CONFIG.soffitY;
  const ceilingBeamY = Number.isFinite(hazardData.ceilingBeamY)
    ? hazardData.ceilingBeamY
    : 3.38;
  const machineryRestY = Number.isFinite(hazardData.machineryRestY)
    ? hazardData.machineryRestY
    : SUSPENDED_MACHINERY_CONSTANTS.machineryRestY ?? 2.38;

  const housingMat = bundle.machineryHousing;
  const accentMat = bundle.machineryAccent;
  const chainMat = bundle.machineryChain;
  const darkSteelMat = bundle['env:darkSteel'];
  const rustMat = bundle['env:rustyMetal'];

  const dustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'machineryDust' }
  );

  const machineryMountGroup = new THREE.Group();
  machineryMountGroup.name = `hazard-machinery-${mountType}`;
  machineryMountGroup.rotation.y = machineryYaw;
  root.add(machineryMountGroup);

  // 1. Ceiling Gantry & Rib Hanger Frame
  const gantryGroup = new THREE.Group();
  gantryGroup.name = 'hazard-machinery-gantry';

  const gantryGeo = getPooledHazardGeometry(
    `machinery:gantry:${ceilingStructureType}`,
    () =>
      mergeBoxSpecs([
        [0.98, 0.055, 0.14, 0, ceilingBeamY - 0.03, -0.32],
        [0.98, 0.055, 0.14, 0, ceilingBeamY - 0.03, 0.32],
        [0.09, 0.06, 0.84, -0.36, ceilingBeamY - 0.075, 0],
        [0.09, 0.06, 0.84, 0.36, ceilingBeamY - 0.075, 0],
      ])
  );
  gantryGroup.add(setSharedKey(new THREE.Mesh(gantryGeo, darkSteelMat), 'env:darkSteel'));

  // Twin steel tension cables anchoring gantry to machinery eyelets
  const rearChainGeo = getPooledHazardGeometry('machinery:rear_chain', () =>
    createEndpointAlignedStrut(
      0.018,
      { x: 0, y: ceilingBeamY - 0.08, z: -0.26 },
      { x: 0, y: machineryRestY + 0.24, z: -0.22 },
      6
    )
  );
  const frontChainGeo = getPooledHazardGeometry('machinery:front_chain', () =>
    createEndpointAlignedStrut(
      0.018,
      { x: 0, y: ceilingBeamY - 0.08, z: 0.26 },
      { x: 0, y: machineryRestY + 0.24, z: 0.22 },
      6
    )
  );
  const rearCable = setSharedKey(
    new THREE.Mesh(rearChainGeo, chainMat),
    'machineryChain'
  );
  const frontCable = setSharedKey(
    new THREE.Mesh(frontChainGeo, chainMat),
    'machineryChain'
  );
  gantryGroup.add(rearCable);
  gantryGroup.add(frontCable);

  if (hasSideWall) {
    const sideTieGeo = getPooledHazardGeometry('machinery:wall_tie', () =>
      buildMergedParts([
        [new THREE.BoxGeometry(0.06, 0.22, 0.44), { x: -sideSign * 1.94, y: machineryRestY + 0.24, z: 0 }],
      ])
    );
    gantryGroup.add(setSharedKey(new THREE.Mesh(sideTieGeo, rustMat), 'env:rustyMetal'));
  }
  machineryMountGroup.add(gantryGroup);

  // 2. Heavy Suspended Motor / Hoist Gearbox Housing
  const machineBodyGroup = new THREE.Group();
  machineBodyGroup.name = 'hazard-machinery-body';
  machineBodyGroup.position.set(0, machineryRestY, 0);

  const housingGeo = getPooledHazardGeometry('machinery:housing', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.76, 0.42, 0.56), {}],
      [new THREE.CylinderGeometry(0.18, 0.18, 0.62, 12), { x: -0.14, y: 0.02, z: 0, rz: Math.PI * 0.5 }],
      [new THREE.BoxGeometry(0.84, 0.06, 0.62), { x: 0, y: -0.22, z: 0 }],
    ])
  );
  const trimGeo = getPooledHazardGeometry('machinery:trim', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.21, 0.21, 0.07, 12), { x: 0.42, y: 0.02, z: 0, rz: Math.PI * 0.5 }],
      [new THREE.BoxGeometry(0.58, 0.055, 0.02), { x: 0, y: 0.12, z: 0.285 }],
      [new THREE.BoxGeometry(0.58, 0.055, 0.02), { x: 0, y: 0.12, z: -0.285 }],
    ])
  );

  const housingMesh = setSharedKey(
    new THREE.Mesh(housingGeo, housingMat),
    'machineryHousing'
  );
  housingMesh.castShadow = true;
  housingMesh.receiveShadow = true;
  machineBodyGroup.add(housingMesh);

  const trimMesh = setSharedKey(
    new THREE.Mesh(trimGeo, accentMat),
    'machineryAccent'
  );
  trimMesh.castShadow = true;
  machineBodyGroup.add(trimMesh);

  machineryMountGroup.add(machineBodyGroup);

  // 3. Pre-allocated impact dust puffs (hidden in dormant P03)
  const impactDustGroup = new THREE.Group();
  impactDustGroup.name = 'hazard-machinery-dust';
  impactDustGroup.visible = false;
  impactDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'machinery:dust_puff',
    () => new THREE.DodecahedronGeometry(0.28, 0)
  );
  const impactDustMeshes = [];
  for (let i = 0; i < 6; i += 1) {
    const ang = (i / 6) * Math.PI * 2;
    const puff = new THREE.Mesh(dustGeo, dustMat);
    puff.position.set(Math.cos(ang) * 0.4, 0.22, Math.sin(ang) * 0.4);
    impactDustGroup.add(puff);
    impactDustMeshes.push(puff);
  }
  machineryMountGroup.add(impactDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY,
    qualityPreset,
    mountType,
    ceilingStructureType,
    ceilingAnchorY,
    ceilingBeamY,
    machineryRestY,
    machineryYaw,
    sideSign,
    machineryMountGroup,
    gantryGroup,
    rearCable,
    frontCable,
    machineBodyGroup,
    impactDustGroup,
    impactDustMeshes,
    dustMat,
  };

  return root;
}

/**
 * Builds `ventilation_duct_collapse` overhead galvanized duct trunk, plenum
 * stubs, damper louver grille, trapeze hangers, and pre-allocated dust buffer.
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildVentilationDuctMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const mountType = hazardData.mountType || 'ceiling_duct_run';
  const ceilingStructureType = hazardData.ceilingStructureType || 'cross_rib_truss';
  const ceilingBeamY = Number.isFinite(hazardData.ceilingBeamY)
    ? hazardData.ceilingBeamY
    : MAZE_CEILING_CONFIG.ribBottomY;
  const ductYaw = Number.isFinite(hazardData.ductYaw) ? hazardData.ductYaw : 0;
  const ceilingAnchorY = Number.isFinite(hazardData.ceilingAnchorY)
    ? hazardData.ceilingAnchorY
    : VENTILATION_DUCT_CONSTANTS.ceilingAnchorY ?? MAZE_CEILING_CONFIG.soffitY;
  const ductRestY = Number.isFinite(hazardData.ductRestY)
    ? hazardData.ductRestY
    : ceilingBeamY <= (MAZE_CEILING_CONFIG.beamBottomY ?? 3.05) + 0.01
      ? VENTILATION_DUCT_CONSTANTS.ductRestYGirder ?? 2.74
      : VENTILATION_DUCT_CONSTANTS.ductRestYRib ?? 2.86;
  const sideSign =
    Number.isFinite(hazardData.sideSign) && hazardData.sideSign !== 0
      ? Math.sign(hazardData.sideSign)
      : 1;

  const galvMat = bundle.ductGalvanized;
  const hardwareMat = bundle.ductHardware;
  const cavityMat = bundle.ductCavity;
  const ductRustMat = bundle.ductRust;

  const dustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'ductDust' }
  );

  const ductMountGroup = new THREE.Group();
  ductMountGroup.name = 'ventilation-duct-mount';
  ductMountGroup.rotation.y = ductYaw;
  root.add(ductMountGroup);

  // 1. Fixed overhead plenum stubs + open duct throats + drive-cleat collars + hangers
  const ceilingRigGroup = new THREE.Group();
  ceilingRigGroup.name = 'duct-ceiling-rig';

  const stubGeo = getPooledHazardGeometry(
    'vent_duct:plenum_stub',
    () => new THREE.BoxGeometry(0.68, 0.32, 0.44)
  );
  const flangeGeo = getPooledHazardGeometry('vent_duct:flange_collar', () =>
    mergeBoxSpecs([
      [0.74, 0.036, 0.04, 0, 0.168, 0],
      [0.74, 0.036, 0.04, 0, -0.168, 0],
      [0.036, 0.36, 0.04, -0.352, 0, 0],
      [0.036, 0.36, 0.04, 0.352, 0, 0],
    ])
  );
  const throatGeo = getPooledHazardGeometry(
    'vent_duct:throat_void',
    () => new THREE.PlaneGeometry(0.62, 0.27)
  );
  const hangerGeo = getPooledHazardGeometry('vent_duct:trapeze_hangers', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.012, 0.012, 0.72, 6), { x: -0.37, y: 0.32, z: -0.72 }],
      [new THREE.CylinderGeometry(0.012, 0.012, 0.72, 6), { x: 0.37, y: 0.32, z: -0.72 }],
      [new THREE.CylinderGeometry(0.012, 0.012, 0.72, 6), { x: -0.37, y: 0.32, z: 0.72 }],
      [new THREE.CylinderGeometry(0.012, 0.012, 0.72, 6), { x: 0.37, y: 0.32, z: 0.72 }],
      [new THREE.BoxGeometry(0.84, 0.03, 0.06), { x: 0, y: -0.19, z: -0.72 }],
      [new THREE.BoxGeometry(0.84, 0.03, 0.06), { x: 0, y: -0.19, z: 0.72 }],
    ])
  );

  for (const sz of [-1.14, 1.14]) {
    const stub = setSharedKey(new THREE.Mesh(stubGeo, galvMat), 'ductGalvanized');
    stub.position.set(0, ductRestY, sz);
    ceilingRigGroup.add(stub);

    const fz = sz < 0 ? -0.92 : 0.92;
    const flange = setSharedKey(
      new THREE.Mesh(flangeGeo, hardwareMat),
      'ductHardware'
    );
    flange.position.set(0, ductRestY, fz);
    ceilingRigGroup.add(flange);

    const throat = setSharedKey(new THREE.Mesh(throatGeo, cavityMat), 'ductCavity');
    throat.position.set(0, ductRestY, fz);
    if (sz > 0) throat.rotation.y = Math.PI;
    ceilingRigGroup.add(throat);
  }

  const hangers = setSharedKey(new THREE.Mesh(hangerGeo, hardwareMat), 'ductHardware');
  hangers.position.set(0, ductRestY, 0);
  ceilingRigGroup.add(hangers);
  ductMountGroup.add(ceilingRigGroup);

  // 2. Central detachable galvanized sheet-metal duct segment with corrugated ribs & grille
  const ductSectionGroup = new THREE.Group();
  ductSectionGroup.name = 'duct-detachable-section';
  ductSectionGroup.position.set(0, ductRestY, 0);

  const ductBodyGeo = getPooledHazardGeometry('vent_duct:body', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.68, 0.32, 1.8), {}],
      [new THREE.BoxGeometry(0.73, 0.35, 0.04), { z: -0.88 }],
      [new THREE.BoxGeometry(0.73, 0.35, 0.04), { z: 0.88 }],
      [new THREE.BoxGeometry(0.71, 0.34, 0.03), { z: -0.3 }],
      [new THREE.BoxGeometry(0.71, 0.34, 0.03), { z: 0.3 }],
    ])
  );
  const louverGeo = getPooledHazardGeometry('vent_duct:underside_louver', () => {
    const specs = [];
    for (let i = -3; i <= 3; i += 1) {
      specs.push([0.46, 0.018, 0.03, 0, -0.168, i * 0.14]);
    }
    return mergeBoxSpecs(specs);
  });
  const seamRustGeo = getPooledHazardGeometry(
    'vent_duct:rust_seam',
    () => new THREE.BoxGeometry(0.72, 0.03, 0.06)
  );

  const ductBody = setSharedKey(
    new THREE.Mesh(ductBodyGeo, galvMat),
    'ductGalvanized'
  );
  ductBody.castShadow = true;
  ductBody.receiveShadow = true;
  ductSectionGroup.add(ductBody);

  ductSectionGroup.add(
    setSharedKey(new THREE.Mesh(louverGeo, hardwareMat), 'ductHardware')
  );

  const rustSeam = setSharedKey(new THREE.Mesh(seamRustGeo, ductRustMat), 'ductRust');
  rustSeam.position.set(0, -0.155, 0.86);
  ductSectionGroup.add(rustSeam);

  ductMountGroup.add(ductSectionGroup);

  // 3. Pre-allocated dust cloud (hidden in dormant)
  const ductDustGroup = new THREE.Group();
  ductDustGroup.name = 'hazard-duct-dust';
  ductDustGroup.visible = false;
  ductDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'vent_duct:dust_puff',
    () => new THREE.DodecahedronGeometry(0.28, 0)
  );
  const ductDustMeshes = [];
  for (let i = 0; i < 6; i += 1) {
    const ang = (i / 6) * Math.PI * 2;
    const puff = new THREE.Mesh(dustGeo, dustMat);
    puff.position.set(Math.cos(ang) * 0.36, 0.2, Math.sin(ang) * 0.44);
    ductDustGroup.add(puff);
    ductDustMeshes.push(puff);
  }
  ductMountGroup.add(ductDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE,
    qualityPreset,
    mountType,
    ceilingStructureType,
    ceilingAnchorY,
    ceilingBeamY,
    ductRestY,
    ductYaw,
    sideSign,
    ductMountGroup,
    ceilingRigGroup,
    ductSectionGroup,
    ductDustGroup,
    ductDustMeshes,
    dustMat,
  };

  return root;
}
