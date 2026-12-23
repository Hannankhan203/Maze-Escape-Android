import {
  resolveRenderConfig,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
  shouldUseSecondaryFillLight,
} from '../renderConfig';

/**
 * Pure visual-configuration signature and staged-preset helpers used by
 * NativeSceneSession without coupling to the session instance.
 */
export function buildVisualConfigSignature(config) {
  if (!config) return '';
  return [
    config.presetId || '',
    config.renderer?.shadowsEnabled ? '1' : '0',
    config.environment?.fogEnabled ? '1' : '0',
    config.environment?.particlesEnabled ? '1' : '0',
    config.highContrast ? '1' : '0',
    config.reducedMotion ? '1' : '0',
    Number.isFinite(config.pixelRatioCap)
      ? config.pixelRatioCap.toFixed(3)
      : '0',
  ].join('|');
}

export function buildShaderCompileSignature(config) {
  if (!config) return '';
  const presetId = config.presetId || '';
  const useLambert = presetId === 'performance';
  const useBump = shouldUseBumpMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useFill = shouldUseSecondaryFillLight(presetId);
  const shadowsEnabled = Boolean(config.renderer?.shadowsEnabled);
  const maxDynamicLights = config.environment?.maxDynamicLights || 0;
  const fogEnabled = Boolean(config.environment?.fogEnabled);
  return [
    useLambert ? 'flat' : 'pbr',
    useBump ? 'bm1' : 'bm0',
    useRoughness ? 'rm1' : 'rm0',
    useFill ? 'fl1' : 'fl0',
    shadowsEnabled ? 'sh1' : 'sh0',
    `dl${maxDynamicLights}`,
    fogEnabled ? 'fog1' : 'fog0',
  ].join('|');
}

export function hasPendingVisualConfigChange(pendingConfig, appliedSignature) {
  if (!pendingConfig) return false;
  return buildVisualConfigSignature(pendingConfig) !== appliedSignature;
}

export function resolveStagedHighFirstFrameConfig(
  targetConfig,
  renderConfigInput = null
) {
  if (!targetConfig || targetConfig.presetId !== 'high') {
    return targetConfig;
  }
  return resolveRenderConfig({
    ...(renderConfigInput || {}),
    qualityPreset: 'balanced',
  });
}

export function prepareMazeSwapConfig({
  renderConfig,
  renderConfigInput = null,
  isHighPresetCached = false,
  flashlightActive = false,
  battery = 0,
  isGameOver = false,
  hasWon = false,
} = {}) {
  const stageHighOnSwap = Boolean(
    renderConfig?.presetId === 'high' && !isHighPresetCached
  );
  const builtConfig = stageHighOnSwap
    ? resolveStagedHighFirstFrameConfig(renderConfig, renderConfigInput)
    : renderConfig;
  const deferSwapInactiveShadow = Boolean(
    renderConfig?.presetId === 'high' &&
      !(
        flashlightActive &&
        Number(battery) > 0 &&
        !isGameOver &&
        !hasWon
      )
  );
  return {
    targetConfig: renderConfig,
    stageHighOnSwap,
    builtConfig,
    deferSwapInactiveShadow,
  };
}
