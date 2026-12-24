import fs from 'fs';
import path from 'path';

const mockCreatedPlayers = [];
const mockSetAudioModeAsync = jest.fn(() => Promise.resolve());
let mockCreateAudioPlayerImpl = (source) => {
  const player = {
    source,
    loop: false,
    muted: false,
    volume: 1,
    playing: false,
    play: jest.fn(() => {
      player.playing = true;
    }),
    pause: jest.fn(() => {
      player.playing = false;
    }),
    seekTo: jest.fn(() => undefined),
    remove: jest.fn(),
    release: jest.fn(),
  };
  mockCreatedPlayers.push(player);
  return player;
};

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn((source) => mockCreateAudioPlayerImpl(source)),
  setAudioModeAsync: (...args) => mockSetAudioModeAsync(...args),
}));

import { createAudioPlayer } from 'expo-audio';
import {
  APP_AUDIO_MODE_POLICY,
  configureAppAudioMode,
} from '../../src/game/audio/audioModePolicy';
import { HazardSfxController } from '../../src/game/audio/HazardSfxController';
import {
  HidingSpotSfxController,
  MAX_CACHED_PLAYERS as HIDING_MAX_CACHED_PLAYERS,
} from '../../src/game/audio/HidingSpotSfxController';
import {
  EnvironmentalFurnitureSfxController,
  MAX_CACHED_PLAYERS as FURNITURE_MAX_CACHED_PLAYERS,
} from '../../src/game/audio/EnvironmentalFurnitureSfxController';
import { AdaptiveChaseMusicController } from '../../src/game/audio/AdaptiveChaseMusicController';
import { CollectibleSfxController } from '../../src/game/audio/CollectibleSfxController';
import { ElevatorAudioController } from '../../src/game/audio/ElevatorAudioController';
import { EnemySfxController } from '../../src/game/audio/EnemySfxController';
import { FlashlightSfxController } from '../../src/game/audio/FlashlightSfxController';
import { HorrorDirectorAudioController } from '../../src/game/audio/HorrorDirectorAudioController';
import { PauseMenuAmbienceController } from '../../src/game/audio/PauseMenuAmbienceController';
import { PlayerVocalController } from '../../src/game/audio/PlayerVocalController';
import { StartScreenAmbienceController } from '../../src/game/audio/StartScreenAmbienceController';

const ROOT_DIR = path.resolve(__dirname, '../..');
const AUDIO_DIR = path.join(ROOT_DIR, 'src', 'game', 'audio');

const HIDING_CUES = [
  'cupboard_door_open',
  'cupboard_door_close',
  'cupboard_enter',
  'cupboard_exit',
  'cupboard_forced_exit',
  'cupboard_warning',
  'platform_mount',
  'platform_dismount',
  'platform_forced_exit',
  'platform_warning',
  'crawlspace_enter',
  'crawlspace_exit',
  'alcove_enter',
];

const FURNITURE_CUES = [
  'chair_tip_full',
  'chair_wobble',
  'chair_overturned_settle',
  'chair_overturned_creak',
  'desk_joint_snap',
  'desk_creak',
  'desk_paper_flutter',
  'cabinet_drawer_rail',
  'locker_hinge_creak',
];

describe('AND-002 — Global Android audio focus policy', () => {
  beforeEach(() => {
    mockCreatedPlayers.length = 0;
    mockSetAudioModeAsync.mockClear();
    mockCreateAudioPlayerImpl = (source) => {
      const player = {
        source,
        loop: false,
        muted: false,
        volume: 1,
        playing: false,
        play: jest.fn(() => {
          player.playing = true;
        }),
        pause: jest.fn(() => {
          player.playing = false;
        }),
        seekTo: jest.fn(() => undefined),
        remove: jest.fn(),
        release: jest.fn(),
      };
      mockCreatedPlayers.push(player);
      return player;
    };
  });

  test('APP_AUDIO_MODE_POLICY enforces duckOthers and safe Android defaults', () => {
    expect(APP_AUDIO_MODE_POLICY).toEqual({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      allowsRecording: false,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
    });
    expect(Object.isFrozen(APP_AUDIO_MODE_POLICY)).toBe(true);
  });

  test('configureAppAudioMode passes canonical policy and swallows sync/async errors', async () => {
    const okFn = jest.fn(() => Promise.resolve());
    await configureAppAudioMode(okFn);
    expect(okFn).toHaveBeenCalledTimes(1);
    expect(okFn).toHaveBeenCalledWith(APP_AUDIO_MODE_POLICY);

    const rejectingFn = jest.fn(() => Promise.reject(new Error('audio fail')));
    await expect(configureAppAudioMode(rejectingFn)).resolves.toBeUndefined();

    const throwingFn = jest.fn(() => {
      throw new Error('sync fail');
    });
    expect(configureAppAudioMode(throwingFn)).toBeNull();
    expect(configureAppAudioMode(null)).toBeNull();
  });

  test('all audio controllers delegate exclusively to configureAppAudioMode with no inline policy', () => {
    const files = fs
      .readdirSync(AUDIO_DIR)
      .filter((name) => name.endsWith('Controller.js'));
    expect(files.length).toBe(12);

    for (const file of files) {
      const content = fs.readFileSync(path.join(AUDIO_DIR, file), 'utf8');
      expect({ file, hasMixWithOthers: /mixWithOthers/.test(content) }).toEqual({
        file,
        hasMixWithOthers: false,
      });
      expect({
        file,
        hasInlinePolicy: /interruptionMode\s*:/.test(content),
      }).toEqual({
        file,
        hasInlinePolicy: false,
      });
      expect({
        file,
        usesSharedHelper: /configureAppAudioMode\(\s*setAudioModeAsync\s*\)/.test(
          content
        ),
      }).toEqual({
        file,
        usesSharedHelper: true,
      });
      expect({
        file,
        importsSharedHelper: /from\s+['"]\.\/audioModePolicy['"]/.test(content),
      }).toEqual({
        file,
        importsSharedHelper: true,
      });
    }
  });

  test('HazardSfxController initializes global audio mode to duckOthers and ignores repeated calls', () => {
    const hazard = new HazardSfxController({ master: 0.8, effects: 0.8, muted: false });
    hazard._ensureAudioModeConfigured();
    hazard._ensureAudioModeConfigured();

    expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);
    expect(mockSetAudioModeAsync).toHaveBeenCalledWith(APP_AUDIO_MODE_POLICY);
    expect(mockSetAudioModeAsync.mock.calls[0][0].interruptionMode).toBe(
      'duckOthers'
    );

    hazard.dispose();
  });

  describe.each([
    { name: 'AdaptiveChaseMusicController', Controller: AdaptiveChaseMusicController },
    { name: 'CollectibleSfxController', Controller: CollectibleSfxController },
    { name: 'ElevatorAudioController', Controller: ElevatorAudioController },
    { name: 'EnemySfxController', Controller: EnemySfxController },
    {
      name: 'EnvironmentalFurnitureSfxController',
      Controller: EnvironmentalFurnitureSfxController,
    },
    { name: 'FlashlightSfxController', Controller: FlashlightSfxController },
    { name: 'HidingSpotSfxController', Controller: HidingSpotSfxController },
    { name: 'HorrorDirectorAudioController', Controller: HorrorDirectorAudioController },
    { name: 'PauseMenuAmbienceController', Controller: PauseMenuAmbienceController },
    { name: 'PlayerVocalController', Controller: PlayerVocalController },
  ])('AUD-L1 — $name', ({ Controller }) => {
    test('configures canonical duckOthers policy once, ignores errors, and disposes cleanly', async () => {
      const controller = new Controller({ master: 0.8, effects: 0.8, muted: false });
      controller._ensureAudioModeConfigured();
      controller._ensureAudioModeConfigured();

      expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);
      expect(mockSetAudioModeAsync).toHaveBeenCalledWith(APP_AUDIO_MODE_POLICY);
      expect(controller._audioModeConfigured).toBe(true);

      // Verify async rejection and sync throw do not escape
      mockSetAudioModeAsync.mockClear();
      mockSetAudioModeAsync.mockImplementationOnce(() =>
        Promise.reject(new Error('rejected mode'))
      );
      const rejectCtrl = new Controller({ master: 0.8, effects: 0.8, muted: false });
      expect(() => rejectCtrl._ensureAudioModeConfigured()).not.toThrow();
      expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);
      await Promise.resolve();

      mockSetAudioModeAsync.mockClear();
      mockSetAudioModeAsync.mockImplementationOnce(() => {
        throw new Error('sync mode error');
      });
      const throwCtrl = new Controller({ master: 0.8, effects: 0.8, muted: false });
      expect(() => throwCtrl._ensureAudioModeConfigured()).not.toThrow();
      expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);

      controller.dispose();
      rejectCtrl.dispose();
      throwCtrl.dispose();
    });
  });

  test('AUD-L1 — StartScreenAmbienceController preserves async audio mode configuration, error resilience, and disposal', async () => {
    let resolvePending;
    mockSetAudioModeAsync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        })
    );

    const controller = new StartScreenAmbienceController({
      master: 0.8,
      ambience: 0.6,
      muted: false,
    });
    const initPromise = controller._ensureAudioModeConfigured();
    expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);
    expect(mockSetAudioModeAsync).toHaveBeenCalledWith(APP_AUDIO_MODE_POLICY);
    expect(controller._audioModeConfigured).toBe(false);

    resolvePending();
    await expect(initPromise).resolves.toBe(true);
    expect(controller._audioModeConfigured).toBe(true);
    expect(controller._isAvailable).toBe(true);

    // Repeated call is a no-op
    await expect(controller._ensureAudioModeConfigured()).resolves.toBe(true);
    expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);

    // Async rejection still allows safe playback fallback
    mockSetAudioModeAsync.mockClear();
    mockSetAudioModeAsync.mockImplementationOnce(() =>
      Promise.reject(new Error('mode rejected'))
    );
    const rejectCtrl = new StartScreenAmbienceController();
    await expect(rejectCtrl._ensureAudioModeConfigured()).resolves.toBe(true);
    expect(rejectCtrl._audioModeConfigured).toBe(true);
    expect(rejectCtrl._isAvailable).toBe(true);

    // Sync throw still allows safe playback fallback
    mockSetAudioModeAsync.mockClear();
    mockSetAudioModeAsync.mockImplementationOnce(() => {
      throw new Error('sync mode error');
    });
    const throwCtrl = new StartScreenAmbienceController();
    await expect(throwCtrl._ensureAudioModeConfigured()).resolves.toBe(true);
    expect(throwCtrl._audioModeConfigured).toBe(true);
    expect(throwCtrl._isAvailable).toBe(true);

    controller.dispose();
    rejectCtrl.dispose();
    throwCtrl.dispose();
  });
});

describe('AND-005 — Bounded native AudioPlayer pools', () => {
  beforeEach(() => {
    mockCreatedPlayers.length = 0;
    mockSetAudioModeAsync.mockClear();
    createAudioPlayer.mockClear();
    mockCreateAudioPlayerImpl = (source) => {
      const player = {
        source,
        loop: false,
        muted: false,
        volume: 1,
        playing: false,
        play: jest.fn(() => {
          player.playing = true;
        }),
        pause: jest.fn(() => {
          player.playing = false;
        }),
        seekTo: jest.fn(() => undefined),
        remove: jest.fn(),
        release: jest.fn(),
      };
      mockCreatedPlayers.push(player);
      return player;
    };
  });

  describe.each([
    {
      name: 'HidingSpotSfxController',
      Controller: HidingSpotSfxController,
      maxPlayers: HIDING_MAX_CACHED_PLAYERS,
      cues: HIDING_CUES,
      expectedLimit: 10,
    },
    {
      name: 'EnvironmentalFurnitureSfxController',
      Controller: EnvironmentalFurnitureSfxController,
      maxPlayers: FURNITURE_MAX_CACHED_PLAYERS,
      cues: FURNITURE_CUES,
      expectedLimit: 6,
    },
  ])('$name', ({ Controller, maxPlayers, cues, expectedLimit }) => {
    test('exports explicit bounded pool limit', () => {
      expect(maxPlayers).toBe(expectedLimit);
    });

    test('never exceeds pool limit and evicts least-recently-used inactive player', () => {
      const controller = new Controller({ master: 0.8, effects: 0.8, muted: false });

      // Fill pool to capacity
      for (let i = 0; i < maxPlayers; i += 1) {
        expect(controller._getOrCreatePlayer(cues[i])).toBeTruthy();
      }
      expect(controller._players.size).toBe(maxPlayers);

      // Touch oldest cue so cues[1] becomes the LRU candidate
      const firstPlayer = controller._players.get(cues[0]);
      const secondPlayer = controller._players.get(cues[1]);
      expect(controller._getOrCreatePlayer(cues[0])).toBe(firstPlayer);

      // Requesting one more cue must evict cues[1] and dispose it
      const nextCue = cues[maxPlayers];
      expect(controller._getOrCreatePlayer(nextCue)).toBeTruthy();
      expect(controller._players.size).toBe(maxPlayers);
      expect(controller._players.has(cues[0])).toBe(true);
      expect(controller._players.has(cues[1])).toBe(false);
      expect(controller._players.has(nextCue)).toBe(true);
      expect(secondPlayer.volume).toBe(0);
      expect(secondPlayer.pause).toHaveBeenCalledTimes(1);
      expect(secondPlayer.remove).toHaveBeenCalledTimes(1);
      expect(firstPlayer.remove).not.toHaveBeenCalled();

      controller.dispose();
    });

    test('protects active/playing players during eviction and falls back to null when all slots are active', () => {
      const controller = new Controller({ master: 0.8, effects: 0.8, muted: false });
      const now = Date.now();

      for (let i = 0; i < maxPlayers; i += 1) {
        const player = controller._getOrCreatePlayer(cues[i]);
        expect(player).toBeTruthy();
      }

      // Mark oldest as actively playing via native flag, second via active window
      const p0 = controller._players.get(cues[0]);
      const p1 = controller._players.get(cues[1]);
      const p2 = controller._players.get(cues[2]);
      p0.playing = true;
      controller._activeUntilByCue.set(cues[1], now + 5000);

      // Eviction must skip p0 and p1 and evict p2
      expect(controller._getOrCreatePlayer(cues[maxPlayers])).toBeTruthy();
      expect(controller._players.has(cues[0])).toBe(true);
      expect(controller._players.has(cues[1])).toBe(true);
      expect(controller._players.has(cues[2])).toBe(false);
      expect(p0.remove).not.toHaveBeenCalled();
      expect(p1.remove).not.toHaveBeenCalled();
      expect(p2.remove).toHaveBeenCalledTimes(1);

      // Mark every cached player active — pool must refuse to exceed limit or interrupt playback
      for (const p of controller._players.values()) {
        p.playing = true;
      }
      const refused = controller._getOrCreatePlayer(cues[maxPlayers + 1]);
      expect(refused).toBeNull();
      expect(controller._players.size).toBe(maxPlayers);

      controller.dispose();
    });

    test('uses release() fallback when remove() is absent and clears all references on dispose', () => {
      mockCreateAudioPlayerImpl = (source) => {
        const player = {
          source,
          loop: false,
          muted: false,
          volume: 1,
          playing: false,
          play: jest.fn(),
          pause: jest.fn(),
          seekTo: jest.fn(() => undefined),
          release: jest.fn(),
        };
        mockCreatedPlayers.push(player);
        return player;
      };

      const controller = new Controller({ master: 0.8, effects: 0.8, muted: false });
      const created = controller._getOrCreatePlayer(cues[0]);
      expect(created).toBeTruthy();

      // Token is invalidated on background/dispose
      const tokenBefore = controller._playTokens[cues[0]] || 0;
      controller.handleAppBackground();
      expect(controller._players.size).toBe(0);
      expect(controller._activeUntilByCue.size).toBe(0);
      expect(created.release).toHaveBeenCalledTimes(1);
      expect(controller._playTokens[cues[0]]).toBeGreaterThan(tokenBefore);

      // Re-create after foreground, then dispose twice safely
      controller.handleAppForeground();
      const created2 = controller._getOrCreatePlayer(cues[1]);
      expect(created2).toBeTruthy();
      controller.dispose();
      controller.dispose();

      expect(controller._players.size).toBe(0);
      expect(controller._activeUntilByCue.size).toBe(0);
      expect(created2.release).toHaveBeenCalledTimes(1);
      expect(controller._getOrCreatePlayer(cues[2])).toBeNull();
    });

    test('handles createAudioPlayer failures and throwing remove() gracefully', () => {
      const controller = new Controller({ master: 0.8, effects: 0.8, muted: false });

      mockCreateAudioPlayerImpl = () => {
        throw new Error('MediaCodec exhausted');
      };
      expect(controller._getOrCreatePlayer(cues[0])).toBeNull();
      expect(controller._players.size).toBe(0);

      mockCreateAudioPlayerImpl = () => null;
      expect(controller._getOrCreatePlayer(cues[0])).toBeNull();
      expect(controller._players.size).toBe(0);

      mockCreateAudioPlayerImpl = (source) => ({
        source,
        loop: false,
        muted: false,
        volume: 1,
        playing: false,
        play: jest.fn(),
        pause: jest.fn(() => {
          throw new Error('already stopped');
        }),
        remove: jest.fn(() => {
          throw new Error('already released');
        }),
      });
      expect(controller._getOrCreatePlayer(cues[0])).toBeTruthy();
      expect(() => controller.dispose()).not.toThrow();
      expect(controller._players.size).toBe(0);
    });
  });
});
