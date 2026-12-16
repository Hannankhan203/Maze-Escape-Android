/**
 * Sandbox runtime session contract, deterministic seed resolution, session
 * normalization, and reset semantics for THE ABYSS (Android).
 *
 * Parity source: `reference/web-sandbox-mode/src/game/sandbox/sandboxSession.js`,
 * `reference/web-sandbox-mode/excerpts/App.sandbox.excerpt.js`, and
 * `reference/web-sandbox-mode/excerpts/gameReducer.sandbox.excerpt.js`.
 *
 * Intentionally pure JavaScript with zero React, RN UI, Firebase, or circular
 * `gameReducer` imports.
 */

import {
  getSandboxConfigSummary,
  normalizeSandboxConfig,
  setSandboxSeed,
} from './sandboxConfig';
import {
  DEFAULT_INITIAL_LEVEL,
  getLevelConfig,
  normalizeBaseSeed,
  normalizeLevel,
} from '../mechanics/levelProgression';

export const GAME_MODES = Object.freeze({
  STANDARD: 'standard',
  SANDBOX: 'sandbox',
});

export const SANDBOX_RESET_MODES = Object.freeze({
  SAME_SEED: 'same_seed',
  NEW_SEED: 'new_seed',
});

/**
 * Generates a fresh bounded integer base seed in [100000, 999999] distinct
 * from `previousBaseSeed` when provided.
 */
export function generateFreshSandboxBaseSeed(previousBaseSeed = null) {
  const hasPrev =
    previousBaseSeed !== null &&
    previousBaseSeed !== undefined &&
    previousBaseSeed !== '';
  const prevNorm = hasPrev ? normalizeBaseSeed(previousBaseSeed) : null;

  const getRandomInt = (min, max) => {
    const range = max - min + 1;
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      typeof globalThis.crypto.getRandomValues === 'function'
    ) {
      try {
        const buf = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buf);
        return min + (buf[0] % range);
      } catch {
        // Fallback below
      }
    }
    return min + Math.floor(Math.random() * range);
  };

  let candidate = getRandomInt(100000, 999999);
  if (prevNorm !== null && candidate === prevNorm) {
    candidate =
      ((candidate - 100000 + 1 + getRandomInt(0, 899998)) % 900000) + 100000;
  }
  return candidate;
}

/**
 * Returns true if the supplied state, action, or session descriptor represents
 * an active Sandbox session rather than Standard/Adventure mode.
 */
export function isSandboxSession(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (value.isSandbox === false) {
    return false;
  }
  if (
    value.gameMode === GAME_MODES.STANDARD ||
    value.mode === GAME_MODES.STANDARD
  ) {
    return value.isSandbox === true;
  }
  return Boolean(
    value.isSandbox === true ||
      value.gameMode === GAME_MODES.SANDBOX ||
      value.mode === GAME_MODES.SANDBOX
  );
}

/**
 * Builds the normalized runtime initialization payload passed from Sandbox
 * configuration into `gameReducer`, `mazeGenerator`, `NativeSceneSession`,
 * and gameplay systems.
 */
export function buildSandboxRuntimePayload(sandboxConfig = null) {
  const rawConfig =
    sandboxConfig &&
    typeof sandboxConfig === 'object' &&
    sandboxConfig.isSandbox &&
    sandboxConfig.config
      ? sandboxConfig.config
      : sandboxConfig;
  const { config } = normalizeSandboxConfig(rawConfig);
  const summary = getSandboxConfigSummary(config);

  return {
    mode: GAME_MODES.SANDBOX,
    gameMode: GAME_MODES.SANDBOX,
    isSandbox: true,
    config,
    summary,
    enabledByCategory: summary.enabledByCategory,
    objectivesEnabled: summary.objectivesEnabled,
    allowPreferenceFallback: Boolean(config.allowPreferenceFallback),
    capabilities: summary.capabilities,
  };
}

/**
 * Deterministically resolves the Sandbox starting level (`1`), base seed,
 * level seed, and level config according to precedence:
 *   explicit `options.baseSeed` / `options.seed` -> pinned `config.seed` -> fresh seed.
 */
export function resolveSandboxSeedContext(sandboxConfig = null, options = {}) {
  const rawConfig =
    sandboxConfig &&
    typeof sandboxConfig === 'object' &&
    sandboxConfig.isSandbox &&
    sandboxConfig.config
      ? sandboxConfig.config
      : sandboxConfig;
  const { config } = normalizeSandboxConfig(rawConfig);
  const level = normalizeLevel(options?.level ?? DEFAULT_INITIAL_LEVEL);

  const hasExplicitBaseSeed =
    options?.baseSeed !== undefined &&
    options?.baseSeed !== null &&
    options?.baseSeed !== '';
  const hasExplicitSeed =
    options?.seed !== undefined &&
    options?.seed !== null &&
    options?.seed !== '';

  let baseSeed;
  let seedSource;
  if (hasExplicitBaseSeed) {
    baseSeed = normalizeBaseSeed(options.baseSeed);
    seedSource = 'explicit_option';
  } else if (hasExplicitSeed) {
    baseSeed = normalizeBaseSeed(options.seed);
    seedSource = 'explicit_option';
  } else if (config.seed !== null && config.seed !== undefined) {
    baseSeed = normalizeBaseSeed(config.seed);
    seedSource = 'config_fixed';
  } else if (typeof options?.seedGenerator === 'function') {
    baseSeed = normalizeBaseSeed(
      options.seedGenerator(options?.previousBaseSeed)
    );
    seedSource = 'auto_generated';
  } else {
    baseSeed = generateFreshSandboxBaseSeed(options?.previousBaseSeed);
    seedSource = 'auto_generated';
  }

  const levelConfig = getLevelConfig(
    level,
    baseSeed,
    options?.progressionConfig
  );

  return {
    level,
    baseSeed: levelConfig.baseSeed,
    seed: levelConfig.seed,
    isFixedSeed: Boolean(config.seed !== null && config.seed !== undefined),
    seedSource,
    levelConfig,
  };
}

/**
 * Resolves the complete Sandbox generation context (runtime payload +
 * seed context + `objectivesEnabled` + `generateMaze` input options).
 */
export function resolveSandboxGenerationContext(
  sandboxConfigOrPayload = null,
  options = {}
) {
  const payload = buildSandboxRuntimePayload(sandboxConfigOrPayload);
  const seedContext = resolveSandboxSeedContext(payload.config, options);
  const objectivesEnabled =
    options?.objectivesEnabled !== undefined
      ? options.objectivesEnabled !== false
      : payload.objectivesEnabled;

  const mazeOptions = {
    seed: seedContext.seed,
    baseSeed: seedContext.baseSeed,
    level: seedContext.level,
    objectivesEnabled,
    progressionConfig: options?.progressionConfig,
    sandboxConfig: payload.config,
  };

  return {
    payload,
    sandboxConfig: payload.config,
    mode: GAME_MODES.SANDBOX,
    gameMode: GAME_MODES.SANDBOX,
    isSandbox: true,
    level: seedContext.level,
    baseSeed: seedContext.baseSeed,
    seed: seedContext.seed,
    isFixedSeed: seedContext.isFixedSeed,
    seedSource: seedContext.seedSource,
    levelConfig: seedContext.levelConfig,
    objectivesEnabled,
    mazeOptions,
  };
}

/**
 * Normalizes Sandbox session metadata attached to reducer state, actions, or
 * session descriptors without duplicating gameplay runtime fields.
 */
export function normalizeSandboxSession(
  sessionOrState = null,
  fallbackConfig = null
) {
  if (!isSandboxSession(sessionOrState)) {
    return {
      isSandbox: false,
      mode: GAME_MODES.STANDARD,
      gameMode: GAME_MODES.STANDARD,
      sandboxConfig: null,
      sandboxPayload: null,
    };
  }

  const rawConfig =
    sessionOrState?.sandboxConfig ??
    sessionOrState?.sandboxPayload?.config ??
    sessionOrState?.config ??
    fallbackConfig;
  const payload = buildSandboxRuntimePayload(rawConfig);

  return {
    isSandbox: true,
    mode: GAME_MODES.SANDBOX,
    gameMode: GAME_MODES.SANDBOX,
    sandboxConfig: payload.config,
    sandboxPayload: payload,
  };
}

/**
 * Computes the next Sandbox session parameters for same-seed replay or new-seed
 * restart. Matches Web behavior: pinned `config.seed` updates to the new seed
 * on `new_seed`, while Auto Random (`config.seed === null`) stays `null`.
 */
export function resetSandboxSession(sessionOrConfig = null, options = {}) {
  const resetMode =
    options?.resetMode === SANDBOX_RESET_MODES.NEW_SEED
      ? SANDBOX_RESET_MODES.NEW_SEED
      : SANDBOX_RESET_MODES.SAME_SEED;

  const isDescriptor =
    sessionOrConfig &&
    typeof sessionOrConfig === 'object' &&
    ('sandboxConfig' in sessionOrConfig ||
      'sandboxPayload' in sessionOrConfig ||
      'isSandbox' in sessionOrConfig ||
      'gameMode' in sessionOrConfig ||
      'baseSeed' in sessionOrConfig);

  const rawConfig = isDescriptor
    ? (sessionOrConfig.sandboxConfig ??
      sessionOrConfig.sandboxPayload?.config ??
      sessionOrConfig.config ??
      null)
    : sessionOrConfig;

  const { config: baseConfig } = normalizeSandboxConfig(rawConfig);
  const previousBaseSeed =
    options?.previousBaseSeed ??
    (isDescriptor
      ? (sessionOrConfig.baseSeed ?? sessionOrConfig.seed ?? null)
      : null) ??
    baseConfig.seed ??
    null;

  if (resetMode === SANDBOX_RESET_MODES.NEW_SEED) {
    const hasExplicitSeed =
      options?.baseSeed !== undefined &&
      options?.baseSeed !== null &&
      options?.baseSeed !== '';
    const nextSeed = hasExplicitSeed
      ? normalizeBaseSeed(options.baseSeed)
      : generateFreshSandboxBaseSeed(previousBaseSeed);

    const nextConfig =
      baseConfig.seed !== null && baseConfig.seed !== undefined
        ? setSandboxSeed(baseConfig, nextSeed).config
        : baseConfig;

    const generationContext = resolveSandboxGenerationContext(nextConfig, {
      ...options,
      baseSeed: nextSeed,
      previousBaseSeed,
    });

    return {
      resetMode,
      generationContext,
      sandboxConfig: generationContext.sandboxConfig,
      sandboxPayload: generationContext.payload,
      baseSeed: generationContext.baseSeed,
      seed: generationContext.seed,
      level: generationContext.level,
      objectivesEnabled: generationContext.objectivesEnabled,
    };
  }

  const sameBaseSeed =
    options?.baseSeed ??
    (isDescriptor
      ? (sessionOrConfig.baseSeed ?? sessionOrConfig.seed)
      : undefined) ??
    baseConfig.seed;

  const generationContext = resolveSandboxGenerationContext(baseConfig, {
    ...options,
    ...(sameBaseSeed !== undefined && sameBaseSeed !== null
      ? { baseSeed: sameBaseSeed }
      : {}),
    previousBaseSeed,
  });

  return {
    resetMode,
    generationContext,
    sandboxConfig: generationContext.sandboxConfig,
    sandboxPayload: generationContext.payload,
    baseSeed: generationContext.baseSeed,
    seed: generationContext.seed,
    level: generationContext.level,
    objectivesEnabled: generationContext.objectivesEnabled,
  };
}
