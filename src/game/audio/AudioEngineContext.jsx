import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import { useSettingsOptional } from '../../context/SettingsContext';
import {
  StartScreenAmbienceController,
  normalizeAudioSettings,
} from './StartScreenAmbienceController';
import { PauseMenuAmbienceController } from './PauseMenuAmbienceController';
import { FlashlightSfxController } from './FlashlightSfxController';
import {
  CollectibleSfxController,
  getCollectibleSfxCueForItem,
  getCollectibleSfxSubtitle,
} from './CollectibleSfxController';
import {
  ElevatorAudioController,
  getElevatorCueSubtitle,
} from './ElevatorAudioController';
import { EnvironmentalFurnitureSfxController } from './EnvironmentalFurnitureSfxController';
import { HidingSpotSfxController } from './HidingSpotSfxController';
import { EnemySfxController } from './EnemySfxController';
import { HazardSfxController } from './HazardSfxController';
import { HorrorDirectorAudioController } from './HorrorDirectorAudioController';
import { AdaptiveChaseMusicController } from './AdaptiveChaseMusicController';
import { PlayerVocalController } from './PlayerVocalController';
import { AudioEngineContext } from './useAudioEngine';

const DEFAULT_SETTINGS = Object.freeze({
  master: AUDIO_DEFAULTS.master,
  ambience: AUDIO_DEFAULTS.ambience,
  effects: AUDIO_DEFAULTS.effects,
  music: AUDIO_DEFAULTS.music,
  muted: AUDIO_DEFAULTS.muted,
  spatialAudio: true,
  subtitles: Boolean(AUDIO_DEFAULTS.subtitles),
});

function clampUnit(value, fallback) {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'object'
  ) {
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function normalizeAudioMixSettings(raw = {}) {
  const controllerNormalized = normalizeAudioSettings(raw);
  return {
    master: controllerNormalized.master,
    ambience: controllerNormalized.ambience,
    effects: clampUnit(raw?.effects, DEFAULT_SETTINGS.effects),
    music: clampUnit(raw?.music, DEFAULT_SETTINGS.music),
    muted: controllerNormalized.muted,
    spatialAudio:
      typeof raw?.spatialAudio === 'boolean'
        ? raw.spatialAudio
        : DEFAULT_SETTINGS.spatialAudio,
    subtitles:
      typeof raw?.subtitles === 'boolean'
        ? raw.subtitles
        : DEFAULT_SETTINGS.subtitles,
  };
}

function areAudioMixSettingsEqual(a, b) {
  if (!a || !b) return false;
  return (
    a.master === b.master &&
    a.ambience === b.ambience &&
    a.effects === b.effects &&
    a.music === b.music &&
    a.muted === b.muted &&
    a.spatialAudio === b.spatialAudio &&
    a.subtitles === b.subtitles
  );
}

/**
 * Centralized native audio lifecycle provider for THE ABYSS.
 *
 * Owns both the StartScreenAmbienceController and PauseMenuAmbienceController
 * inside a single engine provider so they never overlap or conflict. Modals
 * and routine re-renders never restart atmospheric playback; Android AppState
 * silences/pauses ambience in the background and resumes cleanly on foreground;
 * and SettingsContext audio edits propagate live to the active controller.
 */
export function AudioEngineProvider({
  initialAudioSettings = DEFAULT_SETTINGS,
  children,
}) {
  const settingsContext = useSettingsOptional();

  const normalizedInitial = useMemo(
    () =>
      normalizeAudioMixSettings(
        settingsContext?.audio || initialAudioSettings || DEFAULT_SETTINGS
      ),
    // Initial settings are read once on mount; subsequent hydration/user edits sync reactively.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [audioSettings, setAudioSettings] = useState(normalizedInitial);
  const [isAvailable, setIsAvailable] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPauseAmbiencePlaying, setIsPauseAmbiencePlaying] = useState(false);
  const [controllerState, setControllerState] = useState('idle');

  const controllerRef = useRef(null);
  const pauseControllerRef = useRef(null);
  const flashlightSfxRef = useRef(null);
  const collectibleSfxRef = useRef(null);
  const elevatorAudioRef = useRef(null);
  const furnitureSfxRef = useRef(null);
  const hidingSfxRef = useRef(null);
  const enemySfxRef = useRef(null);
  const hazardSfxRef = useRef(null);
  const horrorDirectorAudioRef = useRef(null);
  const adaptiveMusicRef = useRef(null);
  const playerVocalRef = useRef(null);
  const subtitleListenersRef = useRef(new Set());
  const subtitleClearListenersRef = useRef(new Set());
  const subtitleSeqRef = useRef(0);
  const audioSettingsRef = useRef(normalizedInitial);
  const isMountedRef = useRef(true);
  const isAppBackgroundedRef = useRef(
    (AppState.currentState || 'active') !== 'active'
  );

  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new StartScreenAmbienceController(
        audioSettingsRef.current,
        {
          onStateChange: (snapshot) => {
            if (!isMountedRef.current) return;
            setIsAvailable(Boolean(snapshot.isAvailable));
            setIsPlaying(Boolean(snapshot.isPlaying));
            setControllerState(snapshot.state);
          },
        }
      );
    }
    return controllerRef.current;
  }, []);

  const getPauseController = useCallback(() => {
    if (!pauseControllerRef.current) {
      const pauseCtrl = new PauseMenuAmbienceController();
      pauseCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        ambience: audioSettingsRef.current.ambience,
        muted: audioSettingsRef.current.muted,
      });
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        pauseCtrl.handleAppBackground();
      }
      pauseControllerRef.current = pauseCtrl;
    }
    return pauseControllerRef.current;
  }, []);

  const getFlashlightSfxController = useCallback(() => {
    if (!flashlightSfxRef.current) {
      const sfxCtrl = new FlashlightSfxController({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        sfxCtrl.handleAppBackground();
      }
      flashlightSfxRef.current = sfxCtrl;
    }
    return flashlightSfxRef.current;
  }, []);

  const getCollectibleSfxController = useCallback(() => {
    if (!collectibleSfxRef.current) {
      const sfxCtrl = new CollectibleSfxController({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        sfxCtrl.handleAppBackground();
      }
      collectibleSfxRef.current = sfxCtrl;
    }
    return collectibleSfxRef.current;
  }, []);

  const emitAudioSubtitle = useCallback(
    (entryOrText, options = {}) => {
      if (!isMountedRef.current || !entryOrText) return false;
      let text = '';
      let id = null;
      let category = 'sfx';
      let priority = 5;

      if (typeof entryOrText === 'string') {
        text = entryOrText.trim();
        id = options?.id ?? null;
        category = options?.category ?? 'sfx';
        priority = Number.isFinite(Number(options?.priority))
          ? Number(options.priority)
          : 5;
      } else if (typeof entryOrText === 'object') {
        text = typeof entryOrText.text === 'string' ? entryOrText.text.trim() : '';
        id = entryOrText.id ?? options?.id ?? null;
        category = entryOrText.category ?? options?.category ?? 'sfx';
        priority = Number.isFinite(Number(entryOrText.priority))
          ? Number(entryOrText.priority)
          : Number.isFinite(Number(options?.priority))
            ? Number(options.priority)
            : 5;
      }

      if (!text) return false;
      subtitleSeqRef.current += 1;
      const finalId =
        id !== null && id !== undefined
          ? id
          : `sub:${category}:${subtitleSeqRef.current}`;
      const normalizedEntry = {
        id: finalId,
        text,
        category,
        priority,
        timestampMs: Date.now(),
      };

      for (const listener of subtitleListenersRef.current) {
        try {
          listener(normalizedEntry);
        } catch {
          // Isolate subtitle subscriber errors.
        }
      }
      return true;
    },
    []
  );

  const clearAudioSubtitles = useCallback((reason = 'manual') => {
    for (const listener of subtitleClearListenersRef.current) {
      try {
        listener(reason);
      } catch {
        // Isolate subtitle clear errors.
      }
    }
  }, []);

  const getElevatorAudioController = useCallback(() => {
    if (!elevatorAudioRef.current) {
      const elevatorCtrl = new ElevatorAudioController(
        {
          master: audioSettingsRef.current.master,
          effects: audioSettingsRef.current.effects,
          muted: audioSettingsRef.current.muted,
        },
        {
          onSubtitle: emitAudioSubtitle,
          onClearSubtitles: clearAudioSubtitles,
        }
      );
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        elevatorCtrl.handleAppBackground();
      }
      elevatorAudioRef.current = elevatorCtrl;
    }
    return elevatorAudioRef.current;
  }, [clearAudioSubtitles, emitAudioSubtitle]);

  const getFurnitureSfxController = useCallback(() => {
    if (!furnitureSfxRef.current) {
      const sfxCtrl = new EnvironmentalFurnitureSfxController({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        sfxCtrl.handleAppBackground();
      }
      furnitureSfxRef.current = sfxCtrl;
    }
    return furnitureSfxRef.current;
  }, []);

  const getHidingSfxController = useCallback(() => {
    if (!hidingSfxRef.current) {
      const sfxCtrl = new HidingSpotSfxController(
        {
          master: audioSettingsRef.current.master,
          effects: audioSettingsRef.current.effects,
          muted: audioSettingsRef.current.muted,
        },
        {
          onSubtitle: emitAudioSubtitle,
        }
      );
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        sfxCtrl.handleAppBackground();
      }
      hidingSfxRef.current = sfxCtrl;
    }
    return hidingSfxRef.current;
  }, [emitAudioSubtitle]);

  const getEnemySfxController = useCallback(() => {
    if (!enemySfxRef.current) {
      const sfxCtrl = new EnemySfxController(
        {
          master: audioSettingsRef.current.master,
          effects: audioSettingsRef.current.effects,
          muted: audioSettingsRef.current.muted,
          spatialAudio: audioSettingsRef.current.spatialAudio,
        },
        {
          onSubtitle: emitAudioSubtitle,
        }
      );
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        sfxCtrl.handleAppBackground();
      }
      enemySfxRef.current = sfxCtrl;
    }
    return enemySfxRef.current;
  }, [emitAudioSubtitle]);

  const getHazardSfxController = useCallback(() => {
    if (!hazardSfxRef.current) {
      const sfxCtrl = new HazardSfxController(
        {
          master: audioSettingsRef.current.master,
          effects: audioSettingsRef.current.effects,
          muted: audioSettingsRef.current.muted,
          spatialAudio: audioSettingsRef.current.spatialAudio,
          subtitles: audioSettingsRef.current.subtitles,
        },
        {
          onSubtitle: emitAudioSubtitle,
        }
      );
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        sfxCtrl.handleAppBackground();
      }
      hazardSfxRef.current = sfxCtrl;
    }
    return hazardSfxRef.current;
  }, [emitAudioSubtitle]);

  const getHorrorDirectorAudioController = useCallback(() => {
    if (!horrorDirectorAudioRef.current) {
      const horrorCtrl = new HorrorDirectorAudioController(
        {
          master: audioSettingsRef.current.master,
          ambience: audioSettingsRef.current.ambience,
          effects: audioSettingsRef.current.effects,
          muted: audioSettingsRef.current.muted,
          subtitles: audioSettingsRef.current.subtitles,
        },
        {
          onSubtitle: emitAudioSubtitle,
        }
      );
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        horrorCtrl.handleAppBackground();
      }
      horrorDirectorAudioRef.current = horrorCtrl;
    }
    return horrorDirectorAudioRef.current;
  }, [emitAudioSubtitle]);

  const getAdaptiveMusicController = useCallback(() => {
    if (!adaptiveMusicRef.current) {
      const musicCtrl = new AdaptiveChaseMusicController({
        master: audioSettingsRef.current.master,
        music: audioSettingsRef.current.music,
        muted: audioSettingsRef.current.muted,
      });
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        musicCtrl.handleAppBackground();
      }
      adaptiveMusicRef.current = musicCtrl;
    }
    return adaptiveMusicRef.current;
  }, []);

  const getPlayerVocalController = useCallback(() => {
    if (!playerVocalRef.current) {
      const vocalCtrl = new PlayerVocalController(
        {
          master: audioSettingsRef.current.master,
          effects: audioSettingsRef.current.effects,
          muted: audioSettingsRef.current.muted,
        },
        {
          onSubtitle: emitAudioSubtitle,
        }
      );
      if (
        isAppBackgroundedRef.current ||
        (AppState.currentState || 'active') !== 'active'
      ) {
        vocalCtrl.handleAppBackground();
      }
      playerVocalRef.current = vocalCtrl;
    }
    return playerVocalRef.current;
  }, [emitAudioSubtitle]);

  // React to SettingsContext audio changes (local hydration, cloud hydration, user edits, sign-out)
  useEffect(() => {
    if (!settingsContext?.audio) {
      return;
    }

    const prevMix = audioSettingsRef.current;
    const nextMix = normalizeAudioMixSettings(settingsContext.audio);
    if (areAudioMixSettingsEqual(prevMix, nextMix)) {
      return;
    }

    audioSettingsRef.current = nextMix;
    setAudioSettings(nextMix);

    if (prevMix.subtitles && !nextMix.subtitles) {
      clearAudioSubtitles('disabled');
    }

    if (controllerRef.current) {
      controllerRef.current.updateAudioSettings({
        master: nextMix.master,
        ambience: nextMix.ambience,
        muted: nextMix.muted,
      });
    }
    if (pauseControllerRef.current) {
      pauseControllerRef.current.setVolumeSettings({
        master: nextMix.master,
        ambience: nextMix.ambience,
        muted: nextMix.muted,
      });
    }
    if (flashlightSfxRef.current) {
      flashlightSfxRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
      });
    }
    if (collectibleSfxRef.current) {
      collectibleSfxRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
      });
    }
    if (elevatorAudioRef.current) {
      elevatorAudioRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
      });
    }
    if (furnitureSfxRef.current) {
      furnitureSfxRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
      });
    }
    if (hidingSfxRef.current) {
      hidingSfxRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
      });
    }
    if (enemySfxRef.current) {
      enemySfxRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
        spatialAudio: nextMix.spatialAudio,
      });
    }
    if (hazardSfxRef.current) {
      hazardSfxRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
        spatialAudio: nextMix.spatialAudio,
        subtitles: nextMix.subtitles,
      });
      if (prevMix.subtitles && !nextMix.subtitles) {
        hazardSfxRef.current.clearRecentSubtitles();
      }
    }
    if (horrorDirectorAudioRef.current) {
      horrorDirectorAudioRef.current.setVolumeSettings({
        master: nextMix.master,
        ambience: nextMix.ambience,
        effects: nextMix.effects,
        muted: nextMix.muted,
        subtitles: nextMix.subtitles,
      });
    }
    if (adaptiveMusicRef.current) {
      adaptiveMusicRef.current.setVolumeSettings({
        master: nextMix.master,
        music: nextMix.music,
        muted: nextMix.muted,
      });
    }
    if (playerVocalRef.current) {
      playerVocalRef.current.setVolumeSettings({
        master: nextMix.master,
        effects: nextMix.effects,
        muted: nextMix.muted,
      });
    }
  }, [clearAudioSubtitles, settingsContext?.audio]);

  // Android foreground/background AppState lifecycle management
  useEffect(() => {
    const controller = getController();
    let lastAppState = AppState.currentState || 'active';
    isAppBackgroundedRef.current = lastAppState !== 'active';

    if (lastAppState !== 'active') {
      controller.pauseForBackground();
      pauseControllerRef.current?.handleAppBackground();
      flashlightSfxRef.current?.handleAppBackground();
      collectibleSfxRef.current?.handleAppBackground();
      elevatorAudioRef.current?.handleAppBackground();
      furnitureSfxRef.current?.handleAppBackground();
      hidingSfxRef.current?.handleAppBackground();
      enemySfxRef.current?.handleAppBackground();
      hazardSfxRef.current?.handleAppBackground();
      horrorDirectorAudioRef.current?.handleAppBackground();
      adaptiveMusicRef.current?.handleAppBackground();
      playerVocalRef.current?.handleAppBackground();
      if (isMountedRef.current) {
        setIsPauseAmbiencePlaying(false);
      }
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        isAppBackgroundedRef.current = true;
        controller.pauseForBackground();
        pauseControllerRef.current?.handleAppBackground();
        flashlightSfxRef.current?.handleAppBackground();
        collectibleSfxRef.current?.handleAppBackground();
        elevatorAudioRef.current?.handleAppBackground();
        furnitureSfxRef.current?.handleAppBackground();
        hidingSfxRef.current?.handleAppBackground();
        enemySfxRef.current?.handleAppBackground();
        hazardSfxRef.current?.handleAppBackground();
        horrorDirectorAudioRef.current?.handleAppBackground();
        adaptiveMusicRef.current?.handleAppBackground();
        playerVocalRef.current?.handleAppBackground();
        if (isMountedRef.current) {
          setIsPauseAmbiencePlaying(false);
        }
      } else if (nextAppState === 'active' && lastAppState !== 'active') {
        isAppBackgroundedRef.current = false;
        controller.resumeFromForeground().catch(() => {});
        pauseControllerRef.current?.handleAppForeground();
        flashlightSfxRef.current?.handleAppForeground();
        collectibleSfxRef.current?.handleAppForeground();
        elevatorAudioRef.current?.handleAppForeground();
        furnitureSfxRef.current?.handleAppForeground();
        hidingSfxRef.current?.handleAppForeground();
        enemySfxRef.current?.handleAppForeground();
        hazardSfxRef.current?.handleAppForeground();
        horrorDirectorAudioRef.current?.handleAppForeground();
        adaptiveMusicRef.current?.handleAppForeground();
        playerVocalRef.current?.handleAppForeground();
        if (isMountedRef.current) {
          setIsPauseAmbiencePlaying(
            Boolean(pauseControllerRef.current?.isRunning())
          );
        }
      }
      lastAppState = nextAppState;
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [getController]);

  // Dispose controllers and release all native players on provider unmount
  useEffect(() => {
    isMountedRef.current = true;
    const subtitleListeners = subtitleListenersRef.current;
    const subtitleClearListeners = subtitleClearListenersRef.current;
    return () => {
      isMountedRef.current = false;
      subtitleListeners.clear();
      subtitleClearListeners.clear();
      if (controllerRef.current) {
        controllerRef.current.dispose();
        controllerRef.current = null;
      }
      if (pauseControllerRef.current) {
        pauseControllerRef.current.dispose();
        pauseControllerRef.current = null;
      }
      if (flashlightSfxRef.current) {
        flashlightSfxRef.current.dispose();
        flashlightSfxRef.current = null;
      }
      if (collectibleSfxRef.current) {
        collectibleSfxRef.current.dispose();
        collectibleSfxRef.current = null;
      }
      if (elevatorAudioRef.current) {
        elevatorAudioRef.current.dispose();
        elevatorAudioRef.current = null;
      }
      if (furnitureSfxRef.current) {
        furnitureSfxRef.current.dispose();
        furnitureSfxRef.current = null;
      }
      if (hidingSfxRef.current) {
        hidingSfxRef.current.dispose();
        hidingSfxRef.current = null;
      }
      if (enemySfxRef.current) {
        enemySfxRef.current.dispose();
        enemySfxRef.current = null;
      }
      if (hazardSfxRef.current) {
        hazardSfxRef.current.dispose();
        hazardSfxRef.current = null;
      }
      if (horrorDirectorAudioRef.current) {
        horrorDirectorAudioRef.current.dispose();
        horrorDirectorAudioRef.current = null;
      }
      if (adaptiveMusicRef.current) {
        adaptiveMusicRef.current.dispose();
        adaptiveMusicRef.current = null;
      }
      if (playerVocalRef.current) {
        playerVocalRef.current.dispose();
        playerVocalRef.current = null;
      }
    };
  }, []);

  const activateStartAmbience = useCallback(
    (options) => {
      if (pauseControllerRef.current) {
        pauseControllerRef.current.stopImmediate();
        if (isMountedRef.current) {
          setIsPauseAmbiencePlaying(false);
        }
      }
      const controller = getController();
      return controller.activate(options).catch(() => false);
    },
    [getController]
  );

  const stopStartAmbience = useCallback((options) => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.stopImmediate(options);
  }, []);

  const startPauseAmbience = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.stopImmediate();
    }
    const pauseCtrl = getPauseController();
    pauseCtrl.setVolumeSettings({
      master: audioSettingsRef.current.master,
      ambience: audioSettingsRef.current.ambience,
      muted: audioSettingsRef.current.muted,
    });
    const started = pauseCtrl.startImmediate();
    if (isMountedRef.current) {
      setIsPauseAmbiencePlaying(
        Boolean(started && !isAppBackgroundedRef.current)
      );
    }
    return started;
  }, [getPauseController]);

  const stopPauseAmbience = useCallback(() => {
    if (pauseControllerRef.current) {
      pauseControllerRef.current.stopImmediate();
    }
    if (isMountedRef.current) {
      setIsPauseAmbiencePlaying(false);
    }
  }, []);

  const fadeOutForGameTransition = useCallback((options) => {
    if (pauseControllerRef.current) {
      pauseControllerRef.current.stopImmediate();
      setIsPauseAmbiencePlaying(false);
    }
    const controller = controllerRef.current;
    if (!controller) {
      return Promise.resolve(true);
    }
    return controller.fadeOutForGameTransition(options).catch(() => true);
  }, []);

  const updateAudioSettings = useCallback(
    (partialSettings) => {
      const controller = getController();
      const prevMix = audioSettingsRef.current;
      const nextMix = normalizeAudioMixSettings({
        ...prevMix,
        ...(partialSettings || {}),
      });

      audioSettingsRef.current = nextMix;
      if (prevMix.subtitles && !nextMix.subtitles) {
        clearAudioSubtitles('disabled');
      }
      controller.updateAudioSettings({
        master: nextMix.master,
        ambience: nextMix.ambience,
        muted: nextMix.muted,
      });
      if (pauseControllerRef.current) {
        pauseControllerRef.current.setVolumeSettings({
          master: nextMix.master,
          ambience: nextMix.ambience,
          muted: nextMix.muted,
        });
      }
      if (flashlightSfxRef.current) {
        flashlightSfxRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
        });
      }
      if (collectibleSfxRef.current) {
        collectibleSfxRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
        });
      }
      if (elevatorAudioRef.current) {
        elevatorAudioRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
        });
      }
      if (furnitureSfxRef.current) {
        furnitureSfxRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
        });
      }
      if (hidingSfxRef.current) {
        hidingSfxRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
        });
      }
      if (enemySfxRef.current) {
        enemySfxRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
          spatialAudio: nextMix.spatialAudio,
        });
      }
      if (hazardSfxRef.current) {
        hazardSfxRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
          spatialAudio: nextMix.spatialAudio,
          subtitles: nextMix.subtitles,
        });
        if (prevMix.subtitles && !nextMix.subtitles) {
          hazardSfxRef.current.clearRecentSubtitles();
        }
      }
      if (horrorDirectorAudioRef.current) {
        horrorDirectorAudioRef.current.setVolumeSettings({
          master: nextMix.master,
          ambience: nextMix.ambience,
          effects: nextMix.effects,
          muted: nextMix.muted,
          subtitles: nextMix.subtitles,
        });
      }
      if (adaptiveMusicRef.current) {
        adaptiveMusicRef.current.setVolumeSettings({
          master: nextMix.master,
          music: nextMix.music,
          muted: nextMix.muted,
        });
      }
      if (playerVocalRef.current) {
        playerVocalRef.current.setVolumeSettings({
          master: nextMix.master,
          effects: nextMix.effects,
          muted: nextMix.muted,
        });
      }
      setAudioSettings(nextMix);

      if (
        settingsContext?.updateSettings &&
        partialSettings &&
        typeof partialSettings === 'object'
      ) {
        const audioPatch = {};
        if ('master' in partialSettings) audioPatch.master = nextMix.master;
        if ('ambience' in partialSettings) audioPatch.ambience = nextMix.ambience;
        if ('effects' in partialSettings) audioPatch.effects = nextMix.effects;
        if ('music' in partialSettings) audioPatch.music = nextMix.music;
        if ('muted' in partialSettings) audioPatch.muted = nextMix.muted;
        if ('spatialAudio' in partialSettings) {
          audioPatch.spatialAudio = nextMix.spatialAudio;
        }
        if ('subtitles' in partialSettings) {
          audioPatch.subtitles = nextMix.subtitles;
        }
        if (Object.keys(audioPatch).length > 0) {
          settingsContext.updateSettings({ audio: audioPatch });
        }
      }

      return nextMix;
    },
    [clearAudioSubtitles, getController, settingsContext]
  );

  const playFlashlightToggleCue = useCallback(
    (active) => {
      const sfxCtrl = getFlashlightSfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      return sfxCtrl.playToggleCue(Boolean(active));
    },
    [getFlashlightSfxController]
  );

  const playCollectibleSfx = useCallback(
    (itemOrCueKey, options = {}) => {
      const sfxCtrl = getCollectibleSfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      const played = sfxCtrl.playCue(itemOrCueKey, options);
      const cueKey = getCollectibleSfxCueForItem(itemOrCueKey);
      return {
        played,
        cueKey,
        subtitle: getCollectibleSfxSubtitle(cueKey),
      };
    },
    [getCollectibleSfxController]
  );

  const playElevatorCue = useCallback(
    (cueKey, options = {}) => {
      const ctrl = getElevatorAudioController();
      ctrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      const res = ctrl.playCue(cueKey, options);
      return {
        ...res,
        subtitle: res?.subtitle || getElevatorCueSubtitle(cueKey),
      };
    },
    [getElevatorAudioController]
  );

  const stopElevatorCues = useCallback((options = {}) => {
    if (!elevatorAudioRef.current) return;
    elevatorAudioRef.current.stopAll(options);
  }, []);

  const clearPendingElevatorCues = useCallback(() => {
    if (!elevatorAudioRef.current) return;
    elevatorAudioRef.current.clearPending();
  }, []);

  const pauseElevatorAudio = useCallback(() => {
    if (!elevatorAudioRef.current) return;
    elevatorAudioRef.current.pause();
  }, []);

  const resumeElevatorAudio = useCallback(() => {
    if (!elevatorAudioRef.current) return;
    elevatorAudioRef.current.resume();
  }, []);

  const playFurnitureCue = useCallback(
    (payload = {}) => {
      const sfxCtrl = getFurnitureSfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      return sfxCtrl.playFurnitureCue(payload);
    },
    [getFurnitureSfxController]
  );

  const playHidingAudioEvent = useCallback(
    (payload = {}) => {
      const sfxCtrl = getHidingSfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      return sfxCtrl.playHidingEvent(payload);
    },
    [getHidingSfxController]
  );

  const stepEnemyAudio = useCallback(
    (framePayload = {}) => {
      if (
        !enemySfxRef.current &&
        (!Array.isArray(framePayload?.enemies) || framePayload.enemies.length === 0)
      ) {
        return;
      }
      const sfxCtrl = getEnemySfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
        spatialAudio: audioSettingsRef.current.spatialAudio,
      });
      sfxCtrl.stepEnemiesFrame(framePayload);
    },
    [getEnemySfxController]
  );

  const playEnemyAudioEvent = useCallback(
    (eventPayload = {}) => {
      if (eventPayload?.action === 'stop' && !enemySfxRef.current) {
        return false;
      }
      if (eventPayload?.action === 'reset' && !enemySfxRef.current) {
        return false;
      }
      const sfxCtrl = getEnemySfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
        spatialAudio: audioSettingsRef.current.spatialAudio,
      });
      return sfxCtrl.handleEnemyEvent(eventPayload);
    },
    [getEnemySfxController]
  );

  const stopEnemyAudio = useCallback((options = {}) => {
    if (!enemySfxRef.current) return;
    enemySfxRef.current.stopAll(options);
  }, []);

  const pauseEnemyAudio = useCallback(() => {
    if (!enemySfxRef.current) return;
    enemySfxRef.current.pause();
  }, []);

  const resumeEnemyAudio = useCallback(() => {
    if (!enemySfxRef.current) return;
    enemySfxRef.current.resume();
  }, []);

  const resetEnemyAudio = useCallback(() => {
    if (!enemySfxRef.current) return;
    enemySfxRef.current.resetForMaze();
  }, []);

  const stepHazardAudio = useCallback(
    (framePayload = {}) => {
      if (
        !hazardSfxRef.current &&
        (!Array.isArray(framePayload?.hazards) || framePayload.hazards.length === 0)
      ) {
        return 0;
      }
      const sfxCtrl = getHazardSfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
        spatialAudio: audioSettingsRef.current.spatialAudio,
        subtitles: audioSettingsRef.current.subtitles,
      });
      return sfxCtrl.stepHazardsFrame(framePayload);
    },
    [getHazardSfxController]
  );

  const handleHazardAudioEvent = useCallback(
    (eventPayload = {}) => {
      if (!eventPayload || typeof eventPayload !== 'object') {
        return false;
      }
      const action = eventPayload.action;
      if (action === 'stop') {
        if (!hazardSfxRef.current) return false;
        hazardSfxRef.current.stopAll({ immediate: Boolean(eventPayload.immediate) });
        return true;
      }
      if (action === 'reset') {
        if (!hazardSfxRef.current) return false;
        hazardSfxRef.current.resetForMaze();
        return true;
      }
      if (action === 'stop_duct') {
        if (!hazardSfxRef.current) return false;
        return hazardSfxRef.current.stopDuctClearingCues({
          immediate: Boolean(eventPayload.immediate),
        });
      }

      const sfxCtrl = getHazardSfxController();
      sfxCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
        spatialAudio: audioSettingsRef.current.spatialAudio,
        subtitles: audioSettingsRef.current.subtitles,
      });

      if (action === 'interaction') {
        return sfxCtrl.onHazardInteraction(
          eventPayload.interactionAction,
          eventPayload.hazardType,
          eventPayload.worldPos,
          eventPayload
        );
      }
      if (action === 'duct_stage') {
        return sfxCtrl.onDuctClearingStage(
          eventPayload.stage,
          eventPayload.worldPos,
          eventPayload
        );
      }
      return false;
    },
    [getHazardSfxController]
  );

  const stopHazardAudio = useCallback((options = {}) => {
    if (!hazardSfxRef.current) return;
    hazardSfxRef.current.stopAll(options);
  }, []);

  const pauseHazardAudio = useCallback(() => {
    if (!hazardSfxRef.current) return;
    hazardSfxRef.current.pause();
  }, []);

  const resumeHazardAudio = useCallback(() => {
    if (!hazardSfxRef.current) return;
    hazardSfxRef.current.resume();
  }, []);

  const resetHazardAudio = useCallback(() => {
    if (!hazardSfxRef.current) return;
    hazardSfxRef.current.resetForMaze();
  }, []);

  const playHorrorDirectorCue = useCallback(
    (cuePayload = {}) => {
      const ctrl = getHorrorDirectorAudioController();
      ctrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        ambience: audioSettingsRef.current.ambience,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
        subtitles: audioSettingsRef.current.subtitles,
      });
      return ctrl.playCue(cuePayload);
    },
    [getHorrorDirectorAudioController]
  );

  const stopHorrorDirectorAudio = useCallback((options = {}) => {
    if (!horrorDirectorAudioRef.current) return;
    if (options && typeof options === 'object' && options.eventType) {
      horrorDirectorAudioRef.current.stopActive(options);
      return;
    }
    horrorDirectorAudioRef.current.stopAll(options);
  }, []);

  const pauseHorrorDirectorAudio = useCallback(() => {
    if (!horrorDirectorAudioRef.current) return;
    horrorDirectorAudioRef.current.pause();
  }, []);

  const resumeHorrorDirectorAudio = useCallback(() => {
    if (!horrorDirectorAudioRef.current) return;
    horrorDirectorAudioRef.current.resume();
  }, []);

  const resetHorrorDirectorAudio = useCallback(() => {
    if (!horrorDirectorAudioRef.current) return;
    horrorDirectorAudioRef.current.resetForMaze();
  }, []);

  const stepAdaptiveMusic = useCallback(
    (framePayload = {}) => {
      const musicCtrl = getAdaptiveMusicController();
      musicCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        music: audioSettingsRef.current.music,
        muted: audioSettingsRef.current.muted,
      });
      return musicCtrl.stepFrame(framePayload);
    },
    [getAdaptiveMusicController]
  );

  const pauseAdaptiveMusic = useCallback(() => {
    if (!adaptiveMusicRef.current) return;
    adaptiveMusicRef.current.pause();
  }, []);

  const resumeAdaptiveMusic = useCallback(() => {
    if (!adaptiveMusicRef.current) return;
    adaptiveMusicRef.current.resume();
  }, []);

  const stopAdaptiveMusic = useCallback((options = {}) => {
    if (!adaptiveMusicRef.current) return;
    adaptiveMusicRef.current.stopAll(options);
  }, []);

  const resetAdaptiveMusic = useCallback(() => {
    if (!adaptiveMusicRef.current) return;
    adaptiveMusicRef.current.resetForMaze();
  }, []);

  const stepPlayerVocals = useCallback(
    (framePayload = {}) => {
      const vocalCtrl = getPlayerVocalController();
      vocalCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      return vocalCtrl.stepFrame(framePayload);
    },
    [getPlayerVocalController]
  );

  const playPlayerDamageVocal = useCallback(
    (options = {}) => {
      const vocalCtrl = getPlayerVocalController();
      vocalCtrl.setVolumeSettings({
        master: audioSettingsRef.current.master,
        effects: audioSettingsRef.current.effects,
        muted: audioSettingsRef.current.muted,
      });
      return vocalCtrl.playDamageVocal(options);
    },
    [getPlayerVocalController]
  );

  const playPlayerDeathVocal = useCallback(() => {
    const vocalCtrl = getPlayerVocalController();
    vocalCtrl.setVolumeSettings({
      master: audioSettingsRef.current.master,
      effects: audioSettingsRef.current.effects,
      muted: audioSettingsRef.current.muted,
    });
    return vocalCtrl.playDeathVocal();
  }, [getPlayerVocalController]);

  const pausePlayerVocals = useCallback((options = {}) => {
    if (!playerVocalRef.current) return;
    playerVocalRef.current.pause(options);
  }, []);

  const resumePlayerVocals = useCallback(() => {
    if (!playerVocalRef.current) return;
    playerVocalRef.current.resume();
  }, []);

  const stopPlayerVocals = useCallback((options = {}) => {
    if (!playerVocalRef.current) return;
    playerVocalRef.current.stopActive(options);
  }, []);

  const resetPlayerVocals = useCallback(() => {
    if (!playerVocalRef.current) return;
    playerVocalRef.current.resetForMaze();
  }, []);

  const onGameplayGameOver = useCallback(() => {
    hazardSfxRef.current?.stopAll({ immediate: true });
    adaptiveMusicRef.current?.onGameOver();
    playerVocalRef.current?.onGameOver();
  }, []);

  const onGameplayVictory = useCallback(() => {
    hazardSfxRef.current?.stopAll({ immediate: true });
    adaptiveMusicRef.current?.onVictory();
    playerVocalRef.current?.onVictory();
  }, []);

  const subscribeSubtitles = useCallback((listener) => {
    if (typeof listener !== 'function') return () => {};
    subtitleListenersRef.current.add(listener);
    return () => {
      subtitleListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeSubtitleClear = useCallback((listener) => {
    if (typeof listener !== 'function') return () => {};
    subtitleClearListenersRef.current.add(listener);
    return () => {
      subtitleClearListenersRef.current.delete(listener);
    };
  }, []);

  const subtitleFeed = useMemo(
    () => ({
      subscribeSubtitles,
      subscribeSubtitleClear,
    }),
    [subscribeSubtitles, subscribeSubtitleClear]
  );

  const contextValue = useMemo(
    () => ({
      isAvailable,
      isPlaying,
      isPauseAmbiencePlaying,
      controllerState,
      audioSettings,
      activateStartAmbience,
      stopStartAmbience,
      startPauseAmbience,
      stopPauseAmbience,
      fadeOutForGameTransition,
      updateAudioSettings,
      playFlashlightToggleCue,
      playCollectibleSfx,
      playElevatorCue,
      stopElevatorCues,
      clearPendingElevatorCues,
      pauseElevatorAudio,
      resumeElevatorAudio,
      playFurnitureCue,
      playHidingAudioEvent,
      stepEnemyAudio,
      playEnemyAudioEvent,
      stopEnemyAudio,
      pauseEnemyAudio,
      resumeEnemyAudio,
      resetEnemyAudio,
      stepHazardAudio,
      handleHazardAudioEvent,
      stopHazardAudio,
      pauseHazardAudio,
      resumeHazardAudio,
      resetHazardAudio,
      playHorrorDirectorCue,
      stopHorrorDirectorAudio,
      pauseHorrorDirectorAudio,
      resumeHorrorDirectorAudio,
      resetHorrorDirectorAudio,
      stepAdaptiveMusic,
      pauseAdaptiveMusic,
      resumeAdaptiveMusic,
      stopAdaptiveMusic,
      resetAdaptiveMusic,
      stepPlayerVocals,
      playPlayerDamageVocal,
      playPlayerDeathVocal,
      pausePlayerVocals,
      resumePlayerVocals,
      stopPlayerVocals,
      resetPlayerVocals,
      onGameplayGameOver,
      onGameplayVictory,
      emitAudioSubtitle,
      clearAudioSubtitles,
      subscribeSubtitles,
      subscribeSubtitleClear,
      subtitleFeed,
    }),
    [
      isAvailable,
      isPlaying,
      isPauseAmbiencePlaying,
      controllerState,
      audioSettings,
      activateStartAmbience,
      stopStartAmbience,
      startPauseAmbience,
      stopPauseAmbience,
      fadeOutForGameTransition,
      updateAudioSettings,
      playFlashlightToggleCue,
      playCollectibleSfx,
      playElevatorCue,
      stopElevatorCues,
      clearPendingElevatorCues,
      pauseElevatorAudio,
      resumeElevatorAudio,
      playFurnitureCue,
      playHidingAudioEvent,
      stepEnemyAudio,
      playEnemyAudioEvent,
      stopEnemyAudio,
      pauseEnemyAudio,
      resumeEnemyAudio,
      resetEnemyAudio,
      stepHazardAudio,
      handleHazardAudioEvent,
      stopHazardAudio,
      pauseHazardAudio,
      resumeHazardAudio,
      resetHazardAudio,
      playHorrorDirectorCue,
      stopHorrorDirectorAudio,
      pauseHorrorDirectorAudio,
      resumeHorrorDirectorAudio,
      resetHorrorDirectorAudio,
      stepAdaptiveMusic,
      pauseAdaptiveMusic,
      resumeAdaptiveMusic,
      stopAdaptiveMusic,
      resetAdaptiveMusic,
      stepPlayerVocals,
      playPlayerDamageVocal,
      playPlayerDeathVocal,
      pausePlayerVocals,
      resumePlayerVocals,
      stopPlayerVocals,
      resetPlayerVocals,
      onGameplayGameOver,
      onGameplayVictory,
      emitAudioSubtitle,
      clearAudioSubtitles,
      subscribeSubtitles,
      subscribeSubtitleClear,
      subtitleFeed,
    ]
  );

  return (
    <AudioEngineContext.Provider value={contextValue}>
      {children}
    </AudioEngineContext.Provider>
  );
}

export default AudioEngineProvider;
