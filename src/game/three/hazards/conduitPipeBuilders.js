import * as THREE from 'three';
import {
  ELECTRICAL_WIRING_CONSTANTS,
  FALLING_PIPES_CONSTANTS,
  STEAM_PIPE_CONSTANTS,
} from '../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../generation/hazardTypes';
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
 * Builds `falling_pipes_fixtures` overhead corroded conduit bundle.
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildFallingPipesMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const mountType = hazardData.mountType || 'wall';
  const pipeYaw = Number.isFinite(hazardData.pipeYaw) ? hazardData.pipeYaw : 0;
  const pipeRestY = Number.isFinite(hazardData.pipeRestY)
    ? hazardData.pipeRestY
    : FALLING_PIPES_CONSTANTS.pipeRestY ?? 3.12;
  const lateralOffset = Number.isFinite(hazardData.lateralOffset)
    ? hazardData.lateralOffset
    : 0;
  const overheadZ = Number.isFinite(hazardData.localOverheadOffset?.z)
    ? -Math.abs(hazardData.localOverheadOffset.z) * 0.45
    : -0.95;

  const rustMat = bundle.pipeRust;
  const pipeDarkMat = bundle.pipeDark;
  const steelMat = bundle['env:darkSteel'];
  const yellowMat = bundle['env:warningYellow'];

  const pipeDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.98,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'pipeDust' }
  );

  const mountGroup = new THREE.Group();
  mountGroup.name = `hazard-falling-pipes-${mountType}`;
  mountGroup.rotation.y = pipeYaw;
  root.add(mountGroup);

  // Structural wall/ceiling hanger brackets
  const bracketsGeo = getPooledHazardGeometry('falling_pipes:brackets', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.12, 0.24, 0.05), { x: -0.78, y: pipeRestY + 0.14, z: -1.96 }],
      [new THREE.BoxGeometry(0.12, 0.24, 0.05), { x: 0.78, y: pipeRestY + 0.14, z: -1.96 }],
      [
        createEndpointAlignedStrut(
          0.022,
          { x: -0.78, y: pipeRestY + 0.2, z: -1.94 },
          { x: -0.78, y: pipeRestY + 0.04, z: overheadZ },
          6
        ),
        {},
      ],
      [
        createEndpointAlignedStrut(
          0.022,
          { x: 0.78, y: pipeRestY + 0.2, z: -1.94 },
          { x: 0.78, y: pipeRestY + 0.04, z: overheadZ },
          6
        ),
        {},
      ],
    ])
  );
  mountGroup.add(setSharedKey(new THREE.Mesh(bracketsGeo, steelMat), 'env:darkSteel'));

  // Articulated heavy industrial pipe & fixture rack assembly
  const pipesBundleGroup = new THREE.Group();
  pipesBundleGroup.name = 'hazard-falling-pipes-bundle';
  pipesBundleGroup.position.set(lateralOffset, pipeRestY, overheadZ);

  const mainPipesGeo = getPooledHazardGeometry('falling_pipes:main_pipes', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.068, 0.068, 2.15, 10), { x: 0, y: 0.04, z: -0.06, rz: Math.PI * 0.5 }],
      [new THREE.CylinderGeometry(0.052, 0.052, 2.1, 10), { x: 0, y: -0.05, z: 0.06, rz: Math.PI * 0.5 }],
      [new THREE.CylinderGeometry(0.032, 0.032, 1.95, 8), { x: 0, y: 0.09, z: 0.07, rz: Math.PI * 0.5 }],
      [new THREE.BoxGeometry(2.04, 0.04, 0.24), { x: 0, y: 0.14, z: 0 }],
    ])
  );
  const fittingsGeo = getPooledHazardGeometry('falling_pipes:fittings', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.094, 0.094, 0.05, 10), { x: -0.62, y: 0.04, z: -0.06, rz: Math.PI * 0.5 }],
      [new THREE.CylinderGeometry(0.094, 0.094, 0.05, 10), { x: 0.58, y: 0.04, z: -0.06, rz: Math.PI * 0.5 }],
      [new THREE.CylinderGeometry(0.076, 0.076, 0.045, 10), { x: 0.04, y: -0.05, z: 0.06, rz: Math.PI * 0.5 }],
      [new THREE.BoxGeometry(0.28, 0.1, 0.12), { x: -0.18, y: -0.12, z: 0 }],
    ])
  );
  const markerGeo = getPooledHazardGeometry(
    'falling_pipes:hazard_band',
    () => new THREE.CylinderGeometry(0.074, 0.074, 0.11, 10)
  );

  const mainMesh = setSharedKey(new THREE.Mesh(mainPipesGeo, pipeDarkMat), 'pipeDark');
  mainMesh.castShadow = true;
  mainMesh.receiveShadow = true;
  pipesBundleGroup.add(mainMesh);

  const fittingMesh = setSharedKey(new THREE.Mesh(fittingsGeo, rustMat), 'pipeRust');
  fittingMesh.castShadow = true;
  pipesBundleGroup.add(fittingMesh);

  const bandMesh = setSharedKey(new THREE.Mesh(markerGeo, yellowMat), 'env:warningYellow');
  bandMesh.rotation.z = Math.PI * 0.5;
  bandMesh.position.set(0.04, 0.04, -0.06);
  pipesBundleGroup.add(bandMesh);

  mountGroup.add(pipesBundleGroup);

  // Subtle floor shadow under pipe span
  const stainGeo = getPooledHazardGeometry(
    'falling_pipes:floor_stain',
    () => new THREE.PlaneGeometry(1.9, 0.58)
  );
  const stainMesh = setSharedKey(
    new THREE.Mesh(stainGeo, bundle.shadowStain),
    'shadowStain'
  );
  stainMesh.rotation.x = -Math.PI * 0.5;
  stainMesh.position.set(lateralOffset, 0.004, overheadZ);
  mountGroup.add(stainMesh);

  // Pre-allocated dust puff buffer (hidden in dormant)
  const pipesDustGroup = new THREE.Group();
  pipesDustGroup.name = 'hazard-falling-pipes-dust';
  pipesDustGroup.visible = false;
  pipesDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'falling_pipes:dust_puff',
    () => new THREE.DodecahedronGeometry(0.24, 0)
  );
  const dustMeshes = [];
  const pipeDustConfigs = [];
  for (let i = 0; i < 4; i += 1) {
    const puff = new THREE.Mesh(dustGeo, pipeDustMat);
    const px = lateralOffset + (i - 1.5) * 0.45;
    puff.position.set(px, 0.16, overheadZ);
    pipesDustGroup.add(puff);
    dustMeshes.push(puff);
    pipeDustConfigs.push({
      warnX: px,
      warnY: pipeRestY - 0.04,
      warnZ: overheadZ,
      impX: px,
      impZ: 0,
      maxScale: 0.95 + (i % 2) * 0.25,
    });
  }
  mountGroup.add(pipesDustGroup);

  const pipesInteractiveMeshes = [];
  pipesBundleGroup.traverse((child) => {
    if (child?.isMesh) {
      child.userData = {
        ...(child.userData || {}),
        baseMaterial: child.material,
        isFallingPipePiece: true,
      };
      pipesInteractiveMeshes.push(child);
    }
  });

  root.userData = {
    hazardType: HAZARD_TYPES.FALLING_PIPES_FIXTURES,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    mountType,
    pipeYaw,
    pipeRestY,
    overheadZ,
    impactZ: 0,
    clearedX: -1.7,
    clearedZ: 0,
    baseX: lateralOffset,
    spanHalfW: 1.08,
    pipeRadius: 0.16,
    restMinY: 0.165,
    highlightPipesMat: bundle.highlightPipes,
    mountGroup,
    pipesBundleGroup,
    pipeGroup: pipesBundleGroup,
    pipesInteractiveMeshes,
    pipeInteractiveMeshes: pipesInteractiveMeshes,
    pipesDustGroup,
    pipeDustGroup: pipesDustGroup,
    dustMeshes,
    pipeDustMeshes: dustMeshes,
    pipeDustConfigs,
    pipeDustMat,
  };

  return root;
}

/**
 * Builds `steam_pipe_burst` wall/pillar pressurized line, shutoff valve,
 * pressure gauge, bolted rupture flange, and persistent visual condensate ring.
 *
 * Ensures readable structural indicator even when `particlesEnabled === false`.
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildSteamPipeBurstMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const mountType = hazardData.mountType || 'wall';
  const steamYaw = Number.isFinite(hazardData.steamYaw) ? hazardData.steamYaw : 0;
  const pipeMainY = Number.isFinite(hazardData.pipeMainY)
    ? hazardData.pipeMainY
    : STEAM_PIPE_CONSTANTS.pipeMainY ?? 1.38;
  const lineZ = mountType === 'wall' ? -1.86 : -1.52;

  const pipeMat = bundle.steamPipe;
  const insulMat = bundle.steamInsul;
  const rustMat = bundle.pipeRust;
  const darkSteelMat = bundle['env:darkSteel'];
  const valveRedMat = bundle.steamValveRed;
  const brassMat = bundle.steamBrass;
  const gaugeFaceMat = bundle.steamGaugeFace;

  const steamMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.steamColor,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'steamPlume' }
  );
  const condensationMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.waterLeak,
      roughness: 0.16,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'steamCondensation' }
  );

  const steamMountGroup = new THREE.Group();
  steamMountGroup.name = `hazard-steam-pipe-${mountType}`;
  steamMountGroup.rotation.y = steamYaw;
  root.add(steamMountGroup);

  // Horizontal main pressurized steam manifold + vertical risers + brackets
  const mainRunGeo = getPooledHazardGeometry('steam_pipe:main_run', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.068, 0.068, 2.35, 12), { x: 0, y: pipeMainY, z: 0, rz: Math.PI * 0.5 }],
      [new THREE.CylinderGeometry(0.048, 0.048, 2.6, 10), { x: -0.92, y: pipeMainY + 0.55, z: 0 }],
      [new THREE.CylinderGeometry(0.048, 0.048, 2.2, 10), { x: 0.94, y: pipeMainY - 0.35, z: 0 }],
    ])
  );
  const insulGeo = getPooledHazardGeometry('steam_pipe:insul_sleeves', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.088, 0.088, 0.56, 12), { x: -0.46, y: pipeMainY, z: 0, rz: Math.PI * 0.5 }],
      [new THREE.CylinderGeometry(0.088, 0.088, 0.62, 12), { x: 0.56, y: pipeMainY, z: 0, rz: Math.PI * 0.5 }],
    ])
  );
  const wallBracketsGeo = getPooledHazardGeometry('steam_pipe:wall_brackets', () =>
    mergeBoxSpecs([
      [0.09, 0.22, 0.14, -0.78, pipeMainY, -0.07],
      [0.09, 0.22, 0.14, 0.78, pipeMainY, -0.07],
      [0.14, 0.16, 0.14, -0.92, pipeMainY + 0.88, -0.07],
      [0.14, 0.16, 0.14, 0.94, pipeMainY - 0.75, -0.07],
    ])
  );

  const pipeGroup = new THREE.Group();
  pipeGroup.name = 'hazard-steam-pipework';
  pipeGroup.position.set(0, 0, lineZ);

  const mainPipeMesh = setSharedKey(new THREE.Mesh(mainRunGeo, pipeMat), 'steamPipe');
  mainPipeMesh.castShadow = true;
  mainPipeMesh.receiveShadow = true;
  pipeGroup.add(mainPipeMesh);

  pipeGroup.add(setSharedKey(new THREE.Mesh(insulGeo, insulMat), 'steamInsul'));
  pipeGroup.add(
    setSharedKey(new THREE.Mesh(wallBracketsGeo, darkSteelMat), 'env:darkSteel')
  );

  // Shutoff Valve Wheel Assembly (interactive target in P04+)
  const valveWheelGroup = new THREE.Group();
  valveWheelGroup.name = 'hazard-steam-valve';
  valveWheelGroup.position.set(-0.58, pipeMainY - 0.04, 0.14);

  const valveBodyGeo = getPooledHazardGeometry(
    'steam_pipe:valve_body',
    () => new THREE.CylinderGeometry(0.036, 0.042, 0.14, 8)
  );
  const valveWheelGeo = getPooledHazardGeometry('steam_pipe:valve_wheel', () =>
    buildMergedParts([
      [new THREE.TorusGeometry(0.115, 0.017, 6, 14), {}],
      [new THREE.BoxGeometry(0.22, 0.018, 0.018), {}],
      [new THREE.BoxGeometry(0.018, 0.22, 0.018), {}],
    ])
  );
  const stem = setSharedKey(new THREE.Mesh(valveBodyGeo, brassMat), 'steamBrass');
  stem.rotation.x = Math.PI * 0.5;
  valveWheelGroup.add(stem);

  const wheel = setSharedKey(
    new THREE.Mesh(valveWheelGeo, valveRedMat),
    'steamValveRed'
  );
  wheel.position.set(0, 0, 0.075);
  valveWheelGroup.add(wheel);
  pipeGroup.add(valveWheelGroup);

  // Brass Pressure Gauge
  const gaugeGroup = new THREE.Group();
  gaugeGroup.name = 'hazard-steam-gauge';
  gaugeGroup.position.set(-0.24, pipeMainY + 0.16, 0.04);
  const gaugeCaseGeo = getPooledHazardGeometry(
    'steam_pipe:gauge_case',
    () => new THREE.CylinderGeometry(0.068, 0.068, 0.036, 12)
  );
  const gaugeFaceGeo = getPooledHazardGeometry(
    'steam_pipe:gauge_face',
    () => new THREE.CircleGeometry(0.056, 12)
  );
  const gCase = setSharedKey(new THREE.Mesh(gaugeCaseGeo, brassMat), 'steamBrass');
  gCase.rotation.x = Math.PI * 0.5;
  gaugeGroup.add(gCase);

  const gFace = setSharedKey(
    new THREE.Mesh(gaugeFaceGeo, gaugeFaceMat),
    'steamGaugeFace'
  );
  gFace.position.z = 0.02;
  gaugeGroup.add(gFace);
  pipeGroup.add(gaugeGroup);

  // Bolted Rupture Union Flange + Corroded Gasket + Persistent Warning Nozzle Collar
  const ruptureFlangeGroup = new THREE.Group();
  ruptureFlangeGroup.name = 'hazard-steam-rupture-flange';
  ruptureFlangeGroup.position.set(0.14, pipeMainY, 0);

  const unionPlateGeo = getPooledHazardGeometry(
    'steam_pipe:union_plate',
    () => new THREE.CylinderGeometry(0.104, 0.104, 0.024, 12)
  );
  const gasketGeo = getPooledHazardGeometry(
    'steam_pipe:rupture_gasket',
    () => new THREE.CylinderGeometry(0.098, 0.098, 0.026, 12)
  );
  const boltGeo = getPooledHazardGeometry(
    'steam_pipe:flange_bolt',
    () => new THREE.BoxGeometry(0.065, 0.018, 0.018)
  );
  const nozzleGeo = getPooledHazardGeometry(
    'steam_pipe:weep_nozzle',
    () => new THREE.CylinderGeometry(0.028, 0.044, 0.08, 8)
  );

  const leftPlate = setSharedKey(
    new THREE.Mesh(unionPlateGeo, darkSteelMat),
    'env:darkSteel'
  );
  leftPlate.rotation.z = Math.PI * 0.5;
  leftPlate.position.x = -0.022;
  ruptureFlangeGroup.add(leftPlate);

  const rightPlate = setSharedKey(
    new THREE.Mesh(unionPlateGeo, darkSteelMat),
    'env:darkSteel'
  );
  rightPlate.rotation.z = Math.PI * 0.5;
  rightPlate.position.x = 0.022;
  ruptureFlangeGroup.add(rightPlate);

  const gasket = setSharedKey(new THREE.Mesh(gasketGeo, rustMat), 'pipeRust');
  gasket.rotation.z = Math.PI * 0.5;
  ruptureFlangeGroup.add(gasket);

  // Persistent visible flange nozzle & brass safety collar (readable even with particles OFF)
  const weepNozzle = setSharedKey(new THREE.Mesh(nozzleGeo, brassMat), 'steamBrass');
  weepNozzle.rotation.x = Math.PI * 0.5;
  weepNozzle.position.set(0, 0, 0.09);
  ruptureFlangeGroup.add(weepNozzle);

  for (let b = 0; b < 4; b += 1) {
    const ang = (b / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bolt = setSharedKey(new THREE.Mesh(boltGeo, brassMat), 'steamBrass');
    bolt.position.set(0, Math.cos(ang) * 0.082, Math.sin(ang) * 0.082);
    ruptureFlangeGroup.add(bolt);
  }
  // Pooled emergency repair tape wrap sleeve + bands around the rupture union flange
  const repairPatchGroup = new THREE.Group();
  repairPatchGroup.name = 'hazard-steam-repair-patch';
  repairPatchGroup.visible = false;
  const tapeBandGeo = getPooledHazardGeometry(
    'steam_pipe:repair_tape_band',
    () => new THREE.CylinderGeometry(0.112, 0.112, 0.028, 12)
  );
  const tapeWrapBandMeshes = [];
  for (let i = 0; i < 6; i += 1) {
    const band = setSharedKey(new THREE.Mesh(tapeBandGeo, insulMat), 'steamInsul');
    band.rotation.z = Math.PI * 0.5;
    band.position.x = -0.075 + i * 0.03;
    band.visible = false;
    repairPatchGroup.add(band);
    tapeWrapBandMeshes.push(band);
  }
  ruptureFlangeGroup.add(repairPatchGroup);

  pipeGroup.add(ruptureFlangeGroup);
  steamMountGroup.add(pipeGroup);

  // Pre-allocated bounded condensation droplets & steam plume (hidden until WARNING/ACTIVE)
  const condensationGroup = new THREE.Group();
  condensationGroup.name = 'hazard-steam-condensation';
  condensationGroup.visible = false;
  condensationGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dropGeo = getPooledHazardGeometry(
    'steam_pipe:condensation_drop',
    () => new THREE.BoxGeometry(0.022, 0.042, 0.022)
  );
  const condensationDrops = [];
  const condensationConfigs = [];
  for (let i = 0; i < 5; i += 1) {
    const drop = new THREE.Mesh(dropGeo, condensationMat);
    const dx = 0.11 + i * 0.015;
    const dz = lineZ + 0.09;
    drop.position.set(dx, pipeMainY - 0.12 - i * 0.12, dz);
    condensationGroup.add(drop);
    condensationDrops.push(drop);
    condensationConfigs.push({
      x: dx,
      z: dz,
      speed: 1.4 + (i % 3) * 0.35,
      phase: i / 5,
      dropDist: 1.15,
    });
  }
  steamMountGroup.add(condensationGroup);

  const steamPlumeGroup = new THREE.Group();
  steamPlumeGroup.name = 'hazard-steam-plume';
  steamPlumeGroup.visible = false;
  steamPlumeGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const cloudGeo = getPooledHazardGeometry(
    'steam_pipe:cloud',
    () => new THREE.SphereGeometry(0.45, 10, 10)
  );
  const plumeLobeMeshes = [];
  const plumeLobeConfigs = [];
  for (let i = 0; i < 8; i += 1) {
    const lobe = new THREE.Mesh(cloudGeo, steamMat);
    const startX = 0.14;
    const startY = pipeMainY;
    const startZ = lineZ + 0.18 + i * 0.05;
    const steadyX = 0.12 + ((i % 3) - 1) * 0.24;
    const steadyY = pipeMainY - 0.08 + ((i % 2 === 0 ? 1 : -1) * 0.16);
    const steadyZ = lineZ + 0.45 + i * 0.26;
    lobe.position.set(startX, startY, startZ);
    lobe.scale.set(0.32, 0.32, 0.32);
    steamPlumeGroup.add(lobe);
    plumeLobeMeshes.push(lobe);
    plumeLobeConfigs.push({
      startX,
      startY,
      startZ,
      startScale: 0.32,
      steadyX,
      steadyY,
      steadyZ,
      steadyScaleX: 0.72 + (i % 3) * 0.18,
      steadyScaleY: 0.68 + (i % 2) * 0.18,
      steadyScaleZ: 0.76 + (i % 4) * 0.14,
    });
  }
  steamMountGroup.add(steamPlumeGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.STEAM_PIPE_BURST,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    mountType,
    steamYaw,
    pipeMainY,
    lineZ,
    steamMountGroup,
    pipeGroup,
    steamGroup: pipeGroup,
    valveWheelGroup,
    valveWheelMesh: valveWheelGroup,
    gaugeGroup,
    ruptureFlangeGroup,
    leftUnionPlate: leftPlate,
    rightUnionPlate: rightPlate,
    gasketRing: gasket,
    repairPatchGroup,
    tapeWrapBandMeshes,
    condensationGroup,
    condensationDrops,
    condensationConfigs,
    steamPlumeGroup,
    steamCloud: steamPlumeGroup,
    plumeLobeMeshes,
    plumeLobeConfigs,
    steamMat,
    condensationMat,
  };

  return root;
}

/**
 * Builds `exposed_electrical_wiring` wall or ceiling junction panel, shutoff breaker,
 * curved copper cables, and pre-allocated arc/spark buffers (zero PointLights).
 *
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildExposedElectricalMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const mountType = hazardData.mountType === 'ceiling' ? 'ceiling' : 'wall';
  const wallYaw = Number.isFinite(hazardData.wallYaw) ? hazardData.wallYaw : 0;

  const darkSteelMat = bundle['env:darkSteel'];
  const panelMat = bundle['env:lockerBlue'];
  const yellowMat = bundle['env:warningYellow'];
  const copperMat = bundle.copperWire;
  const cableBlackMat = bundle['env:cableBlack'];
  const rustMat = bundle['env:rustyMetal'];

  const arcMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.arcWhiteBlue,
      emissive: HAZARD_PALETTE.arcWhiteBlue,
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'electricalArc' }
  );
  const sparkMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.sparkYellow,
      emissive: HAZARD_PALETTE.sparkYellow,
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'electricalSpark' }
  );

  const electricalMountGroup = new THREE.Group();
  electricalMountGroup.name = `hazard-electrical-${mountType}`;
  electricalMountGroup.rotation.y = wallYaw;
  root.add(electricalMountGroup);

  const isCeiling = mountType === 'ceiling';
  const jx = Number.isFinite(hazardData.localJunctionOffset?.x)
    ? hazardData.localJunctionOffset.x
    : 0;
  const jy = isCeiling
    ? 3.36
    : Number.isFinite(hazardData.localJunctionOffset?.y)
      ? hazardData.localJunctionOffset.y
      : 1.56;
  const jz = isCeiling ? 0 : -1.94;

  // Main junction enclosure + ajar door + high-voltage plaque + conduit risers
  const junctionGroup = new THREE.Group();
  junctionGroup.name = 'hazard-electrical-junction';
  junctionGroup.position.set(jx, jy, jz);
  if (isCeiling) {
    junctionGroup.rotation.x = Math.PI * 0.5;
  }

  const backPlateGeo = getPooledHazardGeometry(
    'electrical:backplate',
    () => new THREE.BoxGeometry(0.68, 0.84, 0.036)
  );
  const boxGeo = getPooledHazardGeometry(
    'electrical:box_body',
    () => new THREE.BoxGeometry(0.52, 0.66, 0.18)
  );
  const doorGeo = getPooledHazardGeometry(
    'electrical:box_door',
    () => new THREE.BoxGeometry(0.48, 0.62, 0.03)
  );
  const plaqueGeo = getPooledHazardGeometry(
    'electrical:warning_plaque',
    () => new THREE.BoxGeometry(0.22, 0.14, 0.014)
  );
  const conduitsGeo = getPooledHazardGeometry('electrical:conduits', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.024, 0.024, 1.35, 8), { x: -0.14, y: 0.96, z: 0 }],
      [new THREE.CylinderGeometry(0.024, 0.024, 1.35, 8), { x: 0.14, y: 0.96, z: 0 }],
    ])
  );

  junctionGroup.add(setSharedKey(new THREE.Mesh(backPlateGeo, darkSteelMat), 'env:darkSteel'));
  const boxMesh = setSharedKey(new THREE.Mesh(boxGeo, panelMat), 'env:lockerBlue');
  boxMesh.position.z = 0.09;
  boxMesh.castShadow = true;
  junctionGroup.add(boxMesh);

  const doorMesh = setSharedKey(new THREE.Mesh(doorGeo, panelMat), 'env:lockerBlue');
  doorMesh.position.set(-0.26, 0, 0.25);
  doorMesh.rotation.y = -0.78;
  doorMesh.castShadow = true;
  junctionGroup.add(doorMesh);

  const plaqueMesh = setSharedKey(
    new THREE.Mesh(plaqueGeo, yellowMat),
    'env:warningYellow'
  );
  plaqueMesh.position.set(0, 0.12, 0.02);
  doorMesh.add(plaqueMesh);

  junctionGroup.add(setSharedKey(new THREE.Mesh(conduitsGeo, rustMat), 'env:rustyMetal'));

  // Exposed curved multi-segment live copper cables hanging outward into corridor
  const cablesGroup = new THREE.Group();
  cablesGroup.name = 'hazard-electrical-cables';
  const cableCurves = isCeiling
    ? [
        [new THREE.Vector3(-0.14, 0, 0.14), new THREE.Vector3(-0.28, -0.45, 0.56), new THREE.Vector3(-0.18, -0.95, 1.15), new THREE.Vector3(-0.34, -0.85, 1.65)],
        [new THREE.Vector3(0.02, 0, 0.14), new THREE.Vector3(0.18, -0.55, 0.62), new THREE.Vector3(0.05, -1.05, 1.25), new THREE.Vector3(0.22, -0.92, 1.78)],
        [new THREE.Vector3(0.16, 0, 0.14), new THREE.Vector3(0.32, -0.42, 0.52), new THREE.Vector3(0.24, -0.88, 1.05), new THREE.Vector3(0.36, -0.76, 1.52)],
      ]
    : [
        [new THREE.Vector3(-0.14, -0.18, 0.14), new THREE.Vector3(-0.38, -0.68, 0.44), new THREE.Vector3(-0.22, -1.16, 0.78), new THREE.Vector3(-0.42, -1.36, 1.14)],
        [new THREE.Vector3(0.0, -0.2, 0.14), new THREE.Vector3(0.14, -0.74, 0.52), new THREE.Vector3(-0.08, -1.24, 0.94), new THREE.Vector3(0.12, -1.42, 1.32)],
        [new THREE.Vector3(0.14, -0.18, 0.14), new THREE.Vector3(0.36, -0.62, 0.42), new THREE.Vector3(0.28, -1.1, 0.74), new THREE.Vector3(0.46, -1.34, 1.04)],
        [new THREE.Vector3(0.08, 0.04, 0.16), new THREE.Vector3(0.26, -0.34, 0.46), new THREE.Vector3(0.18, -0.72, 0.68), new THREE.Vector3(0.04, -0.96, 0.88)],
      ];

  const tipGeo = getPooledHazardGeometry(
    'electrical:copper_tip',
    () => new THREE.CylinderGeometry(0.015, 0.008, 0.09, 6)
  );
  const cuffGeo = getPooledHazardGeometry(
    'electrical:cable_cuff',
    () => new THREE.CylinderGeometry(0.026, 0.026, 0.045, 8)
  );

  const tipMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.copperWire,
      roughness: 0.35,
      metalness: 0.82,
      emissive: 0x000000,
      emissiveIntensity: 0,
    },
    { qualityPreset, materialKey: 'electricalTip' }
  );
  const glowMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.sparkYellow,
      emissive: HAZARD_PALETTE.sparkYellow,
      emissiveIntensity: 0.9,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'electricalGlow' }
  );

  // Protective insulation caps / shroud shown after breaker shutoff & wire safe insulation
  const insulationGroup = new THREE.Group();
  insulationGroup.name = 'hazard-electrical-insulation';
  insulationGroup.visible = false;
  const insulCapGeo = getPooledHazardGeometry(
    'electrical:insulation_cap',
    () => new THREE.CylinderGeometry(0.024, 0.024, 0.11, 8)
  );

  for (let i = 0; i < cableCurves.length; i += 1) {
    const pts = cableCurves[i];
    const tubeGeo = getPooledHazardGeometry(
      `electrical:cable:${mountType}:${i}`,
      () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.018, 6, false)
    );
    const cableMesh = setSharedKey(
      new THREE.Mesh(tubeGeo, i % 2 === 0 ? cableBlackMat : copperMat),
      i % 2 === 0 ? 'env:cableBlack' : 'copperWire'
    );
    cablesGroup.add(cableMesh);

    const endPt = pts[pts.length - 1];
    const cuff = setSharedKey(new THREE.Mesh(cuffGeo, darkSteelMat), 'env:darkSteel');
    cuff.position.copy(endPt);
    cablesGroup.add(cuff);

    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(endPt.x, endPt.y - 0.045, endPt.z + (isCeiling ? 0.03 : 0));
    cablesGroup.add(tip);

    const cap = setSharedKey(new THREE.Mesh(insulCapGeo, cableBlackMat), 'env:cableBlack');
    cap.position.set(endPt.x, endPt.y - 0.045, endPt.z + (isCeiling ? 0.03 : 0));
    insulationGroup.add(cap);
  }
  cablesGroup.add(insulationGroup);
  junctionGroup.add(cablesGroup);
  electricalMountGroup.add(junctionGroup);

  // Remote Breaker Switch Assembly on wall side
  const brkX = Number.isFinite(hazardData.localBreakerOffset?.x)
    ? hazardData.localBreakerOffset.x
    : -0.78;
  const brkY = Number.isFinite(hazardData.localBreakerOffset?.y)
    ? hazardData.localBreakerOffset.y
    : 1.32;
  const brkZ = -1.94;
  const breakerGroup = new THREE.Group();
  breakerGroup.name = 'hazard-electrical-breaker';
  breakerGroup.position.set(brkX, brkY, brkZ);

  const breakerBoxGeo = getPooledHazardGeometry(
    'electrical:breaker_box',
    () => new THREE.BoxGeometry(0.24, 0.34, 0.1)
  );
  const breakerLeverGeo = getPooledHazardGeometry(
    'electrical:breaker_lever',
    () => new THREE.BoxGeometry(0.032, 0.18, 0.032)
  );
  breakerGroup.add(setSharedKey(new THREE.Mesh(breakerBoxGeo, darkSteelMat), 'env:darkSteel'));
  const breakerLeverGroup = new THREE.Group();
  breakerLeverGroup.position.set(0.12, 0, 0.04);
  const leverMesh = setSharedKey(
    new THREE.Mesh(breakerLeverGeo, yellowMat),
    'env:warningYellow'
  );
  leverMesh.position.y = 0.06;
  breakerLeverGroup.add(leverMesh);
  breakerGroup.add(breakerLeverGroup);
  electricalMountGroup.add(breakerGroup);

  // Pre-allocated subtle emissive glow halo (zero PointLight)
  const glowGeo = getPooledHazardGeometry(
    'electrical:glow_halo',
    () => new THREE.SphereGeometry(0.28, 8, 8)
  );
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);
  glowMesh.name = 'hazard-electrical-glow-halo';
  glowMesh.position.set(jx, isCeiling ? 2.15 : 0.72, isCeiling ? 0 : -1.05);
  glowMesh.visible = false;
  electricalMountGroup.add(glowMesh);

  // Pre-allocated bounded arc & spark buffers (hidden in dormant, zero PointLight)
  const arcGroup = new THREE.Group();
  arcGroup.name = 'hazard-electrical-arcs';
  arcGroup.visible = false;
  arcGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const arcGeo = getPooledHazardGeometry(
    'electrical:arc_bolt',
    () => new THREE.BoxGeometry(0.016, 0.24, 0.016)
  );
  const arcMeshes = [];
  for (let i = 0; i < 4; i += 1) {
    const bolt = new THREE.Mesh(arcGeo, arcMat);
    bolt.position.set(jx + (i - 1.5) * 0.12, isCeiling ? 2.1 : 0.72, isCeiling ? 0 : -1.05);
    arcGroup.add(bolt);
    arcMeshes.push(bolt);
  }
  electricalMountGroup.add(arcGroup);

  const sparkGroup = new THREE.Group();
  sparkGroup.name = 'hazard-electrical-sparks';
  sparkGroup.visible = false;
  sparkGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const sparkGeo = getPooledHazardGeometry(
    'electrical:spark_chip',
    () => new THREE.BoxGeometry(0.024, 0.024, 0.024)
  );
  const sparkMeshes = [];
  const sparkConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    const sp = new THREE.Mesh(sparkGeo, sparkMat);
    const ox = jx + (i - 2.5) * 0.1;
    const oy = 0.48 + (i % 3) * 0.14;
    const oz = isCeiling ? 0 : -1.1;
    sp.position.set(ox, oy, oz);
    sparkGroup.add(sp);
    sparkMeshes.push(sp);
    sparkConfigs.push({
      originX: ox,
      originY: oy,
      originZ: oz,
      dx: ((i % 2 === 0 ? 1 : -1) * (0.16 + (i % 3) * 0.08)),
      dy: 0.24 + (i % 3) * 0.08,
      dz: isCeiling ? ((i % 2 === 0 ? 1 : -1) * 0.14) : (0.18 + (i % 2) * 0.1),
      speed: 2.2 + (i % 3) * 0.45,
      activeSpeed: 2.8 + (i % 3) * 0.5,
      phase: i / 6,
    });
  }
  electricalMountGroup.add(sparkGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    mountType,
    wallYaw,
    cableRestY: 0,
    electricalMountGroup,
    junctionGroup,
    doorMesh,
    junctionDoorGroup: doorMesh,
    cablesGroup,
    cableGroup: cablesGroup,
    insulationGroup,
    breakerGroup,
    breakerLeverGroup,
    breakerHandleGroup: breakerLeverGroup,
    glowMesh,
    glowMat,
    tipMat,
    arcGroup,
    arcMeshes,
    arcBolts: arcMeshes,
    sparkGroup,
    sparkMeshes,
    sparkConfigs,
    arcMat,
    sparkMat,
    ceilingDangerMinLocalX: ELECTRICAL_WIRING_CONSTANTS.ceilingDangerMinLocalX,
    ceilingDangerMaxLocalX: ELECTRICAL_WIRING_CONSTANTS.ceilingDangerMaxLocalX,
  };

  return root;
}
