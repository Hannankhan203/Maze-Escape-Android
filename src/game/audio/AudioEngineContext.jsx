import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import StartScreenAmbienceController, {
  normalizeAudioSettings,
} from './StartScreenAmbienceController';
import { AudioEngineContext } from './useAudioEngine';

const DEFAULT_SETTINGS = Object.freeze({
  master: AUDIO_DEFAULTS.master,
  ambience: AUDIO_DEFAULTS.ambience,
  muted: AUDIO_DEFAULTS.muted,
});

/**
 * Centralized native audio lifecycle provider for THE ABYSS.
 *
 * Owns a single StartScreenAmbienceController instance so StartScreen modals
 * (Developer Access, Auth, Account/Profile) and routine re-renders never
 * restart or interrupt atmospheric playback. Subscribes to Android AppState
 * to silence/pause ambience in the background and resume cleanly on foreground.
 */
export function AudioEngineProvider({
  initialAudioSettings = DEFAULT_SETTINGS,
  children,
}) {
  const normalizedInitial = useMemo(
    () => normalizeAudioSettings(initialAudioSettings),
    // Initial settings are read once on mount; live updates use updateAudioSettings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [audioSettings, setAudioSettings] = useState(normalizedInitial);
  const [isAvailable, setIsAvailable] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [controllerState, setControllerState] = useState('idle');

  const controllerRef = useRef(null);

  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new StartScreenAmbienceController(normalizedInitial, {
        onStateChange: (snapshot) => {
          setIsAvailable(Boolean(snapshot.isAvailable));
          setIsPlaying(Boolean(snapshot.isPlaying));
          setControllerState(snapshot.state);
        },
      });
    }
    return controllerRef.current;
  }, [normalizedInitial]);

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
      const updated = controller.updateAudioSettings(partialSettings);
      setAudioSettings(updated);
      return updated;
    },
    [getController]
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
