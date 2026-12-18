// The Groups tab of the Bet screen: my group (recruiting, running, or how it ended), or the ways
// to get into one: create a group, join by code, or pick an open group from the list.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Share, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Card } from '../components/Layout';
import { TaskCard } from './BetParts';
import {
  CreateGroupSheet,
  GroupBoard,
  GroupHistoryList,
  IntroCard,
  JoinByCodeCard,
  JoinGroupSheet,
  MemberNames,
  OpenGroupsList,
  OutCard,
  RecruitingNotes,
  RecruitingTicket,
  ResultCard,
  RunningTicket,
  clockTime,
} from './GroupBetParts';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useGroupBet } from '../state/GroupBetContext';
import { exerciseForGroupDay, normalizeInviteCode } from '../../lib/groupBetUtils';
import { colors, createStyles, space } from '../theme';

const OPEN_LIST_REFRESH_MS = 60 * 1000;
// After these errors the sheet stays open: the person can top up or try again.
const KEEP_SHEET_OPEN = new Set(['insufficient_balance', 'network', 'unknown', null]);

export function GroupBetTab({ onOpenTopUp, onOpenCoach }) {
  const { t, user } = useSession();
  const { profile } = useData();
  const group = useGroupBet();
  const [isCreateOpen, setCreateOpen] = useState(false);
  const [joinTarget, setJoinTarget] = useState(null); // {code, group?}
  const { reload, mine, today, members } = group;
  const hasGroup = Boolean(mine);

  // Fresh data when the tab opens; while there is no group the open list is re-read every minute.
  useEffect(() => {
    reload();
  }, [reload]);
  useEffect(() => {
    if (hasGroup) return undefined;
    const id = setInterval(reload, OPEN_LIST_REFRESH_MS);
    return () => clearInterval(id);
  }, [hasGroup, reload]);

  const balance = profile?.balance ?? 0;
  const defaultName = profile?.display_name || user?.email?.split('@')[0] || '';

  const topUp = () => {
    setCreateOpen(false);
    setJoinTarget(null);
    onOpenTopUp();
  };

  const create = async (input) => {
    const res = await group.create(input);
    if (res.ok || !KEEP_SHEET_OPEN.has(res.code)) setCreateOpen(false);
  };

  const join = async (input) => {
    const res = await group.join(input);
    if (res.ok || !KEEP_SHEET_OPEN.has(res.code)) setJoinTarget(null);
  };

  const joinByCode = (code) => {
    const listed = group.open.find((g) => normalizeInviteCode(g.inviteCode) === code) ?? null;
    setJoinTarget({ code, group: listed });
  };

  const share = async () => {
    if (!mine) return;
    try {
      await Share.share({ message: t('groupBet.shareMessage', { code: mine.inviteCode, time: clockTime(mine.closesAt) }) });
    } catch {
      // the share sheet was closed or is not available
    }
  };

  const sheets = (
    <>
      <CreateGroupSheet
        t={t}
        isOpen={isCreateOpen}
        onClose={() => setCreateOpen(false)}
        balance={balance}
        defaultName={defaultName}
        isBusy={group.busy}
        onCreate={create}
        onTopUp={topUp}
      />
      <JoinGroupSheet
        t={t}
        target={joinTarget}
        onClose={() => setJoinTarget(null)}
        balance={balance}
        defaultName={defaultName}
        isBusy={group.busy}
        onJoin={join}
        onTopUp={topUp}
      />
    </>
  );

  // Until the first answer we do not know whether the person is in a group: no flash of "create".
  if (group.status === 'idle' || (group.status === 'loading' && group.groups.length === 0)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.text2} accessibilityLabel={t('common.loading')} />
      </View>
    );
  }

  const errorCard =
    group.status === 'error' ? (
      <Card>
        <AppText variant="body" color={colors.text2}>
          {group.errorText}
        </AppText>
        <Button label={t('common.retry')} variant="soft" onPress={reload} />
      </Card>
    ) : null;

  // Groups I am out of and decided groups, compact, under the main block.
  const history = group.history.length > 0 ? <GroupHistoryList t={t} groups={group.history} /> : null;

  if (mine && (group.phase === 'recruiting' || group.phase === 'closing')) {
    return (
      <View style={styles.stack}>
        {errorCard}
        <RecruitingTicket t={t} group={mine} phase={group.phase} onShare={share} />
        {members.length > 0 ? <MemberNames t={t} members={members} count={mine.participants} max={mine.maxParticipants} /> : null}
        <RecruitingNotes t={t} />
        {history}
      </View>
    );
  }

  if (mine && today) {
    const others = members.filter((m) => !m.isMe && (m.status === 'active' || m.status === 'won')).length;
    const stillIn = members.length > 0 ? others + 1 : null;
    return (
      <View style={styles.stack}>
        {errorCard}
        <RunningTicket t={t} group={mine} today={today} phase={group.phase} isOut={false} stillIn={stillIn} />
        {group.canLogSets ? (
          <TaskCard
            t={t}
            label={t('groupBet.taskDay', { n: today.number })}
            sets={group.todaySets}
            exercise={exerciseForGroupDay(mine.id, today.index)}
            warning={t('groupBet.missWarning')}
            onSetSets={group.setTodaySets}
            onStartSet={(exercise) =>
              onOpenCoach({
                exerciseKey: exercise.key,
                target: exercise.amount,
                unit: exercise.unit,
                setNumber: group.todaySets + 1,
                source: 'group',
              })
            }
            isOut={false}
          />
        ) : null}
        {members.length > 0 ? (
          <GroupBoard
            t={t}
            members={members}
            dayIndex={today.index}
            isRunning={group.phase === 'running'}
            count={mine.participants}
            max={mine.maxParticipants}
            endsAt={mine.endsAt}
          />
        ) : null}
        {history}
      </View>
    );
  }

  // No group I am playing in: what happened to the last one, then the ways into a new one.
  const out = group.outGroup;
  const outStillIn = out && members.length > 0 ? members.filter((m) => !m.isMe && (m.status === 'active' || m.status === 'won')).length : null;
  const result = group.result;
  return (
    <View style={styles.stack}>
      {errorCard}
      {out ? <OutCard t={t} group={out} stillIn={outStillIn} /> : null}
      {result ? <ResultCard t={t} group={result} isSettled={group.isSettled(result.id)} /> : null}
      {!out && result?.status === 'finished' && members.length > 0 ? (
        <GroupBoard t={t} members={members} dayIndex={-1} isRunning={false} count={result.participants} max={result.maxParticipants} />
      ) : null}
      <IntroCard t={t} onCreate={() => setCreateOpen(true)} />
      <JoinByCodeCard t={t} onSubmit={joinByCode} />
      <OpenGroupsList t={t} open={group.open} onJoin={(g) => setJoinTarget({ code: g.inviteCode, group: g })} />
      {history}
      {sheets}
    </View>
  );
}

const styles = createStyles(() => ({
  stack: { gap: space.lg },
  loading: { paddingVertical: space.xxxl, alignItems: 'center' },
}));
