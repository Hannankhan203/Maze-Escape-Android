import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import AppProviders from './src/app/AppProviders';
import StartLaunchCoordinator from './src/app/StartLaunchCoordinator';
import { APP_FONT_ASSETS } from './src/app/appConfig';
import ErrorBoundary from './src/components/common/ErrorBoundary';
import { COLORS } from './src/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App({
  reducedMotion = false,
  onGameLaunchComplete = null,
} = {}) {
  const [fontsLoaded, fontError] = useFonts(APP_FONT_ASSETS);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(COLORS.bgDeep).catch(() => {});

    if (Platform.OS !== 'web') {
      ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.LANDSCAPE
      ).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return (
      <View style={styles.loadingShell}>
        <StatusBar style="light" translucent backgroundColor="transparent" />
      </View>
    );
  }

  return (
    <AppProviders>
      <ErrorBoundary>
        <StartLaunchCoordinator
          reducedMotion={reducedMotion}
          onGameLaunchComplete={onGameLaunchComplete}
        />
      </ErrorBoundary>
    </AppProviders>
  );
}

const styles = StyleSheet.create({
  loadingShell: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
});
