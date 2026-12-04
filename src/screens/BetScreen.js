import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button, IconButton } from '../components/Button';
import { Segmented } from '../components/Controls';
import { Card, EmptyState, Screen, ScreenHeader } from '../components/Layout';
import { Sheet } from '../components/Sheet';
import { JoinCard, Scoreboard, TaskCard, WeekSummaryCard } from './BetParts';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useBet } from '../state/BetContext';
import { useToast } from '../state/ToastContext';
import { colors, radius, space } from '../theme';
import { formatWeekRange, rub } from '../format';

const HEADER_BUTTON = 44;

const STATUS_LOOK = {
  in_progress: { bg: colors.blue, fg: colors.blueText, key: 'bet.statusIn' },
  success: { bg: colors.mint, fg: colors.greenDark, key: 'bet.statusWon' },
  fail: { bg: colors.rose, fg: colors.redText, key: 'bet.statusLost' },
};

export function BetScreen({ onOpenTopUp }) {
  const { t } = useSession();
  const { profile, todayKey, levelInfo } = useData();
  const bet = useBet();
  const { showToast } = useToast();
  const [tab, setTab] = useState('weekly');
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
    <Card color={colors.amber}>
      <AppText variant="h2">{t('bet.upcomingTitle', { range: formatWeekRange(t, bet.upcoming.weekStart) })}</AppText>
      <AppText variant="body" color={colors.amberText}>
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
        <Card color={colors.blue}>
          <AppText variant="h2">{t('bet.settleTitle', { range: formatWeekRange(t, bet.toSettle.weekStart) })}</AppText>
          <AppText variant="body" color={colors.textOnPastel}>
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
        <EmptyState title={t('bet.historyEmpty')} color={colors.block} />
      ) : (
        bet.myBets.map((b) => {
          const look = STATUS_LOOK[b.status] ?? STATUS_LOOK.in_progress;
          return (
            <View key={b.id} style={[styles.item, { backgroundColor: look.bg }]}>
              <View style={styles.flex}>
                <AppText variant="h3">{formatWeekRange(t, b.weekStart)}</AppText>
                <AppText variant="label" weight={400} color={colors.textOnPastel}>
                  {b.status === 'success' ? t('bet.payoutLine', { amount: rub(b.payout) }) : b.name}
                </AppText>
              </View>
              <View style={styles.itemRight}>
                <AppText variant="h3" weight={800}>
                  {rub(b.entryFee)}
                </AppText>
                <AppText variant="meta" weight={700} color={look.fg}>
                  {t(look.key)}
                </AppText>
              </View>
            </View>
          );
        })
      )}
    </View>
  );

  return (
    <Screen onRefresh={bet.reload} isRefreshing={bet.status === 'loading'} gap={space.lg}>
      <ScreenHeader
        title={t('bet.title')}
        subtitle={t('bet.subtitle')}
        right={
          <IconButton icon="help-circle-outline" label={t('bet.rules')} onPress={() => setRulesOpen(true)} variant="pill" size={HEADER_BUTTON} iconSize={20} />
        }
      />
      <Segmented
        label={t('bet.title')}
        value={tab}
        onChange={setTab}
        options={[
          { id: 'weekly', label: t('bet.tabWeekly') },
          { id: 'history', label: t('bet.tabHistory') },
        ]}
      />
      {tab === 'weekly' ? weekly : history}
      <Sheet isOpen={isRulesOpen} onClose={() => setRulesOpen(false)} title={t('bet.rules')} closeLabel={t('common.close')}>
        {t.list('bet.rulesText').map((line) => (
          <AppText key={line} variant="body" color={colors.textOnPastel}>
            {`•  ${line}`}
          </AppText>
        ))}
        <Button label={t('common.done')} onPress={() => setRulesOpen(false)} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  flex: { flex: 1, minWidth: 0, gap: 4 },
  item: { paddingVertical: space.lg, paddingHorizontal: 18, borderRadius: radius.card, flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  itemRight: { alignItems: 'flex-end', gap: 4 },
});
