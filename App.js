import React from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useFonts,
  Onest_400Regular,
  Onest_500Medium,
  Onest_600SemiBold,
} from '@expo-google-fonts/onest';
import { setCustomFontsReady } from './src/components/AppText';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { SessionProvider } from './src/state/SessionContext';
import { ToastProvider } from './src/state/ToastContext';
import { LockProvider } from './src/state/LockContext';
import { Root } from './src/Root';
import { ThemeContext, useThemeController } from './src/state/ThemeContext';
import { colors } from './src/theme';

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Onest_400Regular,
    Onest_500Medium,
    Onest_600SemiBold,
  });
  const themeState = useThemeController();

  if ((!fontsLoaded && !fontError) || !themeState.isReady) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  setCustomFontsReady(fontsLoaded && !fontError);

  return (
    <ThemeContext.Provider value={themeState}>
    <SafeAreaProvider>
      <ErrorBoundary>
        <SessionProvider>
          <ToastProvider>
            <LockProvider>
              <StatusBar style={themeState.theme === 'dark' ? 'light' : 'dark'} />
              <Root />
            </LockProvider>
          </ToastProvider>
        </SessionProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
    </ThemeContext.Provider>
  );
}
