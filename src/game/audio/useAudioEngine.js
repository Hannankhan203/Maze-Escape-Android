import { createContext, useContext } from 'react';

export const AudioEngineContext = createContext(null);

export function useAudioEngine() {
  const ctx = useContext(AudioEngineContext);
  if (!ctx) {
    throw new Error('useAudioEngine must be used within an AudioEngineProvider.');
  }
  return ctx;
}

export default useAudioEngine;
