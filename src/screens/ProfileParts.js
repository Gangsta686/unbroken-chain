// Profile widgets: account and level, stat tiles, activity heatmap, badges.

import React, { useMemo } from 'react';
import { View } from 'react-native';
import { AppText } from '../components/AppText';
import { SectionTitle } from '../components/Layout';
import { HEAT_WEEKS, countedDays, heatmapWeeks } from '../../lib/heatmap';
import { TIERS } from '../../lib/achievements';
import { colors, createStyles, heatColors, medalColors, radius, space, themed, typeScale } from '../theme';
import { Medal, MedalSlot } from '../components/Medal';
import { formatNumber } from '../format';

const HEAT_LABEL_ROWS = [0, 2, 4]; // Mon, Wed, Fri

// How hard a badge is to earn decides its metal. Badges not listed are bronze.
const LABEL_MAX_SCALE = 1.2;

const initialsOf = (name) =>
  String(name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

export function LevelHeader({ t, name, levelInfo, multiplier }) {
  const xpLine = t('profile.xpLine', {
    xp: formatNumber(t, levelInfo.xp),
    next: formatNumber(t, levelInfo.nextLevelXp),
    level: levelInfo.level + 1,
  });
  const mult = multiplier.toFixed(2).replace('.', t.language === 'ru' ? ',' : '.');
  return (
    <View style={styles.account}>
      <View style={styles.accountRow}>
        <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <AppText variant="title" color={colors.text2}>
            {initialsOf(name)}
          </AppText>
        </View>
        <AppText variant="title" numberOfLines={1} style={styles.flex}>
          {name}
        </AppText>
      </View>
      <View style={styles.levelCard}>
        <View style={styles.levelLine}>
          <AppText variant="h3">{t('profile.level', { level: levelInfo.level })}</AppText>
          <AppText variant="meta" color={colors.text2} isNumeric>
            {t('profile.prize', { mult })}
          </AppText>
        </View>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={xpLine} style={styles.xpTrack}>
          <View style={[styles.xpFill, { width: `${Math.round(levelInfo.progress * 100)}%` }]} />
        </View>
        <AppText variant="meta" color={colors.text2} isNumeric>
          {xpLine}
        </AppText>
      </View>
    </View>
  );
}

/** Four numbers in one quiet panel, two by two, split by hairlines. */
export function StatTiles({ items }) {
  const rows = [items.slice(0, 2), items.slice(2, 4)];
  return (
    <View style={styles.tiles}>
      {rows.map((row, r) => (
        <View key={row[0]?.label ?? r} style={[styles.tileRow, r > 0 && styles.tileRowBorder]}>
          {row.map((item, c) => (
            <View
              key={item.label}
              accessible
              accessibilityLabel={`${item.value} ${item.label}`}
              style={[styles.tile, c > 0 && styles.tileBorder]}
            >
              <AppText variant="figure">{item.value}</AppText>
              <AppText variant="meta" color={colors.text2}>
                {item.label}
              </AppText>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const HEAT_LEVEL_STYLES = themed(() => heatColors().map((c) => Object.freeze({ backgroundColor: c, borderColor: c })));
const COUNTED = heatColors().length - 1;
const HEAT_FUTURE = themed(() => ({ backgroundColor: 'transparent', borderColor: heatColors()[0] }));

/** Bordered activity card: 13 week columns × 7 weekday rows, today outlined, future days empty. */
export function Heatmap({ t, todayKey, completeKeys, completions, habits }) {
  // Levels come from lib/heatmap.js: only habits required that day count, flexible ones never do.
  const weeks = useMemo(
    () => heatmapWeeks({ todayKey, completeKeys, completions, habits, weeks: HEAT_WEEKS }),
    [todayKey, completeKeys, completions, habits]
  );
  const names = t.list('weekdays.short');
  const countedLabel = `${t('profile.activity')}, ${t('profile.activityHint')}: ${t('common.days', { count: countedDays(weeks) })}`;
  return (
    <View style={styles.activity}>
      <SectionTitle size="md" title={t('profile.activity')} right={t('profile.activityHint')} />
      <View accessible accessibilityRole="image" accessibilityLabel={countedLabel} style={styles.heatRow}>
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
              {days.map((day, d) => (
                <View
                  key={day.key}
                  style={[
                    styles.heatCell,
                    day.level < 0 ? HEAT_FUTURE : HEAT_LEVEL_STYLES[day.level],
                    day.key === todayKey && styles.heatToday,
                  ]}
                >
                  {day.level === COUNTED && days[d + 1]?.level === COUNTED ? <View style={styles.heatLink} /> : null}
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
      <View style={styles.heatLegend} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText variant="small" color={colors.text2}>
          {t('profile.less')}
        </AppText>
        {heatColors().map((c) => (
          <View key={c} style={[styles.legendCell, { backgroundColor: c }]} />
        ))}
        <AppText variant="small" color={colors.text2}>
          {t('profile.more')}
        </AppText>
      </View>
    </View>
  );
}

/** One cell per badge: the best medal won so far, three marks for bronze, silver and gold, and the way to the next one. */
export function BadgeGrid({ t, badges }) {
  return (
    <View style={styles.badges}>
      {badges.map((b) => {
        const title = t(`achievements.${b.code}.title`);
        const progress = t('profile.badgesCount', { have: formatNumber(t, Math.min(b.value, b.goal)), total: formatNumber(t, b.goal) });
        const label = b.tier ? `${title}, ${t(`achievements.tiers.${b.tier}`)}, ${progress}` : `${title}, ${progress}`;
        return (
          <View key={b.code} accessible accessibilityLabel={label} style={styles.badge}>
            {b.tier ? <Medal tier={b.tier} icon={b.icon} /> : <MedalSlot icon={b.icon} />}
            <AppText variant="small" color={b.tier ? colors.text : colors.text2} numberOfLines={2} style={styles.badgeText}>
              {title}
            </AppText>
            <View style={styles.tierMarks}>
              {TIERS.map((tier, i) => (
                <View key={tier} style={[styles.tierMark, i < b.earned && { backgroundColor: medalColors[tier].face, borderColor: medalColors[tier].dark }]} />
              ))}
            </View>
            <AppText variant="small" color={colors.text2} isNumeric>
              {progress}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const HEAT_CELL = 18;
const HEAT_GAP = 4;

const panel = themed(() => ({ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }));

const styles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  account: { gap: space.lg },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  levelCard: { ...panel, padding: space.lg, gap: space.sm },
  levelLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  xpTrack: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  xpFill: { height: '100%', backgroundColor: colors.text, borderRadius: 3 },
  tiles: { ...panel },
  tileRow: { flexDirection: 'row' },
  tileRowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  tile: { flex: 1, padding: space.lg, gap: space.xs },
  tileBorder: { borderLeftWidth: 1, borderLeftColor: colors.line },
  activity: { ...panel, padding: space.lg, gap: space.md },
  heatRow: { flexDirection: 'row', gap: space.sm },
  heatLabels: { width: 20, gap: HEAT_GAP },
  heatLabelCell: { flex: 1, justifyContent: 'center' },
  // Columns share the width, so the grid shrinks on narrow phones and stops at 18px cells on wide ones.
  heatGrid: { flex: 1, maxWidth: HEAT_WEEKS * HEAT_CELL + (HEAT_WEEKS - 1) * HEAT_GAP, flexDirection: 'row', gap: HEAT_GAP },
  heatCol: { flex: 1, gap: HEAT_GAP },
  heatCell: { aspectRatio: 1, borderRadius: radius.xs, borderWidth: 1.5, borderColor: 'transparent' },
  // Joins this counted day to the next one below it: crosses the gap and both borders.
  heatLink: {
    position: 'absolute',
    left: '30%',
    right: '30%',
    bottom: -(HEAT_GAP + 3),
    height: HEAT_GAP + 4,
    backgroundColor: heatColors()[COUNTED],
  },
  heatToday: { borderColor: colors.text },
  heatLegend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.xs },
  legendCell: { width: 12, height: 12, borderRadius: 3 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  badge: { width: '25%', paddingHorizontal: space.xs, alignItems: 'center', gap: space.sm },
  badgeText: { textAlign: 'center', minHeight: 2 * typeScale.small.lineHeight },
  tierMarks: { flexDirection: 'row', gap: space.xs },
  tierMark: { width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.track },
}));
