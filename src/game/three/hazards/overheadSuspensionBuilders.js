import * as THREE from 'three';
import {
  SUSPENDED_MACHINERY_CONSTANTS,
  VENTILATION_DUCT_CONSTANTS,
} from '../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../generation/hazardTypes';
import { CELL_SIZE } from '../../world/worldCoords';
import { MAZE_CEILING_CONFIG } from '../buildMazeCeiling';
import {
  buildMergedParts,
  createEndpointAlignedStrut,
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
 * Builds `falling_suspended_machinery` ceiling gantry I-beam, concrete
 * girder/rib saddles or wall corbels, wheeled hoist trolley, articulated upper
 * hoist cables & lower snapped stubs, cast-iron motor/pump housing + steel skid,
 * and pre-allocated warning/impact particle buffers.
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

  const mountType = hazardData.mountType || 'ceiling_gantry_rail';
  const ceilingStructureType = hazardData.ceilingStructureType || 'rib_hanger';
  const ceilingBeamY = Number.isFinite(hazardData.ceilingBeamY)
    ? hazardData.ceilingBeamY
    : ceilingStructureType === 'girder_saddle' ||
        ceilingStructureType === 'cross_girder_saddle'
      ? 3.04
      : 3.38;
  const machineryYaw = Number.isFinite(hazardData.machineryYaw)
    ? hazardData.machineryYaw
    : 0;
  const sideSign =
    Number.isFinite(hazardData.sideSign) && hazardData.sideSign !== 0
      ? Math.sign(hazardData.sideSign)
      : 1;
  const hasSideWall = Boolean(hazardData.hasSideWall);
  const machineryRestY = Number.isFinite(hazardData.machineryRestY)
    ? hazardData.machineryRestY
    : SUSPENDED_MACHINERY_CONSTANTS.machineryRestY ?? 2.26;
  const ceilingAnchorY = Number.isFinite(hazardData.ceilingAnchorY)
    ? hazardData.ceilingAnchorY
    : SUSPENDED_MACHINERY_CONSTANTS.ceilingAnchorY ?? MAZE_CEILING_CONFIG.soffitY;

  const beamCy = SUSPENDED_MACHINERY_CONSTANTS.gantryBeamCenterY ?? 2.94;
  const beamTopY = SUSPENDED_MACHINERY_CONSTANTS.gantryBeamTopY ?? 3.03;
  const beamBotY = SUSPENDED_MACHINERY_CONSTANTS.gantryBeamBottomY ?? 2.85;
  const pivotY = SUSPENDED_MACHINERY_CONSTANTS.pivotY ?? 2.86;
  const beamH = beamTopY - beamBotY;
  const girderBotY = MAZE_CEILING_CONFIG.beamBottomY ?? 3.04;
  const girderHalfW = (MAZE_CEILING_CONFIG.beamWidth ?? 0.78) * 0.5;
  const ribBotY = MAZE_CEILING_CONFIG.ribBottomY ?? 3.38;
  const ribHalfW = (MAZE_CEILING_CONFIG.ribWidth ?? 0.42) * 0.5;

  const restDropY = machineryRestY - pivotY;
  const fallenY = SUSPENDED_MACHINERY_CONSTANTS.fallenY;
  const impactLocalZ = SUSPENDED_MACHINERY_CONSTANTS.impactLocalZ;
  const fallenLocalX = sideSign * SUSPENDED_MACHINERY_CONSTANTS.fallenLocalX;
  const fallenLocalZ = SUSPENDED_MACHINERY_CONSTANTS.fallenLocalZ;
  const fallenRy = Number.isFinite(hazardData.aftermathYawOffset)
    ? hazardData.aftermathYawOffset
    : sideSign * SUSPENDED_MACHINERY_CONSTANTS.fallenRy;
  const clearedLocalX = Number.isFinite(hazardData.clearedLocalX)
    ? hazardData.clearedLocalX
    : sideSign *
      (hasSideWall
        ? SUSPENDED_MACHINERY_CONSTANTS.clearedLocalX
        : SUSPENDED_MACHINERY_CONSTANTS.clearedOpenLocalX);
  const clearedLocalZ = Number.isFinite(hazardData.clearedLocalZ)
    ? hazardData.clearedLocalZ
    : hasSideWall
      ? SUSPENDED_MACHINERY_CONSTANTS.clearedLocalZ
      : SUSPENDED_MACHINERY_CONSTANTS.clearedOpenLocalZ;
  const clearedRy = sideSign * SUSPENDED_MACHINERY_CONSTANTS.clearedRy;

  const darkSteelMat = bundle['env:darkSteel'];
  const rustMat = bundle['env:rustyMetal'];
  const cableMat = bundle.machineryChain;
  const housingMat = bundle.machineryHousing;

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
  const machWarnDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'machWarnDust' }
  );

  const buildMonorailGeo = (spanX) =>
    buildMergedParts([
      [new THREE.BoxGeometry(spanX, 0.042, 0.22), { y: beamTopY - 0.021 }],
      [new THREE.BoxGeometry(spanX, beamH - 0.084, 0.068), { y: beamCy }],
      [new THREE.BoxGeometry(spanX, 0.042, 0.22), { y: beamBotY + 0.021 }],
      [new THREE.BoxGeometry(0.055, 0.055, 0.23), { x: -(spanX * 0.5 - 0.05), y: beamBotY + 0.04 }],
      [new THREE.BoxGeometry(0.055, 0.055, 0.23), { x: spanX * 0.5 - 0.05, y: beamBotY + 0.04 }],
    ]);

  const railWallGeo = getPooledHazardGeometry('machinery:rail_wall', () =>
    buildMonorailGeo(CELL_SIZE - 0.06)
  );
  const railCeilGeo = getPooledHazardGeometry('machinery:rail_ceil', () =>
    buildMonorailGeo(2.36)
  );

  const halfWallX = CELL_SIZE * 0.5;
  const wallCorbelGeo = getPooledHazardGeometry('machinery:wall_corbel', () => {
    const parts = [];
    for (const side of [-1, 1]) {
      const plateX = side * (halfWallX - 0.03);
      parts.push([
        new THREE.BoxGeometry(0.06, 0.38, 0.28),
        { x: plateX, y: beamCy - 0.05, z: 0 },
      ]);
      parts.push([
        new THREE.BoxGeometry(0.18, 0.045, 0.26),
        { x: side * (halfWallX - 0.11), y: beamBotY - 0.022, z: 0 },
      ]);
      parts.push([
        createEndpointAlignedStrut(
          0.036,
          { x: side * (halfWallX - 0.05), y: beamBotY - 0.21, z: 0 },
          { x: side * (halfWallX - 0.22), y: beamBotY - 0.01, z: 0 },
          6
        ),
        {},
      ]);
    }
    return buildMergedParts(parts);
  });

  const girderSaddleGeo = getPooledHazardGeometry('machinery:girder_saddle', () => {
    const parts = [];
    for (const sx of [-0.72, 0.72]) {
      parts.push([
        new THREE.BoxGeometry(0.2, 0.035, girderHalfW * 2 + 0.065),
        { x: sx, y: girderBotY - 0.012, z: 0 },
      ]);
      for (const sz of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
        parts.push([
          new THREE.BoxGeometry(0.16, 0.21, 0.026),
          { x: sx, y: girderBotY + 0.085, z: sz },
        ]);
        parts.push([
          new THREE.CylinderGeometry(0.018, 0.018, 0.028, 6),
          { rx: Math.PI * 0.5, x: sx, y: girderBotY + 0.14, z: sz + Math.sign(sz) * 0.016 },
        ]);
      }
      parts.push([
        new THREE.BoxGeometry(0.22, 0.026, 0.25),
        { x: sx, y: beamTopY - 0.005, z: 0 },
      ]);
    }
    return buildMergedParts(parts);
  });

  const ribHangerGeo = getPooledHazardGeometry('machinery:rib_hanger', () => {
    const parts = [];
    const dropSpan = ribBotY - beamTopY;
    const dropMidY = beamTopY + dropSpan * 0.5;
    for (const sx of [-0.72, 0.72]) {
      parts.push([
        new THREE.BoxGeometry(0.18, 0.032, ribHalfW * 2 + 0.05),
        { x: sx, y: ribBotY - 0.012, z: 0 },
      ]);
      for (const sz of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
        parts.push([
          new THREE.BoxGeometry(0.14, 0.13, 0.024),
          { x: sx, y: ribBotY + 0.045, z: sz },
        ]);
      }
      for (const rz of [-0.075, 0.075]) {
        parts.push([
          new THREE.CylinderGeometry(0.02, 0.02, dropSpan + 0.02, 6),
          { x: sx, y: dropMidY, z: rz },
        ]);
      }
      parts.push([
        new THREE.BoxGeometry(0.2, 0.028, 0.24),
        { x: sx, y: beamTopY + 0.006, z: 0 },
      ]);
    }
    return buildMergedParts(parts);
  });

  const crossGirderSaddleGeo = getPooledHazardGeometry('machinery:cross_girder_saddle', () => {
    const parts = [
      [new THREE.BoxGeometry(girderHalfW * 2 + 0.065, 0.035, 0.24), { x: 0, y: girderBotY - 0.012, z: 0 }],
    ];
    for (const sx of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
      parts.push([
        new THREE.BoxGeometry(0.026, 0.21, 0.18),
        { x: sx, y: girderBotY + 0.085, z: 0 },
      ]);
      parts.push([
        new THREE.CylinderGeometry(0.018, 0.018, 0.028, 6),
        { rz: Math.PI * 0.5, x: sx + Math.sign(sx) * 0.016, y: girderBotY + 0.14, z: 0 },
      ]);
      parts.push([
        new THREE.BoxGeometry(0.32, 0.028, 0.22),
        { x: Math.sign(sx) * 0.56, y: beamTopY - 0.004, z: 0 },
      ]);
    }
    return buildMergedParts(parts);
  });

  const crossRibTrussGeo = getPooledHazardGeometry('machinery:cross_rib_truss', () => {
    const dropSpan = ribBotY - beamTopY;
    const dropMidY = beamTopY + dropSpan * 0.5;
    const parts = [
      [new THREE.BoxGeometry(ribHalfW * 2 + 0.05, 0.032, 0.24), { x: 0, y: ribBotY - 0.012, z: 0 }],
      [new THREE.BoxGeometry(0.98, 0.028, 0.22), { x: 0, y: beamTopY + 0.006, z: 0 }],
    ];
    for (const sx of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
      parts.push([
        new THREE.BoxGeometry(0.024, 0.13, 0.16),
        { x: sx, y: ribBotY + 0.045, z: 0 },
      ]);
    }
    for (const sx of [-0.15, 0.15]) {
      for (const rz of [-0.075, 0.075]) {
        parts.push([
          new THREE.CylinderGeometry(0.02, 0.02, dropSpan + 0.02, 6),
          { x: sx, y: dropMidY, z: rz },
        ]);
      }
      parts.push([
        createEndpointAlignedStrut(
          0.028,
          { x: sx, y: ribBotY - 0.02, z: 0 },
          { x: Math.sign(sx) * 0.46, y: beamTopY + 0.01, z: 0 },
          6
        ),
        {},
      ]);
    }
    return buildMergedParts(parts);
  });

  const trolleyGeo = getPooledHazardGeometry('machinery:trolley_assembly', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.48, 0.14, 0.032), { y: 0.015, z: -0.135 }],
      [new THREE.BoxGeometry(0.48, 0.14, 0.032), { y: 0.015, z: 0.135 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: -0.16, y: 0.058, z: -0.095 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: 0.16, y: 0.058, z: -0.095 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: -0.16, y: 0.058, z: 0.095 }],
      [new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), { rx: Math.PI * 0.5, x: 0.16, y: 0.058, z: 0.095 }],
      [new THREE.BoxGeometry(0.18, 0.055, 0.52), { y: -0.055, z: 0 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.048, 10), { rz: Math.PI * 0.5, y: -0.1, z: -0.22 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.048, 10), { rz: Math.PI * 0.5, y: -0.1, z: 0.22 }],
    ])
  );

  const topCableGeo = getPooledHazardGeometry('machinery:top_cable', () => {
    const g = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6);
    g.translate(0, -0.5, 0);
    return g;
  });

  const stubCableGeo = getPooledHazardGeometry('machinery:stub_cable', () => {
    const g = new THREE.CylinderGeometry(0.017, 0.018, 1.0, 6);
    g.translate(0, 0.5, 0);
    return g;
  });

  const unitHousingGeo = getPooledHazardGeometry('machinery:unit_housing', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.195, 0.195, 0.54, 12), { rz: Math.PI * 0.5, x: 0.11, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: -0.08, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.01, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.1, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.19, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.222, 0.222, 0.022, 12), { rz: Math.PI * 0.5, x: 0.28, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.185, 0.175, 0.1, 10), { rz: Math.PI * 0.5, x: 0.4, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.175, 0.175, 0.18, 10), { rx: Math.PI * 0.5, x: -0.34, y: 0.01, z: 0.02 }],
      [new THREE.BoxGeometry(0.16, 0.11, 0.14), { x: 0.12, y: 0.23, z: 0.06 }],
    ])
  );

  const unitSkidGeo = getPooledHazardGeometry('machinery:unit_skid', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.9, 0.068, 0.095), { x: 0, y: -0.231, z: -0.255 }],
      [new THREE.BoxGeometry(0.9, 0.068, 0.095), { x: 0, y: -0.231, z: 0.255 }],
      [new THREE.BoxGeometry(0.1, 0.062, 0.66), { x: -0.38, y: -0.228, z: 0 }],
      [new THREE.BoxGeometry(0.1, 0.062, 0.66), { x: 0.38, y: -0.228, z: 0 }],
      [new THREE.BoxGeometry(0.09, 0.06, 0.62), { x: 0, y: -0.228, z: 0 }],
      [new THREE.BoxGeometry(0.14, 0.11, 0.42), { x: 0.14, y: -0.145, z: 0 }],
      [new THREE.BoxGeometry(0.16, 0.12, 0.36), { x: -0.31, y: -0.14, z: 0 }],
      [new THREE.BoxGeometry(0.08, 0.04, 0.52), { x: 0, y: 0.215, z: 0 }],
      [new THREE.BoxGeometry(0.06, 0.075, 0.06), { x: 0, y: 0.235, z: -0.22 }],
      [new THREE.BoxGeometry(0.06, 0.075, 0.06), { x: 0, y: 0.235, z: 0.22 }],
    ])
  );

  const unitTrimGeo = getPooledHazardGeometry('machinery:unit_trim', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.22, 0.28, 0.34), { x: -0.26, y: -0.01, z: -0.03 }],
      [new THREE.CylinderGeometry(0.14, 0.14, 0.055, 10), { rz: Math.PI * 0.5, x: -0.16, y: 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.058, 0.068, 0.16, 8), { x: -0.34, y: 0.15, z: 0.08 }],
      [new THREE.CylinderGeometry(0.095, 0.095, 0.03, 10), { x: -0.34, y: 0.235, z: 0.08 }],
      [new THREE.CylinderGeometry(0.085, 0.085, 0.032, 10), { rx: Math.PI * 0.5, x: -0.34, y: 0.01, z: 0.15 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.09, 6), { rz: Math.PI * 0.5, x: 0.22, y: 0.23, z: 0.06 }],
      [new THREE.TorusGeometry(0.048, 0.014, 6, 10), { x: 0, y: 0.275, z: -0.22 }],
      [new THREE.TorusGeometry(0.048, 0.014, 6, 10), { x: 0, y: 0.275, z: 0.22 }],
    ])
  );

  const warnBoltGeo = getPooledHazardGeometry(
    'machinery:warn_bolt',
    () => new THREE.CylinderGeometry(0.024, 0.024, 0.07, 6)
  );
  const impactFragGeo = getPooledHazardGeometry(
    'machinery:impact_frag',
    () => new THREE.BoxGeometry(0.18, 0.055, 0.12)
  );
  const machDustGeo = getPooledHazardGeometry(
    'machinery:dust_puff',
    () => new THREE.SphereGeometry(0.26, 7, 6)
  );

  const machineryMountGroup = new THREE.Group();
  machineryMountGroup.name = `hazard-suspended-machinery-${mountType}`;
  machineryMountGroup.rotation.y = machineryYaw;
  root.add(machineryMountGroup);

  // 1. Structural Overhead Steel Gantry I-Beam & Ceiling Girder/Rib Hangers + Wall Corbels
  const gantryGroup = new THREE.Group();
  gantryGroup.name = 'hazard-machinery-gantry';

  const railMesh = setSharedKey(
    new THREE.Mesh(mountType === 'wall_to_wall_gantry' ? railWallGeo : railCeilGeo, darkSteelMat),
    'env:darkSteel'
  );
  railMesh.name = 'machinery-gantry-rail';
  gantryGroup.add(railMesh);

  const hangerGeoMap = {
    girder_saddle: girderSaddleGeo,
    rib_hanger: ribHangerGeo,
    cross_girder_saddle: crossGirderSaddleGeo,
    cross_rib_truss: crossRibTrussGeo,
  };
  const ceilingHangerGroup = setSharedKey(
    new THREE.Mesh(hangerGeoMap[ceilingStructureType] || ribHangerGeo, darkSteelMat),
    'env:darkSteel'
  );
  ceilingHangerGroup.name = `machinery-ceiling-hanger-${ceilingStructureType}`;
  gantryGroup.add(ceilingHangerGroup);

  let wallBracketsGroup = null;
  if (mountType === 'wall_to_wall_gantry') {
    wallBracketsGroup = setSharedKey(new THREE.Mesh(wallCorbelGeo, rustMat), 'env:rustyMetal');
    wallBracketsGroup.name = 'hazard-machinery-wall-brackets';
    gantryGroup.add(wallBracketsGroup);
  }

  const trolleyGroup = new THREE.Group();
  trolleyGroup.name = 'hazard-machinery-trolley';
  trolleyGroup.position.set(0, pivotY, 0);
  trolleyGroup.add(setSharedKey(new THREE.Mesh(trolleyGeo, darkSteelMat), 'env:darkSteel'));
  gantryGroup.add(trolleyGroup);

  const rearCable = setSharedKey(new THREE.Mesh(topCableGeo, cableMat), 'machineryChain');
  rearCable.name = 'machinery-rear-cable';
  rearCable.position.set(0, pivotY - 0.12, -0.22);
  gantryGroup.add(rearCable);

  const frontCable = setSharedKey(new THREE.Mesh(topCableGeo, cableMat), 'machineryChain');
  frontCable.name = 'machinery-front-cable';
  frontCable.position.set(0, pivotY - 0.12, 0.22);
  gantryGroup.add(frontCable);

  machineryMountGroup.add(gantryGroup);

  // 2. Heavy Suspended Industrial Motor / Pump / Gearbox Unit
  const machinePivotGroup = new THREE.Group();
  machinePivotGroup.name = 'hazard-machinery-pivot';
  machinePivotGroup.position.set(0, pivotY, 0);

  const machineBodyGroup = new THREE.Group();
  machineBodyGroup.name = 'hazard-machinery-unit';
  machineBodyGroup.rotation.order = 'YXZ';
  machineBodyGroup.position.set(0, restDropY, 0);

  const housingMesh = setSharedKey(new THREE.Mesh(unitHousingGeo, housingMat), 'machineryHousing');
  housingMesh.castShadow = true;
  housingMesh.receiveShadow = true;
  machineBodyGroup.add(housingMesh);

  const skidMesh = setSharedKey(new THREE.Mesh(unitSkidGeo, darkSteelMat), 'env:darkSteel');
  skidMesh.castShadow = true;
  machineBodyGroup.add(skidMesh);

  const trimMesh = setSharedKey(new THREE.Mesh(unitTrimGeo, rustMat), 'env:rustyMetal');
  trimMesh.castShadow = true;
  machineBodyGroup.add(trimMesh);

  const rearCableStub = setSharedKey(new THREE.Mesh(stubCableGeo, cableMat), 'machineryChain');
  rearCableStub.name = 'machinery-rear-cable-stub';
  rearCableStub.position.set(0, 0.265, -0.22);
  rearCableStub.visible = false;
  machineBodyGroup.add(rearCableStub);

  const frontCableStub = setSharedKey(new THREE.Mesh(stubCableGeo, cableMat), 'machineryChain');
  frontCableStub.name = 'machinery-front-cable-stub';
  frontCableStub.position.set(0, 0.265, 0.22);
  frontCableStub.visible = false;
  machineBodyGroup.add(frontCableStub);

  machinePivotGroup.add(machineBodyGroup);
  machineryMountGroup.add(machinePivotGroup);

  // 3. Bounded Warning Loose Bolts & Metal Shavings (6 falling particles)
  const warnBoltGroup = new THREE.Group();
  warnBoltGroup.name = 'hazard-machinery-warning-bolts';
  warnBoltGroup.visible = false;
  warnBoltGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const warnBoltMeshes = [];
  const warnBoltConfigs = [];
  const MAX_WARN_BOLTS = 6;
  for (let i = 0; i < MAX_WARN_BOLTS; i += 1) {
    warnBoltConfigs.push({
      x: -0.34 + i * 0.136,
      z: -0.18 + (i % 3) * 0.2,
      startY: pivotY - 0.1 - (i % 2) * 0.32,
      phase: (i * 0.31) % 1,
      speed: 1.45 + (i % 3) * 0.32,
    });
    const useRust = i % 2 === 0;
    const bolt = setSharedKey(
      new THREE.Mesh(warnBoltGeo, useRust ? rustMat : cableMat),
      useRust ? 'env:rustyMetal' : 'machineryChain'
    );
    warnBoltGroup.add(bolt);
    warnBoltMeshes.push(bolt);
  }
  machineryMountGroup.add(warnBoltGroup);

  // 4. Bounded Impact Metal Debris (6 sheared brackets/castings)
  const impactDebrisGroup = new THREE.Group();
  impactDebrisGroup.name = 'hazard-machinery-debris';
  impactDebrisGroup.visible = false;
  const impactDebrisMeshes = [];
  const impactDebrisConfigs = [];
  const MAX_IMPACT_DEBRIS = 6;
  for (let i = 0; i < MAX_IMPACT_DEBRIS; i += 1) {
    const angle = (i / MAX_IMPACT_DEBRIS) * Math.PI * 2 + 0.35;
    const dist = 0.42 + (i % 3) * 0.15;
    const rawEndX = fallenLocalX + Math.cos(angle) * dist * 0.72;
    const rawEndZ = fallenLocalZ + Math.sin(angle) * dist * 0.85;
    const clampedEndX = Math.max(-1.78, Math.min(1.78, rawEndX));
    const clampedEndZ = Math.max(-1.72, Math.min(1.72, rawEndZ));
    const clampedClearX = Math.max(
      -1.82,
      Math.min(1.82, clearedLocalX - sideSign * (0.12 + (i % 3) * 0.08))
    );
    const clampedClearZ = Math.max(
      -1.7,
      Math.min(1.7, clearedLocalZ + (i - 2.5) * 0.18)
    );
    impactDebrisConfigs.push({
      startX: sideSign * 0.35 + (i % 2 === 0 ? -0.18 : 0.18),
      startY: 0.9 + (i % 2) * 0.45,
      startZ: 0.34,
      endX: clampedEndX,
      endZ: clampedEndZ,
      clearX: clampedClearX,
      clearZ: clampedClearZ,
      arcH: 0.22 + (i % 3) * 0.1,
      rotY: angle + 0.6,
    });
    const matKey = i % 3 === 0 ? 'env:darkSteel' : i % 2 === 0 ? 'env:rustyMetal' : 'machineryHousing';
    const mat = i % 3 === 0 ? darkSteelMat : i % 2 === 0 ? rustMat : housingMat;
    const frag = setSharedKey(new THREE.Mesh(impactFragGeo, mat), matKey);
    impactDebrisGroup.add(frag);
    impactDebrisMeshes.push(frag);
  }
  machineryMountGroup.add(impactDebrisGroup);

  // 5. Bounded Warning Dust (4 ceiling/gantry sifting puffs)
  const machWarnDustGroup = new THREE.Group();
  machWarnDustGroup.name = 'hazard-machinery-warn-dust';
  machWarnDustGroup.visible = false;
  machWarnDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const machWarnDustMeshes = [];
  const machWarnDustConfigs = [];
  const MAX_MACH_WARN_DUST = 4;
  for (let i = 0; i < MAX_MACH_WARN_DUST; i += 1) {
    const angle = (i / MAX_MACH_WARN_DUST) * Math.PI * 2 + 0.4;
    machWarnDustConfigs.push({
      dx: fallenLocalX * 0.12 + Math.cos(angle) * (0.28 + (i % 2) * 0.16),
      dz: impactLocalZ * 0.18 + Math.sin(angle) * (0.26 + (i % 2) * 0.14),
      riseY: 0.32 + (i % 2) * 0.18,
      baseScale: 0.46 + (i % 2) * 0.14,
    });
    const puff = new THREE.Mesh(machDustGeo, machWarnDustMat);
    machWarnDustGroup.add(puff);
    machWarnDustMeshes.push(puff);
  }
  machineryMountGroup.add(machWarnDustGroup);

  // 6. Bounded Impact Dust Cloud (6 spheres billowing around crash zone)
  const impactDustGroup = new THREE.Group();
  impactDustGroup.name = 'hazard-machinery-dust';
  impactDustGroup.visible = false;
  impactDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const impactDustMeshes = [];
  const impactDustConfigs = [];
  const MAX_MACH_DUST = 6;
  for (let i = 0; i < MAX_MACH_DUST; i += 1) {
    const angle = (i / MAX_MACH_DUST) * Math.PI * 2;
    impactDustConfigs.push({
      dx: fallenLocalX + Math.cos(angle) * (0.38 + (i % 2) * 0.24),
      dz: impactLocalZ + Math.sin(angle) * (0.42 + (i % 2) * 0.24),
      riseY: 0.42 + (i % 3) * 0.22,
      baseScale: 0.72 + (i % 3) * 0.22,
    });
    const puff = new THREE.Mesh(machDustGeo, dustMat);
    impactDustGroup.add(puff);
    impactDustMeshes.push(puff);
  }
  machineryMountGroup.add(impactDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    mountType,
    ceilingStructureType,
    ceilingBeamY,
    sideSign,
    hasSideWall,
    machineryYaw,
    machineryRestY,
    ceilingAnchorY,
    pivotY,
    restDropY,
    fallenY,
    impactLocalZ,
    fallenLocalX,
    fallenLocalZ,
    fallenRy,
    clearedLocalX,
    clearedLocalZ,
    clearedRy,
    isPermanentlyCollapsed: false,
    isAftermathCleared: false,
    machineryClearProgress: 0,
    machineryApproachDir: null,
    machineryMountGroup,
    gantryGroup,
    ceilingHangerGroup,
    wallBracketsGroup,
    trolleyGroup,
    rearCable,
    frontCable,
    rearCableStub,
    frontCableStub,
    machinePivotGroup,
    machineBodyGroup,
    warnBoltGroup,
    warnBoltMeshes,
    warnBoltConfigs,
    machWarnDustGroup,
    machWarnDustMeshes,
    machWarnDustConfigs,
    machWarnDustMat,
    impactDebrisGroup,
    impactDebrisMeshes,
    impactDebrisConfigs,
    impactDustGroup,
    impactDustMeshes,
    impactDustConfigs,
    dustMat,
  };

  return root;
}

/**
 * Builds `ventilation_duct_collapse` overhead galvanized duct trunk, plenum
 * stubs, damper louver grille, concrete-mounted trapeze hangers, and pre-allocated
 * warning/impact particle buffers.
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
    : ceilingStructureType === 'girder_saddle' ||
        ceilingStructureType === 'cross_girder_saddle' ||
        ceilingStructureType === 'girder_intersection'
      ? MAZE_CEILING_CONFIG.beamBottomY
      : MAZE_CEILING_CONFIG.ribBottomY;
  const ductYaw = Number.isFinite(hazardData.ductYaw) ? hazardData.ductYaw : 0;
  const ceilingAnchorY = Number.isFinite(hazardData.ceilingAnchorY)
    ? hazardData.ceilingAnchorY
    : VENTILATION_DUCT_CONSTANTS.ceilingAnchorY ?? MAZE_CEILING_CONFIG.soffitY;
  const hangerPivotY = Number.isFinite(hazardData.hangerPivotY)
    ? hazardData.hangerPivotY
    : ceilingStructureType === 'girder_saddle' ||
        ceilingStructureType === 'girder_intersection'
      ? 3.035
      : ceilingAnchorY;
  const ductRestY = Number.isFinite(hazardData.ductRestY)
    ? hazardData.ductRestY
    : ceilingBeamY <= (MAZE_CEILING_CONFIG.beamBottomY ?? 3.04) + 0.01
      ? VENTILATION_DUCT_CONSTANTS.ductRestYGirder
      : ceilingBeamY <= (MAZE_CEILING_CONFIG.ribBottomY ?? 3.38) + 0.01
        ? VENTILATION_DUCT_CONSTANTS.ductRestYRib
        : VENTILATION_DUCT_CONSTANTS.ductRestYSoffit;
  const sideSign =
    Number.isFinite(hazardData.sideSign) && hazardData.sideSign !== 0
      ? Math.sign(hazardData.sideSign)
      : 1;
  const hasSideWall = Boolean(hazardData.hasSideWall);

  const ductWidth = VENTILATION_DUCT_CONSTANTS.ductWidth;
  const ductHeight = VENTILATION_DUCT_CONSTANTS.ductHeight;
  const ductLen = VENTILATION_DUCT_CONSTANTS.ductLen;
  const hangerZ = VENTILATION_DUCT_CONSTANTS.hangerZ;
  const hangerHalfX = ductWidth * 0.5 + 0.055;
  const soffitY = MAZE_CEILING_CONFIG.soffitY;
  const girderBotY = MAZE_CEILING_CONFIG.beamBottomY;
  const girderHalfW = MAZE_CEILING_CONFIG.beamWidth * 0.5;
  const ribBotY = MAZE_CEILING_CONFIG.ribBottomY;
  const ribHalfW = MAZE_CEILING_CONFIG.ribWidth * 0.5;
  const cradleDropOffset = ductHeight * 0.5 + 0.022;

  const pivotZ = VENTILATION_DUCT_CONSTANTS.pivotZ;
  const bodyOffsetZ = VENTILATION_DUCT_CONSTANTS.bodyOffsetZ;
  const fallenY = Number.isFinite(hazardData.fallenY)
    ? hazardData.fallenY
    : VENTILATION_DUCT_CONSTANTS.fallenY;
  const impactLocalZ = VENTILATION_DUCT_CONSTANTS.impactLocalZ;
  const fallenLocalX = sideSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX;
  const fallenLocalZ = VENTILATION_DUCT_CONSTANTS.fallenLocalZ;
  const fallenRy = Number.isFinite(hazardData.aftermathYawOffset)
    ? hazardData.aftermathYawOffset
    : sideSign * VENTILATION_DUCT_CONSTANTS.fallenRy;
  const clearedLocalX = Number.isFinite(hazardData.clearedLocalX)
    ? hazardData.clearedLocalX
    : sideSign *
      (hasSideWall
        ? VENTILATION_DUCT_CONSTANTS.clearedLocalX
        : VENTILATION_DUCT_CONSTANTS.clearedOpenLocalX);
  const clearedLocalZ = Number.isFinite(hazardData.clearedLocalZ)
    ? hazardData.clearedLocalZ
    : hasSideWall
      ? VENTILATION_DUCT_CONSTANTS.clearedLocalZ
      : VENTILATION_DUCT_CONSTANTS.clearedOpenLocalZ;
  const clearedRy = sideSign * VENTILATION_DUCT_CONSTANTS.clearedRy;

  const galvMat = bundle.ductGalvanized;
  const hardwareMat = bundle.ductHardware;
  const cavityMat = bundle.ductCavity;
  const ductRustMat = bundle.ductRust;

  const warnDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'ductWarnDust' }
  );
  const ductImpactDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'ductImpactDust' }
  );

  const mainDuctGeo = getPooledHazardGeometry(
    'vent_duct:main_section',
    () => new THREE.BoxGeometry(ductWidth, ductHeight, ductLen)
  );
  const stubGeo = getPooledHazardGeometry(
    'vent_duct:plenum_stub',
    () => new THREE.BoxGeometry(ductWidth, ductHeight, 0.52)
  );
  const flangeGeo = getPooledHazardGeometry(
    'vent_duct:flange_collar',
    () => new THREE.BoxGeometry(ductWidth + 0.06, ductHeight + 0.06, 0.05)
  );
  const throatGeo = getPooledHazardGeometry(
    'vent_duct:throat_void',
    () => new THREE.BoxGeometry(ductWidth - 0.08, ductHeight - 0.08, 0.024)
  );
  const rustSeamGeo = getPooledHazardGeometry(
    'vent_duct:rust_seam',
    () => new THREE.BoxGeometry(ductWidth + 0.016, ductHeight + 0.016, 0.24)
  );
  const bulkheadCollarGeo = getPooledHazardGeometry(
    'vent_duct:bulkhead_collar',
    () => new THREE.BoxGeometry(ductWidth + 0.16, ductHeight + 0.1, 0.12)
  );
  const bulkheadConnectorGeo = getPooledHazardGeometry(
    'vent_duct:bulkhead_connector',
    () => new THREE.BoxGeometry(ductWidth, ductHeight, 0.48)
  );
  const grilleFrameGeo = getPooledHazardGeometry(
    'vent_duct:grille_frame',
    () => new THREE.BoxGeometry(0.48, 0.025, 0.62)
  );
  const grilleBackGeo = getPooledHazardGeometry(
    'vent_duct:grille_back',
    () => new THREE.BoxGeometry(0.4, 0.016, 0.52)
  );
  const louverGeo = getPooledHazardGeometry(
    'vent_duct:grille_louver',
    () => new THREE.BoxGeometry(0.38, 0.012, 0.026)
  );
  const unitRodGeo = getPooledHazardGeometry(
    'vent_duct:unit_hanger_rod',
    () => new THREE.CylinderGeometry(0.014, 0.014, 1.0, 6)
  );
  const cradleGeo = getPooledHazardGeometry(
    'vent_duct:trapeze_cradle',
    () => new THREE.BoxGeometry(ductWidth + 0.18, 0.034, 0.064)
  );
  const screwGeo = getPooledHazardGeometry(
    'vent_duct:warn_screw',
    () => new THREE.CylinderGeometry(0.016, 0.016, 0.055, 5)
  );
  const ductDustGeo = getPooledHazardGeometry(
    'vent_duct:dust_puff',
    () => new THREE.SphereGeometry(0.19, 6, 5)
  );
  const shardGeo = getPooledHazardGeometry(
    'vent_duct:impact_shard',
    () => new THREE.BoxGeometry(0.22, 0.028, 0.14)
  );

  const buildRigPartsForStructure = (structType, restY) => {
    const parts = [];
    if (structType === 'girder_saddle' || structType === 'girder_intersection') {
      for (const hz of [-hangerZ, hangerZ]) {
        parts.push([
          new THREE.BoxGeometry(girderHalfW * 2 + 0.06, 0.03, 0.12),
          { x: 0, y: girderBotY - 0.015, z: hz },
        ]);
        for (const sx of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
          parts.push([
            new THREE.BoxGeometry(0.026, 0.19, 0.1),
            { x: sx, y: girderBotY + 0.08, z: hz },
          ]);
          parts.push([
            new THREE.CylinderGeometry(0.016, 0.016, 0.024, 6),
            { rz: Math.PI * 0.5, x: sx + Math.sign(sx) * 0.014, y: girderBotY + 0.13, z: hz },
          ]);
        }
      }
    } else if (structType === 'cross_girder_saddle') {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([
            new THREE.BoxGeometry(0.09, 0.024, 0.09),
            { x: sx, y: soffitY - 0.012, z: hz },
          ]);
        }
      }
      parts.push([
        new THREE.BoxGeometry(ductWidth + 0.08, 0.028, girderHalfW * 2 + 0.05),
        { x: 0, y: girderBotY - 0.014, z: 0 },
      ]);
      for (const sz of [-(girderHalfW + 0.014), girderHalfW + 0.014]) {
        parts.push([
          new THREE.BoxGeometry(0.16, 0.18, 0.024),
          { x: 0, y: girderBotY + 0.075, z: sz },
        ]);
      }
      const tieH = Math.max(0.02, girderBotY - 0.014 - (restY + 0.165));
      const tieCy = restY + 0.165 + tieH * 0.5;
      for (const sx of [-(ductWidth * 0.5 + 0.01), ductWidth * 0.5 + 0.01]) {
        parts.push([
          new THREE.BoxGeometry(0.024, tieH, 0.08),
          { x: sx, y: tieCy, z: 0 },
        ]);
      }
    } else if (structType === 'rib_hanger') {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([
            new THREE.BoxGeometry(0.09, 0.024, 0.09),
            { x: sx, y: soffitY - 0.012, z: hz },
          ]);
        }
        parts.push([
          new THREE.BoxGeometry(hangerHalfX * 2 + 0.06, 0.026, 0.095),
          { x: 0, y: ribBotY - 0.013, z: hz },
        ]);
        for (const sx of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
          parts.push([
            new THREE.BoxGeometry(0.024, 0.13, 0.085),
            { x: sx, y: ribBotY + 0.048, z: hz },
          ]);
        }
      }
    } else if (structType === 'cross_rib_truss') {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([
            new THREE.BoxGeometry(0.09, 0.024, 0.09),
            { x: sx, y: soffitY - 0.012, z: hz },
          ]);
        }
      }
      parts.push([
        new THREE.BoxGeometry(ductWidth + 0.08, 0.026, ribHalfW * 2 + 0.045),
        { x: 0, y: ribBotY - 0.013, z: 0 },
      ]);
      for (const sz of [-(ribHalfW + 0.012), ribHalfW + 0.012]) {
        parts.push([
          new THREE.BoxGeometry(0.14, 0.13, 0.024),
          { x: 0, y: ribBotY + 0.048, z: sz },
        ]);
      }
      const tieH = Math.max(0.02, ribBotY - 0.013 - (restY + 0.165));
      const tieCy = restY + 0.165 + tieH * 0.5;
      for (const sx of [-(ductWidth * 0.5 + 0.01), ductWidth * 0.5 + 0.01]) {
        parts.push([
          new THREE.BoxGeometry(0.024, tieH, 0.075),
          { x: sx, y: tieCy, z: 0 },
        ]);
      }
    } else {
      for (const hz of [-hangerZ, hangerZ]) {
        for (const sx of [-hangerHalfX, hangerHalfX]) {
          parts.push([
            new THREE.BoxGeometry(0.09, 0.024, 0.09),
            { x: sx, y: soffitY - 0.012, z: hz },
          ]);
        }
      }
    }
    return parts;
  };

  const rigGeos = {
    girder_saddle: getPooledHazardGeometry('vent_duct:rig_girder_saddle', () =>
      buildMergedParts(
        buildRigPartsForStructure('girder_saddle', VENTILATION_DUCT_CONSTANTS.ductRestYGirder)
      )
    ),
    girder_intersection: getPooledHazardGeometry('vent_duct:rig_girder_intersection', () =>
      buildMergedParts(
        buildRigPartsForStructure('girder_intersection', VENTILATION_DUCT_CONSTANTS.ductRestYGirder)
      )
    ),
    cross_girder_saddle: getPooledHazardGeometry('vent_duct:rig_cross_girder_saddle', () =>
      buildMergedParts(
        buildRigPartsForStructure('cross_girder_saddle', VENTILATION_DUCT_CONSTANTS.ductRestYGirder)
      )
    ),
    rib_hanger: getPooledHazardGeometry('vent_duct:rig_rib_hanger', () =>
      buildMergedParts(
        buildRigPartsForStructure('rib_hanger', VENTILATION_DUCT_CONSTANTS.ductRestYRib)
      )
    ),
    cross_rib_truss: getPooledHazardGeometry('vent_duct:rig_cross_rib_truss', () =>
      buildMergedParts(
        buildRigPartsForStructure('cross_rib_truss', VENTILATION_DUCT_CONSTANTS.ductRestYRib)
      )
    ),
    soffit_hanger: getPooledHazardGeometry('vent_duct:rig_soffit_hanger', () =>
      buildMergedParts(
        buildRigPartsForStructure('soffit_hanger', VENTILATION_DUCT_CONSTANTS.ductRestYSoffit)
      )
    ),
  };

  const ductMountGroup = new THREE.Group();
  ductMountGroup.name = 'ventilation-duct-mount';
  ductMountGroup.rotation.y = ductYaw;
  root.add(ductMountGroup);

  // 1. Fixed overhead plenum connector stubs, concrete saddles & trapeze hangers
  const ceilingRigGroup = new THREE.Group();
  ceilingRigGroup.name = 'duct-ceiling-rig';

  const rearStub = setSharedKey(new THREE.Mesh(stubGeo, galvMat), 'ductGalvanized');
  rearStub.position.set(0, ductRestY, -1.16);
  ceilingRigGroup.add(rearStub);

  const rearFlange = setSharedKey(new THREE.Mesh(flangeGeo, hardwareMat), 'ductHardware');
  rearFlange.position.set(0, ductRestY, -0.92);
  ceilingRigGroup.add(rearFlange);

  const rearThroat = setSharedKey(new THREE.Mesh(throatGeo, cavityMat), 'ductCavity');
  rearThroat.position.set(0, ductRestY, -0.915);
  ceilingRigGroup.add(rearThroat);

  const frontStub = setSharedKey(new THREE.Mesh(stubGeo, galvMat), 'ductGalvanized');
  frontStub.position.set(0, ductRestY, 1.16);
  ceilingRigGroup.add(frontStub);

  const frontFlange = setSharedKey(new THREE.Mesh(flangeGeo, hardwareMat), 'ductHardware');
  frontFlange.position.set(0, ductRestY, 0.92);
  ceilingRigGroup.add(frontFlange);

  const frontThroat = setSharedKey(new THREE.Mesh(throatGeo, cavityMat), 'ductCavity');
  frontThroat.position.set(0, ductRestY, 0.915);
  ceilingRigGroup.add(frontThroat);

  let wallBulkheadGroup = null;
  if (mountType === 'wall_bulkhead_duct') {
    wallBulkheadGroup = new THREE.Group();
    wallBulkheadGroup.name = 'duct-wall-bulkhead';

    const collar = setSharedKey(new THREE.Mesh(bulkheadCollarGeo, hardwareMat), 'ductHardware');
    collar.position.set(0, ductRestY, -1.94);
    wallBulkheadGroup.add(collar);

    const connector = setSharedKey(new THREE.Mesh(bulkheadConnectorGeo, galvMat), 'ductGalvanized');
    connector.position.set(0, ductRestY, -1.65);
    wallBulkheadGroup.add(connector);

    ceilingRigGroup.add(wallBulkheadGroup);
  }

  const ceilingSaddleMesh = setSharedKey(
    new THREE.Mesh(rigGeos[ceilingStructureType] || rigGeos.cross_rib_truss, hardwareMat),
    'ductHardware'
  );
  ceilingSaddleMesh.name = `duct-ceiling-saddle-${ceilingStructureType}`;
  ceilingRigGroup.add(ceilingSaddleMesh);

  const cradleY = ductRestY - cradleDropOffset;
  const rodHeight = Math.max(0.12, hangerPivotY - cradleY);

  const rearHangerGroup = new THREE.Group();
  rearHangerGroup.name = 'duct-rear-hanger';
  rearHangerGroup.position.set(0, hangerPivotY, -hangerZ);
  for (const side of [-1, 1]) {
    const rod = setSharedKey(new THREE.Mesh(unitRodGeo, hardwareMat), 'ductHardware');
    rod.scale.set(1, rodHeight, 1);
    rod.position.set(side * hangerHalfX, -rodHeight * 0.5, 0);
    rearHangerGroup.add(rod);
  }
  const rearCradle = setSharedKey(new THREE.Mesh(cradleGeo, hardwareMat), 'ductHardware');
  rearCradle.position.set(0, -rodHeight, 0);
  rearHangerGroup.add(rearCradle);
  ceilingRigGroup.add(rearHangerGroup);

  const frontHangerGroup = new THREE.Group();
  frontHangerGroup.name = 'duct-front-hanger';
  frontHangerGroup.position.set(0, hangerPivotY, hangerZ);
  for (const side of [-1, 1]) {
    const useRust = side > 0;
    const rod = setSharedKey(
      new THREE.Mesh(unitRodGeo, useRust ? ductRustMat : hardwareMat),
      useRust ? 'ductRust' : 'ductHardware'
    );
    rod.scale.set(1, rodHeight, 1);
    rod.position.set(side * hangerHalfX, -rodHeight * 0.5, 0);
    frontHangerGroup.add(rod);
  }
  const frontCradle = setSharedKey(new THREE.Mesh(cradleGeo, ductRustMat), 'ductRust');
  frontCradle.position.set(0, -rodHeight, 0);
  frontHangerGroup.add(frontCradle);
  ceilingRigGroup.add(frontHangerGroup);

  ductMountGroup.add(ceilingRigGroup);

  // 2. Collapsible rectangular galvanized ventilation duct section
  const ductPivotGroup = new THREE.Group();
  ductPivotGroup.name = 'ventilation-duct-pivot';
  ductPivotGroup.position.set(0, ductRestY, pivotZ);

  const ductBodyGroup = new THREE.Group();
  ductBodyGroup.name = 'ventilation-duct-body';
  ductBodyGroup.rotation.order = 'YXZ';
  ductBodyGroup.position.set(0, 0, bodyOffsetZ);

  const mainDuct = setSharedKey(new THREE.Mesh(mainDuctGeo, galvMat), 'ductGalvanized');
  mainDuct.castShadow = true;
  mainDuct.receiveShadow = true;
  ductBodyGroup.add(mainDuct);

  for (const fz of [-ductLen * 0.5 + 0.025, 0, ductLen * 0.5 - 0.025]) {
    const useRust = fz > 0;
    const fMesh = setSharedKey(
      new THREE.Mesh(flangeGeo, useRust ? ductRustMat : hardwareMat),
      useRust ? 'ductRust' : 'ductHardware'
    );
    fMesh.position.set(0, 0, fz);
    ductBodyGroup.add(fMesh);
  }

  for (const ez of [-ductLen * 0.5 - 0.002, ductLen * 0.5 + 0.002]) {
    const endVoid = setSharedKey(new THREE.Mesh(throatGeo, cavityMat), 'ductCavity');
    endVoid.position.set(0, 0, ez);
    ductBodyGroup.add(endVoid);
  }

  const rustSeam = setSharedKey(new THREE.Mesh(rustSeamGeo, ductRustMat), 'ductRust');
  rustSeam.position.set(0, 0, 0.62);
  ductBodyGroup.add(rustSeam);

  const grilleFrame = setSharedKey(new THREE.Mesh(grilleFrameGeo, hardwareMat), 'ductHardware');
  grilleFrame.position.set(0, -ductHeight * 0.5 - 0.01, 0.12);
  ductBodyGroup.add(grilleFrame);

  const grilleBack = setSharedKey(new THREE.Mesh(grilleBackGeo, cavityMat), 'ductCavity');
  grilleBack.position.set(0, -ductHeight * 0.5 - 0.016, 0.12);
  ductBodyGroup.add(grilleBack);

  for (let lv = 0; lv < 5; lv += 1) {
    const slat = setSharedKey(new THREE.Mesh(louverGeo, hardwareMat), 'ductHardware');
    slat.position.set(0, -ductHeight * 0.5 - 0.023, -0.08 + lv * 0.1);
    slat.rotation.x = 0.42;
    ductBodyGroup.add(slat);
  }

  ductPivotGroup.add(ductBodyGroup);
  ductMountGroup.add(ductPivotGroup);

  // 3. Warning loose sheet-metal screws/rivets (6 bounded)
  const warnScrewGroup = new THREE.Group();
  warnScrewGroup.name = 'duct-warning-screws';
  warnScrewGroup.visible = false;
  warnScrewGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const warnScrewMeshes = [];
  const warnScrewConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    warnScrewConfigs.push({
      x: (i % 2 === 0 ? -1 : 1) * (0.26 + (i % 3) * 0.05),
      z: 0.36 + (i % 3) * 0.24 - 0.12,
      startY: ductRestY - 0.14,
      speed: 1.55 + (i % 3) * 0.3,
      phase: i * 0.16,
    });
    const useHw = i % 2 === 0;
    const screw = setSharedKey(
      new THREE.Mesh(screwGeo, useHw ? hardwareMat : ductRustMat),
      useHw ? 'ductHardware' : 'ductRust'
    );
    warnScrewGroup.add(screw);
    warnScrewMeshes.push(screw);
  }
  ductMountGroup.add(warnScrewGroup);

  // 4. Warning sifting ceiling/joint dust (5 bounded)
  const warnDustGroup = new THREE.Group();
  warnDustGroup.name = 'duct-warning-dust';
  warnDustGroup.visible = false;
  warnDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const warnDustMeshes = [];
  const warnDustConfigs = [];
  for (let i = 0; i < 5; i += 1) {
    warnDustConfigs.push({
      x: ((i % 3) - 1) * 0.24,
      z: 0.24 + (i % 4) * 0.22,
      startY: ductRestY - 0.12,
      speed: 0.95 + (i % 3) * 0.22,
      phase: i * 0.2,
      baseScale: 0.52 + (i % 2) * 0.18,
    });
    const puff = new THREE.Mesh(ductDustGeo, warnDustMat);
    warnDustGroup.add(puff);
    warnDustMeshes.push(puff);
  }
  ductMountGroup.add(warnDustGroup);

  // 5. Impact sheared sheet-metal louvers & bracket shards (6 bounded)
  const ductDebrisGroup = new THREE.Group();
  ductDebrisGroup.name = 'duct-impact-debris';
  ductDebrisGroup.visible = false;
  const ductDebrisMeshes = [];
  const ductDebrisConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + 0.35;
    const radius = 0.48 + (i % 3) * 0.16;
    const rawEndX = fallenLocalX + Math.cos(angle) * radius * 0.65;
    const rawEndZ = fallenLocalZ + Math.sin(angle) * radius * 0.88;
    const clampedEndX = Math.max(-1.82, Math.min(1.82, rawEndX));
    const clampedEndZ = Math.max(-1.74, Math.min(1.74, rawEndZ));
    const clampedClearX = Math.max(
      -1.84,
      Math.min(1.84, clearedLocalX - sideSign * (0.1 + (i % 3) * 0.08))
    );
    const clampedClearZ = Math.max(
      -1.68,
      Math.min(1.68, clearedLocalZ + (i - 2.5) * 0.24)
    );
    ductDebrisConfigs.push({
      startX: sideSign * 0.25 + Math.cos(angle) * 0.18,
      startY: 0.42,
      startZ: impactLocalZ + Math.sin(angle) * 0.25,
      endX: clampedEndX,
      endZ: clampedEndZ,
      clearX: clampedClearX,
      clearZ: clampedClearZ,
      arcH: 0.26 + (i % 3) * 0.12,
      rotY: angle * 1.4,
    });
    const useGalv = i % 2 === 0;
    const shard = setSharedKey(
      new THREE.Mesh(shardGeo, useGalv ? galvMat : hardwareMat),
      useGalv ? 'ductGalvanized' : 'ductHardware'
    );
    ductDebrisGroup.add(shard);
    ductDebrisMeshes.push(shard);
  }
  ductMountGroup.add(ductDebrisGroup);

  // 6. Impact billowing dust cloud (6 bounded)
  const ductImpactDustGroup = new THREE.Group();
  ductImpactDustGroup.name = 'duct-impact-dust';
  ductImpactDustGroup.visible = false;
  ductImpactDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const ductImpactDustMeshes = [];
  const ductImpactDustConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + 0.2;
    ductImpactDustConfigs.push({
      dx: fallenLocalX * 0.35 + Math.cos(angle) * (0.44 + (i % 2) * 0.24),
      dz: impactLocalZ + Math.sin(angle) * (0.52 + (i % 2) * 0.28),
      riseY: 0.42 + (i % 3) * 0.2,
      baseScale: 0.74 + (i % 3) * 0.22,
    });
    const puff = new THREE.Mesh(ductDustGeo, ductImpactDustMat);
    ductImpactDustGroup.add(puff);
    ductImpactDustMeshes.push(puff);
  }
  ductMountGroup.add(ductImpactDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    mountType,
    ceilingStructureType,
    ceilingBeamY,
    hangerPivotY,
    sideSign,
    hasSideWall,
    ductYaw,
    ductRestY,
    ceilingAnchorY,
    ductWidth,
    ductHeight,
    ductLen,
    hangerZ,
    pivotZ,
    bodyOffsetZ,
    fallenY,
    impactLocalZ,
    fallenLocalX,
    fallenLocalZ,
    fallenRy,
    clearedLocalX,
    clearedLocalZ,
    clearedRy,
    isPermanentlyCollapsed: false,
    isAftermathCleared: false,
    ductClearProgress: 0,
    ductApproachDir: null,
    ductMountGroup,
    ceilingRigGroup,
    wallBulkheadGroup,
    ceilingSaddleMesh,
    rearHangerGroup,
    frontHangerGroup,
    ductPivotGroup,
    ductBodyGroup,
    mainDuct,
    warnScrewGroup,
    warnScrewMeshes,
    warnScrewConfigs,
    warnDustGroup,
    warnDustMeshes,
    warnDustConfigs,
    warnDustMat,
    ductDebrisGroup,
    ductDebrisMeshes,
    ductDebrisConfigs,
    ductImpactDustGroup,
    ductImpactDustMeshes,
    ductImpactDustConfigs,
    ductImpactDustMat,
  };

  return root;
}
