/**
 * Canonical application-wide expo-audio session mode configuration for THE ABYSS.
 *
 * expo-audio stores interruptionMode at the native Android AudioModule level,
 * so every audio controller must apply the same policy to avoid silently
 * disabling audio focus ducking across the rest of the application.
 */
export const APP_AUDIO_MODE_POLICY = Object.freeze({
  playsInSilentMode: true,
  interruptionMode: 'duckOthers',
  allowsRecording: false,
  shouldPlayInBackground: false,
  shouldRouteThroughEarpiece: false,
});

export function configureAppAudioMode(setAudioModeAsyncFn) {
  if (typeof setAudioModeAsyncFn !== 'function') {
    return null;
  }
  try {
    return Promise.resolve(
      setAudioModeAsyncFn({ ...APP_AUDIO_MODE_POLICY })
    ).catch(() => {});
  } catch {
    return null;
  }
}

export default APP_AUDIO_MODE_POLICY;
