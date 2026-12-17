import React from 'react';
import { View } from 'react-native';
import { AppText } from './AppText';
import { formatAmount } from '../../lib/payments';
import { colors, createStyles, space, themed } from '../theme';

const STATUS_COLOR = themed(() => ({ paid: colors.greenText, pending: colors.blueText, failed: colors.redText, expired: colors.text2 }));

export function InvoiceList({ t, invoices }) {
  if (invoices.length === 0) {
    return (
      <AppText variant="body" color={colors.text2}>
        {t('topup.historyEmpty')}
      </AppText>
    );
  }
  return (
    <View>
      {invoices.map((inv, i) => {
        const date = String(inv.created_at ?? '').slice(0, 10);
        const source = formatAmount((inv.source_amount_minor ?? 0) / 100, inv.source_currency);
        const credited = formatAmount((inv.balance_amount_minor ?? 0) / 100, 'RUB');
        const status = t(`topup.statuses.${inv.status}`);
        return (
          <View
            key={inv.id}
            accessible
            accessibilityLabel={`${date}, ${source}, ${status}`}
            style={[styles.row, i > 0 && styles.border]}
          >
            <View style={styles.flex}>
              <AppText variant="bodyStrong" isNumeric>{source}</AppText>
              <AppText variant="meta" color={colors.text2} isNumeric>
                {`${date} · ${credited}`}
              </AppText>
            </View>
            <AppText variant="meta" weight={500} color={STATUS_COLOR[inv.status] ?? colors.text2}>
              {status}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const styles = createStyles(() => ({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  border: { borderTopWidth: 1, borderTopColor: colors.line },
  flex: { flex: 1, gap: 2 },
}));
