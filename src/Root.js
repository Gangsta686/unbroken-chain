// Chooses what to show: config error, restoring session, sign-in, or the app (with its lock).

import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AppText } from './components/AppText';
import { AuthScreen } from './screens/AuthScreen';
import { LockScreen, PrivacyCover } from './screens/LockScreen';
import { MainShell } from './MainShell';
import { useSession } from './state/SessionContext';
import { useLock } from './state/LockContext';
import { DataProvider } from './state/DataContext';
import { BetProvider } from './state/BetContext';
import { GroupBetProvider } from './state/GroupBetContext';
import { clearGroupNotifications } from '../lib/notifications';
import { colors, createStyles, SCREEN_PADDING } from './theme';

function Splash({ label }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.text} accessibilityLabel={label} />
    </View>
  );
}

export function Root() {
  const { t, isConfigured, isRestoring, session, signOut } = useSession();
  const lock = useLock();

  if (!isConfigured) {
    return (
      <View style={styles.center}>
        <AppText variant="h2">Unbroken Chain</AppText>
        <AppText variant="body" color={colors.text2} style={styles.text}>
          {t('common.notConfigured')}
        </AppText>
      </View>
    );
  }
  if (isRestoring) return <Splash label={t('common.loading')} />;
  if (!session) return <AuthScreen />;
  // Never show account data before we know whether the lock is on.
  if (!lock.isReady) return <Splash label={t('common.loading')} />;

  // "Sign in with the password" signs out on this phone: this account's group notifications go too.
  const passwordSignIn = async () => {
    const res = await signOut('local');
    if (res?.ok !== false) await clearGroupNotifications().catch(() => {});
  };

  const isLocked = lock.settings.enabled && lock.isLocked;
  const isCovered = lock.settings.enabled && lock.isCovered && !isLocked;

  return (
    <DataProvider>
      <BetProvider>
        <GroupBetProvider>
          <View style={styles.fill}>
            <View
              style={styles.fill}
              importantForAccessibility={isLocked || isCovered ? 'no-hide-descendants' : 'auto'}
              accessibilityElementsHidden={isLocked || isCovered}
            >
              <MainShell />
            </View>
            {isLocked ? (
              <LockScreen t={t} isUnavailable={lock.isUnavailable} onUnlock={lock.unlock} onUsePassword={passwordSignIn} />
            ) : null}
            {isCovered ? <PrivacyCover /> : null}
          </View>
        </GroupBetProvider>
      </BetProvider>
    </DataProvider>
  );
}

const styles = createStyles(() => ({
  fill: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: SCREEN_PADDING, gap: 12 },
  text: { textAlign: 'center' },
}));
