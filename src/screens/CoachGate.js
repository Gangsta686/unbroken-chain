// Opens the camera check of a bet set. The camera screen (and with it VisionCamera and the worklets
// runtime) is loaded only here, on demand, and only when the build carries the native pose module:
// Expo Go or an APK built before the camera was added show a note instead of crashing.

import React, { useCallback, useMemo, useRef } from 'react';
import { isPoseDetectionAvailable } from '../../modules/pose-landmarks';
import { SETS_PER_DAY } from '../../lib/challengeUtils';
import { useBet } from '../state/BetContext';
import { useGroupBet } from '../state/GroupBetContext';
import { useSession } from '../state/SessionContext';
import { CoachNotice } from './CoachParts';

function loadCoachScreen() {
  if (!isPoseDetectionAvailable) return null;
  try {
    // eslint-disable-next-line global-require -- loaded on demand, see the note above
    return require('./CoachScreen').CoachScreen;
  } catch {
    return null;
  }
}

/**
 * Where the set is saved: the weekly bet (log_challenge_set) or the group bet (log_group_set).
 * Both hooks always run; the one named by `source` gives today's sets and the save function.
 * A group set goes to the group the camera was opened for (`groupId`), even if another group
 * becomes the main one on the tab meanwhile.
 */
function useSetLog(source, groupId) {
  const bet = useBet();
  const group = useGroupBet();
  if (source === 'group') {
    const task = group.taskFor(groupId ?? group.mine?.id ?? null);
    return { canLog: task.canLog, todaySets: task.todaySets, setTodaySets: task.setTodaySets };
  }
  return { canLog: Boolean(bet.me), todaySets: bet.todaySets, setTodaySets: bet.setTodaySets };
}

/**
 * @param {{exerciseKey: string, target: number, unit: 'reps'|'seconds', setNumber: number,
 *   source?: 'weekly'|'group', groupId?: string, onClose: () => void}} props
 */
export function CoachGate({ exerciseKey, target, unit, setNumber, source = 'weekly', groupId, onClose }) {
  const { t } = useSession();
  const log = useSetLog(source, groupId);
  const CoachScreen = useMemo(loadCoachScreen, []);
  const logRef = useRef(log);
  logRef.current = log;

  // The same call as a tap on a set in the task card: the server logs the set. Resolves with
  // {ok}; a retry sends the same number of sets again (the camera part is not repeated).
  const targetRef = useRef(null);
  const markSet = useCallback(async () => {
    const { canLog, todaySets, setTodaySets } = logRef.current;
    if (!canLog) return { ok: false };
    if (targetRef.current === null) {
      if (todaySets >= SETS_PER_DAY) return { ok: true };
      targetRef.current = todaySets + 1;
    }
    return setTodaySets(targetRef.current);
  }, []);

  if (!CoachScreen) {
    return (
      <CoachNotice
        t={t}
        title={t('coach.unavailableTitle')}
        text={t('coach.unavailableText')}
        onBack={onClose}
        primary={{ label: t('common.back'), onPress: onClose }}
      />
    );
  }
  return (
    <CoachScreen
      exerciseKey={exerciseKey}
      target={target}
      unit={unit}
      setNumber={setNumber}
      totalSets={SETS_PER_DAY}
      onCancel={onClose}
      onCounted={markSet}
      onDone={onClose}
    />
  );
}
