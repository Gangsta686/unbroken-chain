// Visual progress: segment bar, the 7-day strip and small day cells.

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors } from '../theme';

/** One segment per required habit; done segments take the habit color. */
export function ProgressSegments({ segments, label }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.segments}>
      {segments.map((s) => (
        <View key={s.id} style={[styles.segment, { backgroundColor: s.isDone ? s.color : colors.track }]} />
      ))}
    </View>
  );
}

// Counted days are green with a check, missed days red with a cross (Components mockup).
const DAY_LOOK = {
  done: { bg: colors.green, border: colors.green, fg: colors.white, icon: 'checkmark', iconSize: 18 },
  missed: { bg: colors.red, border: colors.red, fg: colors.white, icon: 'close', iconSize: 17 },
  today: { bg: colors.white, border: colors.text, fg: colors.text },
  // Digit in text color: text2 on this faint fill is under 4.5:1 on grey and mint cards.
  upcoming: { bg: colors.faint, border: 'transparent', fg: colors.text },
};

/**
 * @param {{days: {key:string, dayOfMonth:number, state:string}[], names: string[], todayKey: string, describe: (day) => string}} props
 */
export function WeekStrip({ days, names, todayKey, describe }) {
  return (
    <View style={styles.week}>
      {days.map((d, i) => {
        const look = DAY_LOOK[d.state] ?? DAY_LOOK.upcoming;
        const isToday = d.key === todayKey;
        return (
          <View key={d.key} accessible accessibilityLabel={describe(d)} style={styles.weekDay}>
            <AppText variant="small" weight={isToday ? 700 : 500} color={isToday ? colors.text : colors.text2}>
              {names[i]}
            </AppText>
            <View style={[styles.dayCircle, { backgroundColor: look.bg, borderColor: look.border }]}>
              {look.icon ? (
                <Ionicons name={look.icon} size={look.iconSize} color={look.fg} />
              ) : (
                <AppText variant="label" weight={700} color={look.fg}>
                  {d.dayOfMonth}
                </AppText>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

// Scoreboard cells: the day of the whole bet (green / red / today / ahead).
const BOARD_LOOK = {
  done: { backgroundColor: colors.green, borderColor: colors.green },
  missed: { backgroundColor: colors.red, borderColor: colors.red },
  today: { backgroundColor: colors.white, borderColor: colors.text },
  upcoming: { backgroundColor: colors.cellEmpty, borderColor: 'transparent' },
};

// Habit history on a pastel card: done takes the category color, a miss is a neutral grey.
const HABIT_LOOK = {
  missed: { backgroundColor: colors.hairline, borderColor: 'transparent' },
  today: { backgroundColor: 'transparent', borderColor: colors.text },
  upcoming: { backgroundColor: colors.glass, borderColor: 'transparent' },
};

function cellLook(state, variant, doneColor) {
  if (variant !== 'habit') return BOARD_LOOK[state] ?? BOARD_LOOK.upcoming;
  if (state === 'done') return { backgroundColor: doneColor, borderColor: doneColor };
  return HABIT_LOOK[state] ?? HABIT_LOOK.upcoming;
}

/**
 * Row of small square cells (habit history, scoreboard).
 * @param {{cells: string[], size?: number, gap?: number, variant?: 'board'|'habit', doneColor?: string}} props
 */
export function DayCells({ cells, size = 12, gap = 3, variant = 'board', doneColor = colors.green }) {
  return (
    <View style={[styles.cells, { gap }]}>
      {cells.map((state, i) => (
        // eslint-disable-next-line react/no-array-index-key -- fixed 7-day positions
        <View key={i} style={[styles.cell, { width: size, height: size }, cellLook(state, variant, doneColor)]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  segments: { flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 10, borderRadius: 5 },
  week: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  weekDay: { alignItems: 'center', gap: 6, flex: 1 },
  dayCircle: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  cells: { flexDirection: 'row' },
  cell: { borderRadius: 4, borderWidth: 1.5 },
});
