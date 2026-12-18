// Signed-in app: five tabs plus pushed screens (top-up, security).
// No navigation library: a tab id and an optional overlay route are enough here.

import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { TabBar } from './components/TabBar';
import { TodayScreen } from './screens/TodayScreen';
import { HabitsScreen } from './screens/HabitsScreen';
import { BetScreen } from './screens/BetScreen';
import { RatingScreen } from './screens/RatingScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { TopUpScreen } from './screens/TopUpScreen';
import { SecurityScreen } from './screens/SecurityScreen';
import { CoachGate } from './screens/CoachGate';
import { useSession } from './state/SessionContext';
import { useData } from './state/DataContext';
import { useLock } from './state/LockContext';
import { useGroupBet } from './state/GroupBetContext';
import { useGroupOpenRequests } from './hooks/useGroupOpenRequests';
import { colors, createStyles } from './theme';

export function MainShell() {
  const { t } = useSession();
  const [tab, setTab] = useState('today');
  const [betTab, setBetTab] = useState('weekly'); // kept here: the camera and top-up replace the Bet screen
  const [invite, setInvite] = useState(null); // {code, isInvalid, seq}: an invite link for the Groups tab
  const [overlay, setOverlay] = useState(null); // 'topup' | 'security' | 'coach' | null
  const [coachSet, setCoachSet] = useState(null); // {exerciseKey, target, unit, setNumber, source, groupId?} for 'coach'
  const [isEditorOpen, setEditorOpen] = useState(false);

  const { refreshProfile } = useData();
  // Leaving top-up may happen before the payment is confirmed: re-read the balance.
  const closeOverlay = useCallback(() => {
    setOverlay(null);
    refreshProfile();
  }, [refreshProfile]);
  const openTopUp = useCallback(() => setOverlay('topup'), []);
  const openSecurity = useCallback(() => setOverlay('security'), []);
  const openCoach = useCallback((params) => {
    setCoachSet(params);
    setOverlay('coach');
  }, []);

  // An invite link or a tap on a group notification opens Bet → Groups (with the join sheet for a
  // link). Never over the lock screen or the privacy cover: it waits until the app is unlocked.
  // A camera check or a top-up in progress is not interrupted: it waits until that screen closes.
  const lock = useLock();
  const isHidden = Boolean(lock.settings.enabled && (lock.isLocked || lock.isCovered));
  const [openRequest, markOpenHandled] = useGroupOpenRequests();
  // A tapped notification shows its own group on top (with a regular and a test group at once).
  const { selectGroup } = useGroupBet();
  useEffect(() => {
    if (!openRequest || isHidden || overlay === 'coach' || overlay === 'topup') return;
    markOpenHandled();
    if (overlay) closeOverlay();
    setTab('bet');
    setBetTab('groups');
    if (openRequest.groupId) selectGroup(openRequest.groupId);
    if (openRequest.code || openRequest.isInvalid) setInvite(openRequest);
  }, [openRequest, isHidden, overlay, closeOverlay, markOpenHandled, selectGroup]);
  const inviteDone = useCallback(() => setInvite(null), []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlay) {
        closeOverlay();
        return true;
      }
      if (tab !== 'today') {
        setTab('today');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [overlay, tab, closeOverlay]);

  if (overlay === 'topup') return <TopUpScreen onBack={closeOverlay} />;
  if (overlay === 'security') return <SecurityScreen onBack={closeOverlay} />;
  if (overlay === 'coach' && coachSet) return <CoachGate {...coachSet} onClose={closeOverlay} />;

  const screens = {
    today: (
      <TodayScreen
        onOpenTopUp={openTopUp}
        onOpenBet={() => setTab('bet')}
        onAddHabit={() => {
          setTab('habits');
          setEditorOpen(true);
        }}
      />
    ),
    habits: <HabitsScreen isEditorOpen={isEditorOpen} onOpenEditor={() => setEditorOpen(true)} onCloseEditor={() => setEditorOpen(false)} />,
    bet: (
      <BetScreen
        onOpenTopUp={openTopUp}
        onOpenCoach={openCoach}
        tab={betTab}
        onChangeTab={setBetTab}
        invite={invite}
        onInviteDone={inviteDone}
      />
    ),
    rating: <RatingScreen isActive={tab === 'rating'} />,
    profile: <ProfileScreen onOpenTopUp={openTopUp} onOpenSecurity={openSecurity} />,
  };

  return (
    <View style={styles.fill}>
      {screens[tab]}
      <TabBar current={tab} onChange={setTab} t={t} />
    </View>
  );
}

const styles = createStyles(() => ({
  fill: { flex: 1, backgroundColor: colors.bg },
}));
