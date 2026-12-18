// Pieces of the group bet tab: the group ticket (recruiting or running), the board of players,
// the result, the open groups and the sheets that take the fee.
// The fee and the length of a day are the group's own (a test group: 10 ₽ and 5 minutes).

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { ChoiceChips, TextField } from '../components/Controls';
import { Card, EmptyState, SectionTitle } from '../components/Layout';
import { DayCells } from '../components/Progress';
import { Sheet } from '../components/Sheet';
import { Stat, TearLine } from './BetParts';
import { useNow } from '../hooks/useNow';
import { useGroupPeek } from '../hooks/useGroupPeek';
import { ENTRY_FEE } from '../../lib/challengeUtils';
import { toDateKey } from '../../lib/streak';
import {
  DEFAULT_JOIN_HOURS,
  GROUP_DAYS,
  TEST_GROUP,
  TEST_JOIN_HOURS,
  estimatedPayout,
  groupMinParticipants,
  formatClock,
  formatDayLength,
  formatDuration,
  groupDayMs,
  groupEndedAt,
  groupEntryFee,
  groupPhase,
  groupPool,
  groupToday,
  joinSheetState,
  joinableGroups,
  memberCells,
  missedDayIndex,
  normalizeInviteCode,
  relativeDay,
  resultKind,
} from '../../lib/groupBetUtils';
import { colors, createStyles, radius, space, themed } from '../theme';
import { formatShortDate, formatTime, rub } from '../format';

const HOUR_MS = 60 * 60 * 1000;
// The server trims names to 24 characters; invite codes are 6 characters (spaces and dashes are dropped).
const NAME_MAX = 24;
const CODE_MIN = 6;
const CODE_MAX = 16;

/** "18:40" in the device's time zone. */
const clockTime = (ms) => {
  const d = new Date(ms);
  return formatTime(d.getHours(), d.getMinutes());
};
const dateOf = (t, ms) => formatShortDate(t, toDateKey(new Date(ms)));

/** Bullet lines (rules), the same look as the weekly bet's rules sheet. */
export function RuleLines({ lines }) {
  return (
    <View style={styles.rules}>
      {lines.map((line) => (
        <View key={line} style={styles.rule}>
          <View style={styles.ruleMark} />
          <AppText variant="body" color={colors.text2} style={styles.flex}>
            {line}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Icon + quiet text rows under a card (what happens next, warnings). */
function Notes({ items }) {
  return (
    <View style={styles.gap12}>
      {items.map((item) => (
        <View key={item.text} style={styles.note}>
          <Ionicons name={item.icon} size={16} color={item.iconColor ?? colors.text2} style={styles.noteIcon} />
          <AppText variant="meta" color={colors.text2} style={styles.flex}>
            {item.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Live h:mm:ss countdown. Screen readers get the time to the minute, not every second. */
function LiveClock({ t, until, labelKey }) {
  const now = useNow(1000);
  const left = Math.max(0, until - now);
  return (
    <AppText variant="display" isNumeric accessibilityLabel={t(labelKey, { time: formatDuration(t, left) })}>
      {formatClock(left)}
    </AppText>
  );
}

/** "через 2 ч 14 мин" text that keeps itself up to date. */
function TimeLeft({ t, until, render }) {
  const now = useNow(1000);
  return render(formatDuration(t, Math.max(0, until - now)));
}

/** "сегодня в 15:40" / "завтра в 15:40" / "23 декабря в 15:40": bet days do not end at midnight. */
function whenText(t, ms, now) {
  const time = clockTime(ms);
  const day = relativeDay(ms, now);
  if (day === 'today') return t('groupBet.whenToday', { time });
  if (day === 'tomorrow') return t('groupBet.whenTomorrow', { time });
  return t('groupBet.whenLater', { date: dateOf(t, ms), time });
}

/** "день закончится завтра в 01:45", kept right across midnight. */
function DayEnds({ t, until }) {
  const now = useNow(30 * 1000);
  return (
    <AppText variant="label" weight={400} color={colors.amberText} isNumeric>
      {t('groupBet.dayEnds', { when: whenText(t, until, now) })}
    </AppText>
  );
}

function Ticket({ children, bottom }) {
  return (
    <View style={styles.ticket}>
      <View style={styles.ticketTop}>{children}</View>
      {bottom ? (
        <>
          <TearLine />
          {bottom}
        </>
      ) : null}
    </View>
  );
}

/** "Пробная": a test group (admin only). `onTicket`: on the amber ticket rather than a card. */
export function TestMark({ t, onTicket = false }) {
  return (
    <View style={[styles.testMark, onTicket && styles.testMarkTicket]}>
      <AppText variant="small" weight={500} color={onTicket ? colors.amberText : colors.text2}>
        {t('groupBet.testLabel')}
      </AppText>
    </View>
  );
}

/** The ticket's top line: what is going on, the "Пробная" mark, and something on the right. */
function TicketHead({ t, group, label, right }) {
  return (
    <View style={styles.between}>
      <View style={[styles.flexShrink, styles.headLeft]}>
        <AppText variant="label" weight={400} color={colors.amberText} isNumeric>
          {label}
        </AppText>
        {group.isTest ? <TestMark t={t} onTicket /> : null}
      </View>
      {right}
    </View>
  );
}

function StatusMark({ label, isGood }) {
  return (
    <View style={styles.status}>
      <View style={[styles.statusDot, { backgroundColor: isGood ? colors.green : colors.red }]} />
      <AppText variant="meta" weight={500} color={isGood ? colors.greenText : colors.redText}>
        {label}
      </AppText>
    </View>
  );
}

function Working({ text }) {
  return (
    <View style={styles.working} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.amberText} />
      <AppText variant="h3" style={styles.flex}>
        {text}
      </AppText>
    </View>
  );
}

/** My group while it recruits: countdown to closing, the invite code and a share button. */
export function RecruitingTicket({ t, group, phase, onShare }) {
  return (
    <Ticket
      bottom={
        <View style={styles.inviteRow}>
          <View style={[styles.flex, styles.gap2]}>
            <AppText variant="label" weight={400} color={colors.amberText}>
              {t('groupBet.inviteTitle')}
            </AppText>
            <AppText variant="figure" isNumeric selectable style={styles.code} accessibilityLabel={group.inviteCode.split('').join(' ')}>
              {group.inviteCode}
            </AppText>
          </View>
          <Button label={t('groupBet.share')} icon="share-outline" variant="white" onPress={onShare} />
        </View>
      }
    >
      <TicketHead
        t={t}
        group={group}
        label={t('groupBet.recruiting')}
        right={
          <AppText variant="meta" weight={500} color={colors.amberText} isNumeric>
            {t('groupBet.membersOf', { count: group.participants, max: group.maxParticipants })}
          </AppText>
        }
      />
      {phase === 'closing' ? (
        <Working text={t(group.participants < groupMinParticipants(group) ? 'groupBet.closingCancel' : 'groupBet.closing')} />
      ) : (
        <View style={styles.gap2}>
          <LiveClock t={t} until={group.closesAt} labelKey="groupBet.countdownLabel" />
          <AppText variant="label" weight={400} color={colors.amberText} isNumeric>
            {t('groupBet.closesIn', { time: clockTime(group.closesAt) })}
          </AppText>
        </View>
      )}
    </Ticket>
  );
}

/** What happens when recruitment closes (with the group's day length and fee). */
export function RecruitingNotes({ t, group }) {
  const day = formatDayLength(t, groupDayMs(group));
  const fee = rub(groupEntryFee(group));
  return (
    <Notes
      items={[
        { icon: 'people-outline', text: t(group?.isTest ? 'groupBet.inviteHintTest' : 'groupBet.inviteHint') },
        { icon: 'play-outline', text: t('groupBet.startNote', { day }) },
        { icon: 'information-circle-outline', text: group?.isTest ? t('groupBet.minNoteTest') : t('groupBet.minNote', { fee }) },
      ]}
    />
  );
}

/** Names of the players who joined so far. */
export function MemberNames({ t, members, count, max }) {
  return (
    <Card>
      <SectionTitle title={t('groupBet.members')} right={t('groupBet.membersOf', { count, max })} size="md" />
      <View>
        {members.map((m, i) => (
          // eslint-disable-next-line react/no-array-index-key -- names may repeat; the order is the server's
          <View key={`${m.name}-${i}`} style={[styles.nameRow, i > 0 && styles.rowBorder]}>
            <AppText variant="body" weight={m.isMe ? 500 : 400} numberOfLines={1} style={styles.flexShrink}>
              {m.name}
            </AppText>
            {m.isMe ? (
              <AppText variant="small" color={colors.amberDark}>
                {t('groupBet.me')}
              </AppText>
            ) : null}
          </View>
        ))}
      </View>
    </Card>
  );
}

/**
 * My group while the bet runs and I am still in: the day, the time left in it, the pool and what a
 * finisher gets. A group I am out of is shown by OutCard instead.
 */
export function RunningTicket({ t, group, today, phase, stillIn }) {
  const players = group.participants;
  const inGame = Math.min(players, stillIn ?? players);
  const fee = groupEntryFee(group);
  return (
    <Ticket
      bottom={
        <View style={styles.stats}>
          <Stat value={rub(groupPool(players, fee))} label={t('groupBet.pool')} />
          <View style={styles.statDivider} />
          <Stat value={`≈ ${rub(estimatedPayout(players, inGame, fee))}`} label={t('groupBet.payoutIfFinish')} />
          <View style={styles.statDivider} />
          <Stat value={t('groupBet.stillInOf', { count: inGame, total: players })} label={t('groupBet.stillIn')} />
        </View>
      }
    >
      <TicketHead t={t} group={group} label={t('groupBet.dayOf', { n: today.number })} right={<StatusMark label={t('groupBet.inGame')} isGood />} />
      {phase === 'finishing' ? (
        <Working text={t('groupBet.finishing')} />
      ) : (
        <View style={styles.gap2}>
          <LiveClock t={t} until={today.endsAt} labelKey="groupBet.dayLeftLabel" />
          <DayEnds t={t} until={today.endsAt} />
        </View>
      )}
    </Ticket>
  );
}

/**
 * A running group I am out of: why, how the group is doing and when the result comes. The person
 * may already start or join another group.
 */
export function OutCard({ t, group, stillIn }) {
  const day = groupToday(group, Date.now());
  const missedDay = missedDayIndex(group.myDays, day.index);
  const inGame = Math.min(group.participants, stillIn ?? group.participants);
  const dayLength = formatDayLength(t, groupDayMs(group));
  return (
    <Card>
      <View style={styles.gap4}>
        <View style={styles.status}>
          <View style={[styles.statusDot, { backgroundColor: colors.red }]} />
          <AppText variant="h3">{t('groupBet.out')}</AppText>
          {group.isTest ? <TestMark t={t} /> : null}
        </View>
        <AppText variant="meta" color={colors.text2} isNumeric>
          {t('groupBet.outMeta', { code: group.inviteCode, n: day.number, count: inGame, total: group.participants })}
        </AppText>
      </View>
      <AppText variant="body" color={colors.text2}>
        {missedDay >= 0 ? t('groupBet.outText', { n: missedDay + 1, day: dayLength }) : t('groupBet.outTextNoDay', { day: dayLength })}
      </AppText>
      <View style={styles.gap4}>
        {group.endsAt ? (
          <AppText variant="meta" color={colors.text2} isNumeric>
            {t('groupBet.endsAt', { date: dateOf(t, group.endsAt), time: clockTime(group.endsAt) })}
          </AppText>
        ) : null}
        <AppText variant="meta" color={colors.text2}>
          {t('groupBet.againHint')}
        </AppText>
      </View>
    </Card>
  );
}

const CELL = 14;
const CELL_GAP = 4;

/** Every player's seven days. Days are counted from the start of the bet, so columns are 1–7. */
export function GroupBoard({ t, members, dayIndex, isRunning, count, max, endsAt }) {
  return (
    <View style={styles.board}>
      <View style={styles.boardHead}>
        <AppText variant="h3" accessibilityRole="header">
          {t('groupBet.members')}
        </AppText>
        <AppText variant="meta" color={colors.text2} isNumeric>
          {t('groupBet.membersOf', { count, max })}
        </AppText>
      </View>
      <View style={styles.boardDays} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.flex} />
        <View style={styles.cellHead}>
          {Array.from({ length: GROUP_DAYS }, (_, i) => (
            // eslint-disable-next-line react/no-array-index-key -- fixed day columns
            <AppText key={i} variant="tab" weight={i === dayIndex && isRunning ? 500 : 400} color={i === dayIndex && isRunning ? colors.text : colors.text2} style={styles.cellHeadText} isNumeric>
              {i + 1}
            </AppText>
          ))}
        </View>
      </View>
      {members.map((m, i) => {
        const isOut = m.status === 'out' || m.status === 'lost';
        return (
          <View
            // eslint-disable-next-line react/no-array-index-key -- names may repeat
            key={`${m.name}-${i}`}
            accessible
            accessibilityLabel={t(isOut ? 'groupBet.boardRowOut' : 'groupBet.boardRow', { name: m.name, count: m.daysCompleted })}
            style={[styles.boardRow, m.isMe && styles.meRow]}
          >
            <View style={[styles.flex, styles.nameInline]}>
              <AppText variant="body" weight={m.isMe ? 500 : 400} color={isOut ? colors.text2 : colors.text} numberOfLines={1} style={styles.flexShrink}>
                {m.name}
              </AppText>
              {m.isMe ? (
                <AppText variant="small" color={colors.amberDark}>
                  {t('groupBet.me')}
                </AppText>
              ) : null}
            </View>
            <DayCells cells={memberCells(m, dayIndex, isRunning)} size={CELL} gap={CELL_GAP} />
          </View>
        );
      })}
      <View style={styles.legend}>
        <Legend color={colors.green} label={t('bet.legendDone')} />
        <Legend color={colors.red} label={t('bet.legendMissed')} />
        {isRunning ? <Legend color="transparent" border={colors.text} label={t('bet.legendToday')} /> : null}
      </View>
      {isRunning && endsAt ? (
        <AppText variant="small" color={colors.text2} style={styles.boardFoot} isNumeric>
          {t('groupBet.endsAt', { date: dateOf(t, endsAt), time: clockTime(endsAt) })}
        </AppText>
      ) : null}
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

const RESULT_LOOK = themed(() => ({
  won: { icon: 'checkmark', bg: colors.green, fg: colors.white },
  lost: { icon: 'close', bg: colors.redSoft, fg: colors.redText },
  cancelled: { icon: 'arrow-undo', bg: colors.raised, fg: colors.text2 },
  refunded: { icon: 'arrow-undo', bg: colors.raised, fg: colors.text2 },
}));

/** How the last group ended. A test group gives no XP, so its texts do not mention it. */
export function ResultCard({ t, group, isSettled = true }) {
  const kind = resultKind(group) ?? 'lost';
  const look = RESULT_LOOK[kind] ?? RESULT_LOOK.lost;
  const fee = groupEntryFee(group);
  const feeText = rub(fee);
  const noXp = group.isTest ? 'NoXp' : '';
  let title = t('groupBet.lostTitle');
  let text = t('groupBet.lostText');
  // Until the server has settled the group, my_payout is the payout to come, not money on the balance.
  if (kind === 'won') {
    title = t('groupBet.wonTitle');
    if (!isSettled) text = t(`groupBet.wonPendingText${noXp}`, { amount: rub(group.myPayout || fee) });
    else if (group.myPayout <= fee) text = t(`groupBet.wonAllText${noXp}`, { amount: rub(group.myPayout || fee) });
    else text = t(`groupBet.wonText${noXp}`, { amount: rub(group.myPayout) });
  } else if (kind === 'cancelled') {
    title = t('groupBet.cancelledTitle');
    text = isSettled
      ? t('groupBet.cancelledText', { fee: feeText })
      : `${t('groupBet.cancelledShort')} ${t('groupBet.refundPendingText', { fee: feeText })}`;
  } else if (kind === 'refunded') {
    title = t('groupBet.refundedTitle');
    text = isSettled ? t('groupBet.refundedText', { fee: feeText }) : t('groupBet.refundPendingText', { fee: feeText });
  }
  return (
    <Card>
      <View style={styles.resultRow} accessibilityLiveRegion="polite">
        <View style={[styles.resultBadge, { backgroundColor: look.bg }]}>
          <Ionicons name={look.icon} size={18} color={look.fg} />
        </View>
        <View style={[styles.flex, styles.gap4]}>
          <View style={styles.headLeft}>
            <AppText variant="h3" accessibilityRole="header" style={styles.flexShrink}>
              {title}
            </AppText>
            {group.isTest ? <TestMark t={t} /> : null}
          </View>
          <AppText variant="body" color={colors.text2} isNumeric>
            {text}
          </AppText>
        </View>
      </View>
      {kind === 'won' && group.myPayout > fee ? (
        <View style={styles.payout}>
          <AppText variant="figure">{`+${rub(group.myPayout - fee)}`}</AppText>
          <AppText variant="meta" color={colors.text2}>
            {t('groupBet.wonOnTop')}
          </AppText>
        </View>
      ) : null}
      <AppText variant="meta" color={colors.text2}>
        {t('groupBet.againHint')}
      </AppText>
    </Card>
  );
}

/** No group yet: what a group bet is, and the way to create one. */
export function IntroCard({ t, onCreate }) {
  return (
    <Card>
      <View style={styles.gap4}>
        <AppText variant="h2">{t('groupBet.introTitle')}</AppText>
        <AppText variant="body" color={colors.text2}>
          {t('groupBet.introText')}
        </AppText>
        <AppText variant="meta" color={colors.text2}>
          {t('groupBet.introMoney')}
        </AppText>
      </View>
      <Button label={t('groupBet.create')} icon="add" onPress={onCreate} />
    </Card>
  );
}

/** `label`: the field's label (joining a test group next to a regular one has its own). */
export function JoinByCodeCard({ t, onSubmit, label }) {
  const [code, setCode] = useState('');
  const clean = normalizeInviteCode(code);
  const isValid = clean.length >= CODE_MIN;
  return (
    <Card>
      <TextField
        label={label ?? t('groupBet.codeLabel')}
        value={code}
        onChangeText={setCode}
        placeholder={t('groupBet.codePlaceholder')}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={CODE_MAX}
        returnKeyType="go"
        onSubmitEditing={() => isValid && onSubmit(clean)}
      />
      <Button label={t('groupBet.codeJoin')} variant="soft" onPress={() => onSubmit(clean)} isDisabled={!isValid} />
    </Card>
  );
}

/**
 * Groups still recruiting that anyone can join, in the server's order (the fullest first); closed
 * and full ones drop out as time passes. Times are to the minute, so a 30-second tick is enough.
 */
export function OpenGroupsList({ t, open, onJoin }) {
  const now = useNow(30 * 1000);
  const list = joinableGroups(open, now);
  return (
    <View style={styles.gap12}>
      <SectionTitle title={t('groupBet.openTitle')} right={list.length > 0 ? String(list.length) : undefined} size="md" />
      {list.length === 0 ? (
        <EmptyState title={t('groupBet.openEmptyTitle')} text={t('groupBet.openEmpty')} />
      ) : (
        <View style={styles.group}>
          {list.map((g, i) => {
            const time = formatDuration(t, g.closesAt - now);
            return (
              <View key={g.id ?? g.inviteCode} style={[styles.item, i > 0 && styles.rowBorder]}>
                <View style={[styles.flex, styles.gap2]} accessible accessibilityLabel={t('groupBet.openRowLabel', { name: g.creatorName, count: g.participants, max: g.maxParticipants, time })}>
                  <AppText variant="bodyStrong" numberOfLines={1}>
                    {g.creatorName}
                  </AppText>
                  <AppText variant="meta" color={colors.text2} isNumeric>
                    {t('groupBet.openMeta', { count: g.participants, max: g.maxParticipants, time })}
                  </AppText>
                </View>
                <Button label={t('groupBet.openJoin')} variant="soft" onPress={() => onJoin(g)} style={styles.rowButton} />
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const PAST_LOOK = themed(() => ({
  won: { dot: colors.green, fg: colors.greenText, key: 'groupBet.statusWon' },
  lost: { dot: colors.red, fg: colors.redText, key: 'groupBet.statusLost' },
  out: { dot: colors.red, fg: colors.redText, key: 'groupBet.statusOut' },
  cancelled: { dot: colors.muted, fg: colors.text2, key: 'groupBet.statusCancelled' },
  refunded: { dot: colors.muted, fg: colors.text2, key: 'groupBet.statusRefunded' },
}));

/** Groups I am out of (still running) and decided groups, one line each. */
export function GroupHistoryList({ t, groups }) {
  const now = useNow(60 * 1000);
  return (
    <View style={styles.gap12}>
      <SectionTitle title={t('groupBet.historyTitle')} size="md" />
      <View style={styles.group}>
        {groups.map((g, i) => {
          const isRunning = g.status === 'running';
          const kind = isRunning ? 'out' : resultKind(g) ?? 'lost';
          const look = PAST_LOOK[kind] ?? PAST_LOOK.lost;
          const ended = groupEndedAt(g);
          let title = ended ? dateOf(t, ended) : g.inviteCode;
          let line = t('groupBet.pastLine', { code: g.inviteCode });
          if (isRunning) {
            title = t('groupBet.dayOf', { n: groupToday(g, now).number });
            line = t('groupBet.outLine', { code: g.inviteCode, date: g.endsAt ? dateOf(t, g.endsAt) : '—' });
          } else if (kind === 'won') {
            line = t('bet.payoutLine', { amount: rub(g.myPayout) });
          }
          if (g.isTest) line = `${t('groupBet.testLabel')} · ${line}`;
          return (
            <View key={g.id} style={[styles.item, i > 0 && styles.rowBorder]}>
              <View style={[styles.flex, styles.gap2]}>
                <AppText variant="bodyStrong" isNumeric>
                  {title}
                </AppText>
                <AppText variant="meta" color={colors.text2} isNumeric>
                  {line}
                </AppText>
              </View>
              <View style={styles.itemRight}>
                <AppText variant="bodyStrong" isNumeric>
                  {rub(groupEntryFee(g))}
                </AppText>
                <View style={styles.status}>
                  <View style={[styles.pastDot, { backgroundColor: look.dot }]} />
                  <AppText variant="meta" color={look.fg}>
                    {t(look.key)}
                  </AppText>
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** What went wrong, inside the sheet right above its button (a toast would be hidden under the sheet). */
function SheetError({ text }) {
  if (!text) return null;
  return (
    <View style={styles.sheetError} accessibilityLiveRegion="assertive" accessibilityRole="alert">
      <Ionicons name="alert-circle-outline" size={18} color={colors.redText} style={styles.noteIcon} />
      <AppText variant="meta" color={colors.redText} style={styles.flex}>
        {text}
      </AppText>
    </View>
  );
}

/** Balance and the paying button, or a way to top up when the fee is not there. */
function PayFooter({ t, balance, fee = ENTRY_FEE, label, onConfirm, onTopUp, isBusy, errorText }) {
  if (balance < fee) {
    return (
      <View style={styles.gap8}>
        <AppText variant="meta" color={colors.text2} isNumeric>
          {t('groupBet.notEnough', { balance: rub(balance) })}
        </AppText>
        <SheetError text={errorText} />
        <Button label={t('groupBet.topUp')} icon="wallet-outline" onPress={onTopUp} />
      </View>
    );
  }
  return (
    <View style={styles.gap8}>
      <AppText variant="meta" color={colors.text2} isNumeric>
        {t('groupBet.balanceLine', { balance: rub(balance) })}
      </AppText>
      <SheetError text={errorText} />
      <Button label={label} onPress={onConfirm} isLoading={isBusy} />
    </View>
  );
}

/**
 * Opening a group: how long recruitment lasts, the name others see, the rules and the fee.
 * `choices`: the recruitment options (createChoices); TEST_JOIN_HOURS is a test group, offered to
 * admins only, with its own note instead of the rules. `initialHours`: the option chosen on open.
 */
export function CreateGroupSheet({
  t,
  isOpen,
  onClose,
  choices = [3, 4],
  initialHours = DEFAULT_JOIN_HOURS,
  balance,
  defaultName,
  isBusy,
  errorText,
  onEdit,
  onCreate,
  onTopUp,
}) {
  const [chosen, setChosen] = useState(initialHours);
  const [name, setName] = useState(defaultName ?? '');
  const now = useNow(30 * 1000, isOpen);
  // Filled in when the sheet opens, not again while it is open (typed text stays).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpen.current) {
      setChosen(initialHours);
      setName(defaultName ?? '');
    }
    wasOpen.current = isOpen;
  }, [isOpen, initialHours, defaultName]);
  // The options may change while the sheet is open (a group started): keep the choice if offered.
  const hours = choices.includes(chosen) ? chosen : choices[0] ?? DEFAULT_JOIN_HOURS;
  const isTest = hours === TEST_JOIN_HOURS;
  const fee = isTest ? TEST_GROUP.entryFee : ENTRY_FEE;
  return (
    <Sheet isOpen={isOpen} onClose={onClose} title={t('groupBet.createTitle')} closeLabel={t('common.close')}>
      <View style={styles.field}>
        <AppText variant="label">{t('groupBet.hoursLabel')}</AppText>
        <ChoiceChips
          label={t('groupBet.hoursLabel')}
          value={String(hours)}
          onChange={(id) => {
            setChosen(Number(id));
            onEdit?.();
          }}
          options={choices.map((h) =>
            h === TEST_JOIN_HOURS
              ? { id: String(h), label: t('groupBet.testOption'), hint: t('groupBet.testOptionHint') }
              : {
                  id: String(h),
                  label: t('groupBet.hoursOption', { count: h }),
                  hint: t('groupBet.hoursHint', { time: clockTime(now + h * HOUR_MS) }),
                }
          )}
        />
      </View>
      <TextField
        label={t('groupBet.nameLabel')}
        value={name}
        onChangeText={(text) => {
          setName(text);
          onEdit?.();
        }}
        placeholder={defaultName || undefined}
        maxLength={NAME_MAX}
        autoCapitalize="words"
      />
      {isTest ? (
        <View style={styles.testNote} accessibilityLiveRegion="polite">
          <Ionicons name="flask-outline" size={18} color={colors.text2} style={styles.noteIcon} />
          <AppText variant="body" color={colors.text2} style={styles.flex}>
            {t('groupBet.testNote')}
          </AppText>
        </View>
      ) : (
        <RuleLines lines={t.list('groupBet.sheetRules')} />
      )}
      <PayFooter
        t={t}
        balance={balance}
        fee={fee}
        label={t('groupBet.createConfirm', { fee: rub(fee) })}
        onConfirm={() => onCreate({ joinHours: hours, name: name.trim() })}
        onTopUp={onTopUp}
        isBusy={isBusy}
        errorText={errorText}
      />
    </Sheet>
  );
}

/** Why the sheet offers no fee button (a group I cannot join, or am already in). */
const BLOCKED_TEXT = {
  notFound: 'groupBet.errors.group_not_found',
  closed: 'groupBet.errors.recruitment_closed',
  full: 'groupBet.errors.group_full',
  busy: 'groupBet.errors.already_in_group_bet',
  member: 'groupBet.errors.already_joined',
};

/**
 * Joining a group from the open list, by code or from a link. `target` is {code, group?} (a group
 * from the open list shows its creator at once). The group behind the code is looked at first
 * (useGroupPeek): its own fee, a test group's note, or why it cannot be joined (closed, full, I am
 * in it, I play in a regular group). If it cannot be looked at, the sheet works as before (500 ₽).
 * `inRegular`: I play in a regular group; `onOpenGroup(id)` shows a group I am already in.
 */
export function JoinGroupSheet({
  t,
  target,
  onClose,
  balance,
  inRegular = false,
  defaultName,
  isBusy,
  errorText,
  onEdit,
  onJoin,
  onTopUp,
  onOpenGroup,
}) {
  const [name, setName] = useState(defaultName ?? '');
  const isOpen = Boolean(target);
  useEffect(() => {
    if (isOpen) setName(defaultName ?? '');
  }, [isOpen, defaultName]);
  const peek = useGroupPeek(target?.code ?? null);
  const now = useNow(5 * 1000, isOpen);
  const sheet = joinSheetState({ peek, balance, inRegular, now });
  const group = (peek.state === 'ready' ? peek.group : null) ?? target?.group ?? null;
  const canJoin = sheet.kind === 'pay' || sheet.kind === 'topup';
  const showTime = Boolean(group?.closesAt) && (canJoin || sheet.kind === 'loading' || sheet.kind === 'busy');
  return (
    <Sheet isOpen={isOpen} onClose={onClose} title={t('groupBet.joinTitle')} closeLabel={t('common.close')}>
      {target ? (
        <View style={styles.gap4}>
          <View style={styles.headLeft}>
            <AppText variant="bodyStrong" style={styles.flexShrink}>
              {group ? t('groupBet.joinCreator', { name: group.creatorName }) : t('groupBet.joinByCode', { code: target.code })}
            </AppText>
            {sheet.isTest ? <TestMark t={t} /> : null}
          </View>
          {showTime ? (
            <TimeLeft
              t={t}
              until={group.closesAt}
              render={(time) => (
                <AppText variant="meta" color={colors.text2} isNumeric>
                  {t('groupBet.joinMeta', { count: group.participants, max: group.maxParticipants, time })}
                </AppText>
              )}
            />
          ) : null}
        </View>
      ) : null}
      {sheet.kind === 'loading' ? (
        <View style={styles.peekLoading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.text2} />
          <AppText variant="meta" color={colors.text2}>
            {t('groupBet.peekLoading')}
          </AppText>
        </View>
      ) : null}
      {BLOCKED_TEXT[sheet.kind] ? (
        <View style={styles.gap8}>
          <View style={styles.blocked} accessibilityLiveRegion="polite">
            <Ionicons name="information-circle-outline" size={18} color={colors.text2} style={styles.noteIcon} />
            <AppText variant="body" color={colors.text2} style={styles.flex}>
              {t(BLOCKED_TEXT[sheet.kind])}
            </AppText>
          </View>
          {sheet.kind === 'member' && group?.id ? (
            <Button label={t('groupBet.otherOpen')} onPress={() => onOpenGroup?.(group.id)} />
          ) : null}
        </View>
      ) : null}
      {canJoin ? (
        <>
          <TextField
            label={t('groupBet.nameLabel')}
            value={name}
            onChangeText={(text) => {
              setName(text);
              onEdit?.();
            }}
            placeholder={defaultName || undefined}
            maxLength={NAME_MAX}
            autoCapitalize="words"
          />
          {sheet.isTest ? (
            <View style={styles.testNote}>
              <Ionicons name="flask-outline" size={18} color={colors.text2} style={styles.noteIcon} />
              <AppText variant="body" color={colors.text2} style={styles.flex}>
                {t('groupBet.joinTestNote', {
                  recruit: formatDayLength(t, TEST_GROUP.recruitMs),
                  day: formatDayLength(t, groupDayMs(group)),
                  fee: rub(sheet.fee),
                })}
              </AppText>
            </View>
          ) : (
            <RuleLines lines={t.list('groupBet.sheetRules')} />
          )}
          <PayFooter
            t={t}
            balance={balance}
            fee={sheet.fee}
            label={t('groupBet.joinConfirm', { fee: rub(sheet.fee) })}
            onConfirm={() => onJoin({ code: target?.code ?? '', name: name.trim(), fee: sheet.fee })}
            onTopUp={onTopUp}
            isBusy={isBusy}
            errorText={errorText}
          />
        </>
      ) : null}
    </Sheet>
  );
}

/**
 * Another group I play in, under the main one (a regular group next to a test one, or the other
 * way round): its state in one line and a way to make it the main group.
 */
export function OtherGroupCard({ t, group, onOpen }) {
  const now = useNow(10 * 1000);
  const phase = groupPhase(group, now);
  let line;
  if (phase === 'recruiting') {
    line = t('groupBet.otherRecruiting', { count: group.participants, max: group.maxParticipants, time: formatDuration(t, group.closesAt - now) });
  } else if (phase === 'running') {
    const day = groupToday(group, now);
    line = t('groupBet.otherRunning', { n: day.number, sets: group.myDays[day.index] ?? 0, time: formatDuration(t, day.msLeft) });
  } else {
    line = t(phase === 'finishing' ? 'groupBet.finishing' : 'groupBet.closing');
  }
  return (
    <Card>
      <View style={styles.otherRow}>
        <View style={[styles.flex, styles.gap4]}>
          <AppText variant="h3">{t(group.isTest ? 'groupBet.otherTestTitle' : 'groupBet.otherRegularTitle')}</AppText>
          <AppText variant="meta" color={colors.text2} isNumeric>
            {line}
          </AppText>
        </View>
        <Button
          label={t('groupBet.otherOpen')}
          variant="soft"
          onPress={onOpen}
          accessibilityHint={t('groupBet.otherOpenHint')}
          style={styles.rowButton}
        />
      </View>
    </Card>
  );
}

/** For an admin who plays in a regular group: the way to open a test group next to it. */
export function TestGroupCard({ t, onCreate }) {
  return (
    <Card>
      <View style={styles.gap4}>
        <AppText variant="h3">{t('groupBet.testCardTitle')}</AppText>
        <AppText variant="body" color={colors.text2}>
          {t('groupBet.testCardText')}
        </AppText>
      </View>
      <Button label={t('groupBet.testCardCreate')} icon="flask-outline" variant="soft" onPress={onCreate} />
    </Card>
  );
}

const styles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1 },
  gap2: { gap: 2 },
  gap4: { gap: space.xs },
  gap8: { gap: space.sm },
  gap12: { gap: space.md },
  field: { gap: space.sm },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  rules: { gap: space.md },
  rule: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  ruleMark: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.text2, marginTop: 9 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  noteIcon: { marginTop: 1 },
  headLeft: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  testMark: { paddingHorizontal: space.sm, paddingVertical: 1, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line },
  testMarkTicket: { borderColor: colors.ticketLine },
  testNote: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.raised },
  otherRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  peekLoading: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  blocked: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.raised },
  sheetError: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.redSoft },
  ticket: { borderRadius: radius.lg, backgroundColor: colors.amber, overflow: 'hidden' },
  ticketTop: { paddingTop: space.xl, paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.lg },
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.lg, paddingHorizontal: space.xl, paddingBottom: space.xl },
  code: { letterSpacing: 2 },
  stats: { flexDirection: 'row', paddingTop: space.lg, paddingHorizontal: space.xl, paddingBottom: space.xl },
  statDivider: { width: 1, marginHorizontal: space.md, backgroundColor: colors.ticketDivider },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  pastDot: { width: 6, height: 6, borderRadius: 3 },
  working: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.md },
  nameRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  // Card 16 with 8 padding: rows take radius 8 (nested), as on the weekly scoreboard.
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
  nameInline: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cellHead: { flexDirection: 'row', gap: CELL_GAP },
  cellHeadText: { width: CELL, textAlign: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, paddingTop: space.md, paddingHorizontal: space.sm, paddingBottom: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBox: { width: 10, height: 10, borderRadius: 3, borderWidth: 1.5 },
  boardFoot: { paddingHorizontal: space.sm, paddingTop: space.xs, paddingBottom: space.sm },
  resultRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  resultBadge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  payout: { gap: 2 },
  group: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: space.lg },
  item: { minHeight: 64, paddingVertical: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md },
  itemRight: { alignItems: 'flex-end', gap: 2 },
  rowButton: { paddingHorizontal: space.lg },
}));
