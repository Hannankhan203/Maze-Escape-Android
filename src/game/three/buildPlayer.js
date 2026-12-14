import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { gridToWorld } from '../world/worldCoords';
import {
  getPooledPlayerArmGeometries,
  getPooledPlayerHeadGeometries,
  getPooledPlayerLegGeometries,
  getPooledPlayerNeckGeometry,
  getPooledPlayerPelvisGeometries,
  getPooledPlayerTorsoGeometries,
} from './playerGeometry';
import {
  PLAYER_MATERIAL_SPECS,
  PLAYER_PALETTE,
  getPlayerTextureSet,
  releasePlayerTexturePreset,
  resolvePlayerTextureQualityPreset,
  retainPlayerTexturePreset,
} from './playerTextures';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
} from './renderConfig';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
} from './sharedResources';
import { buildFlareGun } from './buildFlareGun';
import {
  WEAPON_RIGHT_WRIST_SOCKET_POS,
  WEAPON_RIGHT_WRIST_SOCKET_ROT,
} from '../mechanics/flareGunConfig';

/**
 * Procedural third-person player character model builder for THE ABYSS Android.
 *
 * Preserves the original web game's ~1.80m adult explorer silhouette, sculpted
 * anatomy, explorer field jacket, contoured backpack & straps, articulated
 * 16-pivot joint hierarchy, and canonical local `-Z` forward / `y = 0.00m`
 * grounded boot soles.
 *
 * Uses mobile-safe THREE.MeshStandardMaterial across all parts (zero
 * MeshPhysicalMaterial, zero onBeforeCompile shaders, zero shadows, zero
 * external assets, zero weapon/flare-gun rigs, and zero animation/movement).
 */

export { PLAYER_PALETTE };

export const PLAYER_PRESENTATION_MODES = Object.freeze({
  FULL: 'full',
  FP_EMBODIED: 'fp_embodied',
  FP_INTERACTION_ARMS: 'fp_interaction_arms',
});

export const FP_EMBODIED_BODY_REAR_OFFSET = 0.075;

export const DEFAULT_PLAYER_MODEL_CONFIG = Object.freeze({
  height: 1.8,
  eyeHeight: 1.65,
  radius: 0.34,
  qualityPreset: DEFAULT_RENDER_QUALITY_PRESET,
});

const START_FACING_PRIORITY = Object.freeze([
  Object.freeze({
    direction: 'east',
    dRow: 0,
    dCol: 1,
    yaw: -Math.PI * 0.5,
    fx: 1,
    fz: 0,
  }),
  Object.freeze({
    direction: 'south',
    dRow: 1,
    dCol: 0,
    yaw: Math.PI,
    fx: 0,
    fz: 1,
  }),
  Object.freeze({
    direction: 'north',
    dRow: -1,
    dCol: 0,
    yaw: 0,
    fx: 0,
    fz: -1,
  }),
  Object.freeze({
    direction: 'west',
    dRow: 0,
    dCol: -1,
    yaw: Math.PI * 0.5,
    fx: -1,
    fz: 0,
  }),
]);

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'emissiveMap',
  'envMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
];

function getPresetMaterialFlags(qualityPreset) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  const presetCfg = RENDER_QUALITY_PRESETS[preset]?.playerMaterials;
  return {
    enableBumpMap: Boolean(presetCfg?.enableBumpMap),
    enableRoughnessMap: Boolean(presetCfg?.enableRoughnessMap),
  };
}

function createMaterialFromSpec(spec, texBundle, materialKey, qualityPreset) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  const useLambert = preset === 'performance';
  const flags = getPresetMaterialFlags(preset);
  const matOptions = {
    color: spec.color,
    roughness: spec.roughness,
    metalness: spec.metalness,
    vertexColors: true,
  };

  if (texBundle) {
    matOptions.map = texBundle.map;
    if (!useLambert && flags.enableBumpMap && spec.bumpScale > 0) {
      matOptions.bumpMap = texBundle.bumpMap;
      matOptions.bumpScale = spec.bumpScale;
    }
    if (!useLambert && flags.enableRoughnessMap) {
      matOptions.roughnessMap = texBundle.roughnessMap;
    }
  }

  const mat = createTieredMaterial(matOptions, { useLambert });
  mat.userData = {
    ...(mat.userData || {}),
    materialKey,
    textureKey: spec.textureKey || null,
    baseBumpScale: spec.bumpScale || 0,
  };
  return mat;
}

function createPlayerMaterials(config) {
  const qualityPreset = resolvePlayerTextureQualityPreset(config.qualityPreset);
  const textures = getPlayerTextureSet({ qualityPreset });

  return {
    qualityPreset,
    skin: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.skin,
      textures.skin,
      'skin',
      qualityPreset
    ),
    hair: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.hair,
      textures.hair,
      'hair',
      qualityPreset
    ),
    eyes: createMaterialFromSpec(
      {
        color: 0xffffff,
        textureKey: null,
        roughness: 0.12,
        metalness: 0.02,
        bumpScale: 0,
      },
      null,
      'eyes',
      qualityPreset
    ),
    jacket: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.jacket,
      textures.jacket,
      'jacket',
      qualityPreset
    ),
    trousers: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.trousers,
      textures.trousers,
      'trousers',
      qualityPreset
    ),
    boots: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.boots,
      textures.leather,
      'boots',
      qualityPreset
    ),
    gloves: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.gloves,
      textures.leather,
      'gloves',
      qualityPreset
    ),
    backpack: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.backpack,
      textures.leather,
      'backpack',
      qualityPreset
    ),
    hardware: createMaterialFromSpec(
      PLAYER_MATERIAL_SPECS.hardware,
      null,
      'hardware',
      qualityPreset
    ),
  };
}

function createPartMesh(name, geometry, material, partMeta = null) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (partMeta && typeof partMeta === 'object') {
    mesh.userData = {
      ...(mesh.userData || {}),
      ...partMeta,
    };
  }
  return mesh;
}

/**
 * Resolves the player's starting orientation from the first open neighboring
 * corridor cell around `cell` (defaults to `maze.start`), strictly preserving
 * the original web game's direction priority:
 * East (+X) -> South (+Z) -> North (-Z) -> West (-X).
 *
 * Character forward in local space is `-Z`; applying `rotation.y = yaw`
 * maps `(0, 0, -1)` directly to `forward`.
 */
export function resolvePlayerStartOrientation(maze, cell = null) {
  const targetCell = cell || maze?.start || null;
  const grid = maze?.grid;
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;

  if (
    targetCell &&
    Number.isInteger(targetCell.row) &&
    Number.isInteger(targetCell.col) &&
    rows > 0 &&
    cols > 0
  ) {
    for (let i = 0; i < START_FACING_PRIORITY.length; i += 1) {
      const candidate = START_FACING_PRIORITY[i];
      const nr = targetCell.row + candidate.dRow;
      const nc = targetCell.col + candidate.dCol;
      if (
        nr >= 0 &&
        nr < rows &&
        nc >= 0 &&
        nc < cols &&
        grid[nr][nc] === CELL_TYPES.PATH
      ) {
        return {
          direction: candidate.direction,
          yaw: candidate.yaw,
          forward: new THREE.Vector3(candidate.fx, 0, candidate.fz),
          dRow: candidate.dRow,
          dCol: candidate.dCol,
          isOpen: true,
        };
      }
    }
  }

  const fallback = START_FACING_PRIORITY[0];
  return {
    direction: fallback.direction,
    yaw: fallback.yaw,
    forward: new THREE.Vector3(fallback.fx, 0, fallback.fz),
    dRow: fallback.dRow,
    dCol: fallback.dCol,
    isOpen: false,
  };
}

/**
 * Updates a player group's world-space position (and optional Y-axis yaw)
 * without rebuilding geometry or touching maze meshes.
 */
export function positionPlayerAtWorld(
  playerGroup,
  xOrVec,
  yOrYaw = 0,
  z = 0,
  yaw = undefined
) {
  if (!playerGroup || !playerGroup.position) {
    return null;
  }

  let nextX = playerGroup.position.x;
  let nextY = playerGroup.position.y;
  let nextZ = playerGroup.position.z;
  let nextYaw = yaw;

  if (xOrVec && typeof xOrVec === 'object') {
    if (Number.isFinite(xOrVec.x)) nextX = xOrVec.x;
    if (Number.isFinite(xOrVec.y)) nextY = xOrVec.y;
    if (Number.isFinite(xOrVec.z)) nextZ = xOrVec.z;
    if (Number.isFinite(yOrYaw) && yaw === undefined) {
      nextYaw = yOrYaw;
    }
  } else if (
    Number.isFinite(xOrVec) &&
    Number.isFinite(yOrYaw) &&
    Number.isFinite(z)
  ) {
    nextX = xOrVec;
    nextY = yOrYaw;
    nextZ = z;
  } else {
    return null;
  }

  playerGroup.position.set(nextX, nextY, nextZ);
  if (Number.isFinite(nextYaw)) {
    playerGroup.rotation.y = nextYaw;
  }

  return {
    x: playerGroup.position.x,
    y: playerGroup.position.y,
    z: playerGroup.position.z,
  };
}

/**
 * Positions a player group at grid `(row, col)` using canonical `gridToWorld()`.
 */
export function positionPlayerAtGrid(
  playerGroup,
  row,
  col,
  maze,
  options = {}
) {
  if (!playerGroup) return null;

  const worldPos = gridToWorld(row, col, maze);
  if (!worldPos) {
    return null;
  }

  const y = Number.isFinite(options?.y) ? options.y : 0;
  const yaw = Number.isFinite(options?.yaw) ? options.yaw : undefined;

  return positionPlayerAtWorld(playerGroup, worldPos.x, y, worldPos.z, yaw);
}

/**
 * Builds the procedural semi-realistic 3D adult male explorer character (~1.80m tall)
 * grounded at `y = 0.00m` at the boot soles and oriented facing local `-Z`.
 */
export function buildPlayer(options = {}) {
  const config = {
    ...DEFAULT_PLAYER_MODEL_CONFIG,
    ...(options?.config || {}),
  };
  if (options?.qualityPreset) {
    config.qualityPreset = options.qualityPreset;
  }

  const root = new THREE.Group();
  root.name = 'maze-player-root';
  root.visible = options?.visible !== false;

  const createdGeometries = [];
  const createdMaterials = [];
  const trackGeo = (geo) => {
    if (geo) createdGeometries.push(geo);
    return geo;
  };
  const trackGeoDict = (dict) => {
    if (dict && typeof dict === 'object') {
      const vals = Object.values(dict);
      for (let i = 0; i < vals.length; i += 1) {
        trackGeo(vals[i]);
      }
    }
    return dict;
  };

  try {
    const mats = createPlayerMaterials(config);
    retainPlayerTexturePreset(mats.qualityPreset, root);
    for (const [k, v] of Object.entries(mats)) {
      if (k !== 'qualityPreset' && v && typeof v.dispose === 'function') {
        createdMaterials.push(v);
      }
    }

    // Anatomical joint coordinates (world total ~1.77-1.80m, eyes ~1.62m, soles = 0.00m)
    const pelvisY = 0.92;
    const spineOffsetY = 0.05; // world 0.97
    const neckOffsetY = 0.456; // world 1.426
    const headOffsetY = 0.058; // world 1.484 (eyes ~1.620, crown ~1.769)
    const shoulderOffsetX = 0.194;
    const shoulderOffsetY = 0.422; // world 1.392
    const elbowOffsetX = 0.016;
    const elbowOffsetY = -0.28; // world 1.112
    const wristOffsetX = 0.004;
    const wristOffsetY = -0.245; // world 0.867
    const hipOffsetX = 0.094;
    const kneeOffsetY = -0.425; // world 0.495
    const ankleOffsetY = -0.395; // world 0.10 (outsole bottom at -0.10 => world 0.00)

    // Visual-Only Presentation Pivot
    const presentationPivot = new THREE.Group();
    presentationPivot.name = 'maze-player-presentation-pivot';
    presentationPivot.position.set(0, 0, 0);
    root.add(presentationPivot);

    // Pelvis Pivot
    const pelvisPivot = new THREE.Group();
    pelvisPivot.name = 'maze-player-pelvis-pivot';
    pelvisPivot.position.set(0, pelvisY, 0);
    presentationPivot.add(pelvisPivot);

    const pelvisGeo = trackGeoDict(getPooledPlayerPelvisGeometries());
    const pelvisTrousersMesh = createPartMesh(
      'maze-player-pelvis-trousers',
      pelvisGeo.trousers,
      mats.trousers,
      { presentationPart: 'pelvis' }
    );
    const beltMesh = createPartMesh(
      'maze-player-belt',
      pelvisGeo.belt,
      mats.boots,
      { presentationPart: 'pelvis' }
    );
    const beltBuckleMesh = createPartMesh(
      'maze-player-belt-buckle',
      pelvisGeo.hardware,
      mats.hardware,
      { presentationPart: 'pelvis', skipShadowCast: true }
    );
    pelvisPivot.add(pelvisTrousersMesh, beltMesh, beltBuckleMesh);

    // Spine / Upper Body Pivot
    const spinePivot = new THREE.Group();
    spinePivot.name = 'maze-player-spine-pivot';
    spinePivot.position.set(0, spineOffsetY, 0);
    pelvisPivot.add(spinePivot);

    const torsoGeo = trackGeoDict(getPooledPlayerTorsoGeometries());
    const torsoJacketMesh = createPartMesh(
      'maze-player-torso-jacket',
      torsoGeo.jacket,
      mats.jacket,
      { presentationPart: 'torso' }
    );
    const backpackRearMesh = createPartMesh(
      'maze-player-backpack',
      torsoGeo.backpack,
      mats.backpack,
      { presentationPart: 'rearBackpack', isRearBackpack: true }
    );
    const frontHarnessMesh = createPartMesh(
      'maze-player-backpack-harness-front',
      torsoGeo.frontHarness,
      mats.backpack,
      { presentationPart: 'frontHarness' }
    );
    const torsoHardwareMesh = createPartMesh(
      'maze-player-torso-hardware',
      torsoGeo.hardware,
      mats.hardware,
      { presentationPart: 'torso', skipShadowCast: true }
    );
    const backpackRearHardwareMesh = createPartMesh(
      'maze-player-backpack-hardware',
      torsoGeo.backpackHardware,
      mats.hardware,
      { presentationPart: 'rearBackpack', isRearBackpack: true, skipShadowCast: true }
    );
    spinePivot.add(
      torsoJacketMesh,
      backpackRearMesh,
      frontHarnessMesh,
      torsoHardwareMesh,
      backpackRearHardwareMesh
    );

    // Neck & Head Pivots
    const neckPivot = new THREE.Group();
    neckPivot.name = 'maze-player-neck-pivot';
    neckPivot.position.set(0, neckOffsetY, -0.005);
    spinePivot.add(neckPivot);

    const neckMesh = createPartMesh(
      'maze-player-neck',
      trackGeo(getPooledPlayerNeckGeometry()),
      mats.skin,
      { presentationPart: 'neck', isHeadOrNeck: true }
    );
    neckPivot.add(neckMesh);

    const headPivot = new THREE.Group();
    headPivot.name = 'maze-player-head-pivot';
    headPivot.position.set(0, headOffsetY, -0.005);
    neckPivot.add(headPivot);

    const headGeo = trackGeoDict(
      getPooledPlayerHeadGeometries(
        PLAYER_PALETTE.skin,
        PLAYER_PALETTE.lips,
        PLAYER_PALETTE.eyesSclera,
        PLAYER_PALETTE.eyesIris
      )
    );
    const headSkinMesh = createPartMesh(
      'maze-player-head-skin',
      headGeo.skin,
      mats.skin,
      { presentationPart: 'head', isHeadOrNeck: true }
    );
    const hairMesh = createPartMesh(
      'maze-player-hair',
      headGeo.hair,
      mats.hair,
      { presentationPart: 'head', isHeadOrNeck: true }
    );
    const eyesMesh = createPartMesh(
      'maze-player-eyes',
      headGeo.eyes,
      mats.eyes,
      { presentationPart: 'head', isHeadOrNeck: true, skipShadowCast: true }
    );
    headPivot.add(headSkinMesh, hairMesh, eyesMesh);

    // Articulated Arms (Shoulder -> Elbow -> Wrist)
    const armSideConfigs = [
      { tag: 'left', sign: -1 },
      { tag: 'right', sign: 1 },
    ];
    const shoulderPivots = { left: null, right: null };
    const elbowPivots = { left: null, right: null };
    const wristPivots = { left: null, right: null };
    const leftArmMeshes = [];
    const rightArmMeshes = [];

    for (let i = 0; i < armSideConfigs.length; i += 1) {
      const { tag, sign } = armSideConfigs[i];
      const armGeo = trackGeoDict(getPooledPlayerArmGeometries(sign));
      const armList = tag === 'left' ? leftArmMeshes : rightArmMeshes;

      const shoulderPivot = new THREE.Group();
      shoulderPivot.name = `maze-player-shoulder-pivot-${tag}`;
      shoulderPivot.position.set(sign * shoulderOffsetX, shoulderOffsetY, 0);
      spinePivot.add(shoulderPivot);
      shoulderPivots[tag] = shoulderPivot;

      const upperArmMesh = createPartMesh(
        `maze-player-upper-arm-${tag}`,
        armGeo.upperArm,
        mats.jacket,
        { presentationPart: 'arm', isArm: true, armSide: tag }
      );
      shoulderPivot.add(upperArmMesh);
      armList.push(upperArmMesh);

      const elbowPivot = new THREE.Group();
      elbowPivot.name = `maze-player-elbow-pivot-${tag}`;
      elbowPivot.position.set(sign * elbowOffsetX, elbowOffsetY, 0.005);
      shoulderPivot.add(elbowPivot);
      elbowPivots[tag] = elbowPivot;

      const forearmMesh = createPartMesh(
        `maze-player-forearm-${tag}`,
        armGeo.forearm,
        mats.jacket,
        { presentationPart: 'arm', isArm: true, armSide: tag }
      );
      elbowPivot.add(forearmMesh);
      armList.push(forearmMesh);

      const wristPivot = new THREE.Group();
      wristPivot.name = `maze-player-wrist-pivot-${tag}`;
      wristPivot.position.set(sign * wristOffsetX, wristOffsetY, -0.005);
      elbowPivot.add(wristPivot);
      wristPivots[tag] = wristPivot;

      const handMesh = createPartMesh(
        `maze-player-hand-${tag}`,
        armGeo.hand,
        mats.gloves,
        { presentationPart: 'arm', isArm: true, armSide: tag }
      );
      wristPivot.add(handMesh);
      armList.push(handMesh);
    }

    // Physical third-person weapon socket on right wrist (mutual-exclusion managed by NativeSceneSession)
    const rightWeaponSocket = new THREE.Group();
    rightWeaponSocket.name = 'player-right-weapon-socket';
    rightWeaponSocket.position.set(
      WEAPON_RIGHT_WRIST_SOCKET_POS.x,
      WEAPON_RIGHT_WRIST_SOCKET_POS.y,
      WEAPON_RIGHT_WRIST_SOCKET_POS.z
    );
    rightWeaponSocket.rotation.set(
      WEAPON_RIGHT_WRIST_SOCKET_ROT.x,
      WEAPON_RIGHT_WRIST_SOCKET_ROT.y,
      WEAPON_RIGHT_WRIST_SOCKET_ROT.z
    );
    rightWeaponSocket.visible = false;
    wristPivots.right.add(rightWeaponSocket);

    const tpFlareGun = buildFlareGun({
      namePrefix: 'tp-flare-gun',
      castShadow: false,
      receiveShadow: true,
      chamberShellVisible: true,
      qualityPreset: mats.qualityPreset,
    });
    const tpWeaponMeshes = [];
    tpFlareGun.root.traverse((node) => {
      if (node && node.isMesh) {
        node.castShadow = false;
        node.receiveShadow = true;
        node.userData = {
          ...(node.userData || {}),
          presentationPart: 'weapon',
          isTpWeapon: true,
          baseCastShadow: false,
          baseVisible: true,
        };
        tpWeaponMeshes.push(node);
      }
    });
    rightWeaponSocket.add(tpFlareGun.root);

    // Articulated Legs (Hip -> Knee -> Ankle)
    const legSideConfigs = [
      { tag: 'left', sign: -1 },
      { tag: 'right', sign: 1 },
    ];
    const hipPivots = { left: null, right: null };
    const kneePivots = { left: null, right: null };
    const anklePivots = { left: null, right: null };
    const lowerBodyMeshes = [pelvisTrousersMesh, beltMesh, beltBuckleMesh];

    for (let i = 0; i < legSideConfigs.length; i += 1) {
      const { tag, sign } = legSideConfigs[i];
      const legGeo = trackGeoDict(getPooledPlayerLegGeometries(sign));

      const hipPivot = new THREE.Group();
      hipPivot.name = `maze-player-hip-pivot-${tag}`;
      hipPivot.position.set(sign * hipOffsetX, 0, 0);
      pelvisPivot.add(hipPivot);
      hipPivots[tag] = hipPivot;

      const thighMesh = createPartMesh(
        `maze-player-thigh-${tag}`,
        legGeo.thigh,
        mats.trousers,
        { presentationPart: 'leg' }
      );
      hipPivot.add(thighMesh);
      lowerBodyMeshes.push(thighMesh);

      const kneePivot = new THREE.Group();
      kneePivot.name = `maze-player-knee-pivot-${tag}`;
      kneePivot.position.set(0, kneeOffsetY, 0);
      hipPivot.add(kneePivot);
      kneePivots[tag] = kneePivot;

      const shinMesh = createPartMesh(
        `maze-player-shin-${tag}`,
        legGeo.shin,
        mats.trousers,
        { presentationPart: 'leg' }
      );
      kneePivot.add(shinMesh);
      lowerBodyMeshes.push(shinMesh);

      const anklePivot = new THREE.Group();
      anklePivot.name = `maze-player-ankle-pivot-${tag}`;
      anklePivot.position.set(0, ankleOffsetY, 0);
      kneePivot.add(anklePivot);
      anklePivots[tag] = anklePivot;

      const bootMesh = createPartMesh(
        `maze-player-boot-${tag}`,
        legGeo.boot,
        mats.boots,
        { presentationPart: 'boot' }
      );
      const bootHardwareMesh = createPartMesh(
        `maze-player-boot-hardware-${tag}`,
        legGeo.hardware,
        mats.hardware,
        { presentationPart: 'boot', skipShadowCast: true }
      );
      anklePivot.add(bootMesh, bootHardwareMesh);
      lowerBodyMeshes.push(bootMesh, bootHardwareMesh);
    }

    // Initial placement: explicit world override > maze grid spawn > origin
    let resolvedOrientation = null;
    if (options?.position) {
      positionPlayerAtWorld(root, options.position, options.yaw);
    } else {
      const targetCell = options?.spawnCell || options?.maze?.start || null;
      if (options?.maze && targetCell) {
        resolvedOrientation = resolvePlayerStartOrientation(
          options.maze,
          targetCell
        );
        const resolvedYaw = Number.isFinite(options?.yaw)
          ? options.yaw
          : resolvedOrientation.yaw;
        positionPlayerAtGrid(root, targetCell.row, targetCell.col, options.maze, {
          y: Number.isFinite(options?.y) ? options.y : 0,
          yaw: resolvedYaw,
        });
      } else if (Number.isFinite(options?.yaw)) {
        root.rotation.y = options.yaw;
      }
    }

    const allMeshes = [];
    root.traverse((node) => {
      if (node.isMesh && !node.userData?.isTpWeapon) {
        const shouldCastShadow = !node.userData?.skipShadowCast;
        node.castShadow = shouldCastShadow;
        node.receiveShadow = true;
        node.userData = {
          ...(node.userData || {}),
          baseCastShadow: shouldCastShadow,
          baseVisible: node.visible,
        };
        allMeshes.push(node);
      }
    });
    const meshCount = allMeshes.length + tpWeaponMeshes.length;

    const headMeshes = [headSkinMesh, hairMesh, eyesMesh];
    const neckMeshes = [neckMesh];
    const headAndNeckMeshes = [neckMesh, ...headMeshes];
    const rearBackpackMeshes = [backpackRearMesh, backpackRearHardwareMesh];
    const armMeshes = [...leftArmMeshes, ...rightArmMeshes];
    const torsoMeshes = [torsoJacketMesh, torsoHardwareMesh, frontHarnessMesh];
    const embodiedBodyMeshes = [
      ...torsoMeshes,
      ...lowerBodyMeshes,
      ...armMeshes,
    ];

    root.userData = {
      isPlayerModel: true,
      isDisposed: false,
      height: config.height,
      eyeHeight: config.eyeHeight,
      radius: config.radius,
      meshCount,
      mazeId: options?.maze?.id || null,
      qualityPreset: mats.qualityPreset,
      startOrientation: resolvedOrientation
        ? {
            direction: resolvedOrientation.direction,
            yaw: resolvedOrientation.yaw,
            dRow: resolvedOrientation.dRow,
            dCol: resolvedOrientation.dCol,
            isOpen: resolvedOrientation.isOpen,
          }
        : null,
      materials: mats,
      rig: {
        // Visual-only presentation offset pivot
        presentationPivot,
        // Full 16-pivot anatomical rig
        pelvisPivot,
        spinePivot,
        neckPivot,
        headPivot,
        leftShoulderPivot: shoulderPivots.left,
        leftElbowPivot: elbowPivots.left,
        leftWristPivot: wristPivots.left,
        rightShoulderPivot: shoulderPivots.right,
        rightElbowPivot: elbowPivots.right,
        rightWristPivot: wristPivots.right,
        rightWeaponSocket,
        flareGun: tpFlareGun,
        leftHipPivot: hipPivots.left,
        leftKneePivot: kneePivots.left,
        leftAnklePivot: anklePivots.left,
        rightHipPivot: hipPivots.right,
        rightKneePivot: kneePivots.right,
        rightAnklePivot: anklePivots.right,
        // Explicit mesh references for first-person / third-person visibility modes
        torsoJacketMesh,
        torsoHardwareMesh,
        frontHarnessMesh,
        backpackRearMesh,
        backpackRearHardwareMesh,
        rearBackpackMeshes,
        neckMesh,
        neckMeshes,
        headMeshes,
        headAndNeckMeshes,
        leftArmMeshes,
        rightArmMeshes,
        armMeshes,
        tpWeaponMeshes,
        torsoMeshes,
        lowerBodyMeshes,
        embodiedBodyMeshes,
        allMeshes,
        // Legacy rig aliases for PlayerAnimator compatibility
        upperBodyPivot: spinePivot,
        leftLegPivot: hipPivots.left,
        rightLegPivot: hipPivots.right,
        leftArmPivot: shoulderPivots.left,
        rightArmPivot: shoulderPivots.right,
        restPose: {
          pelvisY,
          upperBodyY: spineOffsetY,
          spineY: spineOffsetY,
          neckY: neckOffsetY,
          headPivotY: headOffsetY,
          leftLegY: 0,
          rightLegY: 0,
          leftKneeY: kneeOffsetY,
          rightKneeY: kneeOffsetY,
          leftAnkleY: ankleOffsetY,
          rightAnkleY: ankleOffsetY,
          leftShoulderY: shoulderOffsetY,
          rightShoulderY: shoulderOffsetY,
          leftElbowY: elbowOffsetY,
          rightElbowY: elbowOffsetY,
          leftWristY: wristOffsetY,
          rightWristY: wristOffsetY,
        },
      },
    };

    return root;
  } catch (error) {
    try {
      root.traverse?.((node) => {
        if (node?.userData?.isFlareGun && typeof node.userData?.flareGun?.dispose === 'function') {
          node.userData.flareGun.dispose();
        }
      });
    } catch {
      // Ignore partial flare-gun teardown errors.
    }
    releasePlayerTexturePreset(root);
    for (let i = 0; i < createdGeometries.length; i += 1) {
      const geo = createdGeometries[i];
      if (geo && !isSharedResource(geo)) {
        geo.dispose?.();
      }
    }
    for (let i = 0; i < createdMaterials.length; i += 1) {
      const mat = createdMaterials[i];
      if (mat && !isSharedResource(mat)) {
        mat.dispose?.();
      }
    }
    root.clear?.();
    throw error;
  }
}

/**
 * Rebinds a live player model's procedural DataTextures (`map`, `bumpMap`,
 * `roughnessMap`) to match the active graphics quality preset
 * (`performance`: 64px, `balanced`: 128px, `high`: 256px) in-place without
 * rebuilding character geometry or leaking materials.
 */
export function syncPlayerQuality(
  playerGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (
    !playerGroup ||
    typeof playerGroup !== 'object' ||
    playerGroup.userData?.isDisposed
  ) {
    return null;
  }

  const nextPreset = resolvePlayerTextureQualityPreset(qualityPreset);
  const prevPreset = playerGroup.userData?.qualityPreset || null;
  const textures = getPlayerTextureSet({ qualityPreset: nextPreset });
  const flags = getPresetMaterialFlags(nextPreset);
  const useLambert = nextPreset === 'performance';

  retainPlayerTexturePreset(nextPreset, playerGroup);
  if (prevPreset && prevPreset !== nextPreset) {
    releasePlayerTexturePreset(playerGroup, prevPreset);
  }

  applyMaterialTierToObject3D(playerGroup, useLambert);
  playerGroup.userData?.rig?.flareGun?.syncQualityPreset?.(nextPreset);

  const seenMats = new Set();
  const syncMaterial = (mat) => {
    if (!mat || seenMats.has(mat)) return;
    seenMats.add(mat);

    const spec = mat.userData?.materialKey
      ? PLAYER_MATERIAL_SPECS[mat.userData.materialKey]
      : null;
    const texKey = mat.userData?.textureKey || spec?.textureKey || null;
    if (!texKey || !textures[texKey]) return;

    const bundle = textures[texKey];
    const baseBumpScale = mat.userData?.baseBumpScale ?? spec?.bumpScale ?? 0;
    const supportsDetail = !mat.isMeshLambertMaterial;
    const targetBump =
      supportsDetail && flags.enableBumpMap && baseBumpScale > 0
        ? bundle.bumpMap
        : null;
    const targetRoughness =
      supportsDetail && flags.enableRoughnessMap ? bundle.roughnessMap : null;

    let defineChanged = false;
    if (mat.map !== bundle.map) {
      if (Boolean(mat.map) !== Boolean(bundle.map)) {
        defineChanged = true;
      }
      mat.map = bundle.map;
    }
    if ('bumpMap' in mat && mat.bumpMap !== targetBump) {
      if (Boolean(mat.bumpMap) !== Boolean(targetBump)) {
        defineChanged = true;
      }
      mat.bumpMap = targetBump;
      mat.bumpScale = targetBump ? baseBumpScale : 0;
    }
    if ('roughnessMap' in mat && mat.roughnessMap !== targetRoughness) {
      if (Boolean(mat.roughnessMap) !== Boolean(targetRoughness)) {
        defineChanged = true;
      }
      mat.roughnessMap = targetRoughness;
    }
    if (defineChanged) {
      mat.needsUpdate = true;
    }
  };

  const udMats = playerGroup.userData?.materials;
  if (udMats && typeof udMats === 'object') {
    for (const [k, m] of Object.entries(udMats)) {
      if (k === 'qualityPreset') continue;
      const tieredMat = getMaterialForQualityTier(m, useLambert);
      udMats[k] = tieredMat;
      syncMaterial(tieredMat);
    }
    udMats.qualityPreset = nextPreset;
  }

  if (typeof playerGroup.traverse === 'function') {
    playerGroup.traverse((node) => {
      if (!node?.material) return;
      if (Array.isArray(node.material)) {
        for (let i = 0; i < node.material.length; i += 1) {
          syncMaterial(node.material[i]);
        }
      } else {
        syncMaterial(node.material);
      }
    });
  }

  if (!playerGroup.userData || typeof playerGroup.userData !== 'object') {
    playerGroup.userData = {};
  }
  playerGroup.userData.qualityPreset = nextPreset;
  return textures;
}

/**
 * Safely and idempotently disposes all unique geometries, materials, and
 * non-shared textures owned by a player model group, releases its pooled
 * texture preset ownership, clears child pivots, and detaches it from its
 * parent scene.
 */
export function disposePlayer(playerGroup) {
  if (!playerGroup || typeof playerGroup !== 'object') return false;

  try {
    playerGroup.userData?.rig?.flareGun?.dispose?.();
  } catch {
    // Ignore teardown errors on lost GL contexts.
  }

  const disposedGeometries = new Set();
  const disposedMaterials = new Set();
  const disposedTextures = new Set();
  const groupsToClear = [];

  const disposeMaterialSafe = (mat) => {
    if (!mat) return;
    if (Array.isArray(mat)) {
      for (let i = 0; i < mat.length; i += 1) {
        disposeMaterialSafe(mat[i]);
      }
      return;
    }
    if (typeof mat !== 'object') return;
    for (let i = 0; i < MATERIAL_TEXTURE_KEYS.length; i += 1) {
      const tex = mat[MATERIAL_TEXTURE_KEYS[i]];
      if (
        tex &&
        !isSharedResource(tex) &&
        !disposedTextures.has(tex) &&
        typeof tex.dispose === 'function'
      ) {
        disposedTextures.add(tex);
        try {
          tex.dispose();
        } catch {
          // Ignore teardown errors on lost GL contexts.
        }
      }
    }
    if (!isSharedResource(mat) && !disposedMaterials.has(mat)) {
      disposedMaterials.add(mat);
      disposeMaterialWithTierPeer(mat);
    }
  };

  const visitNode = (node) => {
    if (!node || typeof node !== 'object') return;
    if (
      node.geometry &&
      !isSharedResource(node.geometry) &&
      !disposedGeometries.has(node.geometry)
    ) {
      disposedGeometries.add(node.geometry);
      if (typeof node.geometry.dispose === 'function') {
        try {
          node.geometry.dispose();
        } catch {
          // Ignore teardown errors on lost GL contexts.
        }
      }
    }

    if (node.material) {
      disposeMaterialSafe(node.material);
    }

    if (node !== playerGroup) {
      if (typeof node.dispose === 'function') {
        try {
          node.dispose();
        } catch {
          // Ignore teardown errors on lost GL contexts.
        }
      }
      if (typeof node.clear === 'function') {
        groupsToClear.push(node);
      }
    }
  };

  if (typeof playerGroup.traverse === 'function') {
    playerGroup.traverse(visitNode);
  } else {
    visitNode(playerGroup);
    if (Array.isArray(playerGroup.children)) {
      for (let i = 0; i < playerGroup.children.length; i += 1) {
        visitNode(playerGroup.children[i]);
      }
    }
  }

  const udMats = playerGroup.userData?.materials;
  if (udMats && typeof udMats === 'object') {
    for (const [k, m] of Object.entries(udMats)) {
      if (k !== 'qualityPreset') {
        disposeMaterialSafe(m);
      }
    }
  }

  for (let i = groupsToClear.length - 1; i >= 0; i -= 1) {
    groupsToClear[i]?.clear?.();
  }

  releasePlayerTexturePreset(playerGroup);

  if (playerGroup.parent && typeof playerGroup.parent.remove === 'function') {
    playerGroup.parent.remove(playerGroup);
  }
  playerGroup.clear?.();

  if (playerGroup.userData && typeof playerGroup.userData === 'object') {
    playerGroup.userData.rig = null;
    playerGroup.userData.materials = null;
    playerGroup.userData.isDisposed = true;
  }

  return true;
}
