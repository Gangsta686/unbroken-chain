import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { BalancePill, Card, EmptyState, Screen, ScreenHeader, SectionTitle } from '../components/Layout';
import { ProgressSegments, WeekStrip } from '../components/Progress';
import { HabitRow } from '../components/HabitItems';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useBet } from '../state/BetContext';
import { habitHistory, isRequiredOn, weekStrip } from '../../lib/habits';
import { categoryColors, colors, radius, space } from '../theme';
import { formatLongDate, rub } from '../format';

export function TodayScreen({ onOpenTopUp, onOpenBet, onAddHabit }) {
  const { t, user } = useSession();
  const { profile, habits, completions, todayKey, today, chain, completeKeys, toggleHabit, reload, status } = useData();
  const bet = useBet();

  const name = profile?.display_name || user?.email?.split('@')[0] || '';
  const strip = useMemo(
    () => weekStrip(todayKey, completeKeys, { habits, completions }),
    [todayKey, completeKeys, habits, completions]
  );
  const required = habits.filter((h) => isRequiredOn(h, todayKey));
  const segments = required.map((h) => ({
    id: h.id,
    isDone: today.doneIds.has(h.id),
    color: (categoryColors[h.category] ?? categoryColors.health).strong,
  }));
  const remaining = today.remaining.length;
  const openHint = required.length > 0 ? t('today.dayOpenHint', { count: remaining }) : t('today.dayFlexHint');
  const describeDay = (d) => `${d.dayOfMonth}: ${t(`today.dayStates.${d.state}`)}`;

  const betLine = bet.me
    ? t('today.betIn', { fee: rub(bet.me.entryFee), days: bet.myRow?.doneDays ?? 0 })
    : t('today.betJoin');

  const metaFor = (habit) => {
    const category = t(`categories.${habit.category}`);
    if (!isRequiredOn(habit, todayKey)) return `${category}, ${t('today.flexible')}`;
    const { streak } = habitHistory(habit, completions, todayKey);
    return streak > 0 ? t('today.meta', { category, count: streak }) : t('today.metaNew', { category });
  };

  return (
    <Screen onRefresh={() => Promise.all([reload(), bet.reload()])} isRefreshing={status === 'loading'}>
      <ScreenHeader
        eyebrow={formatLongDate(t, todayKey)}
        title={t('today.greeting', { name })}
        isSpaced
        right={
          <BalancePill
            amountText={rub(profile?.balance ?? 0)}
            label={t('today.balanceLabel', { amount: rub(profile?.balance ?? 0) })}
            onPress={onOpenTopUp}
          />
        }
      />

      {habits.length > 0 ? (
        <Card color={today.isComplete ? colors.mint : colors.block}>
          <View accessibilityLiveRegion="polite">
            {today.isComplete ? (
              <View style={styles.closed}>
                <View style={styles.doneBadge}>
                  <Ionicons name="checkmark" size={22} color={colors.white} />
                </View>
                <View style={styles.closedText}>
                  <AppText variant="h2">{t('today.dayClosedTitle')}</AppText>
                  <AppText variant="body" color={colors.greenText}>
                    {t('today.dayClosedHint', { count: chain.current })}
                  </AppText>
                </View>
              </View>
            ) : (
              <View style={styles.gap6}>
                <AppText variant="h2">{t('today.dayOpenTitle')}</AppText>
                <AppText variant="body" color={colors.textOnPastel}>
                  {openHint}
                </AppText>
              </View>
            )}
          </View>
          {segments.length > 0 ? (
            <ProgressSegments segments={segments} label={t('today.progressLabel', { done: today.done, total: today.required })} />
          ) : null}
          <WeekStrip days={strip} names={t.list('weekdays.short')} todayKey={todayKey} describe={describeDay} />
        </Card>
      ) : null}

      <Pressable accessibilityRole="button" accessibilityLabel={`${t('today.betTitle')}. ${betLine}`} onPress={onOpenBet} style={({ pressed }) => [styles.betLink, pressed && styles.betLinkPressed]}>
        <View style={styles.betIcon}>
          <Ionicons name="trophy-outline" size={20} color={colors.amberDark} />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{t('today.betTitle')}</AppText>
          <AppText variant="label" weight={400} color={colors.text2}>
            {betLine}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.text2} />
      </Pressable>

      {habits.length === 0 ? (
        <View style={styles.gap12}>
          <EmptyState title={t('today.noHabitsTitle')} text={t('today.noHabitsHint')} />
          <Button label={t('today.addHabit')} icon="add" onPress={onAddHabit} />
        </View>
      ) : (
        <View style={styles.list}>
          <SectionTitle
            title={t('today.habitsToday')}
            right={today.required > 0 ? t('today.doneOf', { done: today.done, total: today.required }) : undefined}
            style={styles.listTitle}
          />
          {habits.map((habit) => {
            const isDone = today.doneIds.has(habit.id);
            return (
              <HabitRow
                key={habit.id}
                habit={habit}
                meta={metaFor(habit)}
                isDone={isDone}
                onToggle={() => toggleHabit(habit, todayKey)}
                checkLabel={t(isDone ? 'today.unmark' : 'today.mark', { title: habit.title })}
              />
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  gap6: { gap: 6 },
  gap12: { gap: space.md },
  closed: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  closedText: { flex: 1, gap: space.xs },
  listTitle: { marginBottom: 2 },
  doneBadge: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  betLinkPressed: { backgroundColor: colors.board, transform: [{ scale: 0.98 }] },
  betLink: {
    minHeight: 64,
    paddingVertical: space.md,
    paddingLeft: space.lg,
    paddingRight: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  betIcon: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.amber, alignItems: 'center', justifyContent: 'center' },
  list: { gap: space.sm, marginTop: 10 },
});
