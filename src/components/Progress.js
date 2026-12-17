// Visual progress: the day's segment bar, the 7-day chain and small day cells.
//
// The signature of the app is the link: two counted days in a row are joined by a short bar,
// so an unbroken run reads as a chain and a missed day reads as a break.

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, radius, themed } from '../theme';

/** One segment per required habit; done segments are ink. */
export function ProgressSegments({ segments, label }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.segments}>
      {segments.map((s) => (
        <View key={s.id} style={[styles.segment, { backgroundColor: s.isDone ? colors.text : colors.track }]} />
      ))}
    </View>
  );
}

// Days that keep the chain going: counted ones, and days when nothing was required.
const KEEPS_CHAIN = new Set(['done', 'rest']);

/** Link between two neighbouring days: green when the chain runs through, grey when today is still open. */
function linkColor(left, right) {
  if (KEEPS_CHAIN.has(left) && KEEPS_CHAIN.has(right) && (left === 'done' || right === 'done')) return colors.green;
  if (left === 'done' && right === 'today') return colors.track;
  return 'transparent';
}

const DAY_LOOK = themed(() => ({
  done: { bg: colors.green, border: colors.green, fg: colors.white, icon: 'checkmark', iconSize: 18 },
  missed: { bg: colors.redSoft, border: colors.redSoft, fg: colors.redText, icon: 'close', iconSize: 16 },
  today: { bg: colors.surface, border: colors.text, fg: colors.text },
  rest: { bg: colors.raised, border: colors.raised, fg: colors.text2 },
  upcoming: { bg: colors.raised, border: colors.raised, fg: colors.text2 },
}));

/**
 * The week as a chain: Monday to Sunday, counted days joined by links.
 * @param {{days: {key:string, dayOfMonth:number, state:string}[], names: string[], todayKey: string, describe: (day) => string}} props
 */
export function WeekStrip({ days, names, todayKey, describe }) {
  return (
    <View style={styles.week}>
      <View style={styles.weekRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {days.map((d, i) => (
          <React.Fragment key={d.key}>
            {i > 0 ? <View style={styles.weekGap} /> : null}
            <AppText
              variant="small"
              weight={d.key === todayKey ? 500 : 400}
              color={d.key === todayKey ? colors.text : colors.text2}
              style={styles.weekName}
            >
              {names[i]}
            </AppText>
          </React.Fragment>
        ))}
      </View>
      <View style={styles.weekRow}>
        {days.map((d, i) => {
          const look = DAY_LOOK[d.state] ?? DAY_LOOK.upcoming;
          return (
            <React.Fragment key={d.key}>
              {i > 0 ? (
                <View style={styles.weekGap}>
                  <View style={[styles.weekLink, { backgroundColor: linkColor(days[i - 1].state, d.state) }]} />
                </View>
              ) : null}
              <View
                accessible
                accessibilityLabel={describe(d)}
                style={[styles.dayCell, { backgroundColor: look.bg, borderColor: look.border }]}
              >
                {look.icon ? (
                  <Ionicons name={look.icon} size={look.iconSize} color={look.fg} />
                ) : (
                  <AppText variant="label" color={look.fg} isNumeric>
                    {d.dayOfMonth}
                  </AppText>
                )}
              </View>
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
}

// Scoreboard cells: the day of the whole bet (green / red / today / ahead).
const BOARD_LOOK = themed(() => ({
  done: { backgroundColor: colors.green, borderColor: colors.green },
  missed: { backgroundColor: colors.red, borderColor: colors.red },
  today: { backgroundColor: colors.surface, borderColor: colors.text },
  upcoming: { backgroundColor: colors.raised, borderColor: colors.raised },
}));

// Habit history: done takes the category color, a miss is an empty box.
const HABIT_LOOK = themed(() => ({
  missed: { backgroundColor: colors.surface, borderColor: colors.border },
  today: { backgroundColor: colors.surface, borderColor: colors.text },
  upcoming: { backgroundColor: colors.raised, borderColor: colors.raised },
}));

function cellLook(state, variant, doneColor) {
  if (state === 'done') return { backgroundColor: doneColor, borderColor: doneColor };
  if (variant !== 'habit') return BOARD_LOOK[state] ?? BOARD_LOOK.upcoming;
  return HABIT_LOOK[state] ?? HABIT_LOOK.upcoming;
}

/**
 * Row of small square cells (habit history, scoreboard); done days in a row are linked.
 * @param {{cells: string[], size?: number, gap?: number, variant?: 'board'|'habit', doneColor?: string}} props
 */
export function DayCells({ cells, size = 12, gap = 4, variant = 'board', doneColor = colors.green }) {
  const linkHeight = Math.max(2, Math.round(size / 3));
  return (
    <View style={styles.cells}>
      {cells.map((state, i) => (
        // eslint-disable-next-line react/no-array-index-key -- fixed 7-day positions
        <React.Fragment key={i}>
          {i > 0 ? (
            <View
              style={{
                width: gap,
                height: linkHeight,
                backgroundColor: cells[i - 1] === 'done' && state === 'done' ? doneColor : 'transparent',
              }}
            />
          ) : null}
          <View style={[styles.cell, { width: size, height: size }, cellLook(state, variant, doneColor)]} />
        </React.Fragment>
      ))}
    </View>
  );
}

const DAY_SIZE = 36;

const styles = StyleSheet.create({
  segments: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  week: { gap: 8 },
  weekRow: { flexDirection: 'row', alignItems: 'center' },
  weekName: { width: DAY_SIZE, textAlign: 'center' },
  weekGap: { flex: 1, justifyContent: 'center' },
  weekLink: { height: 4, borderRadius: 2, marginHorizontal: -1 },
  dayCell: {
    width: DAY_SIZE,
    height: DAY_SIZE,
    borderRadius: radius.sm + 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cells: { flexDirection: 'row', alignItems: 'center' },
  cell: { borderRadius: radius.xs - 1, borderWidth: 1 },
});
