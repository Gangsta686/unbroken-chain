// Profile widgets: account and level, stat tiles, activity heatmap, badges.

import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { SectionTitle } from '../components/Layout';
import { addDays } from '../../lib/streak';
import { isoWeekday, isRequiredOn } from '../../lib/habits';
import { ACHIEVEMENTS } from '../../lib/achievements';
import { categoryColors, colors, heatColors, radius, space } from '../theme';

const HEAT_WEEKS = 13;
const HEAT_LABEL_ROWS = [0, 2, 4]; // Mon, Wed, Fri
const LABEL_MAX_SCALE = 1.2;
const BADGE_PASTELS = [colors.mint, categoryColors.health.pastel, categoryColors.sport.pastel, colors.blue, colors.violet];

const initialsOf = (name) =>
  String(name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

export function LevelHeader({ t, name, levelInfo, multiplier }) {
  const xpLine = t('profile.xpLine', { xp: levelInfo.xp, next: levelInfo.nextLevelXp, level: levelInfo.level + 1 });
  const mult = multiplier.toFixed(2).replace('.', t.language === 'ru' ? ',' : '.');
  return (
    <View style={styles.account}>
      <View style={styles.accountRow}>
        <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <AppText variant="title" weight={800}>
            {initialsOf(name)}
          </AppText>
        </View>
        <AppText variant="headline" numberOfLines={1} style={styles.flex}>
          {name}
        </AppText>
      </View>
      <View style={styles.levelCard}>
        <View style={styles.levelLine}>
          <AppText variant="h3">{t('profile.level', { level: levelInfo.level })}</AppText>
          <AppText variant="label" weight={400} color={colors.text2}>
            {t('profile.prize', { mult })}
          </AppText>
        </View>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={xpLine} style={styles.xpTrack}>
          <View style={[styles.xpFill, { width: `${Math.round(levelInfo.progress * 100)}%` }]} />
        </View>
        <AppText variant="label" weight={400} color={colors.textOnPastel}>
          {xpLine}
        </AppText>
      </View>
    </View>
  );
}

export function StatTiles({ items }) {
  return (
    <View style={styles.tiles}>
      {items.map((item) => (
        <View key={item.label} accessible accessibilityLabel={`${item.value} ${item.label}`} style={[styles.tile, { backgroundColor: item.color }]}>
          <AppText variant="figure">{item.value}</AppText>
          <AppText variant="label" weight={400} color={colors.textOnPastel}>
            {item.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const HEAT_LEVEL_STYLES = heatColors.map((c) => Object.freeze({ backgroundColor: c }));
const HEAT_FUTURE = Object.freeze({ backgroundColor: 'transparent', borderColor: heatColors[0] });

/** How many habits were done on each day. */
function doneCountByDay(completions) {
  const byDay = new Map();
  for (const c of completions ?? []) {
    if (!c || (c.status ?? 'done') !== 'done') continue;
    const ids = byDay.get(c.done_date) ?? new Set();
    ids.add(String(c.habit_id));
    byDay.set(c.done_date, ids);
  }
  return byDay;
}

/** 0 nothing, 1 under half of the required habits, 2 half or more, 3 the day counted. */
function heatLevel(key, counted, byDay, habits) {
  if (counted.has(key)) return 3;
  const done = byDay.get(key)?.size ?? 0;
  if (done === 0) return 0;
  const required = habits.filter((h) => isRequiredOn(h, key)).length;
  return required > 0 && done * 2 >= required ? 2 : 1;
}

function buildWeeks(todayKey, completeKeys, completions, habits) {
  const counted = new Set(completeKeys);
  const byDay = doneCountByDay(completions);
  const lastMonday = addDays(todayKey, 1 - isoWeekday(todayKey));
  const firstMonday = addDays(lastMonday, -7 * (HEAT_WEEKS - 1));
  return Array.from({ length: HEAT_WEEKS }, (_, w) =>
    Array.from({ length: 7 }, (__, d) => {
      const key = addDays(firstMonday, w * 7 + d);
      if (key > todayKey) return { key, level: -1 };
      return { key, level: heatLevel(key, counted, byDay, habits ?? []) };
    })
  );
}

/** Bordered activity card: 13 week columns × 7 weekday rows, today outlined, future days empty. */
export function Heatmap({ t, todayKey, completeKeys, completions, habits }) {
  const weeks = useMemo(() => buildWeeks(todayKey, completeKeys, completions, habits), [todayKey, completeKeys, completions, habits]);
  const names = t.list('weekdays.short');
  return (
    <View style={styles.activity}>
      <SectionTitle size="md" title={t('profile.activity')} right={t('profile.activityHint')} />
      <View accessible accessibilityRole="image" accessibilityLabel={`${t('profile.activity')}: ${completeKeys.length}`} style={styles.heatRow}>
        <View style={styles.heatLabels}>
          {names.map((n, d) => (
            <View key={n} style={styles.heatLabelCell}>
              <AppText variant="tab" weight={400} color={colors.text2} maxFontSizeMultiplier={LABEL_MAX_SCALE}>
                {HEAT_LABEL_ROWS.includes(d) ? n : ''}
              </AppText>
            </View>
          ))}
        </View>
        <View style={styles.heatGrid}>
          {weeks.map((days) => (
            <View key={days[0].key} style={styles.heatCol}>
              {days.map((day) => (
                <View
                  key={day.key}
                  style={[
                    styles.heatCell,
                    day.level < 0 ? HEAT_FUTURE : HEAT_LEVEL_STYLES[day.level],
                    day.key === todayKey && styles.heatToday,
                  ]}
                />
              ))}
            </View>
          ))}
        </View>
      </View>
      <View style={styles.heatLegend} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText variant="small" weight={400} color={colors.text2}>
          {t('profile.less')}
        </AppText>
        {heatColors.map((c) => (
          <View key={c} style={[styles.legendCell, { backgroundColor: c }]} />
        ))}
        <AppText variant="small" weight={400} color={colors.text2}>
          {t('profile.more')}
        </AppText>
      </View>
    </View>
  );
}

export function BadgeGrid({ t, unlocked }) {
  const have = new Set(unlocked);
  return (
    <View style={styles.badges}>
      {ACHIEVEMENTS.map((a, i) => {
        const isOn = have.has(a.code);
        const title = t(`achievements.${a.code}.title`);
        const circle = isOn
          ? { backgroundColor: BADGE_PASTELS[i % BADGE_PASTELS.length], borderColor: 'transparent' }
          : styles.badgeOff;
        return (
          <View key={a.code} accessible accessibilityLabel={title} accessibilityState={{ disabled: !isOn }} style={styles.badge}>
            <View style={[styles.badgeIcon, circle]}>
              <Ionicons name={a.icon} size={24} color={isOn ? colors.text : colors.muted} />
            </View>
            <AppText variant="small" weight={600} color={isOn ? colors.text : colors.text2} numberOfLines={2} style={styles.badgeText}>
              {title}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const HEAT_CELL = 18;
const HEAT_GAP = 4;

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  account: { gap: space.lg },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.violet, alignItems: 'center', justifyContent: 'center' },
  levelCard: { padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.block, gap: space.sm },
  levelLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  xpTrack: { height: 8, borderRadius: 4, backgroundColor: colors.track, overflow: 'hidden' },
  xpFill: { height: '100%', backgroundColor: colors.text, borderRadius: 4 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '47%', flexGrow: 1, borderRadius: radius.lg, padding: space.lg, gap: 2 },
  activity: { padding: 18, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, gap: space.md },
  heatRow: { flexDirection: 'row', gap: 6 },
  heatLabels: { width: 22, gap: HEAT_GAP },
  heatLabelCell: { flex: 1, justifyContent: 'center' },
  // Columns share the width, so the grid shrinks on narrow phones and stops at 18px cells on wide ones.
  heatGrid: { flex: 1, maxWidth: HEAT_WEEKS * HEAT_CELL + (HEAT_WEEKS - 1) * HEAT_GAP, flexDirection: 'row', gap: HEAT_GAP },
  heatCol: { flex: 1, gap: HEAT_GAP },
  heatCell: { aspectRatio: 1, borderRadius: 5, borderWidth: 2, borderColor: 'transparent' },
  heatToday: { borderColor: colors.text },
  heatLegend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  legendCell: { width: 12, height: 12, borderRadius: 3 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  badge: { width: '25%', paddingHorizontal: space.xs, alignItems: 'center', gap: space.sm },
  badgeIcon: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  badgeOff: { backgroundColor: colors.white, borderColor: colors.track },
  badgeText: { textAlign: 'center' },
});
