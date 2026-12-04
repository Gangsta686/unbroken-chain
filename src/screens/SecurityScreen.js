import React from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Segmented } from '../components/Controls';
import { Card, ListGroup, ListRow, Screen, SectionTitle } from '../components/Layout';
import { InvoiceList } from '../components/InvoiceList';
import { OverlayHeader } from '../components/OverlayHeader';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useToast } from '../state/ToastContext';
import { useInvoices } from '../hooks/useInvoices';
import { useLock } from '../state/LockContext';
import { exportMyData } from '../exportData';
import { GRACE_OPTIONS } from '../../lib/appLock';
import { colors, radius, space } from '../theme';

const styles = StyleSheet.create({
  section: { gap: space.sm },
  grace: { gap: space.sm, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: colors.line },
  moneyCard: { borderRadius: radius.card, gap: space.sm },
});

export function SecurityScreen({ onBack }) {
  const { t, user, resetPassword, signOut } = useSession();
  const { habits, completions, todayKey, reportError } = useData();
  const { showToast } = useToast();
  const { invoices } = useInvoices(reportError);
  const lock = useLock();
  const email = user?.email ?? '';

  const sendReset = async () => {
    const res = await resetPassword(email);
    showToast(res.ok ? 'success' : 'error', res.ok ? t('security.resetSent', { email }) : t(res.errorKey));
  };

  const signOutOthers = () => {
    Alert.alert(t('security.signOutOthers'), t('security.signOutOthersHint'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('security.signOutOthers'),
        style: 'destructive',
        onPress: async () => {
          const res = await signOut('others');
          showToast(res.ok ? 'success' : 'error', res.ok ? t('security.signOutOthersDone') : t(res.errorKey));
        },
      },
    ]);
  };

  const toggleLock = async (enabled) => {
    const res = await lock.setEnabled(enabled);
    if (res.ok) showToast('success', t(enabled ? 'lock.enabled' : 'lock.disabled'));
    else showToast(res.reason === 'unavailable' ? 'info' : 'error', t(`lock.${res.reason}`));
  };

  const changeGrace = async (id) => {
    const res = await lock.setGrace(Number(id));
    if (!res.ok) showToast('error', t(`lock.${res.reason}`));
  };

  const download = async () => {
    const res = await exportMyData({ habits, completions, todayKey });
    showToast(res.ok ? 'success' : 'error', res.ok ? t('profile.exportDone') : t('common.errorGeneric'));
  };

  return (
    <Screen hasTabBar={false} gap={space.xl}>
      <OverlayHeader title={t('security.title')} onBack={onBack} backLabel={t('common.back')} />

      <View style={styles.section}>
        <SectionTitle size="sm" title={t('lock.section')} />
        <ListGroup>
          <ListRow
            icon="finger-print"
            iconTint={colors.blue}
            title={t('lock.title')}
            hint={t('lock.hint')}
            switchValue={lock.settings.enabled}
            onSwitch={toggleLock}
            isFirst
          />
          {lock.settings.enabled ? (
            <View style={styles.grace}>
              <AppText variant="bodyStrong" weight={600}>
                {t('lock.after')}
              </AppText>
              <Segmented
                label={t('lock.after')}
                value={String(lock.settings.graceMs)}
                onChange={changeGrace}
                options={[
                  { id: String(GRACE_OPTIONS[0]), label: t('lock.immediately') },
                  { id: String(GRACE_OPTIONS[1]), label: t('lock.oneMinute') },
                  { id: String(GRACE_OPTIONS[2]), label: t('lock.fiveMinutes') },
                ]}
              />
            </View>
          ) : null}
        </ListGroup>
      </View>

      <View style={styles.section}>
        <SectionTitle size="sm" title={t('security.account')} />
        <ListGroup>
          <ListRow icon="mail-outline" iconTint={colors.soft} title={t('security.email')} hint={email} isFirst />
          <ListRow
            icon="lock-closed-outline"
            iconTint={colors.soft}
            title={t('security.resetPassword')}
            hint={t('security.resetHint')}
            onPress={sendReset}
          />
        </ListGroup>
      </View>

      <View style={styles.section}>
        <SectionTitle size="sm" title={t('security.devices')} />
        <ListGroup>
          <ListRow
            icon="phone-portrait-outline"
            iconTint={colors.soft}
            title={t('security.signOutOthers')}
            hint={t('security.signOutOthersHint')}
            onPress={signOutOthers}
            isFirst
          />
        </ListGroup>
      </View>

      <View style={styles.section}>
        <SectionTitle size="sm" title={t('security.money')} />
        <Card color={colors.mint} style={styles.moneyCard}>
          <AppText variant="bodyStrong">{t('security.serverOnly')}</AppText>
          <AppText variant="label" weight={400} color={colors.greenText}>
            {t('security.serverOnlyHint')}
          </AppText>
        </Card>
      </View>

      <View style={styles.section}>
        <SectionTitle size="sm" title={t('security.payments')} />
        <InvoiceList t={t} invoices={invoices} />
      </View>

      <View style={styles.section}>
        <SectionTitle size="sm" title={t('security.data')} />
        <ListGroup>
          <ListRow icon="download-outline" iconTint={colors.soft} title={t('security.export')} onPress={download} isFirst />
        </ListGroup>
      </View>
    </Screen>
  );
}
