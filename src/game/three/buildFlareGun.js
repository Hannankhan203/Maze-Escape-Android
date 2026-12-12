import * as THREE from 'three';

/**
 * Procedural industrial single-shot break-action Flare Gun model for THE ABYSS Android.
 *
 * Coordinate convention (weapon-local space):
 *   - Origin (0, 0, 0): palm grip center inside the right hand cradle.
 *   - -Z: forward along the bore toward the muzzle.
 *   - +Y: upward toward sights, top release latch, and hammer spur.
 *   - +X: right lateral face.
 *
 * Uses mobile-safe shadowless MeshStandardMaterial surfaces exclusively.
 */

export const FLARE_GUN_PALETTE = Object.freeze({
  receiverMetal: 0x2d343d,
  barrelOrange: 0xc85224,
  barrelDarkSteel: 0x22272f,
  gripPolymer: 0x1b1f24,
  hardwareSteel: 0x828e9b,
  boreDark: 0x08090c,
  sightMarker: 0xe7e2d3,
  shellBrass: 0xc9a24b,
  shellCrimson: 0xb52620,
});

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function createFlareShellGroup(name, materials, trackGeometry, castShadow, receiveShadow) {
  const shellGroup = new THREE.Group();
  shellGroup.name = name;

  const rimGeo = trackGeometry(new THREE.CylinderGeometry(0.0138, 0.0138, 0.0032, 14));
  rimGeo.rotateX(Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, materials.shellBrass);
  rimMesh.name = `${name}-rim`;
  rimMesh.position.set(0, 0, 0.0195);
  rimMesh.castShadow = castShadow;
  rimMesh.receiveShadow = receiveShadow;
  shellGroup.add(rimMesh);

  const brassCupGeo = trackGeometry(new THREE.CylinderGeometry(0.0124, 0.0126, 0.011, 14));
  brassCupGeo.rotateX(Math.PI / 2);
  const brassCupMesh = new THREE.Mesh(brassCupGeo, materials.shellBrass);
  brassCupMesh.name = `${name}-cup`;
  brassCupMesh.position.set(0, 0, 0.0128);
  brassCupMesh.castShadow = castShadow;
  brassCupMesh.receiveShadow = receiveShadow;
  shellGroup.add(brassCupMesh);

  const primerGeo = trackGeometry(new THREE.CylinderGeometry(0.0034, 0.0034, 0.0014, 10));
  primerGeo.rotateX(Math.PI / 2);
  const primerMesh = new THREE.Mesh(primerGeo, materials.hardwareSteel);
  primerMesh.name = `${name}-primer`;
  primerMesh.position.set(0, 0, 0.0212);
  primerMesh.castShadow = castShadow;
  primerMesh.receiveShadow = receiveShadow;
  shellGroup.add(primerMesh);

  const hullGeo = trackGeometry(new THREE.CylinderGeometry(0.012, 0.0122, 0.036, 14));
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, materials.shellCrimson);
  hullMesh.name = `${name}-hull`;
  hullMesh.position.set(0, 0, -0.0105);
  hullMesh.castShadow = castShadow;
  hullMesh.receiveShadow = receiveShadow;
  shellGroup.add(hullMesh);

  const crimpCapGeo = trackGeometry(new THREE.CylinderGeometry(0.0112, 0.0118, 0.0035, 14));
  crimpCapGeo.rotateX(Math.PI / 2);
  const crimpCapMesh = new THREE.Mesh(crimpCapGeo, materials.sightMarker);
  crimpCapMesh.name = `${name}-crimp`;
  crimpCapMesh.position.set(0, 0, -0.0295);
  crimpCapMesh.castShadow = castShadow;
  crimpCapMesh.receiveShadow = receiveShadow;
  shellGroup.add(crimpCapMesh);

  return shellGroup;
}

/**
 * Builds a self-contained procedural Flare Gun hierarchy with articulated pivots
 * for barrel break-action, hammer, trigger, muzzle origin, and flare shells.
 */
export function buildFlareGun(options = {}) {
  const namePrefix =
    typeof options.namePrefix === 'string' && options.namePrefix.trim()
      ? options.namePrefix.trim()
      : 'flare-gun';
  const castShadow = Boolean(options.castShadow);
  const receiveShadow = Boolean(options.receiveShadow);
  const initialChamberVisible =
    typeof options.chamberShellVisible === 'boolean'
      ? options.chamberShellVisible
      : true;

  const ownedGeometries = [];
  const ownedMaterials = [];
  const trackGeometry = (geo) => {
    ownedGeometries.push(geo);
    return geo;
  };
  const trackMaterial = (mat) => {
    ownedMaterials.push(mat);
    return mat;
  };

  const materials = {
    receiverMetal: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.receiverMetal,
        roughness: 0.48,
        metalness: 0.78,
      })
    ),
    barrelOrange: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.barrelOrange,
        roughness: 0.45,
        metalness: 0.34,
      })
    ),
    barrelDarkSteel: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.barrelDarkSteel,
        roughness: 0.42,
        metalness: 0.82,
      })
    ),
    gripPolymer: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.gripPolymer,
        roughness: 0.86,
        metalness: 0.06,
      })
    ),
    hardwareSteel: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.hardwareSteel,
        roughness: 0.32,
        metalness: 0.86,
      })
    ),
    boreDark: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.boreDark,
        roughness: 0.94,
        metalness: 0.05,
      })
    ),
    sightMarker: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.sightMarker,
        roughness: 0.42,
        metalness: 0.08,
        emissive: 0x2b271c,
        emissiveIntensity: 0.24,
      })
    ),
    shellBrass: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.shellBrass,
        roughness: 0.3,
        metalness: 0.88,
      })
    ),
    shellCrimson: trackMaterial(
      new THREE.MeshStandardMaterial({
        color: FLARE_GUN_PALETTE.shellCrimson,
        roughness: 0.54,
        metalness: 0.1,
      })
    ),
  };

  const addPart = (parent, geo, mat, name, pos = null, rot = null) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${namePrefix}-${name}`;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(mesh);
    return mesh;
  };

  const flareGunRoot = new THREE.Group();
  flareGunRoot.name = `${namePrefix}-root`;

  // 1. Receiver, Grip, Trigger Guard, Top Latch & Hinge Lug
  const receiverGroup = new THREE.Group();
  receiverGroup.name = `${namePrefix}-receiver`;
  flareGunRoot.add(receiverGroup);

  const gripAngle = 0.29;
  const gripCoreGeo = trackGeometry(new THREE.BoxGeometry(0.022, 0.094, 0.036));
  addPart(
    receiverGroup,
    gripCoreGeo,
    materials.receiverMetal,
    'grip-core',
    [0, -0.008, 0.005],
    [gripAngle, 0, 0]
  );

  const gripPanelGeo = trackGeometry(new THREE.BoxGeometry(0.0055, 0.078, 0.032));
  addPart(
    receiverGroup,
    gripPanelGeo,
    materials.gripPolymer,
    'grip-panel-left',
    [-0.0128, -0.011, 0.006],
    [gripAngle, 0, 0]
  );
  addPart(
    receiverGroup,
    gripPanelGeo,
    materials.gripPolymer,
    'grip-panel-right',
    [0.0128, -0.011, 0.006],
    [gripAngle, 0, 0]
  );

  const gripRibGeo = trackGeometry(new THREE.BoxGeometry(0.0315, 0.0042, 0.026));
  for (let i = 0; i < 4; i += 1) {
    const t = -0.031 + i * 0.0155;
    const ribZ = 0.006 - Math.sin(gripAngle) * (t + 0.011);
    addPart(
      receiverGroup,
      gripRibGeo,
      materials.gripPolymer,
      `grip-rib-${i}`,
      [0, t, ribZ],
      [gripAngle, 0, 0]
    );
  }

  const buttCapGeo = trackGeometry(new THREE.BoxGeometry(0.025, 0.009, 0.041));
  addPart(
    receiverGroup,
    buttCapGeo,
    materials.barrelDarkSteel,
    'grip-butt-cap',
    [0, -0.053, 0.019],
    [gripAngle, 0, 0]
  );
  const lanyardGeo = trackGeometry(new THREE.TorusGeometry(0.0062, 0.0017, 6, 12));
  addPart(
    receiverGroup,
    lanyardGeo,
    materials.hardwareSteel,
    'lanyard-ring',
    [0, -0.06, 0.027],
    [0, Math.PI / 2, 0]
  );

  const receiverBodyGeo = trackGeometry(new THREE.BoxGeometry(0.031, 0.044, 0.056));
  addPart(
    receiverGroup,
    receiverBodyGeo,
    materials.receiverMetal,
    'receiver-body',
    [0, 0.044, -0.008]
  );

  const tangGeo = trackGeometry(new THREE.BoxGeometry(0.026, 0.024, 0.028));
  addPart(
    receiverGroup,
    tangGeo,
    materials.receiverMetal,
    'receiver-tang',
    [0, 0.035, 0.018],
    [-0.32, 0, 0]
  );

  const hingeBlockGeo = trackGeometry(new THREE.BoxGeometry(0.028, 0.022, 0.044));
  addPart(
    receiverGroup,
    hingeBlockGeo,
    materials.receiverMetal,
    'hinge-block',
    [0, 0.031, -0.038]
  );

  const breechShieldGeo = trackGeometry(new THREE.BoxGeometry(0.034, 0.036, 0.01));
  addPart(
    receiverGroup,
    breechShieldGeo,
    materials.hardwareSteel,
    'breech-shield',
    [0, 0.05, -0.029]
  );

  const pinGeo = trackGeometry(new THREE.CylinderGeometry(0.0044, 0.0044, 0.036, 10));
  pinGeo.rotateZ(Math.PI / 2);
  addPart(receiverGroup, pinGeo, materials.hardwareSteel, 'hinge-pin', [0, 0.031, -0.052]);

  const smallPinGeo = trackGeometry(new THREE.CylinderGeometry(0.0028, 0.0028, 0.034, 8));
  smallPinGeo.rotateZ(Math.PI / 2);
  addPart(receiverGroup, smallPinGeo, materials.hardwareSteel, 'hammer-pin', [0, 0.044, 0.011]);
  addPart(receiverGroup, smallPinGeo, materials.hardwareSteel, 'trigger-pin', [0, 0.027, -0.018]);

  const topStrapGeo = trackGeometry(new THREE.BoxGeometry(0.024, 0.009, 0.034));
  addPart(
    receiverGroup,
    topStrapGeo,
    materials.barrelDarkSteel,
    'top-strap',
    [0, 0.068, -0.014]
  );
  const topLatchGeo = trackGeometry(new THREE.BoxGeometry(0.012, 0.008, 0.018));
  const topLatchMesh = addPart(
    receiverGroup,
    topLatchGeo,
    materials.hardwareSteel,
    'top-latch',
    [0, 0.072, -0.022],
    [-0.12, 0, 0]
  );

  const rearSightEarGeo = trackGeometry(new THREE.BoxGeometry(0.0052, 0.0068, 0.006));
  addPart(
    receiverGroup,
    rearSightEarGeo,
    materials.barrelDarkSteel,
    'rear-sight-left',
    [-0.0074, 0.074, -0.001]
  );
  addPart(
    receiverGroup,
    rearSightEarGeo,
    materials.barrelDarkSteel,
    'rear-sight-right',
    [0.0074, 0.074, -0.001]
  );

  const guardBottomGeo = trackGeometry(new THREE.BoxGeometry(0.013, 0.0046, 0.044));
  addPart(
    receiverGroup,
    guardBottomGeo,
    materials.barrelDarkSteel,
    'trigger-guard-bottom',
    [0, 0.004, -0.032]
  );
  const guardFrontGeo = trackGeometry(new THREE.BoxGeometry(0.013, 0.025, 0.005));
  addPart(
    receiverGroup,
    guardFrontGeo,
    materials.barrelDarkSteel,
    'trigger-guard-front',
    [0, 0.016, -0.052],
    [0.24, 0, 0]
  );

  // 2. Articulated Break-Action Barrel Assembly
  const barrelPivot = new THREE.Group();
  barrelPivot.name = `${namePrefix}-barrel-pivot`;
  barrelPivot.position.set(0, 0.031, -0.052);
  flareGunRoot.add(barrelPivot);

  const barrelGroup = new THREE.Group();
  barrelGroup.name = `${namePrefix}-barrel`;
  barrelPivot.add(barrelGroup);

  const boreOffsetY = 0.022;

  const breechCollarGeo = trackGeometry(new THREE.CylinderGeometry(0.0195, 0.0205, 0.056, 12));
  breechCollarGeo.rotateX(Math.PI / 2);
  addPart(
    barrelGroup,
    breechCollarGeo,
    materials.barrelOrange,
    'barrel-breech-collar',
    [0, boreOffsetY, -0.01]
  );

  const mainBarrelGeo = trackGeometry(new THREE.CylinderGeometry(0.0168, 0.018, 0.118, 16));
  mainBarrelGeo.rotateX(Math.PI / 2);
  addPart(
    barrelGroup,
    mainBarrelGeo,
    materials.barrelOrange,
    'barrel-tube',
    [0, boreOffsetY, -0.078]
  );

  const topRibGeo = trackGeometry(new THREE.BoxGeometry(0.009, 0.006, 0.138));
  addPart(
    barrelGroup,
    topRibGeo,
    materials.barrelDarkSteel,
    'barrel-top-rib',
    [0, boreOffsetY + 0.0165, -0.064]
  );

  const bandGeo = trackGeometry(new THREE.CylinderGeometry(0.0184, 0.0184, 0.01, 14));
  bandGeo.rotateX(Math.PI / 2);
  addPart(
    barrelGroup,
    bandGeo,
    materials.barrelDarkSteel,
    'barrel-band-mid',
    [0, boreOffsetY, -0.054]
  );
  addPart(
    barrelGroup,
    bandGeo,
    materials.barrelDarkSteel,
    'barrel-band-fore',
    [0, boreOffsetY, -0.114]
  );

  const underLugGeo = trackGeometry(new THREE.BoxGeometry(0.018, 0.018, 0.044));
  addPart(
    barrelGroup,
    underLugGeo,
    materials.barrelDarkSteel,
    'barrel-under-lug',
    [0, 0.004, -0.006]
  );

  const muzzleCrownGeo = trackGeometry(new THREE.CylinderGeometry(0.019, 0.0176, 0.016, 16));
  muzzleCrownGeo.rotateX(Math.PI / 2);
  addPart(
    barrelGroup,
    muzzleCrownGeo,
    materials.hardwareSteel,
    'muzzle-crown',
    [0, boreOffsetY, -0.132]
  );

  const boreCavityGeo = trackGeometry(new THREE.CylinderGeometry(0.0128, 0.0128, 0.012, 14));
  boreCavityGeo.rotateX(Math.PI / 2);
  addPart(
    barrelGroup,
    boreCavityGeo,
    materials.boreDark,
    'muzzle-bore',
    [0, boreOffsetY, -0.1355]
  );

  const frontSightGeo = trackGeometry(new THREE.BoxGeometry(0.0042, 0.0115, 0.012));
  addPart(
    barrelGroup,
    frontSightGeo,
    materials.barrelDarkSteel,
    'front-sight-blade',
    [0, boreOffsetY + 0.0225, -0.129]
  );
  const frontSightDotGeo = trackGeometry(new THREE.BoxGeometry(0.0032, 0.0034, 0.0022));
  addPart(
    barrelGroup,
    frontSightDotGeo,
    materials.sightMarker,
    'front-sight-dot',
    [0, boreOffsetY + 0.0252, -0.1225]
  );

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.name = `${namePrefix}-muzzle-anchor`;
  muzzleAnchor.position.set(0, boreOffsetY, -0.141);
  barrelPivot.add(muzzleAnchor);

  const chamberShellMesh = createFlareShellGroup(
    `${namePrefix}-chamber-shell`,
    materials,
    trackGeometry,
    castShadow,
    receiveShadow
  );
  chamberShellMesh.position.set(0, boreOffsetY, -0.002);
  chamberShellMesh.visible = initialChamberVisible;
  barrelPivot.add(chamberShellMesh);

  // 3. Articulated Hammer & Trigger
  const hammerPivot = new THREE.Group();
  hammerPivot.name = `${namePrefix}-hammer-pivot`;
  hammerPivot.position.set(0, 0.048, 0.015);
  flareGunRoot.add(hammerPivot);

  const hammerBodyGeo = trackGeometry(new THREE.BoxGeometry(0.0082, 0.024, 0.011));
  addPart(
    hammerPivot,
    hammerBodyGeo,
    materials.hardwareSteel,
    'hammer-body',
    [0, 0.011, 0.003],
    [-0.24, 0, 0]
  );
  const hammerSpurGeo = trackGeometry(new THREE.BoxGeometry(0.011, 0.0055, 0.014));
  addPart(
    hammerPivot,
    hammerSpurGeo,
    materials.hardwareSteel,
    'hammer-spur',
    [0, 0.022, 0.012],
    [0.25, 0, 0]
  );

  const triggerPivot = new THREE.Group();
  triggerPivot.name = `${namePrefix}-trigger-pivot`;
  triggerPivot.position.set(0, 0.027, -0.027);
  flareGunRoot.add(triggerPivot);

  const triggerBladeGeo = trackGeometry(new THREE.BoxGeometry(0.0052, 0.018, 0.0065));
  addPart(
    triggerPivot,
    triggerBladeGeo,
    materials.hardwareSteel,
    'trigger-blade',
    [0, -0.009, -0.002],
    [-0.28, 0, 0]
  );

  // 4. Spare Reload Shell Mesh
  const reloadShellMesh = createFlareShellGroup(
    `${namePrefix}-reload-shell`,
    materials,
    trackGeometry,
    castShadow,
    receiveShadow
  );
  reloadShellMesh.position.set(0, boreOffsetY, 0.068);
  reloadShellMesh.visible = false;
  barrelPivot.add(reloadShellMesh);

  const TOP_LATCH_BASE_Y = 0.072;
  const TOP_LATCH_BASE_Z = -0.022;
  const TOP_LATCH_BASE_ROT_X = -0.12;
  const CHAMBER_SHELL_SEATED_Z = -0.002;
  const MAX_BARREL_BREAK_RAD = 0.94;

  let isDisposed = false;

  const instance = {
    root: flareGunRoot,
    flareGunRoot,
    receiverGroup,
    barrelPivot,
    barrelGroup,
    muzzleAnchor,
    hammerPivot,
    triggerPivot,
    topLatchMesh,
    chamberShellMesh,
    reloadShellMesh,
    materials,
    get isDisposed() {
      return isDisposed;
    },

    setBarrelBreakAngle(radians = 0) {
      if (isDisposed) return;
      const open = Number.isFinite(radians) ? clamp(radians, 0, 1.4) : 0;
      barrelPivot.rotation.x = -open;
    },

    setLatchPress(amount = 0) {
      if (isDisposed) return;
      const press = Number.isFinite(amount) ? clamp(amount, 0, 1) : 0;
      topLatchMesh.position.y = TOP_LATCH_BASE_Y + press * 0.0042;
      topLatchMesh.position.z = TOP_LATCH_BASE_Z - press * 0.0048;
      topLatchMesh.rotation.x = TOP_LATCH_BASE_ROT_X + press * 0.42;
    },

    setActionState(hammerCock = 0, triggerPull = 0) {
      if (isDisposed) return;
      const cock = Number.isFinite(hammerCock) ? clamp(hammerCock, 0, 1) : 0;
      const pull = Number.isFinite(triggerPull) ? clamp(triggerPull, 0, 1) : 0;
      hammerPivot.rotation.x = -cock * 0.68;
      triggerPivot.rotation.x = pull * 0.45;
    },

    setChamberShellVisible(visible) {
      if (isDisposed) return;
      chamberShellMesh.visible = Boolean(visible);
    },

    setReloadShellVisible(visible) {
      if (isDisposed) return;
      reloadShellMesh.visible = Boolean(visible);
    },

    applyReloadVisuals(sample, chamberLoaded = false) {
      if (isDisposed || !sample) return;
      const barrelBreak = Number.isFinite(sample.barrelBreak)
        ? clamp(sample.barrelBreak, 0, 1)
        : 0;
      barrelPivot.rotation.x = -barrelBreak * MAX_BARREL_BREAK_RAD;
      this.setLatchPress(sample.latchPress || 0);

      if (sample.hasCommittedVisual) {
        chamberShellMesh.visible = Boolean(chamberLoaded);
        chamberShellMesh.position.set(0, boreOffsetY, CHAMBER_SHELL_SEATED_Z);
        chamberShellMesh.rotation.set(0, 0, 0);
        reloadShellMesh.visible = false;
        return;
      }

      if (sample.spentShellVisible) {
        const ej = Number.isFinite(sample.spentShellEject)
          ? clamp(sample.spentShellEject, 0, 1)
          : 0;
        const ejSq = ej * ej;
        chamberShellMesh.visible = true;
        chamberShellMesh.position.set(
          ej * 0.022,
          boreOffsetY - ejSq * 0.082,
          CHAMBER_SHELL_SEATED_Z + ej * 0.095
        );
        chamberShellMesh.rotation.set(-ej * 1.15, ej * 0.25, ej * 0.48);
      } else {
        chamberShellMesh.visible = false;
        chamberShellMesh.position.set(0, boreOffsetY, CHAMBER_SHELL_SEATED_Z);
        chamberShellMesh.rotation.set(0, 0, 0);
      }

      if (sample.spareShellVisible) {
        const ret = Number.isFinite(sample.retrieveProgress)
          ? clamp(sample.retrieveProgress, 0, 1)
          : 0;
        const ins = Number.isFinite(sample.insertProgress)
          ? clamp(sample.insertProgress, 0, 1)
          : 0;
        reloadShellMesh.visible = true;
        if (ins > 0) {
          const insSmooth = ins * ins * (3 - 2 * ins);
          reloadShellMesh.position.set(
            0,
            boreOffsetY + (1 - insSmooth) * 0.004,
            0.068 + (CHAMBER_SHELL_SEATED_Z - 0.068) * insSmooth
          );
          reloadShellMesh.rotation.set(0, 0, 0);
        } else {
          const retSmooth = ret * ret * (3 - 2 * ret);
          const inv = 1 - retSmooth;
          reloadShellMesh.position.set(
            -0.092 * inv,
            boreOffsetY - 0.088 * inv + Math.sin(retSmooth * Math.PI) * 0.012,
            0.068 + 0.018 * inv
          );
          reloadShellMesh.rotation.set(-0.34 * inv, 0.42 * inv, -0.18 * inv);
        }
      } else {
        reloadShellMesh.visible = false;
      }
    },

    resetReloadVisuals(chamberLoaded = false) {
      if (isDisposed) return;
      barrelPivot.rotation.x = 0;
      topLatchMesh.position.y = TOP_LATCH_BASE_Y;
      topLatchMesh.position.z = TOP_LATCH_BASE_Z;
      topLatchMesh.rotation.x = TOP_LATCH_BASE_ROT_X;
      chamberShellMesh.position.set(0, boreOffsetY, CHAMBER_SHELL_SEATED_Z);
      chamberShellMesh.rotation.set(0, 0, 0);
      chamberShellMesh.visible = Boolean(chamberLoaded);
      reloadShellMesh.position.set(0, boreOffsetY, 0.068);
      reloadShellMesh.rotation.set(0, 0, 0);
      reloadShellMesh.visible = false;
    },

    getMuzzleWorldPosition(target, options = null) {
      if (isDisposed || !target) return null;
      if (options?.updateWorldMatrix !== false) {
        flareGunRoot.updateMatrixWorld(true);
      }
      return muzzleAnchor.getWorldPosition(target);
    },

    getMuzzleWorldDirection(target, scratchQuat = null) {
      if (isDisposed || !target) return null;
      flareGunRoot.updateMatrixWorld(true);
      const q = scratchQuat || new THREE.Quaternion();
      muzzleAnchor.getWorldQuaternion(q);
      return target.set(0, 0, -1).applyQuaternion(q).normalize();
    },

    dispose() {
      if (isDisposed) return false;
      isDisposed = true;
      for (let i = 0; i < ownedGeometries.length; i += 1) {
        ownedGeometries[i]?.dispose?.();
      }
      ownedGeometries.length = 0;
      for (let i = 0; i < ownedMaterials.length; i += 1) {
        ownedMaterials[i]?.dispose?.();
      }
      ownedMaterials.length = 0;
      if (flareGunRoot.parent) {
        flareGunRoot.parent.remove(flareGunRoot);
      }
      return true;
    },
  };

  flareGunRoot.userData = {
    ...(flareGunRoot.userData || {}),
    isFlareGun: true,
    flareGun: instance,
  };

  return instance;
}

/**
 * Idempotently disposes a Flare Gun instance created by `buildFlareGun`.
 */
export function disposeFlareGun(flareGunOrRoot) {
  if (!flareGunOrRoot) return false;
  if (typeof flareGunOrRoot.dispose === 'function') {
    return flareGunOrRoot.dispose();
  }
  const inst = flareGunOrRoot.userData?.flareGun;
  if (inst && typeof inst.dispose === 'function') {
    return inst.dispose();
  }
  return false;
}
