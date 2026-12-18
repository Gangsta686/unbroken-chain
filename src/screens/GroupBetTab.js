// The Groups tab of the Bet screen: my group (recruiting, running, or how it ended), or the ways
// to get into one: create a group, join by code, or pick an open group from the list.
//
// Test groups (admins only) do not count against the one-group rule. With a regular and a test
// group at once, the test group is the main one (it is being checked) and the other is a card below
// it with a button to switch. While I play in no regular group, the ways into one stay on the tab;
// an admin in a regular group gets a card to open a test group next to it, and a code field to join
// one. A test group may be joined from a link while I play in a regular group: the join sheet looks
// the code up first and says why not only when the group behind it is a regular one.

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Share, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Card, SectionTitle } from '../components/Layout';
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
  OtherGroupCard,
  OutCard,
  RecruitingNotes,
  RecruitingTicket,
  ResultCard,
  RunningTicket,
  TestGroupCard,
} from './GroupBetParts';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useGroupBet } from '../state/GroupBetContext';
import { useToast } from '../state/ToastContext';
import {
  DEFAULT_JOIN_HOURS,
  TEST_JOIN_HOURS,
  createChoices,
  exerciseForGroupDay,
  formatDayLength,
  formatDuration,
  groupDayMs,
  groupEntryFee,
  normalizeInviteCode,
} from '../../lib/groupBetUtils';
import { inviteUrl } from '../../lib/groupBetLinks';
import { colors, createStyles, space } from '../theme';
import { rub } from '../format';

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
  const [createHours, setCreateHours] = useState(DEFAULT_JOIN_HOURS); // the option chosen when the sheet opens
  const [joinTarget, setJoinTarget] = useState(null); // {code, group?}
  const [sheetError, setSheetError] = useState(null); // text shown inside the open sheet
  const { reload, reloadMine, reloadOpen, mine, today, members, actives, isAdmin } = group;
  // A regular and a test group are separate: each kind may be played once at a time.
  const regular = actives.find((g) => !g.isTest) ?? null;
  const testGroup = actives.find((g) => g.isTest) ?? null;
  const choices = createChoices({ isAdmin, canRegular: !regular, canTest: !testGroup });
  const isAnyRecruiting = actives.some((g) => g.status === 'recruiting');

  // Fresh data when the tab opens; while I play in no regular group the open list is re-read every minute.
  useEffect(() => {
    reload();
  }, [reload]);
  const hasRegular = Boolean(regular);
  useEffect(() => {
    if (hasRegular) return undefined;
    const id = setInterval(() => isAppActive() && reloadOpen(), OPEN_LIST_REFRESH_MS);
    return () => clearInterval(id);
  }, [hasRegular, reloadOpen]);
  // In a new group now (created, joined, or the server says so after an error): the sheets are gone.
  const activeKey = actives.map((g) => g.id).join(',');
  const knownActive = useRef(activeKey);
  useEffect(() => {
    const before = new Set(knownActive.current.split(','));
    knownActive.current = activeKey;
    if (!activeKey.split(',').some((id) => id && !before.has(id))) return;
    setCreateOpen(false);
    setJoinTarget(null);
    setSheetError(null);
  }, [activeKey]);
  useEffect(() => {
    if (!isAnyRecruiting) return undefined;
    const id = setInterval(() => isAppActive() && reloadMine(), RECRUITING_REFRESH_MS);
    return () => clearInterval(id);
  }, [isAnyRecruiting, reloadMine]);

  const balance = profile?.balance ?? 0;
  // Empty means "my profile name": the server fills it in.
  const defaultName = profile?.display_name || '';

  const openCreate = (hours = DEFAULT_JOIN_HOURS) => {
    setSheetError(null);
    setJoinTarget(null);
    setCreateHours(hours);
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

  // The join sheet found a group I am already in: show it.
  const openGroup = (groupId) => {
    closeSheets();
    if (actives.some((g) => g.id === groupId)) group.selectGroup(groupId);
  };

  const joinByCode = (code) => {
    const listed = group.open.find((g) => normalizeInviteCode(g.inviteCode) === code) ?? null;
    openJoin({ code, group: listed });
  };

  // An invite link: once the first answer is in (am I in a group?), open the join sheet with the
  // code; a group I am already in is shown as the main one. Whether I may join (a regular group
  // while I play in one: no; a test group: yes) is decided in the sheet, once it has looked the
  // group up.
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
    const member = group.groups.find(
      (g) => normalizeInviteCode(g.inviteCode) === code && (g.status === 'recruiting' || g.status === 'running')
    );
    if (member) {
      if (actives.some((g) => g.id === member.id)) group.selectGroup(member.id);
      return;
    }
    joinByCodeRef.current(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per invite, when the data is in
  }, [invite, isAnswered]);

  const share = async (g) => {
    const time = formatDuration(t, g.closesAt - Date.now());
    const message = g.isTest
      ? t('groupBet.shareMessageTest', {
          url: inviteUrl(g.inviteCode),
          code: g.inviteCode,
          time,
          fee: rub(groupEntryFee(g)),
          day: formatDayLength(t, groupDayMs(g)),
        })
      : t('groupBet.shareMessage', { url: inviteUrl(g.inviteCode), code: g.inviteCode, time });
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
        choices={choices}
        initialHours={createHours}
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
        inRegular={Boolean(regular)}
        defaultName={defaultName}
        isBusy={group.busy}
        errorText={joinTarget ? sheetError : null}
        onEdit={() => setSheetError(null)}
        onJoin={join}
        onTopUp={topUp}
        onOpenGroup={openGroup}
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

  // The ways into a regular group: create one, join by code, or pick an open one.
  const waysIn = (
    <>
      <IntroCard t={t} onCreate={() => openCreate(DEFAULT_JOIN_HOURS)} />
      <JoinByCodeCard t={t} onSubmit={joinByCode} />
      <OpenGroupsList t={t} open={group.open} onJoin={(g) => openJoin({ code: g.inviteCode, group: g })} />
    </>
  );

  // Under the main group: the other group I play in, then a way into the kind I do not play yet.
  const alsoBelow = mine ? (
    <>
      {group.others.map((g) => (
        <OtherGroupCard key={g.id} t={t} group={g} onOpen={() => group.selectGroup(g.id)} />
      ))}
      {!regular ? (
        <>
          <SectionTitle title={t('groupBet.regularTitle')} size="md" />
          {waysIn}
        </>
      ) : null}
      {regular && isAdmin && !testGroup ? (
        <>
          <TestGroupCard t={t} onCreate={() => openCreate(TEST_JOIN_HOURS)} />
          <JoinByCodeCard t={t} onSubmit={joinByCode} label={t('groupBet.testCodeLabel')} />
        </>
      ) : null}
    </>
  ) : null;

  if (mine && (group.phase === 'recruiting' || group.phase === 'closing')) {
    return (
      <View style={styles.stack}>
        {errorCard}
        <RecruitingTicket t={t} group={mine} phase={group.phase} onShare={() => share(mine)} />
        {members.length > 0 ? <MemberNames t={t} members={members} count={mine.participants} max={mine.maxParticipants} /> : null}
        <RecruitingNotes t={t} group={mine} />
        {alsoBelow}
        {history}
        {sheets}
      </View>
    );
  }

  if (mine && today) {
    const others = members.filter((m) => !m.isMe && (m.status === 'active' || m.status === 'won')).length;
    const stillIn = members.length > 0 ? others + 1 : null;
    const groupId = mine.id;
    return (
      <View style={styles.stack}>
        {errorCard}
        <RunningTicket t={t} group={mine} today={today} phase={group.phase} stillIn={stillIn} />
        {group.canLogSets ? (
          <TaskCard
            t={t}
            label={t('groupBet.taskDay', { n: today.number })}
            sets={group.todaySets}
            exercise={exerciseForGroupDay(groupId, today.index)}
            warning={t('groupBet.missWarning', { day: formatDayLength(t, groupDayMs(mine)) })}
            onSetSets={(sets) => group.setTodaySets(sets, groupId)}
            onStartSet={(exercise) =>
              onOpenCoach({
                exerciseKey: exercise.key,
                target: exercise.amount,
                unit: exercise.unit,
                setNumber: group.todaySets + 1,
                source: 'group',
                groupId,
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
        {alsoBelow}
        {history}
        {sheets}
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
      {waysIn}
      {history}
      {sheets}
    </View>
  );
}

const styles = createStyles(() => ({
  stack: { gap: space.lg },
  loading: { paddingVertical: space.xxxl, alignItems: 'center' },
}));
