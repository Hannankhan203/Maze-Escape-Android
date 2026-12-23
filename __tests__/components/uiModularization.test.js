import fs from 'fs';
import path from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import {
  INITIAL_AUTH_MODAL_STATE,
  INITIAL_SAVE_LOAD_STATE,
  isAnyExternalGameplayOverlayOpen,
  normalizeSaveLoadMode,
  normalizeSettingsTab,
  resolveExclusiveOverlayState,
  shouldShowLaunchAuthModal,
} from '../../src/app/overlayCoordinator';
import {
  buildInitialWeaponHud,
  cloneAbilityEffectTimers,
  createInitialSessionProgressState,
  extractTorchButtonFlags,
  getCollectibleSubtitlePriority,
} from '../../src/screens/gameplaySessionHelpers';
import { BATTERY_HUD_LEVELS } from '../../src/game/mechanics/flashlightConfig';
import {
  MAX_FLARE_AMMO,
  WEAPON_SLOTS,
  WEAPON_STATES,
} from '../../src/game/mechanics/flareGunConfig';
import { createInitialGameState } from '../../src/game/engine/gameReducer';

function readRoot(relPath) {
  return fs.readFileSync(path.join(__dirname, '..', '..', relPath), 'utf8');
}

describe('Prompt 18 — UI and Application Modularization', () => {
  describe('overlayCoordinator', () => {
    test('freezes defaults and normalizes settings tabs and save/load modes', () => {
      expect(Object.isFrozen(INITIAL_SAVE_LOAD_STATE)).toBe(true);
      expect(Object.isFrozen(INITIAL_AUTH_MODAL_STATE)).toBe(true);

      expect(normalizeSettingsTab('  graphics  ')).toBe('graphics');
      expect(normalizeSettingsTab('   ')).toBe('audio');
      expect(normalizeSettingsTab(null)).toBe('audio');

      expect(normalizeSaveLoadMode('save')).toBe('save');
      expect(normalizeSaveLoadMode('load')).toBe('load');
      expect(normalizeSaveLoadMode('unknown')).toBe('load');
    });

    test('computes external gameplay overlay and launch auth modal visibility', () => {
      expect(isAnyExternalGameplayOverlayOpen({})).toBe(false);
      expect(isAnyExternalGameplayOverlayOpen({ isSettingsOpen: true })).toBe(true);
      expect(isAnyExternalGameplayOverlayOpen({ isSaveLoadOpen: true })).toBe(true);
      expect(isAnyExternalGameplayOverlayOpen({ isHowToPlayOpen: true })).toBe(true);
      expect(isAnyExternalGameplayOverlayOpen({ isAboutOpen: true })).toBe(true);

      expect(
        shouldShowLaunchAuthModal({
          isTransitioning: true,
          authModalOpen: true,
        })
      ).toBe(false);
      expect(
        shouldShowLaunchAuthModal({
          isTransitioning: false,
          authModalOpen: true,
        })
      ).toBe(true);
      expect(
        shouldShowLaunchAuthModal({
          isPendingStartLaunch: true,
          isAuthLoading: false,
          hasActiveSession: false,
        })
      ).toBe(true);
      expect(
        shouldShowLaunchAuthModal({
          isPendingStartLaunch: true,
          isAuthLoading: true,
          hasActiveSession: false,
        })
      ).toBe(false);
      expect(
        shouldShowLaunchAuthModal({
          isPendingStartLaunch: true,
          isAuthLoading: false,
          hasActiveSession: true,
        })
      ).toBe(false);
    });

    test('enforces mutually exclusive overlay state transitions', () => {
      const settings = resolveExclusiveOverlayState('settings', {
        initialTab: 'controls',
      });
      expect(settings.isSettingsOpen).toBe(true);
      expect(settings.settingsInitialTab).toBe('controls');
      expect(settings.isSandboxConfigOpen).toBe(false);
      expect(settings.saveLoadState.open).toBe(false);
      expect(settings.isHowToPlayOpen).toBe(false);
      expect(settings.isAboutOpen).toBe(false);
      expect(settings.authModalState.open).toBe(false);

      const save = resolveExclusiveOverlayState('save_load', { mode: 'save' });
      expect(save.saveLoadState).toEqual({ open: true, mode: 'save' });
      expect(save.isSettingsOpen).toBe(false);

      const auth = resolveExclusiveOverlayState('auth', {
        initialMode: 'create_account',
        isLaunchGate: true,
      });
      expect(auth.authModalState).toEqual({
        open: true,
        initialMode: 'create_account',
        isLaunchGate: true,
      });

      const cleared = resolveExclusiveOverlayState('none');
      expect(cleared.isSettingsOpen).toBe(false);
      expect(cleared.isSandboxConfigOpen).toBe(false);
      expect(cleared.saveLoadState).toEqual({ open: false, mode: 'load' });
      expect(cleared.isHowToPlayOpen).toBe(false);
      expect(cleared.isAboutOpen).toBe(false);
      expect(cleared.authModalState).toEqual({
        open: false,
        initialMode: 'sign_in',
        isLaunchGate: false,
      });
    });
  });

  describe('gameplaySessionHelpers', () => {
    test('ranks collectible subtitle priorities deterministically', () => {
      expect(getCollectibleSubtitlePriority('gate_unlock')).toBe(12);
      expect(getCollectibleSubtitlePriority('exit')).toBe(12);
      expect(getCollectibleSubtitlePriority('keycard_blue')).toBe(10);
      expect(getCollectibleSubtitlePriority('echo_pulse')).toBe(9);
      expect(getCollectibleSubtitlePriority('health_pack')).toBe(8);
      expect(getCollectibleSubtitlePriority('generic_item')).toBe(7);
      expect(getCollectibleSubtitlePriority('locked_door')).toBe(6);
      expect(getCollectibleSubtitlePriority('pickup_rejected')).toBe(6);
    });

    test('extracts torch button flags and clones ability timers safely', () => {
      expect(
        extractTorchButtonFlags({
          active: true,
          isLit: true,
          level: BATTERY_HUD_LEVELS.CRITICAL,
          battery: 5,
        })
      ).toEqual({ active: true, isLit: true, isCritical: true, isEmpty: false });

      expect(extractTorchButtonFlags({ battery: 0 }).isEmpty).toBe(true);

      const timers = cloneAbilityEffectTimers({
        echoRevealRemainingMs: 1200,
        phantomVeilRemainingMs: -50,
        spectralCompassRemainingMs: NaN,
      });
      expect(timers).toEqual({
        echoRevealRemainingMs: 1200,
        phantomVeilRemainingMs: 0,
        spectralCompassRemainingMs: 0,
        timeFragmentRemainingMs: 0,
        watchersEyeRemainingMs: 0,
        spiritLanternRemainingMs: 0,
      });
    });

    test('builds initial weapon HUD with safe ammo clamping and chamber state', () => {
      const empty = buildInitialWeaponHud({
        maxFlareAmmo: 10,
        flareAmmo: 0,
        chamberLoaded: true,
      });
      expect(empty.equippedSlot).toBe(WEAPON_SLOTS.EMPTY_HANDS);
      expect(empty.state).toBe(WEAPON_STATES.EMPTY_HANDS);
      expect(empty.maxFlareAmmo).toBe(MAX_FLARE_AMMO);
      expect(empty.flareAmmo).toBe(0);
      expect(empty.chamberLoaded).toBe(false);
      expect(empty.reserveAmmo).toBe(0);

      const loaded = buildInitialWeaponHud({
        maxFlareAmmo: 4,
        flareAmmo: 3,
        chamberLoaded: true,
      });
      expect(loaded.flareAmmo).toBe(3);
      expect(loaded.chamberLoaded).toBe(true);
      expect(loaded.reserveAmmo).toBe(2);
    });

    test('initializes standard, restored, and sandbox sessions cleanly', () => {
      const base = createInitialGameState('p18-seed', {
        currentLevel: 1,
        objectivesEnabled: true,
      });
      const sceneData = {
        maze: base.maze,
        metadata: { level: 1, seed: base.seed, baseSeed: base.baseSeed },
      };

      const standard = createInitialSessionProgressState(sceneData);
      expect(standard.isSandbox).toBe(false);
      expect(standard.currentLevel).toBe(1);

      const restored = createInitialSessionProgressState(sceneData, {
        gameState: { ...base, health: 62 },
      });
      expect(restored.isSandbox).toBe(false);
      expect(restored.health).toBe(62);

      const sandbox = createInitialSessionProgressState(
        sceneData,
        { gameState: { ...base, health: 12 } },
        { isSandbox: true }
      );
      expect(sandbox.isSandbox).toBe(true);
      expect(sandbox.health).not.toBe(12);
    });
  });

  describe('Root entry point, provider order, and coordinator contracts', () => {
    test('App.js delegates cleanly to AppProviders and StartLaunchCoordinator', () => {
      const appSrc = readRoot('App.js');
      expect(appSrc).toContain("import AppProviders from './src/app/AppProviders';");
      expect(appSrc).toContain(
        "import StartLaunchCoordinator from './src/app/StartLaunchCoordinator';"
      );
      expect(appSrc).toContain("import { APP_FONT_ASSETS } from './src/app/appConfig';");
      expect(appSrc).toContain('ScreenOrientation.OrientationLock.LANDSCAPE');
      expect(appSrc).toContain('SplashScreen.preventAutoHideAsync()');
    });

    test('AppProviders preserves canonical root provider nesting order', () => {
      const src = readRoot('src/app/AppProviders.jsx');
      const order = [
        '<SafeAreaProvider>',
        '<AuthProvider',
        '<SettingsProvider>',
        '<AutosaveProvider>',
        '<AudioEngineProvider>',
        '<ModalPortalProvider>',
      ];
      let prevIdx = -1;
      for (const token of order) {
        const idx = src.indexOf(token);
        expect(idx).toBeGreaterThan(prevIdx);
        prevIdx = idx;
      }
    });

    test('appConfig preserves transition cover timing and loaded font registry', () => {
      const src = readRoot('src/app/appConfig.js');
      expect(src).toContain('export const START_OVERLAY_ENTRY_COVER_MS = 180;');
      expect(src).toContain('SpaceGrotesk_700Bold');
      expect(src).toContain('Inter_400Regular');
      expect(src).toContain('JetBrainsMono_400Regular');
      expect(src).toContain('export function useSystemReducedMotion()');
    });
  });
});
