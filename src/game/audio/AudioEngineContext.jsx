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
import { AudioEngineContext } from './useAudioEngine';

const DEFAULT_SETTINGS = Object.freeze({
  master: AUDIO_DEFAULTS.master,
  ambience: AUDIO_DEFAULTS.ambience,
  effects: AUDIO_DEFAULTS.effects,
  music: AUDIO_DEFAULTS.music,
  muted: AUDIO_DEFAULTS.muted,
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
  };
}

function areAudioMixSettingsEqual(a, b) {
  if (!a || !b) return false;
  return (
    a.master === b.master &&
    a.ambience === b.ambience &&
    a.effects === b.effects &&
    a.music === b.music &&
    a.muted === b.muted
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

  // React to SettingsContext audio changes (local hydration, cloud hydration, user edits, sign-out)
  useEffect(() => {
    if (!settingsContext?.audio) {
      return;
    }

    const nextMix = normalizeAudioMixSettings(settingsContext.audio);
    if (areAudioMixSettingsEqual(audioSettingsRef.current, nextMix)) {
      return;
    }

    audioSettingsRef.current = nextMix;
    setAudioSettings(nextMix);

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
  }, [settingsContext?.audio]);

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
        if (isMountedRef.current) {
          setIsPauseAmbiencePlaying(false);
        }
      } else if (nextAppState === 'active' && lastAppState !== 'active') {
        isAppBackgroundedRef.current = false;
        controller.resumeFromForeground().catch(() => {});
        pauseControllerRef.current?.handleAppForeground();
        flashlightSfxRef.current?.handleAppForeground();
        collectibleSfxRef.current?.handleAppForeground();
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
    return () => {
      isMountedRef.current = false;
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
      const nextMix = normalizeAudioMixSettings({
        ...audioSettingsRef.current,
        ...(partialSettings || {}),
      });

      audioSettingsRef.current = nextMix;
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
        if (Object.keys(audioPatch).length > 0) {
          settingsContext.updateSettings({ audio: audioPatch });
        }
      }

      return nextMix;
    },
    [getController, settingsContext]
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
    ]
  );

  return (
    <AudioEngineContext.Provider value={contextValue}>
      {children}
    </AudioEngineContext.Provider>
  );
}

export default AudioEngineProvider;
