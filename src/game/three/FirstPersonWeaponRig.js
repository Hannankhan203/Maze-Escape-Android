import * as THREE from 'three';
import { getPooledPlayerArmGeometries } from './playerGeometry';
import {
  PLAYER_MATERIAL_SPECS,
  getPlayerTextureSet,
  releasePlayerTexturePreset,
  resolvePlayerTextureQualityPreset,
  retainPlayerTexturePreset,
} from './playerTextures';
import { DEFAULT_RENDER_QUALITY_PRESET, RENDER_QUALITY_PRESETS } from './renderConfig';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
} from './sharedResources';
import { buildFlareGun } from './buildFlareGun';
import {
  FP_WEAPON_CAMERA_SCALE,
  WEAPON_RIGHT_WRIST_SOCKET_POS,
  WEAPON_RIGHT_WRIST_SOCKET_ROT,
  WEAPON_STATES,
  evaluateFlareReloadTimeline,
} from '../mechanics/flareGunConfig';

export {
  FP_WEAPON_CAMERA_SCALE,
  WEAPON_RIGHT_WRIST_SOCKET_POS,
  WEAPON_RIGHT_WRIST_SOCKET_ROT,
};

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep01(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t) {
  const c = clamp(t, 0, 1);
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function getPresetMaterialFlags(qualityPreset) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  const presetCfg = RENDER_QUALITY_PRESETS[preset]?.playerMaterials;
  return {
    enableBumpMap: Boolean(presetCfg?.enableBumpMap),
    enableRoughnessMap: Boolean(presetCfg?.enableRoughnessMap),
  };
}

function createRigSurfaceMaterial(spec, textureSet, qualityPreset) {
  const preset = resolvePlayerTextureQualityPreset(qualityPreset);
  const useLambert = preset === 'performance';
  const flags = getPresetMaterialFlags(preset);
  const texEntry =
    spec.textureKey && textureSet ? textureSet[spec.textureKey] : null;
  const params = {
    color: spec.color,
    roughness: spec.roughness,
    metalness: spec.metalness,
    vertexColors: true,
  };
  if (texEntry) {
    params.map = texEntry.map;
    if (!useLambert && flags.enableBumpMap && (spec.bumpScale || 0) > 0 && texEntry.bumpMap) {
      params.bumpMap = texEntry.bumpMap;
      params.bumpScale = spec.bumpScale;
    }
    if (!useLambert && flags.enableRoughnessMap && texEntry.roughnessMap) {
      params.roughnessMap = texEntry.roughnessMap;
    }
  }
  const mat = createTieredMaterial(params, { useLambert });
  mat.userData = {
    ...(mat.userData || {}),
    textureKey: spec.textureKey || null,
    baseBumpScale: spec.bumpScale || 0,
  };
  return mat;
}

/**
 * Camera-anchored first-person foreground weapon and explorer-arm rig.
 *
 * Hierarchy:
 *   fpWeaponRoot (attached to camera, scaled by FP_WEAPON_CAMERA_SCALE = 0.38)
 *     ├── fpRightArmPivot (wrist-centered anchor)
 *     │     ├── fp-right-forearm (explorer jacket sleeve)
 *     │     ├── fp-right-hand (explorer leather glove)
 *     │     └── fp-right-weapon-socket -> fp-flare-gun-root
 *     └── fpLeftArmPivot (wrist-centered support anchor)
 *           ├── fp-left-forearm (explorer jacket sleeve)
 *           ├── fp-left-hand (explorer leather glove)
 *           └── fp-left-support-socket
 */
export class FirstPersonWeaponRig {
  constructor(options = {}) {
    this.isDisposed = false;
    this._textureOwnerToken = Symbol('fp-weapon-rig');
    const requestedPreset =
      options?.qualityPreset || DEFAULT_RENDER_QUALITY_PRESET;
    this._qualityPreset = retainPlayerTexturePreset(
      requestedPreset,
      this._textureOwnerToken
    );
    const textureSet = getPlayerTextureSet({ qualityPreset: this._qualityPreset });

    this._ownedGeometries = [];
    this._ownedMaterials = [];

    this._jacketMaterial = createRigSurfaceMaterial(
      PLAYER_MATERIAL_SPECS.jacket,
      textureSet,
      this._qualityPreset
    );
    this._gloveMaterial = createRigSurfaceMaterial(
      PLAYER_MATERIAL_SPECS.gloves,
      textureSet,
      this._qualityPreset
    );
    this._ownedMaterials.push(this._jacketMaterial, this._gloveMaterial);

    // Root anchored to camera at origin with uniform camera-space scale
    this.root = new THREE.Group();
    this.root.name = 'fp-weapon-root';
    this.root.scale.setScalar(FP_WEAPON_CAMERA_SCALE);
    this.root.visible = false;

    // Share exact explorer arm geometries with buildPlayer.js via the shared pool
    const rightSegs = getPooledPlayerArmGeometries(1);
    const leftSegs = getPooledPlayerArmGeometries(-1);

    // --- Right Arm + Weapon Anchor (wrist-centered) ---
    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.name = 'fp-right-arm-pivot';
    this.root.add(this.rightArmPivot);

    const rightForearmMesh = new THREE.Mesh(
      rightSegs.forearm,
      this._jacketMaterial
    );
    rightForearmMesh.name = 'fp-right-forearm';
    // Exact inverse of rightWristPivot offset (+0.004, -0.245, -0.005)
    rightForearmMesh.position.set(-0.004, 0.245, 0.005);
    rightForearmMesh.castShadow = false;
    rightForearmMesh.receiveShadow = false;
    rightForearmMesh.frustumCulled = false;
    this.rightArmPivot.add(rightForearmMesh);

    const rightHandMesh = new THREE.Mesh(rightSegs.hand, this._gloveMaterial);
    rightHandMesh.name = 'fp-right-hand';
    rightHandMesh.castShadow = false;
    rightHandMesh.receiveShadow = false;
    rightHandMesh.frustumCulled = false;
    this.rightArmPivot.add(rightHandMesh);

    this.rightWeaponSocket = new THREE.Group();
    this.rightWeaponSocket.name = 'fp-right-weapon-socket';
    this.rightWeaponSocket.position.set(
      WEAPON_RIGHT_WRIST_SOCKET_POS.x,
      WEAPON_RIGHT_WRIST_SOCKET_POS.y,
      WEAPON_RIGHT_WRIST_SOCKET_POS.z
    );
    this.rightWeaponSocket.rotation.set(
      WEAPON_RIGHT_WRIST_SOCKET_ROT.x,
      WEAPON_RIGHT_WRIST_SOCKET_ROT.y,
      WEAPON_RIGHT_WRIST_SOCKET_ROT.z
    );
    this.rightArmPivot.add(this.rightWeaponSocket);

    this.flareGun = buildFlareGun({
      namePrefix: 'fp-flare-gun',
      castShadow: false,
      receiveShadow: false,
      chamberShellVisible: true,
      qualityPreset: this._qualityPreset,
    });
    this.flareGun.root.traverse((obj) => {
      if (obj && obj.isMesh) {
        obj.frustumCulled = false;
      }
    });
    this.rightWeaponSocket.add(this.flareGun.root);

    // --- Left Support Arm (wrist-centered, rises for ADS & 7-phase reload) ---
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.name = 'fp-left-arm-pivot';
    this.root.add(this.leftArmPivot);

    const leftForearmMesh = new THREE.Mesh(
      leftSegs.forearm,
      this._jacketMaterial
    );
    leftForearmMesh.name = 'fp-left-forearm';
    // Exact inverse of leftWristPivot offset (-0.004, -0.245, -0.005)
    leftForearmMesh.position.set(0.004, 0.245, 0.005);
    leftForearmMesh.castShadow = false;
    leftForearmMesh.receiveShadow = false;
    leftForearmMesh.frustumCulled = false;
    this.leftArmPivot.add(leftForearmMesh);

    const leftHandMesh = new THREE.Mesh(leftSegs.hand, this._gloveMaterial);
    leftHandMesh.name = 'fp-left-hand';
    leftHandMesh.castShadow = false;
    leftHandMesh.receiveShadow = false;
    leftHandMesh.frustumCulled = false;
    this.leftArmPivot.add(leftHandMesh);

    this.leftSupportSocket = new THREE.Group();
    this.leftSupportSocket.name = 'fp-left-support-socket';
    this.leftSupportSocket.position.set(0.018, -0.085, -0.014);
    this.leftSupportSocket.rotation.set(-Math.PI / 2, 0, 0);
    this.leftArmPivot.add(this.leftSupportSocket);

    // Internal smoothed pose channels (zero per-frame allocations)
    this._breathPhase = 0;
    this._swayYaw = 0;
    this._swayPitch = 0;
    this._lastCamYaw = null;
    this._lastCamPitch = null;
    this._drawBlend = 0;
    this._sprintLowerBlend = 0;
    this._reloadSample = {};
    this._reloadVisualsResetState = null;
    this._lastActionCock = NaN;
    this._lastActionPull = NaN;

    this._applyPose(0, 0, 0, 0, 0, 0, 0, true, false, null);
  }

  /**
   * Synchronizes explorer arm texture quality when graphics settings change.
   */
  syncQualityPreset(qualityPreset) {
    if (this.isDisposed) return false;
    const nextPreset = resolvePlayerTextureQualityPreset(qualityPreset);
    if (nextPreset === this._qualityPreset) return false;

    const prevPreset = this._qualityPreset;
    retainPlayerTexturePreset(nextPreset, this._textureOwnerToken);
    this._qualityPreset = nextPreset;
    const textureSet = getPlayerTextureSet({ qualityPreset: nextPreset });
    const flags = getPresetMaterialFlags(nextPreset);
    const useLambert = nextPreset === 'performance';

    if (this.root) {
      applyMaterialTierToObject3D(this.root, useLambert);
    }
    this._jacketMaterial = getMaterialForQualityTier(
      this._jacketMaterial,
      useLambert
    );
    this._gloveMaterial = getMaterialForQualityTier(
      this._gloveMaterial,
      useLambert
    );
    this.flareGun?.syncQualityPreset?.(nextPreset);

    const applyEntry = (mat, spec) => {
      const entry = spec.textureKey ? textureSet[spec.textureKey] : null;
      if (!mat || !entry) return;
      const baseBumpScale = spec.bumpScale || 0;
      const supportsDetail = !mat.isMeshLambertMaterial;
      const nextBump =
        supportsDetail && flags.enableBumpMap && baseBumpScale > 0
          ? entry.bumpMap
          : null;
      const nextRough =
        supportsDetail && flags.enableRoughnessMap ? entry.roughnessMap : null;

      let defineChanged = false;
      if (mat.map !== entry.map) {
        if (Boolean(mat.map) !== Boolean(entry.map)) {
          defineChanged = true;
        }
        mat.map = entry.map;
      }
      if ('bumpMap' in mat && mat.bumpMap !== nextBump) {
        if (Boolean(mat.bumpMap) !== Boolean(nextBump)) {
          defineChanged = true;
        }
        mat.bumpMap = nextBump;
        mat.bumpScale = nextBump ? baseBumpScale : 0;
      }
      if ('roughnessMap' in mat && mat.roughnessMap !== nextRough) {
        if (Boolean(mat.roughnessMap) !== Boolean(nextRough)) {
          defineChanged = true;
        }
        mat.roughnessMap = nextRough;
      }
      if (defineChanged) {
        mat.needsUpdate = true;
      }
    };

    applyEntry(this._jacketMaterial, PLAYER_MATERIAL_SPECS.jacket);
    applyEntry(this._gloveMaterial, PLAYER_MATERIAL_SPECS.gloves);

    if (prevPreset && prevPreset !== nextPreset) {
      releasePlayerTexturePreset(this._textureOwnerToken, prevPreset);
    }
    return true;
  }

  setVisible(visible) {
    if (this.isDisposed) return;
    const next = Boolean(visible);
    if (this.root.visible !== next) {
      this.root.visible = next;
      if (!next) {
        this._lastCamYaw = null;
        this._lastCamPitch = null;
      }
    }
  }

  isVisible() {
    return !this.isDisposed && Boolean(this.root.visible);
  }

  reset(chamberLoaded = false) {
    if (this.isDisposed) return;
    this._breathPhase = 0;
    this._swayYaw = 0;
    this._swayPitch = 0;
    this._lastCamYaw = null;
    this._lastCamPitch = null;
    this._drawBlend = 0;
    this._sprintLowerBlend = 0;
    const loaded = Boolean(chamberLoaded);
    this.flareGun?.resetReloadVisuals?.(loaded);
    this.flareGun?.setActionState?.(0, 0);
    this._reloadVisualsResetState = loaded ? 'loaded' : 'unloaded';
    this._lastActionCock = 0;
    this._lastActionPull = 0;
  }

  /**
   * Updates first-person foreground arms & flare gun pose from authoritative
   * weapon state, recoil channel, and locomotion telemetry. Zero allocations.
   */
  update(delta, state = null) {
    if (this.isDisposed || !state) return;
    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.1) : 0;
    const reducedMotion = Boolean(state.reducedMotion);

    const weaponState = state.weaponState || WEAPON_STATES.EMPTY_HANDS;
    const transitionProgress = Number.isFinite(state.transitionProgress)
      ? clamp(state.transitionProgress, 0, 1)
      : 0;
    const aimWeight = smoothstep01(
      Number.isFinite(state.aimWeight) ? state.aimWeight : 0
    );
    const recoilWeight = clamp(
      Number.isFinite(state.recoilWeight) ? state.recoilWeight : 0,
      0,
      1
    );
    const chamberLoaded =
      typeof state.chamberLoaded === 'boolean' ? state.chamberLoaded : true;

    let drawFactor = 0;
    if (weaponState === WEAPON_STATES.DRAWING) {
      drawFactor = easeOutCubic(transitionProgress);
    } else if (weaponState === WEAPON_STATES.HOLSTERING) {
      drawFactor = 1 - smoothstep01(transitionProgress);
    } else if (
      weaponState === WEAPON_STATES.READY ||
      weaponState === WEAPON_STATES.AIMING ||
      weaponState === WEAPON_STATES.RELOADING
    ) {
      drawFactor = 1;
    }
    this._drawBlend = drawFactor;

    // Idle breathing + locomotion bob synced to PlayerAnimator stride phase
    this._breathPhase = (this._breathPhase + dt * 1.65) % (Math.PI * 2);
    const speedNorm = clamp(
      Number.isFinite(state.actualSpeed) ? state.actualSpeed / 4.2 : 0,
      0,
      1.35
    );
    const isSprinting =
      Boolean(state.isSprinting) && speedNorm > 0.45 && aimWeight < 0.25;
    const targetSprint = isSprinting ? 1 : 0;
    if (dt > 0) {
      const sprintAlpha = 1 - Math.exp(-10 * dt);
      this._sprintLowerBlend +=
        (targetSprint - this._sprintLowerBlend) * sprintAlpha;
    } else {
      this._sprintLowerBlend = targetSprint;
    }

    // Damped look-turn inertia sway (disabled under reducedMotion)
    const camYaw = Number.isFinite(state.cameraYaw) ? state.cameraYaw : null;
    const camPitch = Number.isFinite(state.cameraPitch) ? state.cameraPitch : null;
    if (!reducedMotion && camYaw !== null && camPitch !== null && dt > 0) {
      if (this._lastCamYaw !== null && this._lastCamPitch !== null) {
        const dYaw = Math.atan2(
          Math.sin(camYaw - this._lastCamYaw),
          Math.cos(camYaw - this._lastCamYaw)
        );
        const dPitch = camPitch - this._lastCamPitch;
        const swayGain = lerp(1.0, 0.32, aimWeight);
        this._swayYaw = clamp(
          this._swayYaw - dYaw * 0.22 * swayGain,
          -0.055,
          0.055
        );
        this._swayPitch = clamp(
          this._swayPitch - dPitch * 0.18 * swayGain,
          -0.04,
          0.04
        );
      }
      this._lastCamYaw = camYaw;
      this._lastCamPitch = camPitch;
      const decay = Math.exp(-12 * dt);
      this._swayYaw *= decay;
      this._swayPitch *= decay;
    } else {
      this._swayYaw = 0;
      this._swayPitch = 0;
      this._lastCamYaw = camYaw;
      this._lastCamPitch = camPitch;
    }

    const stridePhase = Number.isFinite(state.stridePhase) ? state.stridePhase : 0;
    const isReloading =
      weaponState === WEAPON_STATES.RELOADING || Boolean(state.isReloading);
    const reloadProgress = Number.isFinite(state.reloadProgress)
      ? clamp(state.reloadProgress, 0, 1)
      : 0;

    let reloadSample = null;
    if (isReloading) {
      reloadSample = evaluateFlareReloadTimeline(reloadProgress, this._reloadSample);
      this.flareGun.applyReloadVisuals(reloadSample, chamberLoaded);
      const lockCock = reloadSample.hasCommittedVisual
        ? (1 - reloadSample.barrelBreak) * 0.65
        : 0;
      this.flareGun.setActionState(lockCock, 0);
      this._reloadVisualsResetState = null;
      this._lastActionCock = lockCock;
      this._lastActionPull = 0;
    } else {
      const targetResetState = chamberLoaded ? 'loaded' : 'unloaded';
      if (this._reloadVisualsResetState !== targetResetState) {
        this.flareGun.resetReloadVisuals(chamberLoaded);
        this._reloadVisualsResetState = targetResetState;
      }
      const triggerPull = clamp(recoilWeight * 1.4, 0, 1);
      const hammerCock = chamberLoaded
        ? (1 - clamp(recoilWeight * 1.6, 0, 1)) * 0.65
        : 0;
      if (
        hammerCock !== this._lastActionCock ||
        triggerPull !== this._lastActionPull
      ) {
        this.flareGun.setActionState(hammerCock, triggerPull);
        this._lastActionCock = hammerCock;
        this._lastActionPull = triggerPull;
      }
    }

    this._applyPose(
      drawFactor,
      aimWeight,
      recoilWeight,
      speedNorm,
      stridePhase,
      this._sprintLowerBlend,
      this._breathPhase,
      reducedMotion,
      isReloading,
      reloadSample
    );
  }

  _applyPose(
    drawFactor,
    aimWeight,
    recoilWeight,
    speedNorm,
    stridePhase,
    sprintBlend,
    breathPhase,
    reducedMotion,
    isReloading = false,
    reloadSample = null
  ) {
    const motionScale = reducedMotion ? 0.12 : 1.0;
    const reloadEnv =
      isReloading && reloadSample
        ? clamp(reloadSample.reloadEnvelope || 0, 0, 1)
        : 0;
    const swayDamp =
      lerp(1.0, 0.24, Math.max(aimWeight, reloadEnv * 0.7)) * motionScale;

    const breathY = Math.sin(breathPhase) * 0.0045 * swayDamp;
    const breathX = Math.cos(breathPhase * 0.5) * 0.0022 * swayDamp;
    const strideBobX = Math.cos(stridePhase) * 0.011 * speedNorm * swayDamp;
    const strideBobY =
      Math.abs(Math.sin(stridePhase)) * -0.013 * speedNorm * swayDamp;
    const strideRoll = Math.cos(stridePhase) * 0.022 * speedNorm * swayDamp;

    // Right Hand + Flare Gun Pose
    const readyX = 0.205;
    const readyY = -0.228;
    const readyZ = -0.375;
    const readyPitch = Math.PI / 2 - 0.055;
    const readyYaw = 0.065;
    const readyRoll = -0.055;

    // Raised ADS position: +0.018 cancels the -0.018 rightWeaponSocket X offset
    const adsX = 0.018;
    const adsY = -0.114;
    const adsZ = -0.335;
    const adsPitch = Math.PI / 2;
    const adsYaw = 0.0;
    const adsRoll = 0.0;

    // Sprint carry
    const sprintX = 0.025 * sprintBlend * (1 - aimWeight);
    const sprintY = -0.042 * sprintBlend * (1 - aimWeight);
    const sprintZ = 0.02 * sprintBlend * (1 - aimWeight);
    const sprintPitch = -0.16 * sprintBlend * (1 - aimWeight);
    const sprintYaw = 0.22 * sprintBlend * (1 - aimWeight);
    const sprintRoll = -0.14 * sprintBlend * (1 - aimWeight);

    let rx = lerp(readyX, adsX, aimWeight) + sprintX * (1 - reloadEnv);
    let ry = lerp(readyY, adsY, aimWeight) + sprintY * (1 - reloadEnv);
    let rz = lerp(readyZ, adsZ, aimWeight) + sprintZ * (1 - reloadEnv);
    let rPitch =
      lerp(readyPitch, adsPitch, aimWeight) + sprintPitch * (1 - reloadEnv);
    let rYaw = lerp(readyYaw, adsYaw, aimWeight) + sprintYaw * (1 - reloadEnv);
    let rRoll =
      lerp(readyRoll, adsRoll, aimWeight) + sprintRoll * (1 - reloadEnv);

    if (reloadEnv > 1e-4 && reloadSample) {
      const bOpen = reloadSample.barrelBreak || 0;
      const lockImpulse =
        (reloadSample.lockSnap || 0) * (reducedMotion ? 0.4 : 1.0);
      const relX = 0.088;
      const relY = -0.172 - bOpen * 0.016 + lockImpulse * 0.012;
      const relZ = -0.308 + lockImpulse * 0.008;
      const relPitch =
        Math.PI / 2 + 0.075 - bOpen * 0.055 + lockImpulse * 0.095;
      const relYaw = 0.34;
      const relRoll = 0.38 - lockImpulse * 0.06;

      rx = lerp(rx, relX, reloadEnv);
      ry = lerp(ry, relY, reloadEnv);
      rz = lerp(rz, relZ, reloadEnv);
      rPitch = lerp(rPitch, relPitch, reloadEnv);
      rYaw = lerp(rYaw, relYaw, reloadEnv);
      rRoll = lerp(rRoll, relRoll, reloadEnv);
    }

    const holsterX = 0.26;
    const holsterY = -0.58;
    const holsterZ = -0.22;
    const holsterPitch = Math.PI / 2 - 0.85;
    const holsterYaw = 0.18;
    const holsterRoll = -0.24;

    rx = lerp(holsterX, rx, drawFactor);
    ry = lerp(holsterY, ry, drawFactor);
    rz = lerp(holsterZ, rz, drawFactor);
    rPitch = lerp(holsterPitch, rPitch, drawFactor);
    rYaw = lerp(holsterYaw, rYaw, drawFactor);
    rRoll = lerp(holsterRoll, rRoll, drawFactor);

    const recoilScale = reducedMotion ? 0.45 : 1.0;
    const kickPitch = lerp(0.27, 0.17, aimWeight) * recoilWeight * recoilScale;
    const kickBackZ = lerp(0.044, 0.032, aimWeight) * recoilWeight * recoilScale;
    const kickUpY = lerp(0.02, 0.013, aimWeight) * recoilWeight * recoilScale;
    const kickRoll = -0.05 * recoilWeight * recoilScale * (1 - aimWeight * 0.5);

    this.rightArmPivot.position.set(
      rx + breathX + strideBobX + this._swayYaw * 0.55,
      ry + breathY + strideBobY + kickUpY + this._swayPitch * 0.45,
      rz + kickBackZ
    );
    this.rightArmPivot.rotation.set(
      rPitch + kickPitch + this._swayPitch * 0.65,
      rYaw + this._swayYaw * 0.85,
      rRoll + strideRoll + kickRoll
    );

    // Left Support Hand Pose
    const leftIdleX = -0.34;
    const leftIdleY = -0.52;
    const leftIdleZ = -0.2;
    const leftIdlePitch = Math.PI / 2 - 0.58;
    const leftIdleYaw = -0.28;
    const leftIdleRoll = 0.24;

    const leftAdsX = -0.058;
    const leftAdsY = -0.186;
    const leftAdsZ = -0.338;
    const leftAdsPitch = Math.PI / 2 + 0.14;
    const leftAdsYaw = -0.36;
    const leftAdsRoll = 0.54;

    const leftActiveWeight = clamp(
      drawFactor * aimWeight * (1 - reloadEnv),
      0,
      1
    );
    let lx = lerp(leftIdleX, leftAdsX, leftActiveWeight);
    let ly = lerp(leftIdleY, leftAdsY, leftActiveWeight);
    let lz = lerp(leftIdleZ, leftAdsZ, leftActiveWeight);
    let lPitch = lerp(leftIdlePitch, leftAdsPitch, leftActiveWeight);
    let lYaw = lerp(leftIdleYaw, leftAdsYaw, leftActiveWeight);
    let lRoll = lerp(leftIdleRoll, leftAdsRoll, leftActiveWeight);

    if (reloadEnv > 1e-4 && reloadSample) {
      const t = reloadSample.progress || 0;
      let rlX;
      let rlY;
      let rlZ;
      let rlPitch;
      let rlYaw;
      let rlRoll;

      if (t < 0.14) {
        const k = smoothstep01(t / 0.14);
        rlX = lerp(-0.18, -0.036, k);
        rlY = lerp(-0.34, -0.112, k);
        rlZ = lerp(-0.26, -0.315, k);
        rlPitch = lerp(Math.PI / 2 - 0.15, Math.PI / 2 + 0.2, k);
        rlYaw = lerp(-0.32, -0.48, k);
        rlRoll = lerp(0.35, 0.72, k);
      } else if (t < 0.28) {
        const k = smoothstep01((t - 0.14) / 0.14);
        rlX = lerp(-0.036, -0.052, k);
        rlY = lerp(-0.112, -0.168, k);
        rlZ = lerp(-0.315, -0.358, k);
        rlPitch = lerp(Math.PI / 2 + 0.2, Math.PI / 2 - 0.12, k);
        rlYaw = lerp(-0.48, -0.42, k);
        rlRoll = lerp(0.72, 0.56, k);
      } else if (t < 0.44) {
        const k = smoothstep01((t - 0.28) / 0.16);
        rlX = lerp(-0.052, -0.072, k);
        rlY = lerp(-0.168, -0.152, k);
        rlZ = lerp(-0.358, -0.262, k);
        rlPitch = lerp(Math.PI / 2 - 0.12, Math.PI / 2 + 0.08, k);
        rlYaw = lerp(-0.42, -0.34, k);
        rlRoll = lerp(0.56, 0.84, k);
      } else if (t < 0.51) {
        const k = smoothstep01((t - 0.44) / 0.07);
        rlX = lerp(-0.072, -0.255, k);
        rlY = lerp(-0.152, -0.445, k);
        rlZ = lerp(-0.262, -0.215, k);
        rlPitch = lerp(Math.PI / 2 + 0.08, Math.PI / 2 - 0.48, k);
        rlYaw = lerp(-0.34, -0.22, k);
        rlRoll = lerp(0.84, 0.34, k);
      } else if (t < 0.58) {
        const k = smoothstep01((t - 0.51) / 0.07);
        rlX = lerp(-0.255, -0.044, k);
        rlY = lerp(-0.445, -0.154, k);
        rlZ = lerp(-0.215, -0.258, k);
        rlPitch = lerp(Math.PI / 2 - 0.48, Math.PI / 2 + 0.14, k);
        rlYaw = lerp(-0.22, -0.46, k);
        rlRoll = lerp(0.34, 0.68, k);
      } else if (t < 0.72) {
        const k = smoothstep01((t - 0.58) / 0.12);
        rlX = lerp(-0.044, -0.018, k);
        rlY = lerp(-0.154, -0.142, k);
        rlZ = lerp(-0.258, -0.312, k);
        rlPitch = lerp(Math.PI / 2 + 0.14, Math.PI / 2 + 0.22, k);
        rlYaw = lerp(-0.46, -0.52, k);
        rlRoll = lerp(0.68, 0.76, k);
      } else if (t < 0.78) {
        const k = smoothstep01((t - 0.72) / 0.06);
        rlX = lerp(-0.018, -0.048, k);
        rlY = lerp(-0.142, -0.236, k);
        rlZ = lerp(-0.312, -0.376, k);
        rlPitch = lerp(Math.PI / 2 + 0.22, Math.PI / 2 - 0.08, k);
        rlYaw = lerp(-0.52, -0.42, k);
        rlRoll = lerp(0.76, 0.42, k);
      } else {
        const k = smoothstep01((t - 0.78) / 0.09);
        rlX = lerp(-0.048, -0.032, k);
        rlY = lerp(-0.236, -0.146, k);
        rlZ = lerp(-0.376, -0.356, k);
        rlPitch = lerp(Math.PI / 2 - 0.08, Math.PI / 2 + 0.18, k);
        rlYaw = lerp(-0.42, -0.44, k);
        rlRoll = lerp(0.42, 0.58, k);
      }

      const leftRelBlend = clamp(drawFactor * reloadEnv, 0, 1);
      lx = lerp(lx, rlX, leftRelBlend);
      ly = lerp(ly, rlY, leftRelBlend);
      lz = lerp(lz, rlZ, leftRelBlend);
      lPitch = lerp(lPitch, rlPitch, leftRelBlend);
      lYaw = lerp(lYaw, rlYaw, leftRelBlend);
      lRoll = lerp(lRoll, rlRoll, leftRelBlend);
    }

    this.leftArmPivot.position.set(
      lx + breathX * 0.7 + strideBobX * 0.6 + this._swayYaw * 0.45,
      ly +
        breathY * 0.7 +
        strideBobY * 0.6 +
        kickUpY * 0.75 * leftActiveWeight,
      lz + kickBackZ * 0.85 * leftActiveWeight
    );
    this.leftArmPivot.rotation.set(
      lPitch + kickPitch * 0.75 * leftActiveWeight + this._swayPitch * 0.45,
      lYaw + this._swayYaw * 0.65,
      lRoll + strideRoll * 0.5
    );
  }

  /**
   * Reads the exact world-space origin of the visible first-person flare gun
   * `muzzleAnchor` into `target` without allocating.
   */
  getMuzzleWorldPosition(target) {
    if (this.isDisposed || !this.flareGun || !target) return null;
    this.root.updateMatrixWorld(true);
    return this.flareGun.getMuzzleWorldPosition(target, {
      updateWorldMatrix: false,
    });
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;

    this.flareGun?.dispose?.();
    this.flareGun = null;

    for (let i = 0; i < this._ownedGeometries.length; i += 1) {
      const geo = this._ownedGeometries[i];
      if (geo && !isSharedResource(geo)) {
        geo.dispose?.();
      }
    }
    this._ownedGeometries.length = 0;

    for (let i = 0; i < this._ownedMaterials.length; i += 1) {
      const mat = this._ownedMaterials[i];
      if (mat && !isSharedResource(mat)) {
        disposeMaterialWithTierPeer(mat);
      }
    }
    this._ownedMaterials.length = 0;

    releasePlayerTexturePreset(this._textureOwnerToken);

    if (this.root?.parent) {
      this.root.parent.remove(this.root);
    }
    this.root = null;
    this.rightArmPivot = null;
    this.leftArmPivot = null;
    this.rightWeaponSocket = null;
    this.leftSupportSocket = null;
    return true;
  }
}
