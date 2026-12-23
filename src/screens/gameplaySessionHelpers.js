import {
  createInitialGameState,
  createRestoreCloudSaveAction,
  createStartSandboxAction,
  gameReducer,
} from '../game/engine/gameReducer';
import {
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  WEAPON_SLOTS,
  WEAPON_STATES,
  computeFlareReserveAmmo,
} from '../game/mechanics/flareGunConfig';
import { BATTERY_HUD_LEVELS } from '../game/mechanics/flashlightConfig';
import { isSandboxSession } from '../game/sandbox/sandboxSession';

/**
 * Pure HUD/session initialization and formatting helpers extracted from
 * GameplayScreen.jsx so they can be verified independently of React Native UI.
 */
export function getCollectibleSubtitlePriority(itemOrCueKey, cueKey) {
  const key = String(cueKey || itemOrCueKey || '').toLowerCase();
  if (key.includes('gate_unlock') || key === 'exit') return 12;
  if (key.includes('keycard')) return 10;
  if (
    key.includes('echo') ||
    key.includes('compass') ||
    key.includes('phantom') ||
    key.includes('warding') ||
    key.includes('time') ||
    key.includes('watchers') ||
    key.includes('lantern') ||
    key.includes('ability')
  ) {
    return 9;
  }
  if (
    key.includes('shard') ||
    key.includes('health') ||
    key.includes('energy') ||
    key.includes('battery') ||
    key.includes('flare')
  ) {
    return 8;
  }
  if (key.includes('rejected') || key.includes('locked')) return 6;
  return 7;
}

export function extractTorchButtonFlags(flashlightSnapshot) {
  const active = Boolean(flashlightSnapshot?.active);
  const isLit = Boolean(flashlightSnapshot?.isLit);
  const isCritical =
    flashlightSnapshot?.level === BATTERY_HUD_LEVELS.CRITICAL;
  const isEmpty = (Number(flashlightSnapshot?.battery) || 0) <= 0;
  return { active, isLit, isCritical, isEmpty };
}

export function cloneAbilityEffectTimers(activeEffects) {
  return {
    echoRevealRemainingMs: Math.max(
      0,
      Number(activeEffects?.echoRevealRemainingMs) || 0
    ),
    phantomVeilRemainingMs: Math.max(
      0,
      Number(activeEffects?.phantomVeilRemainingMs) || 0
    ),
    spectralCompassRemainingMs: Math.max(
      0,
      Number(activeEffects?.spectralCompassRemainingMs) || 0
    ),
    timeFragmentRemainingMs: Math.max(
      0,
      Number(activeEffects?.timeFragmentRemainingMs) || 0
    ),
    watchersEyeRemainingMs: Math.max(
      0,
      Number(activeEffects?.watchersEyeRemainingMs) || 0
    ),
    spiritLanternRemainingMs: Math.max(
      0,
      Number(activeEffects?.spiritLanternRemainingMs) || 0
    ),
  };
}

export function buildInitialWeaponHud(sourceState = null) {
  const maxFlareAmmo =
    Number.isInteger(sourceState?.maxFlareAmmo) && sourceState.maxFlareAmmo > 0
      ? Math.min(MAX_FLARE_AMMO, sourceState.maxFlareAmmo)
      : MAX_FLARE_AMMO;
  const flareAmmo =
    Number.isInteger(sourceState?.flareAmmo) && sourceState.flareAmmo >= 0
      ? Math.min(maxFlareAmmo, sourceState.flareAmmo)
      : Math.min(maxFlareAmmo, STARTING_FLARE_AMMO);
  const chamberLoaded =
    typeof sourceState?.chamberLoaded === 'boolean'
      ? flareAmmo > 0 && sourceState.chamberLoaded
      : flareAmmo > 0;
  return {
    equippedSlot: WEAPON_SLOTS.EMPTY_HANDS,
    state: WEAPON_STATES.EMPTY_HANDS,
    flareAmmo,
    maxFlareAmmo,
    reserveAmmo: computeFlareReserveAmmo(flareAmmo, chamberLoaded),
    chamberLoaded,
    isAiming: false,
    aimWeight: 0,
    isReloading: false,
    reloadProgress: 0,
    canFire: false,
    canReload: false,
  };
}

export function createInitialSessionProgressState(
  mazeSceneData,
  restoredSavePayload = null,
  options = {}
) {
  const maze = mazeSceneData?.maze || null;
  const meta = mazeSceneData?.metadata || {};
  const isSandboxMode = Boolean(
    options?.isSandbox || isSandboxSession(maze) || isSandboxSession(meta)
  );
  const restoredGs = isSandboxMode
    ? null
    : restoredSavePayload?.gameState || null;

  if (!restoredGs && isSandboxMode) {
    const resolvedSandboxConfig =
      options?.sandboxConfig ??
      maze?.sandboxConfig ??
      meta?.sandboxConfig ??
      null;
    const prebuiltAction =
      options?.sandboxStartAction ||
      (maze && Array.isArray(maze.grid)
        ? {
            type: 'START_SANDBOX',
            maze,
            level: meta.level ?? maze.level ?? 1,
            seed: meta.seed ?? maze.seed,
            baseSeed: meta.baseSeed ?? maze.baseSeed,
            objectivesEnabled:
              meta.objectivesEnabled !== undefined
                ? meta.objectivesEnabled !== false
                : maze.objectivesEnabled !== false,
            sandboxConfig: resolvedSandboxConfig,
          }
        : createStartSandboxAction(resolvedSandboxConfig, {
            level: meta.level ?? maze?.level ?? 1,
            seed: meta.seed ?? maze?.seed,
            baseSeed: meta.baseSeed ?? maze?.baseSeed,
          }));
    return gameReducer(undefined, prebuiltAction);
  }

  const baseState = createInitialGameState({
    maze,
    level: restoredGs?.currentLevel ?? meta.level ?? maze?.level ?? 1,
    seed: restoredGs?.seed ?? meta.seed ?? maze?.seed,
    baseSeed: restoredGs?.baseSeed ?? meta.baseSeed ?? maze?.baseSeed,
    objectivesEnabled:
      restoredGs?.objectivesEnabled !== undefined
        ? restoredGs.objectivesEnabled !== false
        : meta.objectivesEnabled !== undefined
          ? meta.objectivesEnabled !== false
          : maze?.objectivesEnabled !== false,
    maxHealth: restoredGs?.maxHealth ?? 100,
    health: restoredGs?.health,
    maxBattery: restoredGs?.maxBattery ?? 100,
    battery: restoredGs?.battery,
    maxFlareAmmo: restoredGs?.maxFlareAmmo,
    flareAmmo: restoredGs?.flareAmmo,
    chamberLoaded: restoredGs?.chamberLoaded,
    isSandbox: false,
    sandboxConfig: null,
  });

  if (restoredGs) {
    return gameReducer(baseState, createRestoreCloudSaveAction(restoredGs));
  }
  return baseState;
}
