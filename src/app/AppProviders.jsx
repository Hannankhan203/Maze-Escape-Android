import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../context/AuthContext';
import { SettingsProvider } from '../context/SettingsContext';
import { AudioEngineProvider } from '../game/audio/AudioEngineContext';
import { AutosaveProvider } from '../game/engine/AutosaveContext';
import { ModalPortalProvider } from '../components/common/ModalPortal';
import { firebaseAuthAdapter } from '../services/firebaseAuthAdapter';

/**
 * Canonical root provider hierarchy for THE ABYSS Android.
 * Order is preserved verbatim: SafeArea -> Auth -> Settings -> Autosave ->
 * AudioEngine -> ModalPortal.
 */
export default function AppProviders({
  authAdapter = firebaseAuthAdapter,
  children,
}) {
  return (
    <SafeAreaProvider>
      <AuthProvider authAdapter={authAdapter}>
        <SettingsProvider>
          <AutosaveProvider>
            <AudioEngineProvider>
              <ModalPortalProvider>{children}</ModalPortalProvider>
            </AudioEngineProvider>
          </AutosaveProvider>
        </SettingsProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
