import * as THREE from 'three';
import {
  ROTTEN_FURNITURE_CONSTANTS,
  WATER_TANK_CONSTANTS,
} from '../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../generation/hazardTypes';
import {
  applyRottenWoodVertexColors,
  buildMergedParts,
  computeMinGroundedCenterY,
  createEndpointAlignedStrut,
  evalFurnitureShelfPoint,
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
 * Builds `rotten_furniture_collapse` shelving bay collapse assembly.
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildRottenFurnitureMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const wallYaw = Number.isFinite(hazardData.wallYaw) ? hazardData.wallYaw : 0;
  const rackDepth = ROTTEN_FURNITURE_CONSTANTS.rackDepth || 0.56;
  const rackHeight = ROTTEN_FURNITURE_CONSTANTS.rackHeight || 2.95;
  const minLocalX = Number.isFinite(hazardData.minLocalX) ? hazardData.minLocalX : -1.78;
  const maxLocalX = Number.isFinite(hazardData.maxLocalX) ? hazardData.maxLocalX : 1.78;
  const spanWidth = Math.max(2.6, Math.min(3.56, maxLocalX - minLocalX));
  const spanHalfW = spanWidth * 0.5;
  const lateralOffset = Number.isFinite(hazardData.lateralOffset)
    ? hazardData.lateralOffset
    : (minLocalX + maxLocalX) * 0.5;
  const pivotX = lateralOffset;
  const pivotZ = ROTTEN_FURNITURE_CONSTANTS.pivotZ ?? -1.56;
  const fallenPivotZ = ROTTEN_FURNITURE_CONSTANTS.fallenPivotZ ?? -1.1;
  const clearedPivotZ = ROTTEN_FURNITURE_CONSTANTS.clearedPivotZ ?? -1.52;

  const wallAnchorGroup = new THREE.Group();
  wallAnchorGroup.name = 'hazard-rotten-furniture-anchor';
  wallAnchorGroup.rotation.y = wallYaw;
  root.add(wallAnchorGroup);

  const rustyMat = bundle['env:rustyMetal'];
  const steelMat = bundle['env:darkSteel'];
  const woodMat = bundle.woodRotten;
  const crateMat = bundle.furnitureCrate;
  const lockerMat = bundle['env:lockerBlue'];
  const yellowMat = bundle['env:warningYellow'];
  const paperMat = bundle['env:paperWhite'];

  const furnitureDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.98,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'furnitureDust' }
  );

  // Wall-anchored anchor plate + split bracket stubs
  const wallRemnantGroup = new THREE.Group();
  wallRemnantGroup.name = 'hazard-rotten-furniture-wall-remnant';
  const cleatGeo = getPooledHazardGeometry(
    'rotten_furniture:wall_cleat',
    () => new THREE.BoxGeometry(0.18, 0.06, 0.04)
  );
  for (const cx of [-spanHalfW * 0.65, 0, spanHalfW * 0.65]) {
    const cleat = setSharedKey(new THREE.Mesh(cleatGeo, rustyMat), 'env:rustyMetal');
    cleat.position.set(pivotX + cx, rackHeight * 0.72, -1.97);
    wallRemnantGroup.add(cleat);
  }
  wallAnchorGroup.add(wallRemnantGroup);

  // Articulated tip-over industrial shelving group pivoted near wall floor
  const furnitureGroup = new THREE.Group();
  furnitureGroup.name = 'hazard-rotten-furniture-rack';
  furnitureGroup.position.set(pivotX, 0, pivotZ);
  const dormantPitch = 0.055;
  const dormantRoll = -0.025;
  furnitureGroup.rotation.set(dormantPitch, 0, dormantRoll);
  wallAnchorGroup.add(furnitureGroup);

  const bayCount = 3;
  const columnXs = [
    -spanHalfW + 0.04,
    -spanHalfW / bayCount,
    spanHalfW / bayCount,
    spanHalfW - 0.04,
  ];
  const bayCenterXs = [
    (columnXs[0] + columnXs[1]) * 0.5,
    (columnXs[1] + columnXs[2]) * 0.5,
    (columnXs[2] + columnXs[3]) * 0.5,
  ];
  const shelfHeights = [0.22, 0.76, 1.42, 2.08, 2.74];

  const spanKey = `s${Math.round(spanWidth * 100)}`;
  const uprightGeo = getPooledHazardGeometry(
    `rotten_furniture:uprights:${spanKey}`,
    () => {
      const specs = [];
      for (let i = 0; i < columnXs.length; i += 1) {
        const cx = columnXs[i];
        specs.push([0.048, rackHeight, 0.048, cx, rackHeight * 0.5, -0.44]);
        specs.push([0.048, rackHeight, 0.048, cx, rackHeight * 0.5, 0]);
        // Cross side tie rungs
        for (let sh = 0; sh < shelfHeights.length; sh += 1) {
          specs.push([0.036, 0.034, rackDepth * 0.84, cx, shelfHeights[sh], -0.22]);
        }
      }
      return mergeBoxSpecs(specs);
    }
  );
  const frameMesh = setSharedKey(new THREE.Mesh(uprightGeo, steelMat), 'env:darkSteel');
  frameMesh.castShadow = true;
  frameMesh.receiveShadow = true;
  furnitureGroup.add(frameMesh);

  // Diagonal rear structural tension braces (rusty steel)
  const braceGeo = getPooledHazardGeometry(
    `rotten_furniture:braces:${spanKey}`,
    () =>
      buildMergedParts([
        [
          createEndpointAlignedStrut(
            0.014,
            { x: columnXs[0], y: 0.25, z: -0.43 },
            { x: columnXs[2], y: 2.65, z: -0.43 },
            6
          ),
          {},
        ],
        [
          createEndpointAlignedStrut(
            0.014,
            { x: columnXs[3], y: 0.25, z: -0.43 },
            { x: columnXs[1], y: 2.65, z: -0.43 },
            6
          ),
          {},
        ],
      ])
  );
  const braceMesh = setSharedKey(new THREE.Mesh(braceGeo, rustyMat), 'env:rustyMetal');
  furnitureGroup.add(braceMesh);

  // Splintered / moisture-swollen rotten timber shelf decks
  const shelfDeckGeo = getPooledHazardGeometry(
    `rotten_furniture:shelves:${spanKey}`,
    () => {
      const parts = [];
      for (let i = 0; i < shelfHeights.length; i += 1) {
        const y = shelfHeights[i];
        const g = new THREE.BoxGeometry(spanWidth - 0.1, 0.038, rackDepth - 0.06, 6, 1, 2);
        applyRottenWoodVertexColors(g, -0.02, 0.02);
        parts.push([
          g,
          {
            x: 0,
            y,
            z: -0.22,
            rx: i === 2 ? 0.04 : i === 3 ? -0.03 : 0,
            rz: i === 1 ? -0.02 : 0,
          },
        ]);
      }
      return buildMergedParts(parts);
    }
  );
  const shelfMesh = setSharedKey(new THREE.Mesh(shelfDeckGeo, woodMat), 'woodRotten');
  shelfMesh.castShadow = true;
  shelfMesh.receiveShadow = true;
  furnitureGroup.add(shelfMesh);

  // Loose cargo boxes, rusted canister, archive crate, papers resting on shelves
  const looseCargoGroup = new THREE.Group();
  looseCargoGroup.name = 'hazard-rotten-furniture-cargo';
  const crateGeo = getPooledHazardGeometry(
    'rotten_furniture:cargo_crate',
    () => new THREE.BoxGeometry(0.46, 0.3, 0.34)
  );
  const lockerBoxGeo = getPooledHazardGeometry(
    'rotten_furniture:cargo_locker',
    () => new THREE.BoxGeometry(0.36, 0.28, 0.32)
  );
  const canisterGeo = getPooledHazardGeometry(
    'rotten_furniture:cargo_canister',
    () => new THREE.CylinderGeometry(0.095, 0.095, 0.31, 10)
  );
  const paperGeo = getPooledHazardGeometry(
    'rotten_furniture:cargo_paper',
    () => new THREE.BoxGeometry(0.24, 0.036, 0.2)
  );

  const cargoSpecs = [
    { geo: crateGeo, mat: crateMat, key: 'furnitureCrate', shelfX: bayCenterXs[0] - 0.08, shelfY: 0.93, shelfZ: -0.23, ry: 0.14, halfX: 0.23, halfY: 0.15, halfZ: 0.17, slideStart: 0.18, slideEnd: 0.85, arcHeight: 0.12 },
    { geo: lockerBoxGeo, mat: lockerMat, key: 'env:lockerBlue', shelfX: bayCenterXs[1] + 0.06, shelfY: 1.58, shelfZ: -0.22, ry: -0.18, halfX: 0.18, halfY: 0.14, halfZ: 0.16, slideStart: 0.14, slideEnd: 0.88, arcHeight: 0.18 },
    { geo: canisterGeo, mat: yellowMat, key: 'env:warningYellow', shelfX: bayCenterXs[2] - 0.18, shelfY: 2.24, shelfZ: -0.22, ry: 0.08, halfX: 0.095, halfY: 0.155, halfZ: 0.095, slideStart: 0.1, slideEnd: 0.92, arcHeight: 0.22 },
    { geo: crateGeo, mat: crateMat, key: 'furnitureCrate', shelfX: bayCenterXs[2] + 0.08, shelfY: 1.58, shelfZ: -0.23, ry: -0.08, halfX: 0.23, halfY: 0.15, halfZ: 0.17, slideStart: 0.16, slideEnd: 0.88, arcHeight: 0.15 },
    { geo: paperGeo, mat: paperMat, key: 'env:paperWhite', shelfX: bayCenterXs[1] - 0.12, shelfY: 0.79, shelfZ: -0.2, ry: 0.22, halfX: 0.12, halfY: 0.018, halfZ: 0.1, slideStart: 0.22, slideEnd: 0.9, arcHeight: 0.1 },
  ];
  const looseCargoMeshes = [];
  const looseCargoConfigs = [];
  for (let i = 0; i < cargoSpecs.length; i += 1) {
    const c = cargoSpecs[i];
    const m = setSharedKey(new THREE.Mesh(c.geo, c.mat), c.key);
    const pt = evalFurnitureShelfPoint(
      c.shelfX,
      c.shelfY,
      c.shelfZ,
      pivotX,
      0,
      pivotZ,
      dormantPitch
    );
    const minY = computeMinGroundedCenterY(c.geo, dormantPitch, c.ry, dormantRoll, 0);
    m.position.set(pt.x, Math.max(minY, pt.y), pt.z);
    m.rotation.set(dormantPitch, c.ry, dormantRoll);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData = {
      ...(m.userData || {}),
      baseMaterial: c.mat,
    };
    looseCargoGroup.add(m);
    looseCargoMeshes.push(m);

    const restRotX = i === 2 ? Math.PI * 0.5 : 0.08;
    const restRotY = c.ry * 1.4;
    const restRotZ = i === 2 ? 0.25 : 0.04;
    const restMinY = computeMinGroundedCenterY(
      c.halfX,
      c.halfY,
      c.halfZ,
      restRotX,
      restRotY,
      restRotZ
    );
    const restZ = Math.min(1.62, fallenPivotZ + c.shelfY * 0.94 + 0.18 + (i % 2) * 0.16);
    const clearedMinY = computeMinGroundedCenterY(
      c.halfX,
      c.halfY,
      c.halfZ,
      0.016,
      c.ry * 0.5,
      -0.005
    );
    looseCargoConfigs.push({
      shelfX: c.shelfX,
      shelfY: c.shelfY,
      shelfZRel: c.shelfZ,
      halfX: c.halfX,
      halfY: c.halfY,
      halfZ: c.halfZ,
      dormantRotY: c.ry,
      restX: pivotX + c.shelfX + ((i % 2 === 0 ? -1 : 1) * 0.12),
      restY: restMinY,
      restZ,
      restRotX,
      restRotY,
      restRotZ,
      clearedX: pivotX + c.shelfX * 0.92,
      clearedY: clearedMinY,
      clearedZ: Math.max(-1.86 + c.halfZ, clearedPivotZ - c.halfZ * 0.4),
      slideStart: c.slideStart,
      slideEnd: c.slideEnd,
      arcHeight: c.arcHeight,
    });
  }
  wallAnchorGroup.add(looseCargoGroup);

  // Pre-allocated bounded warning splinters & impact dust (hidden in dormant P03)
  const furnitureWarnSplinterGroup = new THREE.Group();
  furnitureWarnSplinterGroup.name = 'hazard-rotten-furniture-warn-splinters';
  furnitureWarnSplinterGroup.visible = false;
  furnitureWarnSplinterGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const splinterGeo = getPooledHazardGeometry(
    'rotten_furniture:warn_splinter',
    () => new THREE.BoxGeometry(0.056, 0.018, 0.026)
  );
  const furnitureWarnSplinters = [];
  const furnitureWarnSplinterConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    const spMat = i % 2 === 0 ? rustyMat : woodMat;
    const sp = setSharedKey(
      new THREE.Mesh(splinterGeo, spMat),
      i % 2 === 0 ? 'env:rustyMetal' : 'woodRotten'
    );
    const sx = pivotX + (i - 2.5) * 0.48;
    const sy = 1.4 + (i % 3) * 0.4;
    const sz = pivotZ - 0.1;
    sp.position.set(sx, sy, sz);
    furnitureWarnSplinterGroup.add(sp);
    furnitureWarnSplinters.push(sp);
    furnitureWarnSplinterConfigs.push({
      x: sx,
      startY: sy,
      z: sz,
      speed: 1.6 + (i % 3) * 0.35,
      phase: i / 6,
      rotSpeed: 4.5 + (i % 2) * 2.2,
    });
  }
  wallAnchorGroup.add(furnitureWarnSplinterGroup);

  const furnitureDustGroup = new THREE.Group();
  furnitureDustGroup.name = 'hazard-rotten-furniture-dust';
  furnitureDustGroup.visible = false;
  furnitureDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const dustGeo = getPooledHazardGeometry(
    'rotten_furniture:dust_puff',
    () => new THREE.DodecahedronGeometry(0.28, 0)
  );
  const furnitureDustMeshes = [];
  const furnitureDustConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    const puff = new THREE.Mesh(dustGeo, furnitureDustMat);
    const bx = pivotX + (i - 2.5) * 0.42;
    const bz = -0.25;
    puff.position.set(bx, 0.18, bz);
    furnitureDustGroup.add(puff);
    furnitureDustMeshes.push(puff);
    furnitureDustConfigs.push({
      baseX: bx,
      baseZ: bz,
      dx: (i - 2.5) * 0.18,
      dz: 0.45 + (i % 2) * 0.25,
      lift: 0.26 + (i % 3) * 0.08,
      baseScale: 0.8 + (i % 3) * 0.15,
    });
  }
  wallAnchorGroup.add(furnitureDustGroup);

  const furnitureInteractiveMeshes = [];
  furnitureGroup.traverse((child) => {
    if (child?.isMesh) {
      child.userData = {
        ...child.userData,
        baseMaterial: child.material,
        isRottenFurniturePiece: true,
      };
      furnitureInteractiveMeshes.push(child);
    }
  });
  for (let i = 0; i < looseCargoMeshes.length; i += 1) {
    looseCargoMeshes[i].userData = {
      ...looseCargoMeshes[i].userData,
      baseMaterial: looseCargoMeshes[i].material,
      isRottenFurniturePiece: true,
    };
    furnitureInteractiveMeshes.push(looseCargoMeshes[i]);
  }

  root.userData = {
    hazardType: HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    wallAnchorGroup,
    wallRemnantGroup,
    furnitureGroup,
    furnitureInteractiveMeshes,
    looseCargoGroup,
    looseCargoMeshes,
    looseCargoConfigs,
    furnitureWarnSplinterGroup,
    furnitureWarnSplinters,
    furnitureWarnSplinterConfigs,
    furnitureDustGroup,
    furnitureDustMeshes,
    furnitureDustConfigs,
    furnitureDustMat,
    highlightFurnitureMat: bundle.highlightFurniture,
    wallYaw,
    lateralOffset,
    minLocalX: pivotX - spanHalfW,
    maxLocalX: pivotX + spanHalfW,
    pivotX,
    pivotZ,
    spanHalfW,
    rackHeight,
    rackDepth,
    fallenPivotZ,
    clearedPivotZ,
    dormantPitch,
    dormantRoll,
    warnEndPitch: 0.095,
    warnEndRoll: -0.015,
    collapsedPitch: Math.PI * 0.5,
    collapsedRoll: 0,
    fallenYaw: 0.014,
    clearedPitch: 0.016,
    clearedYaw: -0.006,
    clearedRoll: -0.005,
  };

  return root;
}

/**
 * Builds `falling_water_tank` overhead industrial tank, supply rig & pre-allocated surge assembly.
 * Parity source: `reference/web-hazards/src/game/three/buildHazards.js`.
 */
export function buildFallingWaterTankMesh(root, hazardData = {}, context = {}) {
  const {
    bundle,
    qualityPreset,
    particlesEnabled = true,
    reducedMotion = false,
  } = context;

  const mountType = hazardData.mountType || 'ceiling_suspended';
  const wallSide = hazardData.wallSide || null;
  const tankYaw = Number.isFinite(hazardData.tankYaw) ? hazardData.tankYaw : 0;
  const sideSign =
    Number.isFinite(hazardData.sideSign) && hazardData.sideSign !== 0
      ? Math.sign(hazardData.sideSign)
      : 1;
  const surgeLength = Number.isFinite(hazardData.surgeLength)
    ? hazardData.surgeLength
    : 2.55;
  const surgeHalfWidth = Number.isFinite(hazardData.surgeHalfWidth)
    ? hazardData.surgeHalfWidth
    : 1.05;
  const tankRestY = Number.isFinite(hazardData.tankRestY)
    ? hazardData.tankRestY
    : WATER_TANK_CONSTANTS.tankRestY;
  const ceilingAnchorY = Number.isFinite(hazardData.ceilingAnchorY)
    ? hazardData.ceilingAnchorY
    : WATER_TANK_CONSTANTS.ceilingAnchorY;
  const tankFallenY = WATER_TANK_CONSTANTS.tankFallenY;
  const strapRestY = 2.74;
  const trapezeY = 3.0;
  const wallZ = -2.0;
  const plateZ = wallZ + 0.03;

  const steelMat = bundle.waterTankSteel;
  const rimMat = bundle.waterTankRim;
  const rustMat = bundle.waterRust;
  const seamMat = bundle['env:darkSteel'];

  const leakMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.waterLeak,
      roughness: 0.14,
      metalness: 0.12,
      transparent: true,
      opacity: WATER_TANK_CONSTANTS.dormantDripOpacity ?? 0.65,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'waterLeak' }
  );
  const surgeMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.waterSurge,
      roughness: 0.12,
      metalness: 0.22,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    },
    { qualityPreset, materialKey: 'waterSurge' }
  );
  const puddleMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.waterPuddle ?? HAZARD_PALETTE.waterSurge,
      roughness: 0.1,
      metalness: 0.28,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    },
    { qualityPreset, materialKey: 'waterPuddle' }
  );
  const tankDustMat = createHazardInstanceMaterial(
    {
      color: HAZARD_PALETTE.ceilingDust,
      roughness: 0.96,
      metalness: 0.04,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    },
    { qualityPreset, materialKey: 'waterTankDust' }
  );

  const tankMountGroup = new THREE.Group();
  tankMountGroup.name = `hazard-water-tank-${mountType}`;
  tankMountGroup.rotation.y = tankYaw;
  root.add(tankMountGroup);

  const ceilingRigGeo = getPooledHazardGeometry('water_tank:ceiling_rig', () =>
    buildMergedParts([
      [new THREE.BoxGeometry(0.24, 0.04, 0.24), { x: -0.44, y: ceilingAnchorY - 0.02, z: 0 }],
      [new THREE.BoxGeometry(0.24, 0.04, 0.24), { x: 0.44, y: ceilingAnchorY - 0.02, z: 0 }],
      [new THREE.CylinderGeometry(0.024, 0.024, 0.58, 6), { x: -0.44, y: 3.29, z: 0 }],
      [new THREE.CylinderGeometry(0.024, 0.024, 0.58, 6), { x: 0.44, y: 3.29, z: 0 }],
      [new THREE.BoxGeometry(1.26, 0.075, 0.16), { x: 0, y: trapezeY, z: 0 }],
      [new THREE.BoxGeometry(0.09, 0.06, 0.12), { x: -0.44, y: trapezeY - 0.045, z: 0 }],
      [new THREE.BoxGeometry(0.09, 0.06, 0.12), { x: 0.44, y: trapezeY - 0.045, z: 0 }],
    ])
  );

  const wallBraceGeo = getPooledHazardGeometry('water_tank:wall_brace', () => {
    const parts = [
      [new THREE.BoxGeometry(1.12, 0.28, 0.06), { x: 0, y: 2.68, z: plateZ }],
      [new THREE.BoxGeometry(1.12, 0.12, 0.06), { x: 0, y: trapezeY, z: plateZ }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: -0.44, y: 2.74, z: plateZ + 0.04 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: 0.44, y: 2.74, z: plateZ + 0.04 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: -0.44, y: 2.6, z: plateZ + 0.04 }],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), { rx: Math.PI * 0.5, x: 0.44, y: 2.6, z: plateZ + 0.04 }],
    ];
    for (const sx of [-0.44, 0.44]) {
      parts.push([
        createEndpointAlignedStrut(
          0.032,
          { x: sx, y: 2.68, z: plateZ + 0.015 },
          { x: sx, y: trapezeY, z: -0.02 },
          6
        ),
        {},
      ]);
      parts.push([
        createEndpointAlignedStrut(
          0.03,
          { x: sx, y: trapezeY, z: plateZ + 0.015 },
          { x: sx, y: trapezeY, z: -0.02 },
          6
        ),
        {},
      ]);
    }
    return buildMergedParts(parts);
  });

  const supplyWallSteelGeo = getPooledHazardGeometry('water_tank:supply_wall_steel', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.04, 0.04, 2.94, 8), { x: 0.34, y: 1.47, z: wallZ + 0.11 }],
      [new THREE.CylinderGeometry(0.038, 0.038, 1.84, 8), { rx: Math.PI * 0.5, x: 0.34, y: 2.94, z: -0.97 }],
      [new THREE.CylinderGeometry(0.038, 0.042, 0.1, 8), { x: 0.34, y: 2.89, z: -0.06 }],
    ])
  );

  const supplyWallTrimGeo = getPooledHazardGeometry('water_tank:supply_wall_trim', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.085, 0.095, 0.035, 8), { x: 0.34, y: 0.018, z: wallZ + 0.11 }],
      [new THREE.BoxGeometry(0.14, 0.045, 0.1), { x: 0.34, y: 0.88, z: wallZ + 0.05 }],
      [new THREE.BoxGeometry(0.14, 0.045, 0.1), { x: 0.34, y: 1.86, z: wallZ + 0.05 }],
      [new THREE.BoxGeometry(0.14, 0.045, 0.1), { x: 0.34, y: 2.78, z: wallZ + 0.05 }],
      [new THREE.SphereGeometry(0.056, 8, 6), { x: 0.34, y: 2.94, z: wallZ + 0.11 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.04, 8), { x: 0.34, y: 2.85, z: -0.06 }],
      [new THREE.CylinderGeometry(0.058, 0.058, 0.12, 8), { rx: Math.PI * 0.5, x: 0.34, y: 2.94, z: -0.58 }],
      [new THREE.CylinderGeometry(0.018, 0.018, 0.11, 6), { rz: Math.PI * 0.5, x: 0.4, y: 2.94, z: -0.58 }],
      [new THREE.TorusGeometry(0.09, 0.016, 6, 10), { ry: Math.PI * 0.5, x: 0.46, y: 2.94, z: -0.58 }],
      [new THREE.CylinderGeometry(0.014, 0.014, 0.09, 6), { x: 0.34, y: 3.0, z: -0.4 }],
      [new THREE.CylinderGeometry(0.048, 0.048, 0.03, 10), { rz: Math.PI * 0.5, x: 0.34, y: 3.06, z: -0.4 }],
    ])
  );

  const supplyCeilingSteelGeo = getPooledHazardGeometry('water_tank:supply_ceiling_steel', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.04, 0.042, 0.74, 8), { x: 0.34, y: 3.23, z: -0.06 }],
    ])
  );

  const supplyCeilingTrimGeo = getPooledHazardGeometry('water_tank:supply_ceiling_trim', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(0.095, 0.105, 0.04, 8), { x: 0.34, y: ceilingAnchorY - 0.02, z: -0.06 }],
      [new THREE.CylinderGeometry(0.072, 0.072, 0.04, 8), { x: 0.34, y: 2.85, z: -0.06 }],
      [new THREE.CylinderGeometry(0.058, 0.058, 0.12, 8), { x: 0.34, y: 3.16, z: -0.06 }],
      [new THREE.CylinderGeometry(0.018, 0.018, 0.1, 6), { rx: Math.PI * 0.5, x: 0.34, y: 3.16, z: 0.0 }],
      [new THREE.TorusGeometry(0.088, 0.016, 6, 10), { x: 0.34, y: 3.16, z: 0.06 }],
      [new THREE.CylinderGeometry(0.014, 0.014, 0.08, 6), { rz: Math.PI * 0.5, x: 0.4, y: 3.28, z: -0.06 }],
      [new THREE.CylinderGeometry(0.046, 0.046, 0.03, 10), { rx: Math.PI * 0.5, x: 0.44, y: 3.28, z: -0.06 }],
    ])
  );

  const lowerStrapGeo = getPooledHazardGeometry(
    'water_tank:lower_strap',
    () => new THREE.BoxGeometry(0.075, 0.48, 0.026)
  );

  const tankRadius = WATER_TANK_CONSTANTS.tankRadius || 0.39;
  const tankHullGeo = getPooledHazardGeometry('water_tank:hull', () =>
    buildMergedParts([
      [new THREE.CylinderGeometry(tankRadius, tankRadius, 1.1, 12), { rz: Math.PI * 0.5 }],
      [new THREE.SphereGeometry(tankRadius, 10, 8), { x: -0.55, sx: 0.32 }],
      [new THREE.SphereGeometry(tankRadius, 10, 8), { x: 0.55, sx: 0.32 }],
    ])
  );

  const tankTrimGeo = getPooledHazardGeometry('water_tank:trim', () =>
    buildMergedParts([
      [new THREE.TorusGeometry(0.398, 0.017, 6, 14), { ry: Math.PI * 0.5, x: -0.44 }],
      [new THREE.TorusGeometry(0.398, 0.017, 6, 14), { ry: Math.PI * 0.5, x: 0.44 }],
      [new THREE.CylinderGeometry(0.044, 0.056, 0.14, 8), { x: 0.34, y: 0.4, z: -0.06 }],
      [new THREE.CylinderGeometry(0.07, 0.07, 0.028, 8), { x: 0.34, y: 0.42, z: -0.06 }],
      [new THREE.TorusGeometry(0.095, 0.016, 6, 10), { x: -0.32, y: 0.1, z: 0.41 }],
      [new THREE.CylinderGeometry(0.022, 0.026, 0.06, 6), { rx: Math.PI * 0.5, x: -0.32, y: -0.18, z: 0.38 }],
    ])
  );

  const rustPatchGeo = getPooledHazardGeometry(
    'water_tank:rust_patch',
    () => new THREE.BoxGeometry(0.62, 0.2, 0.05)
  );
  const seamGeo = getPooledHazardGeometry(
    'water_tank:weak_seam',
    () => new THREE.BoxGeometry(0.52, 0.048, 0.036)
  );
  const dropGeo = getPooledHazardGeometry(
    'water_tank:drip_drop',
    () => new THREE.SphereGeometry(0.032, 6, 5)
  );
  const streamGeo = getPooledHazardGeometry(
    'water_tank:leak_stream',
    () => new THREE.CylinderGeometry(0.011, 0.02, 1.0, 5)
  );
  const debrisGeo = getPooledHazardGeometry(
    'water_tank:debris_frag',
    () => new THREE.BoxGeometry(0.16, 0.044, 0.09)
  );
  const surgeSheetGeo = getPooledHazardGeometry(
    'water_tank:surge_sheet',
    () => new THREE.PlaneGeometry(1, 1)
  );
  const crestGeo = getPooledHazardGeometry(
    'water_tank:surge_crest',
    () => new THREE.CylinderGeometry(0.13, 0.18, 1.0, 8, 1, false, 0, Math.PI)
  );
  const sprayGeo = getPooledHazardGeometry(
    'water_tank:spray_drop',
    () => new THREE.SphereGeometry(0.06, 6, 5)
  );
  const puddleGeo = getPooledHazardGeometry(
    'water_tank:puddle_disc',
    () => new THREE.CircleGeometry(1, 14)
  );
  const dustFlakeGeo = getPooledHazardGeometry(
    'water_tank:dust_flake',
    () => new THREE.BoxGeometry(0.08, 0.045, 0.07)
  );
  const pipeUnionDropGeo = getPooledHazardGeometry(
    'water_tank:pipe_union_drop',
    () => new THREE.CylinderGeometry(0.042, 0.046, 0.14, 8)
  );

  // 1. Structural overhead support rig anchored flush to ceiling soffit & pipework
  const supportGroup = new THREE.Group();
  supportGroup.name = 'hazard-water-tank-supports';
  supportGroup.add(setSharedKey(new THREE.Mesh(ceilingRigGeo, steelMat), 'waterTankSteel'));

  const brokenStraps = [];
  for (const sx of [-0.44, 0.44]) {
    const lowerStrap = setSharedKey(new THREE.Mesh(lowerStrapGeo, rustMat), 'waterRust');
    lowerStrap.position.set(sx, strapRestY, 0);
    supportGroup.add(lowerStrap);
    brokenStraps.push(lowerStrap);
  }

  let wallBraceGroup = null;
  if (mountType === 'ceiling_wall_brace') {
    wallBraceGroup = new THREE.Group();
    wallBraceGroup.name = 'hazard-water-tank-wall-brace';
    wallBraceGroup.add(setSharedKey(new THREE.Mesh(wallBraceGeo, rustMat), 'waterRust'));
    wallBraceGroup.add(setSharedKey(new THREE.Mesh(supplyWallSteelGeo, steelMat), 'waterTankSteel'));
    wallBraceGroup.add(setSharedKey(new THREE.Mesh(supplyWallTrimGeo, rustMat), 'waterRust'));
    supportGroup.add(wallBraceGroup);
  } else {
    supportGroup.add(setSharedKey(new THREE.Mesh(supplyCeilingSteelGeo, steelMat), 'waterTankSteel'));
    supportGroup.add(setSharedKey(new THREE.Mesh(supplyCeilingTrimGeo, rustMat), 'waterRust'));
  }
  tankMountGroup.add(supportGroup);

  // 2. Deteriorated horizontal industrial water tank body
  const tankGroup = new THREE.Group();
  tankGroup.name = 'hazard-water-tank-body';
  tankGroup.position.set(0, tankRestY, 0);

  const hullMesh = setSharedKey(new THREE.Mesh(tankHullGeo, steelMat), 'waterTankSteel');
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  tankGroup.add(hullMesh);

  const trimMesh = setSharedKey(new THREE.Mesh(tankTrimGeo, rustMat), 'waterRust');
  trimMesh.castShadow = true;
  tankGroup.add(trimMesh);

  const rustPatch = setSharedKey(new THREE.Mesh(rustPatchGeo, rustMat), 'waterRust');
  rustPatch.position.set(-0.08, -0.25, 0.31);
  rustPatch.rotation.x = 0.56;
  tankGroup.add(rustPatch);

  const seamMesh = setSharedKey(new THREE.Mesh(seamGeo, seamMat), 'env:darkSteel');
  seamMesh.position.set(-0.08, -0.285, 0.325);
  seamMesh.rotation.x = 0.56;
  tankGroup.add(seamMesh);

  tankMountGroup.add(tankGroup);

  // 3. Bounded leaking water droplets & thin leak streams (6 droplets + 2 streams)
  const leakGroup = new THREE.Group();
  leakGroup.name = 'hazard-water-tank-leaks';
  leakGroup.visible = Boolean(particlesEnabled && !reducedMotion);
  leakGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const leakDrops = [];
  const leakDropConfigs = [];
  const MAX_LEAK_DROPS = 6;
  for (let i = 0; i < MAX_LEAK_DROPS; i += 1) {
    leakDropConfigs.push({
      x: i === 0 ? -0.14 : -0.3 + i * 0.11,
      z: i === 0 ? 0.29 : 0.24 + (i % 2) * 0.12,
      startY: tankRestY - 0.34,
      phase: (i * 0.31) % 1,
      speed: 1.35 + (i % 3) * 0.28,
    });
    const drop = new THREE.Mesh(dropGeo, leakMat);
    drop.scale.set(0.56, 1.12, 0.56);
    leakGroup.add(drop);
    leakDrops.push(drop);
  }
  const leakStreams = [];
  for (const sx of [-0.18, 0.1]) {
    const stream = new THREE.Mesh(streamGeo, leakMat);
    stream.position.set(sx, 1.08, 0.29);
    stream.scale.set(1, 2.04, 1);
    stream.visible = false;
    leakGroup.add(stream);
    leakStreams.push(stream);
  }
  tankMountGroup.add(leakGroup);

  // 4. Bounded fallen bracket/metal fragments (4 pieces staying inside cell bounds)
  const tankDebrisGroup = new THREE.Group();
  tankDebrisGroup.name = 'hazard-water-tank-debris';
  tankDebrisGroup.visible = false;
  const tankDebrisMeshes = [];
  const tankDebrisConfigs = [
    {
      startX: -0.44,
      startY: 2.38,
      startZ: 0.05,
      endX: Math.max(-1.62, Math.min(1.62, sideSign * 0.56 - 0.24)),
      endZ: 0.24,
      clearX: sideSign * (WATER_TANK_CONSTANTS.clearedLocalX - 0.22),
      clearZ: 0.14,
      arcH: 0.28,
      rotY: 0.6,
    },
    {
      startX: 0.44,
      startY: 2.4,
      startZ: 0.05,
      endX: Math.max(-1.62, Math.min(1.62, sideSign * 0.96)),
      endZ: 0.42,
      clearX: sideSign * (WATER_TANK_CONSTANTS.clearedLocalX - 0.14),
      clearZ: 0.3,
      arcH: 0.34,
      rotY: -0.9,
    },
    {
      startX: -0.16,
      startY: 2.18,
      startZ: 0.26,
      endX: Math.max(-1.62, Math.min(1.62, sideSign * 0.46)),
      endZ: 0.58,
      clearX: sideSign * (WATER_TANK_CONSTANTS.clearedLocalX - 0.24),
      clearZ: 0.22,
      arcH: 0.22,
      rotY: 1.4,
    },
    {
      startX: 0.24,
      startY: 2.22,
      startZ: 0.22,
      endX: Math.max(-1.62, Math.min(1.62, sideSign * 1.14)),
      endZ: -0.88,
      clearX: sideSign * (WATER_TANK_CONSTANTS.clearedLocalX - 0.12),
      clearZ: -0.82,
      arcH: 0.24,
      rotY: -1.7,
    },
  ];
  for (let i = 0; i < tankDebrisConfigs.length; i += 1) {
    const useRust = i % 2 === 0;
    const frag = setSharedKey(
      new THREE.Mesh(debrisGeo, useRust ? rustMat : steelMat),
      useRust ? 'waterRust' : 'waterTankSteel'
    );
    tankDebrisGroup.add(frag);
    tankDebrisMeshes.push(frag);
  }
  tankMountGroup.add(tankDebrisGroup);

  // 5. Controlled directional water surge wave (sheet + leading wave crest + 8 bounded spray droplets)
  const surgeGroup = new THREE.Group();
  surgeGroup.name = 'hazard-water-tank-surge';
  surgeGroup.visible = false;
  surgeGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };

  const surgeSheetMesh = new THREE.Mesh(surgeSheetGeo, surgeMat);
  surgeSheetMesh.rotation.x = -Math.PI * 0.5;
  surgeSheetMesh.position.set(0, 0.024, 0);
  surgeGroup.add(surgeSheetMesh);

  const crestMesh = new THREE.Mesh(crestGeo, surgeMat);
  crestMesh.rotation.z = Math.PI * 0.5;
  crestMesh.position.set(0, 0.09, 0.35);
  crestMesh.scale.set(1, Math.min(1.82, surgeHalfWidth * 1.65), 1);
  surgeGroup.add(crestMesh);

  const sprayMeshes = [];
  const sprayConfigs = [];
  const MAX_SPRAY = 8;
  for (let i = 0; i < MAX_SPRAY; i += 1) {
    const lane = -0.8 + (i / (MAX_SPRAY - 1)) * 1.6;
    sprayConfigs.push({
      startX: lane * 0.36,
      endX: Math.max(-1.5, Math.min(1.5, lane * surgeHalfWidth * 0.84)),
      reachZ: 0.48 + (((i * 3 + 1) % MAX_SPRAY) / MAX_SPRAY) * (surgeLength - 0.52),
      arcH: 0.22 + (i % 3) * 0.12,
      baseScale: 0.72 + (i % 3) * 0.2,
    });
    const sp = new THREE.Mesh(sprayGeo, leakMat);
    surgeGroup.add(sp);
    sprayMeshes.push(sp);
  }
  tankMountGroup.add(surgeGroup);

  // 6. Permanent flooded / wet reflective floor slick bounded strictly within corridor walls
  const puddleMesh = new THREE.Mesh(puddleGeo, puddleMat);
  puddleMesh.rotation.x = -Math.PI * 0.5;
  puddleMesh.position.set(0, 0.012, 0.12);
  puddleMesh.visible = false;
  tankMountGroup.add(puddleMesh);

  // 7. Articulated inlet pipe-union drop stub (shears & recoils on structural failure)
  const pipeStubMesh = setSharedKey(new THREE.Mesh(pipeUnionDropGeo, rustMat), 'waterRust');
  pipeStubMesh.name = 'water-tank-pipe-union-stub';
  pipeStubMesh.position.set(0.34, 2.88, -0.06);
  tankMountGroup.add(pipeStubMesh);

  // 8. Bounded rust/dust shedding & impact cloud particles (6 pooled meshes)
  const tankDustGroup = new THREE.Group();
  tankDustGroup.name = 'hazard-water-tank-dust';
  tankDustGroup.visible = false;
  tankDustGroup.userData = {
    hazardParticleBuffer: true,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
  };
  const tankDustMeshes = [];
  const tankDustConfigs = [];
  for (let i = 0; i < 6; i += 1) {
    const isRight = i % 2 === 1;
    const bracketX = isRight ? 0.44 : -0.44;
    const impactAngle = (i / 6) * Math.PI * 2 + 0.35;
    tankDustConfigs.push({
      warnStartX: bracketX + ((i % 3) - 1) * 0.08,
      warnStartY: 2.98 - (i % 2) * 0.08,
      warnStartZ: ((i % 3) - 1) * 0.05,
      warnDriftX: ((i % 3) - 1) * 0.14,
      warnDriftZ: 0.08 + (i % 2) * 0.1,
      phase: (i * 0.37) % 1,
      impactDirX: Math.cos(impactAngle),
      impactDirZ: Math.sin(impactAngle),
      impactRadius: 0.48 + (i % 3) * 0.24,
      impactLift: 0.26 + (i % 2) * 0.18,
      baseScale: 0.8 + (i % 3) * 0.28,
    });
    const flake = new THREE.Mesh(dustFlakeGeo, tankDustMat);
    tankDustGroup.add(flake);
    tankDustMeshes.push(flake);
  }
  tankMountGroup.add(tankDustGroup);

  root.userData = {
    hazardType: HAZARD_TYPES.FALLING_WATER_TANK,
    qualityPreset,
    particlesEnabled: Boolean(particlesEnabled),
    reducedMotion: Boolean(reducedMotion),
    mountType,
    wallSide,
    tankYaw,
    sideSign,
    surgeLength,
    surgeHalfWidth,
    tankRestY,
    tankFallenY,
    ceilingAnchorY,
    strapRestY,
    isPermanentlyCollapsed: false,
    isAftermathCleared: false,
    waterTankClearProgress: 0,
    waterTankApproachDir: null,
    tankMountGroup,
    supportGroup,
    wallBraceGroup,
    brokenStraps,
    pipeStubMesh,
    tankGroup,
    seamMesh,
    leakGroup,
    leakDrops,
    leakDropConfigs,
    leakStreams,
    tankDebrisGroup,
    tankDebrisMeshes,
    tankDebrisConfigs,
    tankDustGroup,
    tankDustMeshes,
    tankDustConfigs,
    tankDustMat,
    surgeGroup,
    surgeSheetMesh,
    crestMesh,
    sprayMeshes,
    sprayConfigs,
    puddleMesh,
    leakMat,
    surgeMat,
    puddleMat,
    rimMat,
  };

  return root;
}
