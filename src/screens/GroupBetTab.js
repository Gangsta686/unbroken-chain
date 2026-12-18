// The Groups tab of the Bet screen: my group (recruiting, running, or how it ended), or the ways
// to get into one: create a group, join by code, or pick an open group from the list.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Share, View } from 'react-native';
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
} from './GroupBetParts';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useGroupBet } from '../state/GroupBetContext';
import { useToast } from '../state/ToastContext';
import { exerciseForGroupDay, formatDuration, normalizeInviteCode } from '../../lib/groupBetUtils';
import { inviteUrl } from '../../lib/groupBetLinks';
import { colors, createStyles, space } from '../theme';

const OPEN_LIST_REFRESH_MS = 60 * 1000;
// While my group recruits, the creator sees people join: my groups and the players are re-read.
const RECRUITING_REFRESH_MS = 30 * 1000;

const isAppActive = () => AppState.currentState === 'active';

/**
 * @param {{onOpenTopUp: Function, onOpenCoach: Function,
 *   invite?: {code: string|null, isInvalid: boolean, seq: number}|null, onInviteDone?: Function}} props
 *   `invite`: an invite link was opened; the tab shows the join sheet with its code (or my group if
 *   I am already in it) and calls onInviteDone.
 */
export function GroupBetTab({ onOpenTopUp, onOpenCoach, invite, onInviteDone }) {
  const { t } = useSession();
  const { profile } = useData();
  const { showToast } = useToast();
  const group = useGroupBet();
  const [isCreateOpen, setCreateOpen] = useState(false);
  const [joinTarget, setJoinTarget] = useState(null); // {code, group?}
  const [sheetError, setSheetError] = useState(null); // text shown inside the open sheet
  const { reload, reloadMine, reloadOpen, mine, today, members } = group;
  const hasGroup = Boolean(mine);
  const isRecruiting = hasGroup && group.phase === 'recruiting';

  // Fresh data when the tab opens; while there is no group the open list is re-read every minute.
  useEffect(() => {
    reload();
  }, [reload]);
  useEffect(() => {
    if (hasGroup) return undefined;
    const id = setInterval(() => isAppActive() && reloadOpen(), OPEN_LIST_REFRESH_MS);
    return () => clearInterval(id);
  }, [hasGroup, reloadOpen]);
  // In a group now (created, joined, or the server says so after an error): the sheets are gone.
  useEffect(() => {
    if (!hasGroup) return;
    setCreateOpen(false);
    setJoinTarget(null);
    setSheetError(null);
  }, [hasGroup]);
  useEffect(() => {
    if (!isRecruiting) return undefined;
    const id = setInterval(() => isAppActive() && reloadMine(), RECRUITING_REFRESH_MS);
    return () => clearInterval(id);
  }, [isRecruiting, reloadMine]);

  const balance = profile?.balance ?? 0;
  // Empty means "my profile name": the server fills it in.
  const defaultName = profile?.display_name || '';

  const openCreate = () => {
    setSheetError(null);
    setCreateOpen(true);
  };
  const openJoin = (target) => {
    setSheetError(null);
    setCreateOpen(false);
    setJoinTarget(target);
  };
  const closeSheets = () => {
    setCreateOpen(false);
    setJoinTarget(null);
    setSheetError(null);
  };

  const topUp = () => {
    closeSheets();
    onOpenTopUp();
  };

  // On an error the sheet stays open and says what went wrong above its button.
  const create = async (input) => {
    setSheetError(null);
    const res = await group.create(input);
    if (res.ok) closeSheets();
    else setSheetError(res.message);
  };

  const join = async (input) => {
    setSheetError(null);
    const res = await group.join(input);
    if (res.ok) closeSheets();
    else setSheetError(res.message);
  };

  const joinByCode = (code) => {
    const listed = group.open.find((g) => normalizeInviteCode(g.inviteCode) === code) ?? null;
    openJoin({ code, group: listed });
  };

  // An invite link: once the first answer is in (am I in a group?), open the join sheet with the
  // code; a group I am already in is simply shown; while I play in another group, say why not.
  const isAnswered = group.status === 'ready' || group.status === 'error';
  const joinByCodeRef = React.useRef(joinByCode);
  joinByCodeRef.current = joinByCode;
  useEffect(() => {
    if (!invite || !isAnswered) return;
    onInviteDone?.();
    if (invite.isInvalid || !invite.code) {
      if (invite.isInvalid) showToast('error', t('groupBet.linkInvalid'));
      return;
    }
    const code = invite.code;
    const isMember = group.groups.some(
      (g) => normalizeInviteCode(g.inviteCode) === code && (g.status === 'recruiting' || g.status === 'running')
    );
    if (isMember) return;
    if (mine) {
      showToast('info', t('groupBet.errors.already_in_group_bet'));
      return;
    }
    joinByCodeRef.current(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per invite, when the data is in
  }, [invite, isAnswered]);

  const share = async () => {
    if (!mine) return;
    const time = formatDuration(t, mine.closesAt - Date.now());
    const message = t('groupBet.shareMessage', { url: inviteUrl(mine.inviteCode), code: mine.inviteCode, time });
    try {
      await Share.share({ message });
    } catch {
      // the share sheet was closed or is not available
    }
  };

  const sheets = (
    <>
      <CreateGroupSheet
        t={t}
        isOpen={isCreateOpen}
        onClose={closeSheets}
        balance={balance}
        defaultName={defaultName}
        isBusy={group.busy}
        errorText={isCreateOpen ? sheetError : null}
        onEdit={() => setSheetError(null)}
        onCreate={create}
        onTopUp={topUp}
      />
      <JoinGroupSheet
        t={t}
        target={joinTarget}
        onClose={closeSheets}
        balance={balance}
        defaultName={defaultName}
        isBusy={group.busy}
        errorText={joinTarget ? sheetError : null}
        onEdit={() => setSheetError(null)}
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
        <RunningTicket t={t} group={mine} today={today} phase={group.phase} stillIn={stillIn} />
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
      {result ? <ResultCard t={t} group={result} isSettled={group.isSettled(result)} /> : null}
      {!out && result?.status === 'finished' && members.length > 0 ? (
        <GroupBoard t={t} members={members} dayIndex={-1} isRunning={false} count={result.participants} max={result.maxParticipants} />
      ) : null}
      <IntroCard t={t} onCreate={openCreate} />
      <JoinByCodeCard t={t} onSubmit={joinByCode} />
      <OpenGroupsList t={t} open={group.open} onJoin={(g) => openJoin({ code: g.inviteCode, group: g })} />
      {history}
      {sheets}
    </View>
  );
}

const styles = createStyles(() => ({
  stack: { gap: space.lg },
  loading: { paddingVertical: space.xxxl, alignItems: 'center' },
}));
