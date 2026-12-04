// Pieces of the weekly bet screen.

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { TextField } from '../components/Controls';
import { Card } from '../components/Layout';
import { DayCells } from '../components/Progress';
import { ENTRY_FEE, MAX_PARTICIPANTS, SETS_PER_DAY, exerciseForDay } from '../../lib/challengeUtils';
import { payoutForWin, prizeMultiplier } from '../../lib/xp';
import { colors, radius, space } from '../theme';
import { formatShortDate, formatWeekRange, rub } from '../format';

export function WeekSummaryCard({ t, weekStart, me, pool, count, level, isOut }) {
  const bonus = Math.round((prizeMultiplier(level) - 1) * 100);
  const statusText = isOut ? t('bet.out') : t('bet.inGame');
  return (
    <Card color={colors.amber} style={styles.summary}>
      <View style={styles.between}>
        <AppText variant="label" weight={400} color={colors.amberText}>
          {formatWeekRange(t, weekStart)}
        </AppText>
        <View style={styles.badge}>
          <AppText variant="meta" weight={700} color={isOut ? colors.redText : colors.greenDark}>
            {statusText}
          </AppText>
        </View>
      </View>
      <View style={styles.betweenEnd}>
        <View style={styles.gap2}>
          <AppText variant="display">{rub(me.entryFee)}</AppText>
          <AppText variant="label" weight={400} color={colors.amberText}>
            {t('bet.fee')}
          </AppText>
        </View>
        <View style={[styles.gap2, styles.alignEnd]}>
          <AppText variant="title" weight={800}>
            {rub(pool)}
          </AppText>
          <AppText variant="label" weight={400} color={colors.amberText}>
            {t('bet.pool')}
          </AppText>
        </View>
      </View>
      <View style={styles.stats}>
        <Stat value={`≈ ${rub(payoutForWin(me.entryFee, level))}`} label={t('bet.payout')} position="first" />
        <Stat value={`+${bonus}%`} label={t('bet.levelBonus')} position="middle" />
        <Stat value={t('bet.participantsOf', { count, max: MAX_PARTICIPANTS })} label={t('bet.participants')} position="last" />
      </View>
    </Card>
  );
}

// Columns of the summary: dividers sit between them, each column keeps 10px off a divider.
const STAT_POSITION = { first: 'statFirst', middle: 'statMiddle', last: 'statLast' };

function Stat({ value, label, position }) {
  return (
    <View style={[styles.stat, styles[STAT_POSITION[position]]]}>
      <AppText variant="h3" weight={800}>
        {value}
      </AppText>
      <AppText variant="meta" color={colors.amberText}>
        {label}
      </AppText>
    </View>
  );
}

export function TaskCard({ t, weekStart, todayKey, sets, onSetSets, isOut }) {
  const exercise = exerciseForDay(weekStart, todayKey);
  const isDone = sets >= SETS_PER_DAY;
  const left = SETS_PER_DAY - sets;
  return (
    <Card color={isDone ? colors.mint : colors.block}>
      <View accessibilityLiveRegion="polite">
        {isDone ? (
          <View style={styles.doneRow}>
            <View style={styles.doneBadge}>
              <Ionicons name="checkmark" size={22} color={colors.white} />
            </View>
            <View style={[styles.flex, styles.gap4]}>
              <AppText variant="h2">{t('today.dayClosedTitle')}</AppText>
              <AppText variant="label" weight={400} color={colors.greenText}>
                {t('bet.setsDone')}
              </AppText>
            </View>
          </View>
        ) : (
          <View style={styles.gap4}>
            <AppText variant="label" weight={400} color={colors.text2}>
              {t('bet.taskToday')}
            </AppText>
            <AppText variant="h2">{t('bet.taskTitle', { exercise: t(`bet.exercises.${exercise.key}`, { amount: exercise.amount }) })}</AppText>
            <AppText variant="label" weight={400} color={colors.textOnPastel}>
              {t('bet.setsHint', { count: left })}
            </AppText>
          </View>
        )}
      </View>
      <View style={styles.sets}>
        {Array.from({ length: SETS_PER_DAY }, (_, i) => {
          const done = i < sets;
          const isNext = i === sets;
          return (
            <Pressable
              key={i}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done, disabled: isOut }}
              accessibilityLabel={t(done ? 'bet.setDone' : 'bet.setTodo', { n: i + 1 })}
              disabled={isOut}
              onPress={() => onSetSets(done ? i : i + 1)}
              style={({ pressed }) => [
                styles.set,
                done ? styles.setDone : isNext ? styles.setNext : styles.setLater,
                pressed && !isOut && styles.setPressed,
              ]}
            >
              {done ? (
                <Ionicons name="checkmark" size={20} color={colors.white} />
              ) : (
                <AppText variant="numeral" color={isNext ? colors.text : colors.text2}>
                  {exercise.amount}
                </AppText>
              )}
              <AppText variant="meta" weight={600} color={done ? colors.white : isNext ? colors.text : colors.text2}>
                {t('bet.set', { n: i + 1 })}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.warning}>
        <View style={styles.warningMark} />
        <AppText variant="meta" color={colors.textOnPastel} style={styles.flex}>
          {t('bet.missWarning')}
        </AppText>
      </View>
    </Card>
  );
}

export function Scoreboard({ t, board, count }) {
  const names = t.list('weekdays.short').map((d) => d.slice(0, 1));
  return (
    <View style={styles.board}>
      <View style={styles.boardHead}>
        <AppText variant="h2" accessibilityRole="header">
          {t('bet.scoreboard')}
        </AppText>
        <AppText variant="meta" color={colors.text2}>
          {t('bet.participantsOf', { count, max: MAX_PARTICIPANTS })}
        </AppText>
      </View>
      <View style={styles.boardDays} importantForAccessibility="no-hide-descendants">
        <View style={styles.rank} />
        <View style={styles.flex} />
        <View style={styles.cellHead}>
          {names.map((n, i) => (
            // eslint-disable-next-line react/no-array-index-key -- fixed weekday columns
            <AppText key={i} variant="tab" color={colors.text2} style={styles.cellHeadText}>
              {n}
            </AppText>
          ))}
        </View>
      </View>
      {board.map((row, i) => (
        <View
          key={row.id}
          accessible
          accessibilityLabel={t(row.isOut ? 'bet.boardRowOut' : 'bet.boardRow', { name: row.name, count: row.doneDays })}
          style={[styles.boardRow, row.isMe && styles.meRow]}
        >
          <AppText variant="body" weight={800} color={i === 0 ? colors.amberDark : colors.text2} style={styles.rank}>
            {i + 1}
          </AppText>
          <View style={[styles.flex, styles.nameRow]}>
            <AppText variant="body" weight={row.isMe ? 700 : 500} color={row.isOut ? colors.text2 : colors.text} numberOfLines={1}>
              {row.name}
            </AppText>
            {row.isMe ? (
              <AppText variant="small" weight={600} color={colors.amberDark}>
                {t('bet.me')}
              </AppText>
            ) : null}
          </View>
          <DayCells cells={row.cells} size={14} gap={4} />
        </View>
      ))}
      <View style={styles.legend}>
        <Legend color={colors.green} label={t('bet.legendDone')} />
        <Legend color={colors.red} label={t('bet.legendMissed')} />
        <Legend color="transparent" border={colors.text} label={t('bet.legendToday')} />
      </View>
    </View>
  );
}

function Legend({ color, border, label }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendBox, { backgroundColor: color, borderColor: border ?? color }]} />
      <AppText variant="small" weight={400} color={colors.textOnPastel}>
        {label}
      </AppText>
    </View>
  );
}

export function JoinCard({ t, weekStart, todayKey, balance, level, defaultName, isBusy, onJoin, onTopUp }) {
  const [name, setName] = useState(defaultName ?? '');
  const fee = ENTRY_FEE;
  const enough = balance >= fee;
  const startsText = weekStart === todayKey ? t('bet.joinNow') : t('bet.joinStarts', { date: formatShortDate(t, weekStart) });
  return (
    <Card color={colors.amber}>
      <View style={styles.gap4}>
        <AppText variant="h2">{t('bet.joinTitle', { range: formatWeekRange(t, weekStart) })}</AppText>
        <AppText variant="body" color={colors.amberText}>
          {t('bet.joinText', { payout: rub(payoutForWin(fee, level)) })}
        </AppText>
        <AppText variant="label" weight={400} color={colors.amberText}>
          {startsText}
        </AppText>
      </View>
      <TextField label={t('bet.nameLabel')} value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" />
      {enough ? (
        <Button label={t('bet.join')} onPress={() => onJoin(name)} isLoading={isBusy} isDisabled={!name.trim()} />
      ) : (
        <View style={styles.gap8}>
          <AppText variant="label" weight={400} color={colors.amberText}>
            {t('bet.notEnough', { balance: rub(balance) })}
          </AppText>
          <Button label={t('bet.topUp')} icon="wallet-outline" onPress={onTopUp} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gap2: { gap: 2 },
  gap4: { gap: 4 },
  summary: { gap: 14 },
  gap8: { gap: space.sm },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  betweenEnd: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md },
  alignEnd: { alignItems: 'flex-end' },
  badge: { minHeight: 28, paddingHorizontal: space.md, borderRadius: 14, backgroundColor: colors.white, justifyContent: 'center' },
  stats: { flexDirection: 'row', paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.hairline },
  stat: { flex: 1, gap: 2 },
  statFirst: { paddingRight: 10 },
  statMiddle: { paddingHorizontal: 10, borderLeftWidth: 1, borderColor: colors.hairline },
  statLast: { paddingLeft: 10, borderLeftWidth: 1, borderColor: colors.hairline },
  doneRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  doneBadge: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  sets: { flexDirection: 'row', gap: space.sm },
  set: { flex: 1, minHeight: 72, paddingVertical: space.sm, borderRadius: radius.set, borderWidth: 2, alignItems: 'center', justifyContent: 'center', gap: 4 },
  setDone: { backgroundColor: colors.text, borderColor: colors.text },
  setNext: { backgroundColor: colors.white, borderColor: colors.text },
  setLater: { backgroundColor: colors.white, borderColor: colors.track },
  setPressed: { transform: [{ scale: 0.96 }] },
  warning: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  warningMark: { width: 10, height: 14, borderRadius: 2, backgroundColor: colors.red, marginTop: 2 },
  board: { borderRadius: radius.xl, backgroundColor: colors.board, paddingTop: 18, paddingHorizontal: space.md, paddingBottom: 10 },
  boardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: 10 },
  boardDays: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.sm, paddingBottom: 6 },
  boardRow: { minHeight: 48, paddingHorizontal: space.sm, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  meRow: { backgroundColor: colors.amber },
  rank: { width: 20 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cellHead: { flexDirection: 'row', gap: 4 },
  cellHeadText: { width: 14, textAlign: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingTop: space.md, paddingHorizontal: space.sm, paddingBottom: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBox: { width: 10, height: 10, borderRadius: 3, borderWidth: 1.5 },
});
