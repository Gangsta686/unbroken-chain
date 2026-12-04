import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button, IconButton } from '../components/Button';
import { Segmented } from '../components/Controls';
import { EmptyState, Screen, ScreenHeader } from '../components/Layout';
import { HabitCard } from '../components/HabitItems';
import { HabitActionsSheet, HabitEditorSheet } from './HabitSheets';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { addDays } from '../../lib/streak';
import { dayProgress, habitHistory, weekStartOf } from '../../lib/habits';
import { colors, radius, space } from '../theme';
import { formatLongDate, formatTime } from '../format';

const EDITABLE_DAYS_BACK = 1;

export function HabitsScreen({ isEditorOpen, onOpenEditor, onCloseEditor }) {
  const { t } = useSession();
  const { habits, completions, todayKey, toggleHabit, addHabit, removeHabit, setHabitReminder, reload, status } = useData();
  // null means "today", so the selection follows the date after midnight.
  const [selectedDay, setSelectedDay] = useState(null);
  const [filter, setFilter] = useState('all');
  const [actionsFor, setActionsFor] = useState(null);

  const day = selectedDay && selectedDay < todayKey ? selectedDay : todayKey;
  const canToggle = day >= addDays(todayKey, -EDITABLE_DAYS_BACK);
  const progress = dayProgress({ habits, completions, dateKey: day });
  const visible = habits.filter((h) => h.createdAt <= day);
  const doneList = visible.filter((h) => progress.doneIds.has(h.id));
  const leftList = visible.filter((h) => !progress.doneIds.has(h.id));
  const list = { all: visible, left: leftList, done: doneList }[filter];

  const weekDays = useMemo(() => {
    const start = weekStartOf(todayKey);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((key, i) => ({
      key,
      index: i,
      isFuture: key > todayKey,
      isToday: key === todayKey,
    }));
  }, [todayKey]);

  const names = t.list('weekdays.short');

  const historyText = (habit, history) => {
    if (habit.frequency === 'threePerWeek') return t('habits.weekProgress', { count: history.weekCount });
    return history.streak > 0 ? t('habits.streak', { count: history.streak }) : t('habits.noStreak');
  };

  const emptyNode = () => {
    if (habits.length === 0) return <EmptyState title={t('habits.emptyTitle')} text={t('habits.emptyText')} color={colors.block} textColor={colors.text2} />;
    if (filter === 'left' && leftList.length === 0) return <EmptyState title={t('habits.allDoneTitle')} text={t('habits.allDoneText')} />;
    if (filter === 'done' && doneList.length === 0) return <EmptyState title={t('habits.emptyTitle')} text={t('habits.noneDoneText')} color={colors.block} textColor={colors.text2} />;
    return null;
  };

  return (
    <Screen onRefresh={reload} isRefreshing={status === 'loading'} gap={space.lg}>
      <ScreenHeader
        title={t('habits.title')}
        subtitle={t('common.habits', { count: habits.length })}
        right={<IconButton icon="add" label={t('habits.add')} onPress={onOpenEditor} variant="primary" iconSize={26} />}
      />

      <View accessibilityRole="tablist" style={styles.days}>
        {weekDays.map((d) => {
          const selected = d.key === day;
          return (
            <Pressable
              key={d.key}
              accessibilityRole="tab"
              accessibilityState={{ selected, disabled: d.isFuture }}
              accessibilityLabel={d.isToday ? `${formatLongDate(t, d.key)}, ${t('common.today')}` : formatLongDate(t, d.key)}
              disabled={d.isFuture}
              onPress={() => setSelectedDay(d.isToday ? null : d.key)}
              style={({ pressed }) => [
                styles.day,
                selected && styles.daySelected,
                pressed && !selected && styles.dayPressed,
                d.isFuture && styles.dayFuture,
              ]}
            >
              <AppText variant="small" color={selected ? colors.white : colors.text2}>
                {names[d.index]}
              </AppText>
              <AppText variant="h3" color={selected ? colors.white : colors.text}>
                {Number(d.key.slice(8))}
              </AppText>
              {/* The dot marks today, as in the mockup, so it stays findable when another day is picked. */}
              <View style={[styles.dot, d.isToday && (selected ? styles.dotOnDark : styles.dotToday)]} />
            </Pressable>
          );
        })}
      </View>

      <Segmented
        label={t('habits.title')}
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: t('habits.filterAll'), count: visible.length },
          { id: 'left', label: t('habits.filterLeft'), count: leftList.length },
          { id: 'done', label: t('habits.filterDone'), count: doneList.length },
        ]}
      />

      {!canToggle ? (
        <AppText variant="meta" color={colors.text2}>
          {t('habits.readOnlyDay')}
        </AppText>
      ) : null}

      <View style={styles.list}>
        {list.map((habit) => {
          const isDone = progress.doneIds.has(habit.id);
          const history = habitHistory(habit, completions, todayKey);
          const text = historyText(habit, history);
          return (
            <HabitCard
              key={habit.id}
              habit={habit}
              meta={`${t(`categories.${habit.category}`)} · ${t(`frequencies.${habit.frequency}`)}`}
              isDone={isDone}
              canToggle={canToggle}
              onToggle={() => toggleHabit(habit, day)}
              checkLabel={t(isDone ? 'today.unmark' : 'today.mark', { title: habit.title })}
              history={history}
              historyText={text}
              historyLabel={text}
              reminderText={habit.reminder ? formatTime(habit.reminder.hour, habit.reminder.minute) : null}
              onMore={() => setActionsFor(habit)}
              moreLabel={t('habits.more', { title: habit.title })}
            />
          );
        })}
        {emptyNode()}
        <Button label={t('today.addHabit')} icon="add" variant="dashed" onPress={onOpenEditor} />
      </View>

      <HabitEditorSheet isOpen={isEditorOpen} onClose={onCloseEditor} onCreate={addHabit} t={t} />
      <HabitActionsSheet
        habit={actionsFor}
        onClose={() => setActionsFor(null)}
        onDelete={removeHabit}
        onReminderChange={setHabitReminder}
        t={t}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', gap: 4 },
  day: { flex: 1, minHeight: 66, paddingVertical: 6, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 2 },
  daySelected: { backgroundColor: colors.text },
  dayPressed: { backgroundColor: colors.soft },
  dayFuture: { opacity: 0.45 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'transparent' },
  dotToday: { backgroundColor: colors.text },
  dotOnDark: { backgroundColor: colors.white },
  list: { gap: 10 },
});
