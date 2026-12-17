// Full-screen lock shown over the app, plus a plain cover for the app switcher.

import React, { useEffect, useRef } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { colors, createStyles, radius, SCREEN_PADDING, space } from '../theme';

function Logo() {
  return (
    <View style={styles.logo}>
      <Ionicons name="link" size={28} color={colors.greenText} />
    </View>
  );
}

/**
 * @param {{t: Function, isUnavailable: boolean, onUnlock: () => void, onUsePassword: () => void}} props
 */
export function LockScreen({ t, isUnavailable, onUnlock, onUsePassword }) {
  const insets = useSafeAreaInsets();
  const asked = useRef(false);

  // Ask once automatically when the lock appears; the button asks again.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    onUnlock();
  }, [onUnlock]);

  const confirmPassword = () => {
    Alert.alert(t('lock.usePassword'), t('lock.usePasswordConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('lock.usePassword'), onPress: onUsePassword },
    ]);
  };

  return (
    <View accessibilityViewIsModal style={[styles.fill, { paddingTop: insets.top + 80, paddingBottom: insets.bottom + space.xxl }]}>
      <View style={styles.center}>
        <Logo />
        <AppText variant="h2" accessibilityRole="header">
          {t('lock.locked')}
        </AppText>
        <AppText variant="body" color={colors.text2} style={styles.text} accessibilityLiveRegion="polite">
          {isUnavailable ? t('lock.unavailable') : t('lock.lockedHint')}
        </AppText>
      </View>
      <View style={styles.actions}>
        {isUnavailable ? null : <Button label={t('lock.unlock')} icon="finger-print" onPress={onUnlock} />}
        <Button label={t('lock.usePassword')} variant={isUnavailable ? 'primary' : 'soft'} onPress={confirmPassword} />
      </View>
    </View>
  );
}

/** Hides the app content while iOS / Android take the app-switcher snapshot. */
export function PrivacyCover() {
  return (
    <View style={[styles.fill, styles.cover]} importantForAccessibility="no-hide-descendants">
      <Logo />
    </View>
  );
}

const styles = createStyles(() => ({
  fill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bg,
    paddingHorizontal: SCREEN_PADDING,
    justifyContent: 'space-between',
  },
  cover: { justifyContent: 'center', alignItems: 'center' },
  center: { alignItems: 'center', gap: space.md },
  logo: { width: 64, height: 64, borderRadius: radius.lg, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' },
  text: { textAlign: 'center' },
  actions: { gap: space.md },
}));
