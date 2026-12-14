import * as THREE from 'three';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig';
import { mergeIndexedGeometries } from './geometryOptimization';

/**
 * Procedural industrial single-shot break-action Flare Gun model for THE ABYSS Android.
 *
 * Coordinate convention (weapon-local space):
 *   - Origin (0, 0, 0): palm grip center inside the right hand cradle.
 *   - -Z: forward along the bore toward the muzzle.
 *   - +Y: upward toward sights, top release latch, and hammer spur.
 *   - +X: right lateral face.
 *
 * Optimization (Prompt 4/4):
 * - Static same-material sub-meshes within each articulated group (`receiverGroup`,
 *   `barrelGroup`, `hammerPivot`, and flare shells) are merged into single indexed
 *   BufferGeometries via `mergeIndexedGeometries`, cutting each Flare Gun from 45
 *   meshes down to 20 meshes (-55.6% draw calls) while preserving exact silhouette
 *   and every articulated pivot (`barrelPivot`, `topLatchMesh`, `hammerPivot`,
 *   `triggerPivot`, `chamberShellMesh`, `reloadShellMesh`, `muzzleAnchor`).
 * - All static geometries (16) and tiered materials (9) are shared across both
 *   first-person and third-person Flare Gun instances via module-level pools
 *   registered with `registerSharedPoolClearer`, preventing duplicate GPU buffers
 *   and ensuring safe, deterministic teardown without double-disposal.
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

const _flareGunGeometryPool = new Map();
const _flareGunMaterialPool = new Map();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Applies a local position & Euler rotation (XYZ) directly into a newly
 * created geometry before merging static sub-parts into a single draw call.
 */
function bakePartGeometry(geometry, pos = null, rot = null) {
  if (rot) {
    if (rot[0]) geometry.rotateX(rot[0]);
    if (rot[1]) geometry.rotateY(rot[1]);
    if (rot[2]) geometry.rotateZ(rot[2]);
  }
  if (pos) {
    geometry.translate(pos[0], pos[1], pos[2]);
  }
  return geometry;
}

function getPooledFlareGeometry(key, factory) {
  let geo = _flareGunGeometryPool.get(key);
  if (!geo) {
    geo = factory();
    markSharedResource(geo);
    _flareGunGeometryPool.set(key, geo);
  }
  return geo;
}

function getPooledFlareMaterial(key, params, tierOptions) {
  let baseMat = _flareGunMaterialPool.get(key);
  if (!baseMat) {
    baseMat = createTieredMaterial(params, {
      ...tierOptions,
      useLambert: false,
    });
    markSharedResource(baseMat);
    if (baseMat.userData?.tierPeer) {
      markSharedResource(baseMat.userData.tierPeer);
    }
    _flareGunMaterialPool.set(key, baseMat);
  }
  const active = getMaterialForQualityTier(
    baseMat,
    Boolean(tierOptions?.useLambert)
  );
  markSharedResource(active);
  return active;
}

function getSharedFlareGunMaterials(useLambert) {
  return {
    receiverMetal: getPooledFlareMaterial(
      'receiverMetal',
      {
        color: FLARE_GUN_PALETTE.receiverMetal,
        roughness: 0.48,
        metalness: 0.78,
      },
      { useLambert, lambertColorLift: 0.08 }
    ),
    barrelOrange: getPooledFlareMaterial(
      'barrelOrange',
      {
        color: FLARE_GUN_PALETTE.barrelOrange,
        roughness: 0.45,
        metalness: 0.34,
      },
      { useLambert }
    ),
    barrelDarkSteel: getPooledFlareMaterial(
      'barrelDarkSteel',
      {
        color: FLARE_GUN_PALETTE.barrelDarkSteel,
        roughness: 0.42,
        metalness: 0.82,
      },
      { useLambert, lambertColorLift: 0.08 }
    ),
    gripPolymer: getPooledFlareMaterial(
      'gripPolymer',
      {
        color: FLARE_GUN_PALETTE.gripPolymer,
        roughness: 0.86,
        metalness: 0.06,
      },
      { useLambert, lambertColorLift: 0.04 }
    ),
    hardwareSteel: getPooledFlareMaterial(
      'hardwareSteel',
      {
        color: FLARE_GUN_PALETTE.hardwareSteel,
        roughness: 0.32,
        metalness: 0.86,
      },
      { useLambert }
    ),
    boreDark: getPooledFlareMaterial(
      'boreDark',
      {
        color: FLARE_GUN_PALETTE.boreDark,
        roughness: 0.94,
        metalness: 0.05,
      },
      { useLambert }
    ),
    sightMarker: getPooledFlareMaterial(
      'sightMarker',
      {
        color: FLARE_GUN_PALETTE.sightMarker,
        roughness: 0.42,
        metalness: 0.08,
        emissive: 0x2b271c,
        emissiveIntensity: 0.24,
      },
      { useLambert }
    ),
    shellBrass: getPooledFlareMaterial(
      'shellBrass',
      {
        color: FLARE_GUN_PALETTE.shellBrass,
        roughness: 0.3,
        metalness: 0.88,
      },
      { useLambert }
    ),
    shellCrimson: getPooledFlareMaterial(
      'shellCrimson',
      {
        color: FLARE_GUN_PALETTE.shellCrimson,
        roughness: 0.54,
        metalness: 0.1,
      },
      { useLambert }
    ),
  };
}

function getSharedFlareGunGeometries() {
  const gripAngle = 0.29;
  const boreOffsetY = 0.022;

  return {
    // 1. Receiver static merged groups (21 static sub-parts -> 4 merged meshes)
    receiverMetal: getPooledFlareGeometry('receiver-metal', () =>
      mergeIndexedGeometries(
        [
          bakePartGeometry(
            new THREE.BoxGeometry(0.022, 0.094, 0.036),
            [0, -0.008, 0.005],
            [gripAngle, 0, 0]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.031, 0.044, 0.056),
            [0, 0.044, -0.008]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.026, 0.024, 0.028),
            [0, 0.035, 0.018],
            [-0.32, 0, 0]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.028, 0.022, 0.044),
            [0, 0.031, -0.038]
          ),
        ],
        { includeVertexColors: false, disposeInputs: true }
      )
    ),

    receiverGripPolymer: getPooledFlareGeometry('receiver-grip-polymer', () => {
      const parts = [
        bakePartGeometry(
          new THREE.BoxGeometry(0.0055, 0.078, 0.032),
          [-0.0128, -0.011, 0.006],
          [gripAngle, 0, 0]
        ),
        bakePartGeometry(
          new THREE.BoxGeometry(0.0055, 0.078, 0.032),
          [0.0128, -0.011, 0.006],
          [gripAngle, 0, 0]
        ),
      ];
      for (let i = 0; i < 4; i += 1) {
        const t = -0.031 + i * 0.0155;
        const ribZ = 0.006 - Math.sin(gripAngle) * (t + 0.011);
        parts.push(
          bakePartGeometry(
            new THREE.BoxGeometry(0.0315, 0.0042, 0.026),
            [0, t, ribZ],
            [gripAngle, 0, 0]
          )
        );
      }
      return mergeIndexedGeometries(parts, {
        includeVertexColors: false,
        disposeInputs: true,
      });
    }),

    receiverDarkSteel: getPooledFlareGeometry('receiver-dark-steel', () =>
      mergeIndexedGeometries(
        [
          bakePartGeometry(
            new THREE.BoxGeometry(0.025, 0.009, 0.041),
            [0, -0.053, 0.019],
            [gripAngle, 0, 0]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.024, 0.009, 0.034),
            [0, 0.068, -0.014]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.0052, 0.0068, 0.006),
            [-0.0074, 0.074, -0.001]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.0052, 0.0068, 0.006),
            [0.0074, 0.074, -0.001]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.013, 0.0046, 0.044),
            [0, 0.004, -0.032]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.013, 0.025, 0.005),
            [0, 0.016, -0.052],
            [0.24, 0, 0]
          ),
        ],
        { includeVertexColors: false, disposeInputs: true }
      )
    ),

    receiverHardware: getPooledFlareGeometry('receiver-hardware', () => {
      const hingePin = new THREE.CylinderGeometry(0.0044, 0.0044, 0.036, 10);
      hingePin.rotateZ(Math.PI / 2);
      hingePin.translate(0, 0.031, -0.052);

      const hammerPin = new THREE.CylinderGeometry(0.0028, 0.0028, 0.034, 8);
      hammerPin.rotateZ(Math.PI / 2);
      hammerPin.translate(0, 0.044, 0.011);

      const triggerPin = new THREE.CylinderGeometry(0.0028, 0.0028, 0.034, 8);
      triggerPin.rotateZ(Math.PI / 2);
      triggerPin.translate(0, 0.027, -0.018);

      return mergeIndexedGeometries(
        [
          bakePartGeometry(
            new THREE.TorusGeometry(0.0062, 0.0017, 6, 12),
            [0, -0.06, 0.027],
            [0, Math.PI / 2, 0]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.034, 0.036, 0.01),
            [0, 0.05, -0.029]
          ),
          hingePin,
          hammerPin,
          triggerPin,
        ],
        { includeVertexColors: false, disposeInputs: true }
      );
    }),

    // Articulated top latch kept standalone for `setLatchPress()`
    topLatch: getPooledFlareGeometry(
      'top-latch',
      () => new THREE.BoxGeometry(0.012, 0.008, 0.018)
    ),

    // 2. Break-action barrel static merged groups (10 sub-parts -> 5 meshes)
    barrelOrange: getPooledFlareGeometry('barrel-orange', () => {
      const collar = new THREE.CylinderGeometry(0.0195, 0.0205, 0.056, 12);
      collar.rotateX(Math.PI / 2);
      collar.translate(0, boreOffsetY, -0.01);

      const tube = new THREE.CylinderGeometry(0.0168, 0.018, 0.118, 16);
      tube.rotateX(Math.PI / 2);
      tube.translate(0, boreOffsetY, -0.078);

      return mergeIndexedGeometries([collar, tube], {
        includeVertexColors: false,
        disposeInputs: true,
      });
    }),

    barrelDarkSteel: getPooledFlareGeometry('barrel-dark-steel', () => {
      const bandMid = new THREE.CylinderGeometry(0.0184, 0.0184, 0.01, 14);
      bandMid.rotateX(Math.PI / 2);
      bandMid.translate(0, boreOffsetY, -0.054);

      const bandFore = new THREE.CylinderGeometry(0.0184, 0.0184, 0.01, 14);
      bandFore.rotateX(Math.PI / 2);
      bandFore.translate(0, boreOffsetY, -0.114);

      return mergeIndexedGeometries(
        [
          bakePartGeometry(
            new THREE.BoxGeometry(0.009, 0.006, 0.138),
            [0, boreOffsetY + 0.0165, -0.064]
          ),
          bandMid,
          bandFore,
          bakePartGeometry(
            new THREE.BoxGeometry(0.018, 0.018, 0.044),
            [0, 0.004, -0.006]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.0042, 0.0115, 0.012),
            [0, boreOffsetY + 0.0225, -0.129]
          ),
        ],
        { includeVertexColors: false, disposeInputs: true }
      );
    }),

    muzzleCrown: getPooledFlareGeometry('barrel-muzzle-crown', () => {
      const geo = new THREE.CylinderGeometry(0.019, 0.0176, 0.016, 16);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, boreOffsetY, -0.132);
      return geo;
    }),

    muzzleBore: getPooledFlareGeometry('barrel-muzzle-bore', () => {
      const geo = new THREE.CylinderGeometry(0.0128, 0.0128, 0.012, 14);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, boreOffsetY, -0.1355);
      return geo;
    }),

    frontSightDot: getPooledFlareGeometry('barrel-front-sight-dot', () =>
      bakePartGeometry(
        new THREE.BoxGeometry(0.0032, 0.0034, 0.0022),
        [0, boreOffsetY + 0.0252, -0.1225]
      )
    ),

    // 3. Articulated Hammer (2 sub-parts -> 1 merged mesh) & Trigger (1 mesh)
    hammerAssembly: getPooledFlareGeometry('hammer-assembly', () =>
      mergeIndexedGeometries(
        [
          bakePartGeometry(
            new THREE.BoxGeometry(0.0082, 0.024, 0.011),
            [0, 0.011, 0.003],
            [-0.24, 0, 0]
          ),
          bakePartGeometry(
            new THREE.BoxGeometry(0.011, 0.0055, 0.014),
            [0, 0.022, 0.012],
            [0.25, 0, 0]
          ),
        ],
        { includeVertexColors: false, disposeInputs: true }
      )
    ),

    triggerBlade: getPooledFlareGeometry('trigger-blade', () =>
      bakePartGeometry(
        new THREE.BoxGeometry(0.0052, 0.018, 0.0065),
        [0, -0.009, -0.002],
        [-0.28, 0, 0]
      )
    ),

    // 4. Flare Shell geometries (shared between chamberShellMesh & reloadShellMesh, 5 -> 4 meshes each)
    shellBrass: getPooledFlareGeometry('shell-brass', () => {
      const rim = new THREE.CylinderGeometry(0.0138, 0.0138, 0.0032, 14);
      rim.rotateX(Math.PI / 2);
      rim.translate(0, 0, 0.0195);

      const cup = new THREE.CylinderGeometry(0.0124, 0.0126, 0.011, 14);
      cup.rotateX(Math.PI / 2);
      cup.translate(0, 0, 0.0128);

      return mergeIndexedGeometries([rim, cup], {
        includeVertexColors: false,
        disposeInputs: true,
      });
    }),

    shellPrimer: getPooledFlareGeometry('shell-primer', () => {
      const geo = new THREE.CylinderGeometry(0.0034, 0.0034, 0.0014, 10);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0, 0.0212);
      return geo;
    }),

    shellHull: getPooledFlareGeometry('shell-hull', () => {
      const geo = new THREE.CylinderGeometry(0.012, 0.0122, 0.036, 14);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0, -0.0105);
      return geo;
    }),

    shellCrimp: getPooledFlareGeometry('shell-crimp', () => {
      const geo = new THREE.CylinderGeometry(0.0112, 0.0118, 0.0035, 14);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0, -0.0295);
      return geo;
    }),
  };
}

function createFlareShellGroup(name, geos, materials, castShadow, receiveShadow) {
  const shellGroup = new THREE.Group();
  shellGroup.name = name;

  const brassMesh = new THREE.Mesh(geos.shellBrass, materials.shellBrass);
  brassMesh.name = `${name}-brass`;
  brassMesh.castShadow = castShadow;
  brassMesh.receiveShadow = receiveShadow;
  shellGroup.add(brassMesh);

  const primerMesh = new THREE.Mesh(geos.shellPrimer, materials.hardwareSteel);
  primerMesh.name = `${name}-primer`;
  primerMesh.castShadow = castShadow;
  primerMesh.receiveShadow = receiveShadow;
  shellGroup.add(primerMesh);

  const hullMesh = new THREE.Mesh(geos.shellHull, materials.shellCrimson);
  hullMesh.name = `${name}-hull`;
  hullMesh.castShadow = castShadow;
  hullMesh.receiveShadow = receiveShadow;
  shellGroup.add(hullMesh);

  const crimpCapMesh = new THREE.Mesh(geos.shellCrimp, materials.sightMarker);
  crimpCapMesh.name = `${name}-crimp`;
  crimpCapMesh.castShadow = castShadow;
  crimpCapMesh.receiveShadow = receiveShadow;
  shellGroup.add(crimpCapMesh);

  return shellGroup;
}

/**
 * Disposes all pooled Flare Gun geometries and tiered materials when the last
 * native scene session releases shared pools.
 */
export function disposeFlareGunPools() {
  for (const geo of _flareGunGeometryPool.values()) {
    try {
      geo?.dispose?.();
    } catch {
      // Ignore disposal errors on lost GL contexts.
    }
  }
  _flareGunGeometryPool.clear();

  for (const mat of _flareGunMaterialPool.values()) {
    try {
      disposeMaterialWithTierPeer(mat, { allowShared: true });
    } catch {
      // Ignore disposal errors on lost GL contexts.
    }
  }
  _flareGunMaterialPool.clear();
}

export function getFlareGunPoolStats() {
  return {
    geometries: _flareGunGeometryPool.size,
    materials: _flareGunMaterialPool.size,
  };
}

registerSharedPoolClearer(disposeFlareGunPools);

/**
 * Builds a self-contained procedural Flare Gun hierarchy with articulated pivots
 * for barrel break-action, hammer, trigger, muzzle origin, and flare shells,
 * backed by shared pooled geometries and tiered materials.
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

  const initialPreset = normalizeQualityPreset(
    options.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET
  );
  const useLambert = initialPreset === 'performance';

  const geos = getSharedFlareGunGeometries();
  const materials = getSharedFlareGunMaterials(useLambert);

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

  // 1. Receiver, Grip, Trigger Guard, Top Latch & Hinge Lug (5 meshes total)
  const receiverGroup = new THREE.Group();
  receiverGroup.name = `${namePrefix}-receiver`;
  flareGunRoot.add(receiverGroup);

  addPart(receiverGroup, geos.receiverMetal, materials.receiverMetal, 'receiver-metal');
  addPart(receiverGroup, geos.receiverGripPolymer, materials.gripPolymer, 'grip-polymer');
  addPart(receiverGroup, geos.receiverDarkSteel, materials.barrelDarkSteel, 'receiver-dark-steel');
  addPart(receiverGroup, geos.receiverHardware, materials.hardwareSteel, 'receiver-hardware');

  const topLatchMesh = addPart(
    receiverGroup,
    geos.topLatch,
    materials.hardwareSteel,
    'top-latch',
    [0, 0.072, -0.022],
    [-0.12, 0, 0]
  );

  // 2. Articulated Break-Action Barrel Assembly (5 meshes total)
  const barrelPivot = new THREE.Group();
  barrelPivot.name = `${namePrefix}-barrel-pivot`;
  barrelPivot.position.set(0, 0.031, -0.052);
  flareGunRoot.add(barrelPivot);

  const barrelGroup = new THREE.Group();
  barrelGroup.name = `${namePrefix}-barrel`;
  barrelPivot.add(barrelGroup);

  const boreOffsetY = 0.022;

  addPart(barrelGroup, geos.barrelOrange, materials.barrelOrange, 'barrel-orange');
  addPart(barrelGroup, geos.barrelDarkSteel, materials.barrelDarkSteel, 'barrel-dark-steel');
  addPart(barrelGroup, geos.muzzleCrown, materials.hardwareSteel, 'muzzle-crown');
  addPart(barrelGroup, geos.muzzleBore, materials.boreDark, 'muzzle-bore');
  addPart(barrelGroup, geos.frontSightDot, materials.sightMarker, 'front-sight-dot');

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.name = `${namePrefix}-muzzle-anchor`;
  muzzleAnchor.position.set(0, boreOffsetY, -0.141);
  barrelPivot.add(muzzleAnchor);

  const chamberShellMesh = createFlareShellGroup(
    `${namePrefix}-chamber-shell`,
    geos,
    materials,
    castShadow,
    receiveShadow
  );
  chamberShellMesh.position.set(0, boreOffsetY, -0.002);
  chamberShellMesh.visible = initialChamberVisible;
  barrelPivot.add(chamberShellMesh);

  // 3. Articulated Hammer (1 merged mesh) & Trigger (1 mesh)
  const hammerPivot = new THREE.Group();
  hammerPivot.name = `${namePrefix}-hammer-pivot`;
  hammerPivot.position.set(0, 0.048, 0.015);
  flareGunRoot.add(hammerPivot);

  addPart(hammerPivot, geos.hammerAssembly, materials.hardwareSteel, 'hammer-assembly');

  const triggerPivot = new THREE.Group();
  triggerPivot.name = `${namePrefix}-trigger-pivot`;
  triggerPivot.position.set(0, 0.027, -0.027);
  flareGunRoot.add(triggerPivot);

  addPart(triggerPivot, geos.triggerBlade, materials.hardwareSteel, 'trigger-blade');

  // 4. Spare Reload Shell Mesh (4 meshes, sharing pooled shell geometries)
  const reloadShellMesh = createFlareShellGroup(
    `${namePrefix}-reload-shell`,
    geos,
    materials,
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

    syncQualityPreset(qualityPreset = DEFAULT_RENDER_QUALITY_PRESET) {
      if (isDisposed) return false;
      const preset = normalizeQualityPreset(qualityPreset);
      return applyMaterialTierToObject3D(flareGunRoot, preset === 'performance');
    },

    dispose() {
      if (isDisposed) return false;
      isDisposed = true;
      // Geometries and materials are owned by the shared module pool and
      // disposed deterministically by `disposeFlareGunPools()` via
      // `releaseSharedPools()`. Only detach and clear this instance hierarchy.
      if (flareGunRoot.parent) {
        flareGunRoot.parent.remove(flareGunRoot);
      }
      flareGunRoot.clear();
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
