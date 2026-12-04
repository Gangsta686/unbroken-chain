// Habit rows: compact (Today) and full card with history (Habits).

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { CheckButton } from './Controls';
import { DayCells } from './Progress';
import { categoryColors, colors, radius, space } from '../theme';

const paletteOf = (habit) => categoryColors[habit.category] ?? categoryColors.health;
const pastelOf = (habit) => paletteOf(habit).pastel;
const DONE_OPACITY = 0.8;

export function HabitRow({ habit, meta, isDone, onToggle, checkLabel }) {
  return (
    <View style={[styles.row, { backgroundColor: pastelOf(habit), opacity: isDone ? DONE_OPACITY : 1 }]}>
      <View style={styles.text}>
        <AppText variant="bodyStrong" style={isDone ? styles.strike : null}>
          {habit.title}
        </AppText>
        <AppText variant="meta" color={colors.textOnPastel}>
          {meta}
        </AppText>
      </View>
      <CheckButton isDone={isDone} onPress={onToggle} label={checkLabel} />
    </View>
  );
}

/**
 * @param {{habit:object, meta:string, isDone:boolean, canToggle:boolean, onToggle:()=>void, checkLabel:string,
 *   history:{last7:string[]}, historyText:string, historyLabel:string, reminderText?:string, onMore:()=>void, moreLabel:string}} props
 */
export function HabitCard({
  habit, meta, isDone, canToggle, onToggle, checkLabel, history, historyText, historyLabel, reminderText, onMore, moreLabel,
}) {
  return (
    <View style={[styles.card, { backgroundColor: pastelOf(habit), opacity: isDone ? DONE_OPACITY : 1 }]}>
      <View style={styles.cardTop}>
        <View style={styles.text}>
          <AppText variant="h3" style={isDone ? styles.strike : null}>
            {habit.title}
          </AppText>
          <AppText variant="meta" color={colors.textOnPastel}>
            {meta}
          </AppText>
        </View>
        <CheckButton isDone={isDone} onPress={onToggle} label={checkLabel} isDisabled={!canToggle} />
      </View>
      <View style={styles.cardBottom}>
        <View accessible accessibilityLabel={historyLabel} style={styles.history}>
          <DayCells cells={history.last7} variant="habit" doneColor={paletteOf(habit).strong} />
          <AppText variant="meta" weight={600}>
            {historyText}
          </AppText>
        </View>
        {reminderText ? (
          <View style={styles.reminder}>
            <Ionicons name="notifications-outline" size={14} color={colors.textOnPastel} />
            <AppText variant="meta" color={colors.textOnPastel}>
              {reminderText}
            </AppText>
          </View>
        ) : null}
        <View style={styles.spacer} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={moreLabel}
          onPress={onMore}
          hitSlop={6}
          style={({ pressed }) => [styles.more, pressed && styles.morePressed]}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 72,
    borderRadius: radius.lg,
    paddingVertical: space.md,
    paddingLeft: 18,
    paddingRight: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  text: { flex: 1, minWidth: 0, gap: 3 },
  strike: { textDecorationLine: 'line-through' },
  card: { borderRadius: radius.card, paddingTop: space.lg, paddingBottom: 14, paddingLeft: 18, paddingRight: 14, gap: space.md },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  history: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  spacer: { flex: 1 },
  more: {
    width: 44,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.glassSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  morePressed: { backgroundColor: colors.white, transform: [{ scale: 0.96 }] },
});
