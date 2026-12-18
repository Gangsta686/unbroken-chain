// Calm, themed pieces of the camera check that need no camera: notices and the success screen.
// Kept apart from CoachScreen so CoachGate can show them without loading the camera code.

import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Screen } from '../components/Layout';
import { OverlayHeader } from '../components/OverlayHeader';
import { colors, createStyles, space } from '../theme';

/**
 * A full-screen note with up to two actions (permission, errors, an outdated build).
 * @param {{t: Function, title: string, text: string, note?: string, onBack: () => void,
 *   primary?: {label: string, onPress: () => void}, secondary?: {label: string, onPress: () => void}}} props
 */
export function CoachNotice({ t, title, text, note, onBack, primary, secondary }) {
  return (
    <Screen hasTabBar={false} gap={space.xl}>
      <OverlayHeader title={t('coach.title')} onBack={onBack} backLabel={t('common.back')} />
      <View style={styles.text} accessibilityLiveRegion="polite">
        <AppText variant="h2" accessibilityRole="header">
          {title}
        </AppText>
        <AppText variant="body" color={colors.text2}>
          {text}
        </AppText>
        {note ? (
          <AppText variant="meta" color={colors.text2}>
            {note}
          </AppText>
        ) : null}
      </View>
      {primary || secondary ? (
        <View style={styles.actions}>
          {primary ? <Button label={primary.label} onPress={primary.onPress} /> : null}
          {secondary ? <Button label={secondary.label} onPress={secondary.onPress} variant="soft" /> : null}
        </View>
      ) : null}
    </Screen>
  );
}

/**
 * The camera part is done. While the server saves the set: "saving"; then "saved" (the set is counted)
 * or "failed" with a retry that repeats only the request.
 * @param {{t: Function, setNumber: number, totalSets: number, unit: 'reps'|'seconds', count: number,
 *   status: 'saving'|'saved'|'failed', onRetry: () => void, onClose: () => void}} props
 */
export function CoachDone({ t, setNumber, totalSets, unit, count, status, onRetry, onClose }) {
  const isLastSet = setNumber >= totalSets;
  const summary = unit === 'seconds' ? t('coach.doneSeconds', { count }) : t('coach.doneReps', { count });
  let title = t('coach.savingTitle', { n: setNumber });
  let note = null;
  if (status === 'saved') {
    title = t('coach.doneTitle', { n: setNumber });
    note = isLastSet ? t('coach.doneAll') : t('coach.doneNext');
  } else if (status === 'failed') {
    title = t('coach.saveFailedTitle', { n: setNumber });
    note = t('coach.saveFailedText');
  }
  return (
    <Screen hasTabBar={false} gap={space.xl}>
      <View style={styles.done} accessibilityLiveRegion="polite">
        <View style={[styles.badge, status === 'saving' && styles.badgeSaving, status === 'failed' && styles.badgeFailed]}>
          {status === 'saving' ? (
            <ActivityIndicator color={colors.text2} />
          ) : (
            <Ionicons
              name={status === 'failed' ? 'cloud-offline-outline' : 'checkmark'}
              size={28}
              color={status === 'failed' ? colors.redText : colors.white}
            />
          )}
        </View>
        <AppText variant="title" accessibilityRole="header" style={styles.center}>
          {title}
        </AppText>
        <AppText variant="body" color={colors.text2} style={styles.center}>
          {summary}
        </AppText>
        {note ? (
          <AppText variant="meta" color={colors.text2} style={styles.center}>
            {note}
          </AppText>
        ) : null}
      </View>
      {status === 'failed' ? (
        <View style={styles.actions}>
          <Button label={t('common.retry')} onPress={onRetry} />
          <Button label={t('common.close')} onPress={onClose} variant="soft" />
        </View>
      ) : (
        <Button label={t('common.done')} onPress={onClose} isLoading={status === 'saving'} />
      )}
    </Screen>
  );
}

const BADGE = 56;

const styles = createStyles(() => ({
  text: { gap: space.sm },
  actions: { gap: space.sm },
  done: { alignItems: 'center', gap: space.sm, paddingTop: space.xxxl * 2 },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  badgeSaving: { backgroundColor: colors.raised },
  badgeFailed: { backgroundColor: colors.redSoft },
  center: { textAlign: 'center' },
}));
