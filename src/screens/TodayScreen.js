import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { BalancePill, Card, EmptyState, Screen, ScreenHeader, SectionTitle } from '../components/Layout';
import { ProgressSegments, WeekStrip } from '../components/Progress';
import { HabitRow } from '../components/HabitItems';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useBet } from '../state/BetContext';
import { habitHistory, isRequiredOn, isoWeekday, weekStrip } from '../../lib/habits';
import { colors, createStyles, PRESS_SCALE, radius, space } from '../theme';
import { formatShortDate, rub } from '../format';

export function TodayScreen({ onOpenTopUp, onOpenBet, onAddHabit }) {
  const { t } = useSession();
  const { profile, habits, completions, todayKey, today, chain, bestChain, completeKeys, toggleHabit, reload, status } = useData();
  const bet = useBet();

  const strip = useMemo(
    () => weekStrip(todayKey, completeKeys, { habits, completions }),
    [todayKey, completeKeys, habits, completions]
  );
  const required = habits.filter((h) => isRequiredOn(h, todayKey));
  const segments = required.map((h) => ({ id: h.id, isDone: today.doneIds.has(h.id) }));
  const remaining = today.remaining.length;
  const openHint = required.length > 0 ? t('today.dayOpenHint', { count: remaining }) : t('today.dayFlexHint');
  const describeDay = (d) => `${d.dayOfMonth}: ${t(`today.dayStates.${d.state}`)}`;
  const weekday = t.list('weekdays.long')[isoWeekday(todayKey) - 1] ?? '';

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
        eyebrow={weekday}
        title={formatShortDate(t, todayKey)}
        right={
          <BalancePill
            amountText={rub(profile?.balance ?? 0)}
            label={t('today.balanceLabel', { amount: rub(profile?.balance ?? 0) })}
            onPress={onOpenTopUp}
          />
        }
      />

      {habits.length > 0 ? (
        <Card>
          <View style={styles.chainHead}>
            <View style={styles.gap2}>
              <AppText variant="label" weight={400} color={colors.text2}>
                {t('today.chainLabel')}
              </AppText>
              <View style={styles.figureRow} accessible accessibilityLabel={`${t('today.chainLabel')}: ${t('common.days', { count: chain.current })}`}>
                <AppText variant="display">{chain.current}</AppText>
                <AppText variant="h3" color={colors.text2}>
                  {t('today.chainUnit', { count: chain.current })}
                </AppText>
              </View>
            </View>
            <AppText variant="meta" color={colors.text2} isNumeric>
              {t('today.best', { count: bestChain })}
            </AppText>
          </View>

          <WeekStrip days={strip} names={t.list('weekdays.short')} todayKey={todayKey} describe={describeDay} />

          <View style={styles.status} accessibilityLiveRegion="polite">
            {today.isComplete ? (
              <View style={styles.closed}>
                <View style={styles.doneBadge}>
                  <Ionicons name="checkmark" size={16} color={colors.white} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodyStrong">{t('today.dayClosedTitle')}</AppText>
                  <AppText variant="meta" color={colors.text2}>
                    {t('today.dayClosedHint')}
                  </AppText>
                </View>
              </View>
            ) : (
              <View style={styles.open}>
                <View style={styles.openLine}>
                  <AppText variant="body" style={styles.flex}>
                    {openHint}
                  </AppText>
                  {today.required > 0 ? (
                    <AppText variant="meta" color={colors.text2} isNumeric>
                      {t('today.doneOf', { done: today.done, total: today.required })}
                    </AppText>
                  ) : null}
                </View>
                {segments.length > 0 ? (
                  <ProgressSegments segments={segments} label={t('today.progressLabel', { done: today.done, total: today.required })} />
                ) : null}
              </View>
            )}
          </View>
        </Card>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('today.betTitle')}. ${betLine}`}
        onPress={onOpenBet}
        style={({ pressed }) => [styles.betLink, pressed && styles.betLinkPressed]}
      >
        <View style={styles.betIcon}>
          <Ionicons name="trophy-outline" size={18} color={colors.amberDark} />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{t('today.betTitle')}</AppText>
          <AppText variant="meta" color={colors.text2} isNumeric>
            {betLine}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>

      {habits.length === 0 ? (
        <View style={styles.gap12}>
          <EmptyState title={t('today.noHabitsTitle')} text={t('today.noHabitsHint')} />
          <Button label={t('today.addHabit')} icon="add" onPress={onAddHabit} />
        </View>
      ) : (
        <View style={styles.listBlock}>
          <SectionTitle size="md" title={t('today.habitsToday')} />
          <View style={styles.list}>
            {habits.map((habit, i) => {
              const isDone = today.doneIds.has(habit.id);
              return (
                <HabitRow
                  key={habit.id}
                  habit={habit}
                  meta={metaFor(habit)}
                  isDone={isDone}
                  isFirst={i === 0}
                  onToggle={() => toggleHabit(habit, todayKey)}
                  checkLabel={t(isDone ? 'today.unmark' : 'today.mark', { title: habit.title })}
                />
              );
            })}
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  gap2: { gap: 2 },
  gap12: { gap: space.md },
  chainHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md },
  figureRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  status: { paddingTop: space.lg, borderTopWidth: 1, borderTopColor: colors.line },
  open: { gap: space.md },
  openLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  closed: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  doneBadge: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  betLink: {
    minHeight: 64,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  betLinkPressed: { backgroundColor: colors.raised, transform: [{ scale: PRESS_SCALE }] },
  betIcon: { width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.amberSoft, alignItems: 'center', justifyContent: 'center' },
  listBlock: { gap: space.sm, marginTop: space.sm },
  list: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
  },
}));
