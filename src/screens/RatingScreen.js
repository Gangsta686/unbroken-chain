import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppText } from '../components/AppText';
import { EmptyState, Screen, ScreenHeader } from '../components/Layout';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { supabase } from '../../lib/supabase';
import { fetchLeaderboard } from '../../lib/api';
import { colors, createStyles, radius, space } from '../theme';
import { formatNumber } from '../format';

const initialsOf = (name) =>
  String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

export function RatingScreen({ isActive }) {
  const { t, user } = useSession();
  const { reportError } = useData();
  const [rows, setRows] = useState([]);
  const [isLoading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await fetchLeaderboard(supabase, 50)) ?? []);
    } catch (error) {
      reportError(error);
    } finally {
      setLoading(false);
    }
  }, [reportError]);

  useEffect(() => {
    if (isActive) load();
  }, [isActive, load]);

  return (
    <Screen onRefresh={load} isRefreshing={isLoading}>
      <ScreenHeader title={t('rating.title')} subtitle={t('rating.subtitle')} />
      {rows.length === 0 && !isLoading ? <EmptyState title={t('rating.empty')} /> : null}
      {rows.length > 0 ? (
        <View style={styles.list}>
          {rows.map((row, i) => {
            const isMe = row.user_id === user?.id;
            const line = t('rating.line', { level: row.level, xp: formatNumber(t, row.xp) });
            const wins = Number(row.wins) > 0 ? `, ${t('rating.wins', { count: Number(row.wins) })}` : '';
            return (
              <View
                key={row.user_id}
                accessible
                accessibilityLabel={`${i + 1}. ${row.display_name}${isMe ? `, ${t('rating.you')}` : ''}. ${line}${wins}`}
                style={[styles.row, isMe && styles.meRow]}
              >
                <AppText variant="label" color={i < 3 ? colors.amberDark : colors.text2} style={styles.rank} isNumeric>
                  {i + 1}
                </AppText>
                <View style={styles.avatar}>
                  <AppText variant="meta" weight={500} color={colors.text2}>
                    {initialsOf(row.display_name)}
                  </AppText>
                </View>
                <View style={styles.flex}>
                  <View style={styles.nameRow}>
                    <AppText variant="bodyStrong" numberOfLines={1} style={styles.name}>
                      {row.display_name}
                    </AppText>
                    {isMe ? (
                      <AppText variant="small" color={colors.amberDark}>
                        {t('rating.you')}
                      </AppText>
                    ) : null}
                  </View>
                  <AppText variant="meta" color={colors.text2} isNumeric>
                    {line}
                  </AppText>
                </View>
                {Number(row.wins) > 0 ? (
                  <AppText variant="meta" color={colors.greenText} isNumeric>
                    {t('rating.wins', { count: Number(row.wins) })}
                  </AppText>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </Screen>
  );
}

// Frame 16 with 8 padding: rows take radius 8 (nested).
const styles = createStyles(() => ({
  list: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: space.sm, gap: space.xs },
  row: { minHeight: 56, paddingHorizontal: space.sm, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', gap: space.md },
  meRow: { backgroundColor: colors.amberSoft },
  rank: { width: 20, textAlign: 'center' },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  name: { flexShrink: 1 },
}));
