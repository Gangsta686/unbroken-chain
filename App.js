import React from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useFonts,
  Onest_400Regular,
  Onest_500Medium,
  Onest_600SemiBold,
  Onest_700Bold,
  Onest_800ExtraBold,
} from '@expo-google-fonts/onest';
import { setCustomFontsReady } from './src/components/AppText';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { SessionProvider } from './src/state/SessionContext';
import { ToastProvider } from './src/state/ToastContext';
import { LockProvider } from './src/state/LockContext';
import { Root } from './src/Root';
import { colors } from './src/theme';

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Onest_400Regular,
    Onest_500Medium,
    Onest_600SemiBold,
    Onest_700Bold,
    Onest_800ExtraBold,
  });

  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  setCustomFontsReady(fontsLoaded && !fontError);

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <SessionProvider>
          <ToastProvider>
            <LockProvider>
              <StatusBar style="dark" />
              <Root />
            </LockProvider>
          </ToastProvider>
        </SessionProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
