import * as THREE from 'three';
import { ENEMY_TYPES, normalizeEnemyType } from '../generation/enemyPlacement.js';
import { gridToWorld } from '../world/worldCoords.js';
import { DEFAULT_RENDER_QUALITY_PRESET, RENDER_QUALITY_PRESETS } from './renderConfig.js';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources.js';

/**
 * Procedural 3D enemy character rig builders for THE ABYSS Android.
 *
 * Builds articulated Wraith, Phantom, and Revenant horror rigs using mobile-safe
 * Three.js primitive geometries + createTieredMaterial (zero external models,
 * zero CanvasTexture, zero onBeforeCompile, zero shadow maps).
 *
 * Joint hierarchy preserves the exact pivot names expected by EnemyAgent.js
 * locomotion/attack/incapacitation tracks and highContrastOutlines.js.
 */

let sharedGeos = null;

function makeSharedGeo(geo) {
  return markSharedResource(geo);
}

function getSharedGeos() {
  if (sharedGeos) return sharedGeos;

  sharedGeos = {
    unitBox: makeSharedGeo(new THREE.BoxGeometry(1, 1, 1)),
    cyl8: makeSharedGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
    taperCyl8: makeSharedGeo(new THREE.CylinderGeometry(0.36, 0.56, 1, 8)),
    cone8: makeSharedGeo(new THREE.ConeGeometry(0.5, 1, 8)),
    sphere10: makeSharedGeo(new THREE.SphereGeometry(0.5, 10, 8)),
    octahedron: makeSharedGeo(new THREE.OctahedronGeometry(0.5, 0)),
    ring12: makeSharedGeo(new THREE.TorusGeometry(0.5, 0.04, 6, 16)),
  };

  return sharedGeos;
}

registerSharedPoolClearer(() => {
  if (!sharedGeos) return;
  for (const geo of Object.values(sharedGeos)) {
    try {
      geo?.dispose?.();
    } catch {
      // Guard teardown against already-lost GL contexts.
    }
  }
  sharedGeos = null;
});

function useLambertForPreset(qualityPreset) {
  const key = qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
  return RENDER_QUALITY_PRESETS[key]?.materials === 'lambert';
}

const ARCHETYPE_PALETTES = Object.freeze({
  [ENEMY_TYPES.WRAITH]: Object.freeze({
    body: 0x1a1824,
    robe: 0x100f18,
    bone: 0x5c5868,
    eyeIdle: 0xe63946,
    eyeChase: 0xff2a3c,
    eyeAlert: 0xff8c42,
    coreIdle: 0x8b1e3f,
    sensorColor: 0xff3048,
    hipHeight: 1.08,
    scale: 1.0,
  }),
  [ENEMY_TYPES.PHANTOM]: Object.freeze({
    body: 0x222933,
    robe: 0x161b22,
    bone: 0x737e8c,
    eyeIdle: 0x56cfe1,
    eyeChase: 0xff3b5c,
    eyeAlert: 0xf4a261,
    coreIdle: 0x2ec4b6,
    sensorColor: 0x64dfdf,
    hipHeight: 0.948,
    scale: 0.96,
  }),
  [ENEMY_TYPES.REVENANT]: Object.freeze({
    body: 0x24161a,
    robe: 0x140b0e,
    bone: 0x6a5559,
    eyeIdle: 0xff4d4d,
    eyeChase: 0xff1e2d,
    eyeAlert: 0xff9f1c,
    coreIdle: 0xb5172e,
    sensorColor: 0xff2838,
    hipHeight: 1.05,
    scale: 1.08,
  }),
});

function addPart(parent, geo, mat, { pos = null, rot = null, scale = null, name = '' } = {}) {
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
  parent.add(mesh);
  return mesh;
}

function buildSpectralRingGroup(geo, mat, radius, count, yBase, seedOffset) {
  const group = new THREE.Group();
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + seedOffset;
    const mote = new THREE.Mesh(geo, mat);
    mote.castShadow = false;
    mote.receiveShadow = false;
    const r = radius * (0.86 + ((i * 37) % 10) * 0.025);
    const y = yBase + (((i * 53) % 10) - 5) * 0.11;
    mote.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    const s = 0.045 + ((i * 19) % 4) * 0.014;
    mote.scale.set(s, s * 1.4, s);
    group.add(mote);
  }
  return group;
}

function buildArmChain(geos, boneMat, darkMat, clawMat, sideSign, config) {
  const { upperLen, forearmLen, limbThick, shoulderX, shoulderY, clawLen } = config;
  const sideLabel = sideSign < 0 ? 'left' : 'right';

  const armPivot = new THREE.Group();
  armPivot.name = `${sideLabel}-arm-pivot`;
  armPivot.position.set(shoulderX * sideSign, shoulderY, 0);

  addPart(armPivot, geos.sphere10, darkMat, {
    scale: [limbThick * 1.35, limbThick * 1.35, limbThick * 1.35],
    name: `${sideLabel}-shoulder`,
  });
  addPart(armPivot, geos.cyl8, darkMat, {
    pos: [0, -upperLen * 0.5, 0],
    scale: [limbThick, upperLen, limbThick],
    name: `${sideLabel}-upper-arm`,
  });

  const elbowPivot = new THREE.Group();
  elbowPivot.name = `${sideLabel}-elbow-pivot`;
  elbowPivot.position.set(0, -upperLen, 0);
  armPivot.add(elbowPivot);

  addPart(elbowPivot, geos.cyl8, boneMat, {
    pos: [0, -forearmLen * 0.5, 0],
    scale: [limbThick * 0.85, forearmLen, limbThick * 0.85],
    name: `${sideLabel}-forearm`,
  });

  const wristPivot = new THREE.Group();
  wristPivot.name = `${sideLabel}-wrist-pivot`;
  wristPivot.position.set(0, -forearmLen, 0);
  elbowPivot.add(wristPivot);

  addPart(wristPivot, geos.unitBox, boneMat, {
    pos: [0, -0.05, 0],
    scale: [limbThick * 0.9, 0.1, limbThick * 0.6],
    name: `${sideLabel}-hand`,
  });

  for (let c = -1; c <= 1; c += 1) {
    addPart(wristPivot, geos.cone8, clawMat, {
      pos: [c * 0.024, -0.09 - clawLen * 0.45, -0.025],
      rot: [Math.PI + 0.16, 0, c * 0.08],
      scale: [0.022, clawLen, 0.022],
      name: `${sideLabel}-claw-${c + 1}`,
    });
  }

  return { armPivot, elbowPivot, wristPivot };
}

function buildLegChain(geos, robeMat, boneMat, sideSign, config) {
  const { hipY, hipX, thighLen, shinLen, thick, isFloatingTrail } = config;
  const sideLabel = sideSign < 0 ? 'left' : 'right';

  const legPivot = new THREE.Group();
  legPivot.name = `${sideLabel}-leg-pivot`;
  legPivot.position.set(hipX * sideSign, hipY, 0);

  const kneePivot = new THREE.Group();
  kneePivot.name = `${sideLabel}-knee-pivot`;

  if (isFloatingTrail) {
    addPart(legPivot, geos.taperCyl8, robeMat, {
      pos: [0, -thighLen * 0.5, 0.02],
      scale: [thick * 1.1, thighLen, thick * 1.1],
      name: `${sideLabel}-wisp-upper`,
    });
    kneePivot.position.set(0, -thighLen, 0);
    legPivot.add(kneePivot);
    addPart(kneePivot, geos.cone8, robeMat, {
      pos: [0, -shinLen * 0.45, 0.04],
      rot: [Math.PI, 0, 0],
      scale: [thick * 0.85, shinLen, thick * 0.85],
      name: `${sideLabel}-wisp-tail`,
    });
  } else {
    addPart(legPivot, geos.cyl8, robeMat, {
      pos: [0, -thighLen * 0.5, 0],
      scale: [thick, thighLen, thick],
      name: `${sideLabel}-thigh`,
    });
    kneePivot.position.set(0, -thighLen, 0);
    legPivot.add(kneePivot);
    addPart(kneePivot, geos.cyl8, boneMat, {
      pos: [0, -shinLen * 0.5, 0],
      scale: [thick * 0.78, shinLen, thick * 0.78],
      name: `${sideLabel}-shin`,
    });
    addPart(kneePivot, geos.unitBox, robeMat, {
      pos: [0, -shinLen + 0.04, -0.04],
      scale: [thick * 0.9, 0.08, 0.22],
      name: `${sideLabel}-foot`,
    });
  }

  return { legPivot, kneePivot };
}

export function buildEnemy({
  id = 'wraith-1',
  type = ENEMY_TYPES.WRAITH,
  maze = null,
  spawnCell = null,
  position = null,
  yaw = 0,
  sensorLightEnabled = true,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  config = null,
} = {}) {
  const enemyType = normalizeEnemyType(type);
  const palette = ARCHETYPE_PALETTES[enemyType] || ARCHETYPE_PALETTES[ENEMY_TYPES.WRAITH];
  const geos = getSharedGeos();
  const useLambert = useLambertForPreset(qualityPreset);
  const scaleFactor = Number.isFinite(config?.scale) ? config.scale : palette.scale;
  const hipHeight = palette.hipHeight;

  const root = new THREE.Group();
  root.name = `enemy-${enemyType}-${id}`;

  const scaleGroup = new THREE.Group();
  scaleGroup.name = 'enemy-scale-group';
  scaleGroup.scale.setScalar(scaleFactor);
  root.add(scaleGroup);

  const bodyMat = createTieredMaterial(
    {
      color: palette.body,
      roughness: 0.78,
      metalness: 0.14,
    },
    { useLambert, lambertColorLift: 0.04 }
  );
  const robeMat = createTieredMaterial(
    {
      color: palette.robe,
      roughness: 0.9,
      metalness: 0.06,
      transparent: enemyType !== ENEMY_TYPES.PHANTOM,
      opacity: enemyType === ENEMY_TYPES.PHANTOM ? 1.0 : 0.94,
    },
    { useLambert, lambertColorLift: 0.03 }
  );
  const boneMat = createTieredMaterial(
    {
      color: palette.bone,
      roughness: 0.62,
      metalness: 0.22,
    },
    { useLambert, lambertColorLift: 0.04 }
  );
  const eyeMat = createTieredMaterial(
    {
      color: palette.eyeIdle,
      emissive: palette.eyeIdle,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.05,
    },
    { useLambert, lambertColorLift: 0.08 }
  );
  const coreMat = createTieredMaterial(
    {
      color: palette.coreIdle,
      emissive: palette.coreIdle,
      emissiveIntensity: 1.15,
      roughness: 0.3,
      metalness: 0.1,
    },
    { useLambert, lambertColorLift: 0.06 }
  );
  const clawMat = createTieredMaterial(
    {
      color: 0x3b353c,
      emissive: palette.coreIdle,
      emissiveIntensity: 0.25,
      roughness: 0.45,
      metalness: 0.38,
    },
    { useLambert, lambertColorLift: 0.04 }
  );
  const particleMat = new THREE.MeshBasicMaterial({
    color: palette.eyeIdle,
    transparent: true,
    opacity: 0.75,
  });
  const revealRingMat = new THREE.MeshBasicMaterial({
    color: 0x4deeea,
    transparent: true,
    opacity: 0.85,
  });

  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.name = 'upper-body-pivot';
  upperBodyPivot.position.set(0, hipHeight, 0);
  scaleGroup.add(upperBodyPivot);

  const isPhantom = enemyType === ENEMY_TYPES.PHANTOM;
  const isRevenant = enemyType === ENEMY_TYPES.REVENANT;

  // Lower drape / shroud
  const lowerRobePivot = new THREE.Group();
  lowerRobePivot.name = 'lower-robe-pivot';
  lowerRobePivot.position.set(0, -0.04, 0);
  upperBodyPivot.add(lowerRobePivot);

  if (!isPhantom) {
    addPart(lowerRobePivot, geos.taperCyl8, robeMat, {
      pos: [0, -0.44, 0.02],
      scale: [isRevenant ? 0.56 : 0.48, 0.88, isRevenant ? 0.48 : 0.44],
      name: 'lower-robe',
    });
  }

  let shroudPivot = null;
  let particleInner = null;
  let particleOuter = null;
  const particleUniforms = {
    uTime: { value: 0 },
    uMotionScale: { value: 1 },
    uAlertBoost: { value: 0 },
  };

  if (isRevenant) {
    shroudPivot = new THREE.Group();
    shroudPivot.name = 'revenant-shroud-pivot';
    shroudPivot.position.set(0, 0.25, 0);
    upperBodyPivot.add(shroudPivot);

    addPart(shroudPivot, geos.taperCyl8, robeMat, {
      pos: [0, 0.05, 0.04],
      scale: [0.84, 0.92, 0.62],
      name: 'revenant-shroud-mantle',
    });
    addPart(shroudPivot, geos.unitBox, boneMat, {
      pos: [-0.3, 0.34, 0.01],
      rot: [0, 0, 0.24],
      scale: [0.24, 0.1, 0.32],
      name: 'revenant-pauldron-l',
    });
    addPart(shroudPivot, geos.unitBox, boneMat, {
      pos: [0.3, 0.34, 0.01],
      rot: [0, 0, -0.24],
      scale: [0.24, 0.1, 0.32],
      name: 'revenant-pauldron-r',
    });

    particleInner = buildSpectralRingGroup(geos.octahedron, particleMat, 0.52, 8, 1.1, 0);
    particleInner.name = 'revenant-particles-inner';
    scaleGroup.add(particleInner);

    particleOuter = buildSpectralRingGroup(geos.octahedron, particleMat, 0.78, 10, 1.05, 0.4);
    particleOuter.name = 'revenant-particles-outer';
    scaleGroup.add(particleOuter);
  }

  // Torso + ribs + core
  const torsoHeight = isRevenant ? 0.64 : isPhantom ? 0.52 : 0.56;
  const torsoWidth = isRevenant ? 0.44 : isPhantom ? 0.32 : 0.34;
  addPart(upperBodyPivot, geos.taperCyl8, bodyMat, {
    pos: [0, torsoHeight * 0.48, 0],
    scale: [torsoWidth * 1.15, torsoHeight, torsoWidth * 0.85],
    name: 'torso-core',
  });
  addPart(upperBodyPivot, geos.sphere10, coreMat, {
    pos: [0, torsoHeight * 0.55, -torsoWidth * 0.26],
    scale: [0.14, 0.18, 0.1],
    name: 'chest-core-ember',
  });
  // Rib / spine ridges
  for (let r = 0; r < 3; r += 1) {
    addPart(upperBodyPivot, geos.unitBox, boneMat, {
      pos: [0, 0.22 + r * 0.11, -torsoWidth * 0.22],
      scale: [torsoWidth * 0.92 - r * 0.02, 0.036, 0.14],
      name: `torso-rib-${r}`,
    });
  }

  // Neck & Head
  const neckPivot = new THREE.Group();
  neckPivot.name = 'neck-pivot';
  neckPivot.position.set(0, torsoHeight + 0.02, -0.02);
  upperBodyPivot.add(neckPivot);

  addPart(neckPivot, geos.cyl8, boneMat, {
    pos: [0, 0.07, 0],
    scale: [0.11, 0.14, 0.11],
    name: 'neck',
  });

  const headPivot = new THREE.Group();
  headPivot.name = 'head-pivot';
  headPivot.position.set(0, 0.13, -0.01);
  neckPivot.add(headPivot);

  addPart(headPivot, geos.sphere10, boneMat, {
    pos: [0, 0.11, 0],
    scale: [isRevenant ? 0.27 : 0.23, isRevenant ? 0.32 : 0.28, 0.25],
    name: 'skull',
  });
  addPart(headPivot, geos.unitBox, bodyMat, {
    pos: [0, 0.03, -0.04],
    scale: [0.14, 0.09, 0.15],
    name: 'jaw',
  });
  // Hood / cowl or horns
  if (isRevenant) {
    addPart(headPivot, geos.cone8, boneMat, {
      pos: [-0.11, 0.26, 0.01],
      rot: [-0.18, 0, 0.35],
      scale: [0.06, 0.22, 0.06],
      name: 'horn-l',
    });
    addPart(headPivot, geos.cone8, boneMat, {
      pos: [0.11, 0.26, 0.01],
      rot: [-0.18, 0, -0.35],
      scale: [0.06, 0.22, 0.06],
      name: 'horn-r',
    });
  } else {
    addPart(headPivot, geos.cone8, robeMat, {
      pos: [0, 0.16, 0.04],
      rot: [-0.36, 0, 0],
      scale: [0.34, 0.34, 0.34],
      name: 'hood',
    });
  }

  // Glowing eyes facing -Z
  addPart(headPivot, geos.sphere10, eyeMat, {
    pos: [-0.055, 0.12, -0.115],
    scale: [0.042, isRevenant ? 0.028 : 0.036, 0.032],
    name: 'eye-l',
  });
  addPart(headPivot, geos.sphere10, eyeMat, {
    pos: [0.055, 0.12, -0.115],
    scale: [0.042, isRevenant ? 0.028 : 0.036, 0.032],
    name: 'eye-r',
  });

  // Sensor PointLight (only when allowed by preset budget)
  let sensorLight = null;
  if (sensorLightEnabled) {
    sensorLight = new THREE.PointLight(palette.sensorColor, 0.65, 4.4, 2);
    sensorLight.position.set(0, 0.14, -0.18);
    headPivot.add(sensorLight);
  }

  // Arms
  const armCfg = {
    upperLen: isRevenant ? 0.4 : isPhantom ? 0.36 : 0.38,
    forearmLen: isRevenant ? 0.42 : isPhantom ? 0.38 : 0.4,
    limbThick: isRevenant ? 0.1 : isPhantom ? 0.072 : 0.078,
    shoulderX: isRevenant ? 0.29 : isPhantom ? 0.21 : 0.23,
    shoulderY: torsoHeight - 0.06,
    clawLen: isRevenant ? 0.16 : 0.13,
  };
  const leftArm = buildArmChain(geos, boneMat, bodyMat, clawMat, -1, armCfg);
  const rightArm = buildArmChain(geos, boneMat, bodyMat, clawMat, 1, armCfg);
  upperBodyPivot.add(leftArm.armPivot);
  upperBodyPivot.add(rightArm.armPivot);

  // Legs
  const legCfg = {
    hipY: hipHeight,
    hipX: isRevenant ? 0.14 : 0.11,
    thighLen: hipHeight * 0.48,
    shinLen: hipHeight * 0.48,
    thick: isRevenant ? 0.11 : 0.085,
    isFloatingTrail: !isPhantom,
  };
  const leftLeg = buildLegChain(geos, robeMat, boneMat, -1, legCfg);
  const rightLeg = buildLegChain(geos, robeMat, boneMat, 1, legCfg);
  scaleGroup.add(leftLeg.legPivot);
  scaleGroup.add(rightLeg.legPivot);

  // Watcher's Eye reveal halo around enemy feet
  const revealRing = new THREE.Mesh(geos.ring12, revealRingMat);
  revealRing.name = 'watchers-eye-reveal-ring';
  revealRing.rotation.x = Math.PI / 2;
  revealRing.position.set(0, 0.08, 0);
  revealRing.scale.setScalar(1.35);
  revealRing.visible = false;
  scaleGroup.add(revealRing);

  // Initial world transform
  let initX = 0;
  let initY = 0;
  let initZ = 0;
  if (position && Number.isFinite(position.x) && Number.isFinite(position.z)) {
    initX = position.x;
    initY = Number.isFinite(position.y) ? position.y : 0;
    initZ = position.z;
  } else if (maze && spawnCell) {
    const world = gridToWorld(spawnCell.row, spawnCell.col, maze);
    if (world) {
      initX = world.x;
      initZ = world.z;
    }
  }
  root.position.set(initX, initY, initZ);
  root.rotation.y = Number.isFinite(yaw) ? yaw : 0;

  root.userData = {
    enemyId: id,
    enemyType,
    isEnemy: true,
    state: 'patrol',
    sensorLightEnabled: Boolean(sensorLightEnabled),
    watchersEyeRevealEnabled: false,
    qualityPreset: qualityPreset || DEFAULT_RENDER_QUALITY_PRESET,
    rig: {
      scaleGroup,
      upperBodyPivot,
      lowerRobePivot,
      shroudPivot,
      neckPivot,
      headPivot,
      leftArmPivot: leftArm.armPivot,
      rightArmPivot: rightArm.armPivot,
      leftElbowPivot: leftArm.elbowPivot,
      rightElbowPivot: rightArm.elbowPivot,
      leftWristPivot: leftArm.wristPivot,
      rightWristPivot: rightArm.wristPivot,
      leftLegPivot: leftLeg.legPivot,
      rightLegPivot: rightLeg.legPivot,
      leftKneePivot: leftLeg.kneePivot,
      rightKneePivot: rightLeg.kneePivot,
      eyeMat,
      coreMat,
      bodyMat,
      robeMat,
      boneMat,
      clawMat,
      particleMat,
      revealRingMat,
      revealRing,
      sensorLight,
      particleInner,
      particleOuter,
      particleUniforms,
      palette,
      materials: [bodyMat, robeMat, boneMat, eyeMat, coreMat, clawMat, particleMat, revealRingMat],
      restPose: {
        hipHeight,
      },
    },
  };

  return root;
}

export function updateEnemyVisualState(enemyRoot, state = 'patrol', flags = {}) {
  const rig = enemyRoot?.userData?.rig;
  if (!rig) return;
  enemyRoot.userData.state = state;

  const palette = rig.palette || ARCHETYPE_PALETTES[ENEMY_TYPES.WRAITH];
  const incapacitated = Boolean(flags?.incapacitated || state === 'incapacitated');
  const stunned = Boolean(flags?.stunned);
  const slowed = Boolean(flags?.slowed);

  let targetColor = palette.eyeIdle;
  let eyeIntensity = 2.0;
  let coreIntensity = 1.0;
  let lightIntensity = 0.55;

  if (incapacitated) {
    targetColor = 0x3b2a2e;
    eyeIntensity = 0.25;
    coreIntensity = 0.15;
    lightIntensity = 0.0;
  } else if (stunned) {
    targetColor = 0x72efdd;
    eyeIntensity = 2.6;
    coreIntensity = 1.9;
    lightIntensity = 0.9;
  } else if (state === 'attack') {
    targetColor = 0xff1e2d;
    eyeIntensity = 3.4;
    coreIntensity = 2.4;
    lightIntensity = 1.2;
  } else if (state === 'chase') {
    targetColor = palette.eyeChase;
    eyeIntensity = 3.0;
    coreIntensity = 2.0;
    lightIntensity = 1.0;
  } else if (state === 'investigate' || state === 'search') {
    targetColor = palette.eyeAlert;
    eyeIntensity = 2.4;
    coreIntensity = 1.4;
    lightIntensity = 0.75;
  } else if (slowed) {
    targetColor = 0x9d4edd;
    eyeIntensity = 2.1;
    coreIntensity = 1.3;
    lightIntensity = 0.65;
  }

  const syncEmissive = (mat, intensity, colorHex) => {
    if (!mat) return;
    if (mat.color) mat.color.setHex(colorHex);
    if (mat.emissive) mat.emissive.setHex(colorHex);
    if ('emissiveIntensity' in mat) mat.emissiveIntensity = intensity;
    const peer = mat.userData?.tierPeer;
    if (peer) {
      if (peer.color) peer.color.setHex(colorHex);
      if (peer.emissive) peer.emissive.setHex(colorHex);
      if ('emissiveIntensity' in peer) peer.emissiveIntensity = intensity;
    }
  };

  syncEmissive(rig.eyeMat, eyeIntensity, targetColor);
  syncEmissive(rig.coreMat, coreIntensity, incapacitated ? 0x261d20 : targetColor);
  if (rig.particleMat?.color) {
    rig.particleMat.color.setHex(targetColor);
    rig.particleMat.opacity = incapacitated ? 0.18 : state === 'chase' || state === 'attack' ? 0.9 : 0.68;
  }

  if (rig.sensorLight) {
    rig.sensorLight.color.setHex(targetColor);
    rig.sensorLight.intensity = enemyRoot.userData.sensorLightEnabled ? lightIntensity : 0;
    rig.sensorLight.visible = Boolean(enemyRoot.userData.sensorLightEnabled && !incapacitated);
  }
}

export function setEnemyWatchersEyeReveal(enemyRoot, revealed, elapsedSec = 0) {
  const rig = enemyRoot?.userData?.rig;
  if (!rig) return false;
  const active = Boolean(revealed);
  enemyRoot.userData.watchersEyeRevealEnabled = active;

  if (rig.revealRing) {
    rig.revealRing.visible = active;
    if (active) {
      const pulse = 1.25 + Math.sin(elapsedSec * 4.2) * 0.14;
      rig.revealRing.scale.setScalar(pulse);
      if (rig.revealRingMat) {
        rig.revealRingMat.opacity = 0.65 + Math.sin(elapsedSec * 5.0) * 0.2;
      }
    }
  }
  return active;
}

export function setEnemySensorLightEnabled(enemyRoot, enabled) {
  const rig = enemyRoot?.userData?.rig;
  if (!rig) return false;
  const active = Boolean(enabled);
  enemyRoot.userData.sensorLightEnabled = active;

  if (active && !rig.sensorLight && rig.headPivot) {
    const light = new THREE.PointLight(
      rig.palette?.sensorColor || 0xff3048,
      0.55,
      4.4,
      2
    );
    light.position.set(0, 0.14, -0.18);
    rig.headPivot.add(light);
    rig.sensorLight = light;
  }

  if (rig.sensorLight) {
    rig.sensorLight.visible = Boolean(active && enemyRoot.userData.state !== 'incapacitated');
    if (!active) {
      rig.sensorLight.intensity = 0;
    }
  }
  return active;
}

export function setEnemyQualityPreset(enemyRoot, qualityPreset) {
  const rig = enemyRoot?.userData?.rig;
  if (!rig) return false;
  const nextPreset = qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
  if (enemyRoot.userData.qualityPreset === nextPreset) return false;
  enemyRoot.userData.qualityPreset = nextPreset;
  const useLambert = useLambertForPreset(nextPreset);
  const changed = applyMaterialTierToObject3D(enemyRoot, useLambert);
  updateEnemyVisualState(enemyRoot, enemyRoot.userData.state, {
    incapacitated: enemyRoot.userData.state === 'incapacitated',
  });
  return changed;
}

export function disposeEnemy(enemyRoot) {
  if (!enemyRoot) return false;
  const rig = enemyRoot.userData?.rig;

  if (enemyRoot.parent && typeof enemyRoot.parent.remove === 'function') {
    enemyRoot.parent.remove(enemyRoot);
  }

  if (rig?.sensorLight) {
    try {
      if (rig.sensorLight.parent) {
        rig.sensorLight.parent.remove(rig.sensorLight);
      }
      rig.sensorLight.dispose?.();
    } catch {
      // Ignore GL teardown error.
    }
    rig.sensorLight = null;
  }

  if (Array.isArray(rig?.materials)) {
    for (let i = 0; i < rig.materials.length; i += 1) {
      disposeMaterialWithTierPeer(rig.materials[i]);
    }
    rig.materials.length = 0;
  }

  if (enemyRoot.userData?.highContrastOutline) {
    const outline = enemyRoot.userData.highContrastOutline;
    if (outline.parent) outline.parent.remove(outline);
    enemyRoot.userData.highContrastOutline = null;
  }

  enemyRoot.clear?.();
  return true;
}
