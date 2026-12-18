// Pieces of the weekly bet screen.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { TextField } from '../components/Controls';
import { Card } from '../components/Layout';
import { DayCells } from '../components/Progress';
import { ENTRY_FEE, MAX_PARTICIPANTS, SETS_PER_DAY, exerciseForDay } from '../../lib/challengeUtils';
import { payoutForWin, prizeMultiplier } from '../../lib/xp';
import { colors, createStyles, PRESS_SCALE, radius, space } from '../theme';
import { formatShortDate, formatWeekRange, rub } from '../format';

const DASHES = 40;

/** Perforated tear line of the bet ticket, with a notch on each side. */
export function TearLine() {
  return (
    <View style={styles.tear} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[styles.notch, styles.notchLeft]} />
      <View style={styles.dashes}>
        {Array.from({ length: DASHES }, (_, i) => (
          // eslint-disable-next-line react/no-array-index-key -- static decoration
          <View key={i} style={styles.dash} />
        ))}
      </View>
      <View style={[styles.notch, styles.notchRight]} />
    </View>
  );
}

/** The bet as a ticket: the one warm surface of the app. */
export function WeekSummaryCard({ t, weekStart, me, pool, count, level, isOut }) {
  const bonus = Math.round((prizeMultiplier(level) - 1) * 100);
  return (
    <View style={styles.ticket}>
      <View style={styles.ticketTop}>
        <View style={styles.between}>
          <AppText variant="label" weight={400} color={colors.amberText}>
            {formatWeekRange(t, weekStart)}
          </AppText>
          <View style={styles.status}>
            <View style={[styles.statusDot, { backgroundColor: isOut ? colors.red : colors.green }]} />
            <AppText variant="meta" weight={500} color={isOut ? colors.redText : colors.greenText}>
              {isOut ? t('bet.out') : t('bet.inGame')}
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
            <AppText variant="figure">{rub(pool)}</AppText>
            <AppText variant="label" weight={400} color={colors.amberText}>
              {t('bet.pool')}
            </AppText>
          </View>
        </View>
      </View>
      <TearLine />
      <View style={styles.stats}>
        <Stat value={`≈ ${rub(payoutForWin(me.entryFee, level))}`} label={t('bet.payout')} />
        <View style={styles.statDivider} />
        <Stat value={`+${bonus}%`} label={t('bet.levelBonus')} />
        <View style={styles.statDivider} />
        <Stat value={t('bet.participantsOf', { count, max: MAX_PARTICIPANTS })} label={t('bet.participants')} />
      </View>
    </View>
  );
}

/** A figure with a caption at the bottom of a ticket. */
export function Stat({ value, label }) {
  return (
    <View style={styles.stat}>
      <AppText variant="h3" isNumeric>
        {value}
      </AppText>
      <AppText variant="meta" color={colors.amberText}>
        {label}
      </AppText>
    </View>
  );
}

/**
 * Tapping a set that is not done opens the camera check of the next set; tapping a done set unmarks it.
 * The weekly bet passes its week and day; the group bet passes its own `exercise`, `label` and `warning`.
 */
export function TaskCard({ t, weekStart, todayKey, sets, onSetSets, onStartSet, isOut, exercise: dayExercise, warning, label }) {
  const exercise = dayExercise ?? exerciseForDay(weekStart, todayKey);
  const isDone = sets >= SETS_PER_DAY;
  const left = SETS_PER_DAY - sets;
  return (
    <Card>
      <View accessibilityLiveRegion="polite">
        {isDone ? (
          <View style={styles.doneRow}>
            <View style={styles.doneBadge}>
              <Ionicons name="checkmark" size={16} color={colors.white} />
            </View>
            <View style={[styles.flex, styles.gap2]}>
              <AppText variant="h3">{t('today.dayClosedTitle')}</AppText>
              <AppText variant="meta" color={colors.text2}>
                {t('bet.setsDone')}
              </AppText>
            </View>
          </View>
        ) : (
          <View style={styles.gap4}>
            <AppText variant="meta" color={colors.text2}>
              {label ?? t('bet.taskToday')}
            </AppText>
            <AppText variant="h2">{t('bet.taskTitle', { exercise: t(`bet.exercises.${exercise.key}`, { amount: exercise.amount }) })}</AppText>
            <AppText variant="meta" color={colors.text2}>
              {t('bet.setsHint', { count: left })}
            </AppText>
          </View>
        )}
      </View>
      <View style={styles.sets}>
        {Array.from({ length: SETS_PER_DAY }, (_, i) => {
          const done = i < sets;
          const isNext = i === sets;
          const fg = done ? colors.onInk : isNext ? colors.text : colors.text2;
          return (
            <Pressable
              key={i}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done, disabled: isOut }}
              accessibilityLabel={t(done ? 'bet.setDone' : 'bet.setTodo', { n: i + 1 })}
              accessibilityHint={done ? undefined : t('coach.setHint')}
              disabled={isOut}
              onPress={() => (done ? onSetSets(i) : onStartSet(exercise))}
              style={({ pressed }) => [
                styles.set,
                done ? styles.setDone : isNext ? styles.setNext : styles.setLater,
                pressed && !isOut && styles.pressed,
              ]}
            >
              {done ? (
                <Ionicons name="checkmark" size={20} color={colors.onInk} />
              ) : (
                <AppText variant="numeral" color={fg}>
                  {exercise.amount}
                </AppText>
              )}
              <AppText variant="meta" color={fg}>
                {t('bet.set', { n: i + 1 })}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {isDone ? null : (
        <View style={styles.warning}>
          <Ionicons name="videocam-outline" size={16} color={colors.text2} style={styles.warningIcon} />
          <AppText variant="meta" color={colors.text2} style={styles.flex}>
            {t('coach.taskNote')}
          </AppText>
        </View>
      )}
      <View style={styles.warning}>
        <Ionicons name="alert-circle-outline" size={16} color={colors.redText} style={styles.warningIcon} />
        <AppText variant="meta" color={colors.text2} style={styles.flex}>
          {warning ?? t('bet.missWarning')}
        </AppText>
      </View>
    </Card>
  );
}

const CELL = 14;
const CELL_GAP = 4;

export function Scoreboard({ t, board, count }) {
  const names = t.list('weekdays.short').map((d) => d.slice(0, 1));
  return (
    <View style={styles.board}>
      <View style={styles.boardHead}>
        <AppText variant="h3" accessibilityRole="header">
          {t('bet.scoreboard')}
        </AppText>
        <AppText variant="meta" color={colors.text2} isNumeric>
          {t('bet.participantsOf', { count, max: MAX_PARTICIPANTS })}
        </AppText>
      </View>
      <View style={styles.boardDays} importantForAccessibility="no-hide-descendants">
        <View style={styles.rank} />
        <View style={styles.flex} />
        <View style={styles.cellHead}>
          {names.map((n, i) => (
            // eslint-disable-next-line react/no-array-index-key -- fixed weekday columns
            <AppText key={i} variant="tab" weight={400} color={colors.text2} style={styles.cellHeadText}>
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
          <AppText variant="label" color={i === 0 && !row.isOut ? colors.amberDark : colors.text2} style={styles.rank} isNumeric>
            {i + 1}
          </AppText>
          <View style={[styles.flex, styles.nameRow]}>
            <AppText variant="body" weight={row.isMe ? 500 : 400} color={row.isOut ? colors.text2 : colors.text} numberOfLines={1}>
              {row.name}
            </AppText>
            {row.isMe ? (
              <AppText variant="small" color={colors.amberDark}>
                {t('bet.me')}
              </AppText>
            ) : null}
          </View>
          <DayCells cells={row.cells} size={CELL} gap={CELL_GAP} />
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
      <AppText variant="small" color={colors.text2}>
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
    <Card>
      <View style={styles.gap4}>
        <AppText variant="h2">{t('bet.joinTitle', { range: formatWeekRange(t, weekStart) })}</AppText>
        <AppText variant="body" color={colors.text2}>
          {t('bet.joinText', { payout: rub(payoutForWin(fee, level)) })}
        </AppText>
        <AppText variant="meta" color={colors.text2}>
          {startsText}
        </AppText>
      </View>
      <TextField label={t('bet.nameLabel')} value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" />
      {enough ? (
        <Button label={t('bet.join')} onPress={() => onJoin(name)} isLoading={isBusy} isDisabled={!name.trim()} />
      ) : (
        <View style={styles.gap8}>
          <AppText variant="meta" color={colors.text2} isNumeric>
            {t('bet.notEnough', { balance: rub(balance) })}
          </AppText>
          <Button label={t('bet.topUp')} icon="wallet-outline" onPress={onTopUp} />
        </View>
      )}
    </Card>
  );
}

const NOTCH = 16;

const styles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  gap2: { gap: 2 },
  gap4: { gap: space.xs },
  gap8: { gap: space.sm },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  betweenEnd: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md },
  alignEnd: { alignItems: 'flex-end' },
  ticket: { borderRadius: radius.lg, backgroundColor: colors.amber, overflow: 'hidden' },
  ticketTop: { paddingTop: space.xl, paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.lg },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  tear: { height: NOTCH, flexDirection: 'row', alignItems: 'center' },
  notch: { width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2, backgroundColor: colors.bg },
  notchLeft: { marginLeft: -NOTCH / 2 },
  notchRight: { marginRight: -NOTCH / 2 },
  dashes: { flex: 1, height: 1, marginHorizontal: space.sm, flexDirection: 'row', justifyContent: 'space-between', overflow: 'hidden' },
  dash: { width: 4, height: 1, backgroundColor: colors.ticketLine },
  stats: { flexDirection: 'row', paddingTop: space.lg, paddingHorizontal: space.xl, paddingBottom: space.xl },
  stat: { flex: 1, gap: 2 },
  statDivider: { width: 1, marginHorizontal: space.md, backgroundColor: colors.ticketDivider },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  doneBadge: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  sets: { flexDirection: 'row', gap: space.sm },
  set: { flex: 1, minHeight: 72, paddingVertical: space.sm, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  setDone: { backgroundColor: colors.text, borderWidth: 1.5, borderColor: colors.text },
  setNext: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.text },
  setLater: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  pressed: { transform: [{ scale: PRESS_SCALE }] },
  warning: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  warningIcon: { marginTop: 1 },
  // Card 16 with 8 padding: rows take radius 8 (nested).
  board: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingTop: space.lg,
    paddingHorizontal: space.sm,
    paddingBottom: space.sm,
  },
  boardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.md },
  boardDays: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, paddingBottom: space.xs },
  boardRow: { minHeight: 44, paddingHorizontal: space.sm, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', gap: space.md },
  meRow: { backgroundColor: colors.amberSoft },
  rank: { width: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cellHead: { flexDirection: 'row', gap: CELL_GAP },
  cellHeadText: { width: CELL, textAlign: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, paddingTop: space.md, paddingHorizontal: space.sm, paddingBottom: space.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBox: { width: 10, height: 10, borderRadius: 3, borderWidth: 1.5 },
}));
