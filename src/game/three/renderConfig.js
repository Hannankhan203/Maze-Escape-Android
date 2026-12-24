import * as THREE from 'three';

/**
 * Centralized native 3D rendering configuration for THE ABYSS Android.
 *
 * Establishes performance-first mobile defaults, conservative pixel ratio
 * limits, renderer color/tone-mapping policy, disabled initial shadows, and
 * forward-looking quality tiers for textures, environment, and player
 * materials to be consumed by subsequent scene-building prompts.
 */

export const DEFAULT_RENDER_QUALITY_PRESET = 'performance';

export const MOBILE_PIXEL_RATIO_LIMITS = Object.freeze({
  min: 1,
  performance: 1,
  balanced: 1.25,
  high: 1.35,
  absoluteMax: 2,
});

export const RENDERER_DEFAULTS = Object.freeze({
  toneMapping: THREE.ACESFilmicToneMapping,
  toneMappingExposure: 1.05,
  outputColorSpace: THREE.SRGBColorSpace,
  backgroundColorHex: 0x0b111b,
  backgroundColorCss: '#0b111b',
  clearAlpha: 1,
  powerPreference: 'high-performance',
  precision: 'highp',
  alpha: false,
  depth: true,
  stencil: false,
  preserveDrawingBuffer: false,
  shadowsEnabled: false,
});

export const MAZE_MESH_PALETTE = Object.freeze({
  floor: 0x1c283d, // Readable dark concrete facility floor
  wallBody: 0x2f405b, // Cool slate industrial concrete wall body
  wallBevel: 0x485f82, // Precast top coping bevel highlight
});

export const CAMERA_DEFAULTS = Object.freeze({
  fov: 65,
  minFov: 55,
  maxFov: 85,
  near: 0.1,
  far: 400,
  referenceAspect: 16 / 9,
  maxAdaptiveFov: 84,
});

export const CAMERA_MODES = Object.freeze({
  FIRST_PERSON: 'first-person',
  THIRD_PERSON: 'third-person',
});

export const DEFAULT_CAMERA_MODE = CAMERA_MODES.THIRD_PERSON;

export const THIRD_PERSON_CAMERA_DISTANCES = Object.freeze({
  close: 2.4,
  medium: 4.2,
  far: 6.2,
});

export const DEFAULT_THIRD_PERSON_CAMERA_DISTANCE = 'medium';

export const THIRD_PERSON_CAMERA_MODES = Object.freeze({
  CHARACTER_FOLLOW: 'character-follow',
  FREE_LOOK: 'free-look',
});

export const DEFAULT_THIRD_PERSON_CAMERA_MODE =
  THIRD_PERSON_CAMERA_MODES.FREE_LOOK;

export const CAMERA_RIG_DEFAULTS = Object.freeze({
  mode: DEFAULT_CAMERA_MODE,
  thirdPersonMode: DEFAULT_THIRD_PERSON_CAMERA_MODE,
  distancePreset: DEFAULT_THIRD_PERSON_CAMERA_DISTANCE,
  followDistance: THIRD_PERSON_CAMERA_DISTANCES.medium,
  followHeight: 2.2,
  shoulderOffset: 0.45,
  lookAheadDistance: 6.0,
  minOrbitDistance: 0.55,
  targetHeight: 1.05,
  eyeHeight: 1.65,
  firstPersonForwardOffset: 0.095,
  firstPersonSettleDuration: 0.12,
  firstPersonVerticalSmoothing: 24,
  firstPersonMaxVerticalLag: 0.035,
  modeTransitionDuration: 0.35,
  firstPersonMinPitch: -Math.PI / 2.2,
  firstPersonMaxPitch: Math.PI / 2.2,
  minPitchDeg: -55,
  maxPitchDeg: 65,
  minPitch: (-55 * Math.PI) / 180,
  maxPitch: (65 * Math.PI) / 180,
  positionSmoothing: 14,
  rotationSmoothing: 18,
  distanceShrinkRate: 24,
  distanceExpandRate: 12,
  cameraCollisionRadius: 0.35,
  freeLookTargetHeight: 1.05,
  freeLookMinY: 0.16,
  freeLookMinPitch: -(Math.PI / 2 - 0.015),
  freeLookMaxPitch: Math.PI / 2 - 0.015,
  minFloorY: 0.22,
  maxCameraHeight: 2.75,
  defaultMouseSensitivity: 0.0022,
  defaultTouchSensitivityMultiplier: 1.8,
  defaultTouchLookSensitivity: 0.0022 * 1.8,
  minTouchLookSensitivity: 0.0006,
  maxTouchLookSensitivity: 0.015,
  invertY: false,
  touchDragSlopDp: 4,
  maxSingleMoveDeltaDp: 120,
});

export const FRAME_LOOP_DEFAULTS = Object.freeze({
  maxDeltaSec: 0.05,
});

export const HORROR_INTENSITY_LEVELS = Object.freeze({
  OFF: 'off',
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
});

export const HORROR_INTENSITY_PRESETS = Object.freeze({
  [HORROR_INTENSITY_LEVELS.OFF]: Object.freeze({
    enabled: false,
    initialDelay: Infinity,
    minCooldown: Infinity,
    maxCooldown: Infinity,
    scriptedCooldown: Infinity,
    minScriptedElapsed: Infinity,
    lightDipDepth: 0,
    silhouetteMaxOpacity: 0,
    scriptedWeight: 0,
  }),
  [HORROR_INTENSITY_LEVELS.LOW]: Object.freeze({
    enabled: true,
    initialDelay: 10.0,
    minCooldown: 18.0,
    maxCooldown: 28.0,
    scriptedCooldown: 75.0,
    minScriptedElapsed: 40.0,
    lightDipDepth: 0.42,
    silhouetteMaxOpacity: 0.45,
    scriptedWeight: 0.45,
  }),
  [HORROR_INTENSITY_LEVELS.MEDIUM]: Object.freeze({
    enabled: true,
    initialDelay: 6.0,
    minCooldown: 10.5,
    maxCooldown: 18.0,
    scriptedCooldown: 55.0,
    minScriptedElapsed: 26.0,
    lightDipDepth: 0.68,
    silhouetteMaxOpacity: 0.62,
    scriptedWeight: 0.85,
  }),
  [HORROR_INTENSITY_LEVELS.HIGH]: Object.freeze({
    enabled: true,
    initialDelay: 3.5,
    minCooldown: 5.5,
    maxCooldown: 10.5,
    scriptedCooldown: 38.0,
    minScriptedElapsed: 16.0,
    lightDipDepth: 0.86,
    silhouetteMaxOpacity: 0.78,
    scriptedWeight: 1.25,
  }),
});

export function normalizeHorrorIntensity(raw) {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(HORROR_INTENSITY_PRESETS, normalized)) {
      return normalized;
    }
  }
  return HORROR_INTENSITY_LEVELS.MEDIUM;
}

export const RENDER_QUALITY_PRESETS = Object.freeze({
  performance: Object.freeze({
    id: 'performance',
    pixelRatioCap: MOBILE_PIXEL_RATIO_LIMITS.performance,
    antialias: false,
    msaaSamples: 0,
    shadows: Object.freeze({
      enabled: false,
      futureMapSize: 512,
    }),
    textures: Object.freeze({
      tier: 'low',
      surfaceAlbedoSize: 128,
      surfaceDataSize: 64,
      capSize: 64,
      atlasSize: 256,
      playerAlbedoSize: 128,
      playerDetailSize: 64,
      anisotropyCap: 1,
      generateMipmaps: true,
    }),
    environment: Object.freeze({
      fogEnabled: true,
      fogColorHex: 0x0b111b,
      fogDensity: 0.0072,
      backdropEnabled: false,
      backdropDetail: 'minimal',
      ventDetail: 'minimal',
      fixtureDetail: 'minimal',
      enableFixtureAnimation: false,
      enableFixtureHalos: false,
      enableFillLight: false,
      enableBumpMaps: false,
      enableRoughnessMaps: false,
      particlesEnabled: false,
      maxParticles: 0,
      maxDynamicLights: 0,
      enablePMREM: false,
      enableCustomShaders: false,
    }),
    playerMaterials: Object.freeze({
      materialModel: 'standard',
      enableBumpMap: false,
      enableRoughnessMap: false,
      enableClearcoat: false,
      anisotropyCap: 1,
    }),
  }),
  balanced: Object.freeze({
    id: 'balanced',
    pixelRatioCap: MOBILE_PIXEL_RATIO_LIMITS.balanced,
    antialias: true,
    msaaSamples: 2,
    shadows: Object.freeze({
      enabled: true,
      futureMapSize: 512,
    }),
    textures: Object.freeze({
      tier: 'medium',
      surfaceAlbedoSize: 256,
      surfaceDataSize: 128,
      capSize: 128,
      atlasSize: 512,
      playerAlbedoSize: 256,
      playerDetailSize: 128,
      anisotropyCap: 1,
      generateMipmaps: true,
    }),
    environment: Object.freeze({
      fogEnabled: true,
      fogColorHex: 0x0b111b,
      fogDensity: 0.0072,
      backdropEnabled: false,
      backdropDetail: 'moderate',
      ventDetail: 'moderate',
      fixtureDetail: 'moderate',
      enableFixtureAnimation: true,
      enableFixtureHalos: true,
      enableFillLight: false,
      enableBumpMaps: false,
      enableRoughnessMaps: true,
      particlesEnabled: true,
      maxParticles: 24,
      maxDynamicLights: 1,
      enablePMREM: false,
      enableCustomShaders: false,
    }),
    playerMaterials: Object.freeze({
      materialModel: 'standard',
      enableBumpMap: false,
      enableRoughnessMap: true,
      enableClearcoat: false,
      anisotropyCap: 1,
    }),
  }),
  high: Object.freeze({
    id: 'high',
    pixelRatioCap: MOBILE_PIXEL_RATIO_LIMITS.high,
    antialias: true,
    msaaSamples: 4,
    shadows: Object.freeze({
      enabled: true,
      futureMapSize: 768,
    }),
    textures: Object.freeze({
      tier: 'high',
      surfaceAlbedoSize: 512,
      surfaceDataSize: 256,
      capSize: 256,
      atlasSize: 1024,
      playerAlbedoSize: 512,
      playerDetailSize: 256,
      anisotropyCap: 2,
      generateMipmaps: true,
    }),
    environment: Object.freeze({
      fogEnabled: true,
      fogColorHex: 0x0b111b,
      fogDensity: 0.0072,
      backdropEnabled: true,
      backdropDetail: 'high',
      ventDetail: 'high',
      fixtureDetail: 'high',
      enableFixtureAnimation: true,
      enableFixtureHalos: true,
      enableFillLight: true,
      enableBumpMaps: true,
      enableRoughnessMaps: true,
      particlesEnabled: true,
      maxParticles: 48,
      maxDynamicLights: 2,
      enablePMREM: false,
      enableCustomShaders: false,
    }),
    playerMaterials: Object.freeze({
      materialModel: 'standard',
      enableBumpMap: true,
      enableRoughnessMap: true,
      enableClearcoat: false,
      anisotropyCap: 2,
    }),
  }),
});

export function normalizeQualityPreset(preset) {
  if (typeof preset === 'string' && Object.prototype.hasOwnProperty.call(RENDER_QUALITY_PRESETS, preset)) {
    return preset;
  }
  return DEFAULT_RENDER_QUALITY_PRESET;
}

export function shouldUseBumpMaps(preset) {
  const id = normalizeQualityPreset(preset);
  return Boolean(RENDER_QUALITY_PRESETS[id]?.environment?.enableBumpMaps);
}

export function shouldUseRoughnessMaps(preset) {
  const id = normalizeQualityPreset(preset);
  return Boolean(RENDER_QUALITY_PRESETS[id]?.environment?.enableRoughnessMaps);
}

export function shouldUseSecondaryFillLight(preset) {
  const id = normalizeQualityPreset(preset);
  return Boolean(RENDER_QUALITY_PRESETS[id]?.environment?.enableFillLight);
}

export function normalizeCameraMode(
  mode,
  fallback = DEFAULT_CAMERA_MODE
) {
  if (
    mode === CAMERA_MODES.FIRST_PERSON ||
    mode === CAMERA_MODES.THIRD_PERSON
  ) {
    return mode;
  }
  return fallback;
}

export function normalizeThirdPersonCameraMode(
  mode,
  fallback = DEFAULT_THIRD_PERSON_CAMERA_MODE
) {
  if (
    mode === THIRD_PERSON_CAMERA_MODES.CHARACTER_FOLLOW ||
    mode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
  ) {
    return mode;
  }
  return fallback;
}

export function clampCameraFov(fov) {
  const numeric = Number(fov);
  if (!Number.isFinite(numeric)) {
    return CAMERA_DEFAULTS.fov;
  }
  return Math.max(CAMERA_DEFAULTS.minFov, Math.min(CAMERA_DEFAULTS.maxFov, numeric));
}

/**
 * Computes aspect-aware vertical FOV so narrower viewports preserve horizontal
 * visibility cleanly without extreme distortion.
 */
export function computeAdaptiveFov(baseFov, aspect) {
  const clampedBase = clampCameraFov(baseFov);
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= CAMERA_DEFAULTS.referenceAspect) {
    return clampedBase;
  }

  const baseRad = THREE.MathUtils.degToRad(clampedBase);
  const adaptedRad =
    2 * Math.atan(Math.tan(baseRad / 2) * (CAMERA_DEFAULTS.referenceAspect / aspect));
  const adaptedDeg = THREE.MathUtils.radToDeg(adaptedRad);

  return Math.min(CAMERA_DEFAULTS.maxAdaptiveFov, Math.max(clampedBase, adaptedDeg));
}

export const BOUNDED_FALLBACK_RENDER_SCALE_CAPS = Object.freeze({
  performance: 0.5,
  balanced: 0.625,
  high: 0.675,
});

export function clampMobilePixelRatio(devicePixelRatio, pixelRatioCap) {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeCap =
    Number.isFinite(pixelRatioCap) && pixelRatioCap > 0
      ? Math.min(pixelRatioCap, MOBILE_PIXEL_RATIO_LIMITS.absoluteMax)
      : MOBILE_PIXEL_RATIO_LIMITS.performance;

  return Math.max(MOBILE_PIXEL_RATIO_LIMITS.min, Math.min(safeDpr, safeCap));
}

/**
 * Resolves a conservative, bounded render scale for scaled-target fallback
 * paths so HalfFloat/offscreen fallback never silently jumps back to an
 * unscaled native-resolution factor on high-DPR mobile devices.
 */
export function resolveBoundedFallbackRenderScale({
  presetId = DEFAULT_RENDER_QUALITY_PRESET,
  devicePixelRatio = 1,
  pixelRatioCap = null,
} = {}) {
  const normalizedPreset = normalizeQualityPreset(presetId);
  const preset = RENDER_QUALITY_PRESETS[normalizedPreset];
  const safeDpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? devicePixelRatio
      : 1;
  const effectiveCap =
    Number.isFinite(pixelRatioCap) && pixelRatioCap > 0
      ? pixelRatioCap
      : preset.pixelRatioCap;
  const cappedPixelRatio = clampMobilePixelRatio(safeDpr, effectiveCap);
  const rawScale =
    safeDpr > 0
      ? Math.min(1, Math.max(0.25, cappedPixelRatio / safeDpr))
      : 1;
  const scaleCap =
    BOUNDED_FALLBACK_RENDER_SCALE_CAPS[normalizedPreset] ??
    BOUNDED_FALLBACK_RENDER_SCALE_CAPS.performance;
  if (safeDpr <= 1) {
    return rawScale;
  }
  return Math.min(rawScale, scaleCap);
}

export function resolveTouchLookSensitivity(options = {}) {
  const directRad =
    options.touchLookSensitivityRad ?? options.cameraRig?.touchLookSensitivity;
  if (Number.isFinite(directRad) && directRad > 0) {
    return Math.max(
      CAMERA_RIG_DEFAULTS.minTouchLookSensitivity,
      Math.min(CAMERA_RIG_DEFAULTS.maxTouchLookSensitivity, directRad)
    );
  }

  const baseMouse = Number.isFinite(options.mouseSensitivity)
    ? options.mouseSensitivity
    : CAMERA_RIG_DEFAULTS.defaultMouseSensitivity;
  const touchMultiplier = Number.isFinite(options.touchLookSensitivity)
    ? options.touchLookSensitivity
    : CAMERA_RIG_DEFAULTS.defaultTouchSensitivityMultiplier;

  const combined = baseMouse * touchMultiplier;
  if (!Number.isFinite(combined) || combined <= 0) {
    return CAMERA_RIG_DEFAULTS.defaultTouchLookSensitivity;
  }

  return Math.max(
    CAMERA_RIG_DEFAULTS.minTouchLookSensitivity,
    Math.min(CAMERA_RIG_DEFAULTS.maxTouchLookSensitivity, combined)
  );
}

/**
 * Resolves a complete, immutable rendering configuration from optional preset
 * and user settings overrides. Defaults to the performance-first preset.
 */
export function resolveRenderConfig(options = {}) {
  const presetId = normalizeQualityPreset(
    options.qualityPreset ?? options.presetId
  );
  const preset = RENDER_QUALITY_PRESETS[presetId];

  const rawAntialias =
    typeof options.antialias === 'boolean'
      ? options.antialias
      : typeof options.renderer?.antialias === 'boolean'
        ? options.renderer.antialias
        : preset.antialias;
  // LOW (performance) strictly enforces antialias=false & msaaSamples=0 even
  // when persisted user settings from Balanced/High retain antialias=true.
  const antialias = Boolean(preset.antialias && rawAntialias);
  const reducedMotion = Boolean(options.reducedMotion);
  const highContrast = Boolean(options.highContrast);
  const fogEnabled =
    typeof options.fogEnabled === 'boolean'
      ? options.fogEnabled
      : typeof options.environment?.fogEnabled === 'boolean'
        ? options.environment.fogEnabled
        : preset.environment.fogEnabled;
  const rawParticlesEnabled =
    typeof options.particlesEnabled === 'boolean'
      ? options.particlesEnabled
      : typeof options.environment?.particlesEnabled === 'boolean'
        ? options.environment.particlesEnabled
        : preset.environment.particlesEnabled;
  const particlesEnabled = Boolean(
    preset.environment.particlesEnabled && rawParticlesEnabled
  );
  const fieldOfView =
    options.fieldOfView ?? options.camera?.fov ?? CAMERA_DEFAULTS.fov;

  const rawDistancePreset =
    options.cameraDistancePreset ??
    options.cameraRig?.distancePreset ??
    CAMERA_RIG_DEFAULTS.distancePreset;
  const distancePreset = Object.prototype.hasOwnProperty.call(
    THIRD_PERSON_CAMERA_DISTANCES,
    rawDistancePreset
  )
    ? rawDistancePreset
    : DEFAULT_THIRD_PERSON_CAMERA_DISTANCE;
  const mode = normalizeCameraMode(
    options.cameraMode ?? options.mode ?? options.cameraRig?.mode,
    CAMERA_RIG_DEFAULTS.mode
  );
  const thirdPersonMode = normalizeThirdPersonCameraMode(
    options.thirdPersonMode ??
      options.thirdPersonCameraMode ??
      options.cameraRig?.thirdPersonMode,
    CAMERA_RIG_DEFAULTS.thirdPersonMode
  );
  const invertY = Boolean(
    typeof options.invertY === 'boolean'
      ? options.invertY
      : options.cameraRig?.invertY ?? CAMERA_RIG_DEFAULTS.invertY
  );
  const touchLookSensitivity = resolveTouchLookSensitivity(options);
  const scareIntensity = normalizeHorrorIntensity(
    options.scareIntensity ?? options.horrorIntensity
  );
  const visualScaresEnabled =
    typeof options.visualScaresEnabled === 'boolean'
      ? options.visualScaresEnabled
      : true;

  return Object.freeze({
    presetId,
    pixelRatioCap: preset.pixelRatioCap,
    msaaSamples: antialias ? preset.msaaSamples : 0,
    fallbackRenderScaleCap:
      BOUNDED_FALLBACK_RENDER_SCALE_CAPS[presetId] ??
      BOUNDED_FALLBACK_RENDER_SCALE_CAPS.performance,
    reducedMotion,
    highContrast,
    scareIntensity,
    visualScaresEnabled,
    renderer: Object.freeze({
      ...RENDERER_DEFAULTS,
      antialias,
      shadowsEnabled: Boolean(preset.shadows.enabled),
      preferDirectPath: presetId === 'performance',
    }),
    camera: Object.freeze({
      ...CAMERA_DEFAULTS,
      fov: clampCameraFov(fieldOfView),
    }),
    cameraRig: Object.freeze({
      ...CAMERA_RIG_DEFAULTS,
      mode,
      thirdPersonMode,
      distancePreset,
      followDistance: THIRD_PERSON_CAMERA_DISTANCES[distancePreset],
      invertY,
      touchLookSensitivity,
    }),
    frameLoop: FRAME_LOOP_DEFAULTS,
    shadows: preset.shadows,
    textures: preset.textures,
    environment: Object.freeze({
      ...preset.environment,
      fogEnabled,
      particlesEnabled,
    }),
    playerMaterials: preset.playerMaterials,
  });
}
