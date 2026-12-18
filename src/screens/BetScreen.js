import React, { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button, IconButton } from '../components/Button';
import { Segmented } from '../components/Controls';
import { Card, EmptyState, Screen, ScreenHeader } from '../components/Layout';
import { Sheet } from '../components/Sheet';
import { JoinCard, Scoreboard, TaskCard, WeekSummaryCard } from './BetParts';
import { GroupBetTab } from './GroupBetTab';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useBet } from '../state/BetContext';
import { useGroupBet } from '../state/GroupBetContext';
import { useToast } from '../state/ToastContext';
import { colors, createStyles, radius, space, themed } from '../theme';
import { formatWeekRange, rub } from '../format';

const HEADER_BUTTON = 44;

const STATUS_LOOK = themed(() => ({
  in_progress: { dot: colors.muted, fg: colors.text2, key: 'bet.statusIn' },
  success: { dot: colors.green, fg: colors.greenText, key: 'bet.statusWon' },
  fail: { dot: colors.red, fg: colors.redText, key: 'bet.statusLost' },
}));

/**
 * `tab` / `onChangeTab` come from MainShell, so the chosen tab survives the camera check and top-up
 * (they replace this screen for a while); without them the screen keeps the tab itself.
 * `invite` is an invite link for the Groups tab (see GroupBetTab).
 */
export function BetScreen({ onOpenTopUp, onOpenCoach, tab: shellTab, onChangeTab, invite, onInviteDone }) {
  const { t } = useSession();
  const { profile, todayKey, levelInfo } = useData();
  const bet = useBet();
  const group = useGroupBet();
  const { showToast } = useToast();
  const [ownTab, setOwnTab] = useState('weekly');
  const tab = shellTab ?? ownTab;
  const setTab = onChangeTab ?? setOwnTab;
  const [isRulesOpen, setRulesOpen] = useState(false);

  const settle = async () => {
    const res = await bet.settle(bet.toSettle.weekStart);
    if (!res) return;
    if (res.outcome === 'success') showToast('success', t('bet.settledWin', { amount: rub(res.payout) }));
    else showToast('info', t('bet.settledLose'));
  };

  // A player in this week can already sign up for the next one (from Tuesday on).
  const canJoinNext = !bet.me || bet.joinWeek !== bet.currentWeek;
  const nextWeekCard = bet.upcoming ? (
    <Card>
      <AppText variant="h2">{t('bet.upcomingTitle', { range: formatWeekRange(t, bet.upcoming.weekStart) })}</AppText>
      <AppText variant="body" color={colors.text2}>
        {t('bet.upcomingText')}
      </AppText>
    </Card>
  ) : (
    <JoinCard
      t={t}
      weekStart={bet.joinWeek}
      todayKey={todayKey}
      balance={profile?.balance ?? 0}
      level={levelInfo.level}
      defaultName={bet.me?.name ?? profile?.display_name ?? ''}
      isBusy={bet.busy}
      onJoin={bet.join}
      onTopUp={onOpenTopUp}
    />
  );

  const weekly = (
    <View style={styles.stack}>
      {bet.toSettle ? (
        <Card>
          <AppText variant="h2">{t('bet.settleTitle', { range: formatWeekRange(t, bet.toSettle.weekStart) })}</AppText>
          <AppText variant="body" color={colors.text2}>
            {t('bet.settleText')}
          </AppText>
          <Button label={t('bet.settle')} onPress={settle} isLoading={bet.busy} />
        </Card>
      ) : null}

      {bet.me ? (
        <View style={styles.stack}>
          <WeekSummaryCard
            t={t}
            weekStart={bet.currentWeek}
            me={bet.me}
            pool={bet.pool}
            count={bet.participants.length}
            level={levelInfo.level}
            isOut={Boolean(bet.myRow?.isOut)}
          />
          {!bet.myRow?.isOut && bet.me.status === 'in_progress' ? (
            <TaskCard
              t={t}
              weekStart={bet.currentWeek}
              todayKey={todayKey}
              sets={bet.todaySets}
              onSetSets={bet.setTodaySets}
              onStartSet={(exercise) =>
                onOpenCoach({ exerciseKey: exercise.key, target: exercise.amount, unit: exercise.unit, setNumber: bet.todaySets + 1 })
              }
              isOut={false}
            />
          ) : null}
        </View>
      ) : null}

      {bet.board.length > 0 ? <Scoreboard t={t} board={bet.board} count={bet.participants.length} /> : null}

      {canJoinNext ? nextWeekCard : null}
    </View>
  );

  const history = (
    <View style={styles.stack}>
      {bet.myBets.length === 0 ? (
        <EmptyState title={t('bet.historyEmpty')} />
      ) : (
        <View style={styles.group}>
          {bet.myBets.map((b, i) => {
            const look = STATUS_LOOK[b.status] ?? STATUS_LOOK.in_progress;
            return (
              <View key={b.id} style={[styles.item, i > 0 && styles.itemBorder]}>
                <View style={styles.flex}>
                  <AppText variant="bodyStrong">{formatWeekRange(t, b.weekStart)}</AppText>
                  <AppText variant="meta" color={colors.text2} isNumeric>
                    {b.status === 'success' ? t('bet.payoutLine', { amount: rub(b.payout) }) : b.name}
                  </AppText>
                </View>
                <View style={styles.itemRight}>
                  <AppText variant="bodyStrong" isNumeric>
                    {rub(b.entryFee)}
                  </AppText>
                  <View style={styles.statusRow}>
                    <View style={[styles.statusDot, { backgroundColor: look.dot }]} />
                    <AppText variant="meta" color={look.fg}>
                      {t(look.key)}
                    </AppText>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );

  const isGroups = tab === 'groups';
  const body = tab === 'weekly' ? weekly : isGroups ? <GroupBetTab onOpenTopUp={onOpenTopUp} onOpenCoach={onOpenCoach} invite={invite} onInviteDone={onInviteDone} /> : history;

  return (
    <Screen
      onRefresh={isGroups ? group.reload : bet.reload}
      isRefreshing={isGroups ? group.status === 'loading' : bet.status === 'loading'}
      gap={space.lg}
    >
      <ScreenHeader
        title={t('bet.title')}
        subtitle={t('bet.subtitle')}
        right={
          <IconButton icon="help-circle-outline" label={t('bet.rules')} onPress={() => setRulesOpen(true)} variant="pill" size={HEADER_BUTTON} />
        }
      />
      <Segmented
        label={t('bet.title')}
        value={tab}
        onChange={setTab}
        options={[
          { id: 'weekly', label: t('bet.tabWeekly') },
          { id: 'groups', label: t('groupBet.tab') },
          { id: 'history', label: t('bet.tabHistory') },
        ]}
      />
      {body}
      <Sheet
        isOpen={isRulesOpen}
        onClose={() => setRulesOpen(false)}
        title={isGroups ? t('groupBet.rulesTitle') : t('bet.rules')}
        closeLabel={t('common.close')}
      >
        {t.list(isGroups ? 'groupBet.rules' : 'bet.rulesText').map((line) => (
          <View key={line} style={styles.rule}>
            <View style={styles.ruleMark} />
            <AppText variant="body" color={colors.text2} style={styles.flex}>
              {line}
            </AppText>
          </View>
        ))}
        <Button label={t('common.done')} onPress={() => setRulesOpen(false)} />
      </Sheet>
    </Screen>
  );
}

const styles = createStyles(() => ({
  stack: { gap: space.lg },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  group: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: space.lg },
  item: { minHeight: 64, paddingVertical: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md },
  itemBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  itemRight: { alignItems: 'flex-end', gap: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  rule: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  ruleMark: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.text2, marginTop: 9 },
}));
