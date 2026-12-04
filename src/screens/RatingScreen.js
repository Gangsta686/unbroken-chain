import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { EmptyState, Screen, ScreenHeader } from '../components/Layout';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { supabase } from '../../lib/supabase';
import { fetchLeaderboard } from '../../lib/api';
import { colors, radius, space } from '../theme';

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
      <ScreenHeader title={t('rating.title')} subtitle={t('rating.subtitle')} isSpaced />
      {rows.length === 0 && !isLoading ? <EmptyState title={t('rating.empty')} color={colors.block} /> : null}
      <View style={styles.list}>
        {rows.map((row, i) => {
          const isMe = row.user_id === user?.id;
          const wins = Number(row.wins) > 0 ? `, ${t('rating.wins', { count: Number(row.wins) })}` : '';
          return (
            <View
              key={row.user_id}
              accessible
              accessibilityLabel={`${i + 1}. ${row.display_name}${isMe ? `, ${t('rating.you')}` : ''}. ${t('rating.line', { level: row.level, xp: row.xp })}${wins}`}
              style={[styles.row, isMe && styles.meRow]}
            >
              <AppText variant="bodyStrong" weight={800} color={i < 3 ? colors.amberDark : colors.text2} style={styles.rank}>
                {i + 1}
              </AppText>
              <View style={[styles.avatar, { backgroundColor: i % 2 === 0 ? colors.violet : colors.blue }]}>
                <AppText variant="label" weight={700}>
                  {initialsOf(row.display_name)}
                </AppText>
              </View>
              <View style={styles.flex}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {row.display_name}
                  {isMe ? (
                    <AppText variant="meta" weight={600} color={colors.amberDark}>
                      {`  ${t('rating.you')}`}
                    </AppText>
                  ) : null}
                </AppText>
                <AppText variant="meta" color={colors.text2}>
                  {t('rating.line', { level: row.level, xp: row.xp })}
                </AppText>
              </View>
              {Number(row.wins) > 0 ? (
                <AppText variant="meta" weight={700} color={colors.greenDark}>
                  {t('rating.wins', { count: Number(row.wins) })}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6 },
  row: { minHeight: 64, paddingHorizontal: space.md, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', gap: space.md },
  meRow: { backgroundColor: colors.amber },
  rank: { width: 26, textAlign: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0, gap: 2 },
});
