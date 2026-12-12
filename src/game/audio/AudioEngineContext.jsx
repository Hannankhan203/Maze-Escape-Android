import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import { useSettingsOptional } from '../../context/SettingsContext';
import {
  StartScreenAmbienceController,
  normalizeAudioSettings,
} from './StartScreenAmbienceController';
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
 * Owns a single StartScreenAmbienceController instance so StartScreen modals
 * (Developer Access, Auth, Account/Profile) and routine re-renders never
 * restart or interrupt atmospheric playback. Subscribes to Android AppState
 * to silence/pause ambience in the background and resume cleanly on foreground,
 * and reacts to SettingsContext audio preferences without blocking or glitching.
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
  const [controllerState, setControllerState] = useState('idle');

  const controllerRef = useRef(null);
  const audioSettingsRef = useRef(normalizedInitial);

  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new StartScreenAmbienceController(
        audioSettingsRef.current,
        {
          onStateChange: (snapshot) => {
            setIsAvailable(Boolean(snapshot.isAvailable));
            setIsPlaying(Boolean(snapshot.isPlaying));
            setControllerState(snapshot.state);
          },
        }
      );
    }
    return controllerRef.current;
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
  }, [settingsContext?.audio]);

  // Android foreground/background AppState lifecycle management
  useEffect(() => {
    const controller = getController();
    let lastAppState = AppState.currentState || 'active';

    if (lastAppState !== 'active') {
      controller.pauseForBackground();
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        controller.pauseForBackground();
      } else if (nextAppState === 'active' && lastAppState !== 'active') {
        controller.resumeFromForeground().catch(() => {});
      }
      lastAppState = nextAppState;
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [getController]);

  // Dispose controller and release all native players on provider unmount
  useEffect(() => {
    return () => {
      if (controllerRef.current) {
        controllerRef.current.dispose();
        controllerRef.current = null;
      }
    };
  }, []);

  const activateStartAmbience = useCallback(
    (options) => {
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

  const fadeOutForGameTransition = useCallback((options) => {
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
      setAudioSettings(nextMix);

      if (settingsContext?.updateSettings && partialSettings && typeof partialSettings === 'object') {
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

  const contextValue = useMemo(
    () => ({
      isAvailable,
      isPlaying,
      controllerState,
      audioSettings,
      activateStartAmbience,
      stopStartAmbience,
      fadeOutForGameTransition,
      updateAudioSettings,
    }),
    [
      isAvailable,
      isPlaying,
      controllerState,
      audioSettings,
      activateStartAmbience,
      stopStartAmbience,
      fadeOutForGameTransition,
      updateAudioSettings,
    ]
  );

  return (
    <AudioEngineContext.Provider value={contextValue}>
      {children}
    </AudioEngineContext.Provider>
  );
}

export default AudioEngineProvider;
