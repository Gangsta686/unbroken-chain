// Habit rows: compact (Today list) and full card with history (Habits).

import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { CheckButton } from './Controls';
import { DayCells } from './Progress';
import { categoryColor, colors, createStyles, PRESS_SCALE, radius, space } from '../theme';

/** Title with the area marker in front; meta starts on the same line as the title. */
function HabitTitle({ habit, meta, metaExtra, isDone, variant }) {
  return (
    <View style={styles.titleRow}>
      <View style={[styles.dot, { backgroundColor: categoryColor(habit.category), marginTop: (TITLE_LINE - DOT) / 2 }]} />
      <View style={styles.text}>
        <AppText variant={variant} color={isDone ? colors.text2 : colors.text} style={isDone ? styles.strike : null}>
          {habit.title}
        </AppText>
        <View style={styles.metaRow}>
          <AppText variant="meta" color={colors.text2}>
            {meta}
          </AppText>
          {metaExtra}
        </View>
      </View>
    </View>
  );
}

/** Row of the Today list; rows share one frame, so every row but the first draws a hairline on top. */
export function HabitRow({ habit, meta, isDone, onToggle, checkLabel, isFirst = false }) {
  return (
    <View style={[styles.row, !isFirst && styles.rowBorder]}>
      <HabitTitle habit={habit} meta={meta} isDone={isDone} variant="bodyStrong" />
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
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <HabitTitle
          habit={habit}
          meta={meta}
          isDone={isDone}
          variant="h3"
          metaExtra={
            reminderText ? (
              <View style={styles.reminder}>
                <Ionicons name="notifications-outline" size={13} color={colors.text2} />
                <AppText variant="meta" color={colors.text2} isNumeric>
                  {reminderText}
                </AppText>
              </View>
            ) : null
          }
        />
        <CheckButton isDone={isDone} onPress={onToggle} label={checkLabel} isDisabled={!canToggle} />
      </View>
      <View style={styles.cardBottom}>
        <View accessible accessibilityLabel={historyLabel} style={styles.history}>
          <DayCells cells={history.last7} variant="habit" doneColor={categoryColor(habit.category)} />
          <AppText variant="meta" color={colors.text2} numberOfLines={1} style={styles.historyText}>
            {historyText}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={moreLabel}
          onPress={onMore}
          hitSlop={6}
          style={({ pressed }) => [styles.more, pressed && styles.morePressed]}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.text2} />
        </Pressable>
      </View>
    </View>
  );
}

const DOT = 8;
// Line height of both title variants (h3, bodyStrong): the dot centers on the first line.
const TITLE_LINE = 22;

const styles = createStyles(() => ({
  titleRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  strike: { textDecorationLine: 'line-through' },
  row: {
    minHeight: 64,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: space.lg,
    gap: space.md,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  // History starts under the title text: dot 8 + gap 12.
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: DOT + space.md },
  history: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  historyText: { flexShrink: 1 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  more: {
    width: 36,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  morePressed: { backgroundColor: colors.pressed, transform: [{ scale: PRESS_SCALE }] },
}));
