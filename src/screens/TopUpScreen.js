import React, { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { ChoiceChips, TextField } from '../components/Controls';
import { Card, Screen, SectionTitle } from '../components/Layout';
import { InvoiceList } from '../components/InvoiceList';
import { OverlayHeader } from '../components/OverlayHeader';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useToast } from '../state/ToastContext';
import { useInvoices } from '../hooks/useInvoices';
import { supabase } from '../../lib/supabase';
import { fetchProfile } from '../../lib/api';
import { createInvoice, defaultsForRegion, detectDeviceRegion, formatAmount, isHttpsUrl, pollInvoice, sanitizeAmount } from '../../lib/payments';
import { messageFor } from '../state/errorMessage';
import { haptic } from '../../lib/haptics';
import { colors, space } from '../theme';

const REGION_IDS = ['ru', 'eu', 'global'];

export function TopUpScreen({ onBack }) {
  const { t, user } = useSession();
  const { applyProfilePatch, reportError } = useData();
  const { showToast } = useToast();
  const { invoices, reload: reloadInvoices } = useInvoices(reportError);
  const [region, setRegion] = useState(detectDeviceRegion);
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [phase, setPhase] = useState('idle'); // idle | creating | waiting | done
  const cancelled = useRef(false);

  const cfg = defaultsForRegion(region);
  useEffect(() => () => {
    cancelled.current = true;
  }, []);

  const pickRegion = (id) => {
    setRegion(id);
    setAmountText('');
    setError(null);
  };

  const finish = async (status) => {
    setPhase('done');
    reloadInvoices();
    if (status === 'paid') {
      haptic.success();
      showToast('success', t('topup.paid'));
      const fresh = await fetchProfile(supabase, user.id).catch(() => null);
      if (fresh) applyProfilePatch(fresh);
      return;
    }
    const key = { failed: 'topup.failed', expired: 'topup.expired', cancelled: 'topup.failed' }[status] ?? 'topup.timeout';
    showToast(status === 'timeout' ? 'info' : 'error', t(key));
  };

  const pay = async () => {
    const parsed = sanitizeAmount(amountText, cfg.currency);
    if (!parsed.ok) {
      setError(t(`topup.errors.${parsed.error}`));
      return;
    }
    setError(null);
    setPhase('creating');
    try {
      const created = await createInvoice({ supabase, amount: parsed.amount, currency: cfg.currency, region });
      setInvoice(created);
      setPhase('waiting');
      // The invoice exists either way: if the browser cannot open, keep waiting; the button reopens it.
      if (isHttpsUrl(created.pay_url)) await Linking.openURL(created.pay_url).catch(() => {});
      const result = await pollInvoice({ supabase, invoiceId: created.invoice_id, isCancelled: () => cancelled.current });
      if (!cancelled.current) await finish(result.status);
    } catch (e) {
      setPhase('idle');
      setError(messageFor(t, e));
      haptic.error();
    }
  };

  const isWaiting = phase === 'waiting';

  return (
    <Screen hasTabBar={false}>
      <OverlayHeader title={t('topup.title')} onBack={onBack} backLabel={t('common.back')} />

      <AppText variant="label">
        {t('topup.region')}
      </AppText>
      <ChoiceChips
        label={t('topup.region')}
        value={region}
        onChange={pickRegion}
        options={REGION_IDS.map((id) => ({ id, label: t(`topup.regions.${id}`) }))}
      />

      <AppText variant="label">
        {t('topup.amount')}
      </AppText>
      <ChoiceChips
        label={t('topup.amount')}
        value={amountText}
        onChange={(v) => {
          setAmountText(v);
          setError(null);
        }}
        options={cfg.quickAmounts.map((a) => ({ id: String(a), label: formatAmount(a, cfg.currency) }))}
      />
      <TextField
        label={t('topup.custom', { currency: cfg.currency })}
        value={amountText}
        onChangeText={(v) => {
          setAmountText(v);
          setError(null);
        }}
        keyboardType="decimal-pad"
        error={error}
      />

      {isWaiting && invoice ? (
        <Card color={colors.blue}>
          <AppText variant="bodyStrong" accessibilityLiveRegion="polite">
            {t('topup.waiting')}
          </AppText>
          <AppText variant="label" weight={400} color={colors.textOnPastel}>
            {t('topup.willGet', { amount: formatAmount(invoice.balance_amount_rub, 'RUB') })}
          </AppText>
          <Button label={t('topup.openAgain')} variant="white" onPress={() => Linking.openURL(invoice.pay_url).catch(() => {})} />
        </Card>
      ) : (
        <Button label={t('topup.pay')} onPress={pay} isLoading={phase === 'creating'} isDisabled={!amountText} />
      )}

      <AppText variant="meta" color={colors.text2}>
        {t('topup.note')}
      </AppText>

      <SectionTitle title={t('topup.history')} style={styles.historyTitle} />
      <View style={styles.history}>
        <InvoiceList t={t} invoices={invoices} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  historyTitle: { marginTop: space.sm },
  history: { marginTop: -space.xs },
});
