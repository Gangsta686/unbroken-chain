// Opens the camera check of a bet set. The camera screen (and with it VisionCamera and the worklets
// runtime) is loaded only here, on demand, and only when the build carries the native pose module:
// Expo Go or an APK built before the camera was added show a note instead of crashing.

import React, { useCallback, useMemo, useRef } from 'react';
import { isPoseDetectionAvailable } from '../../modules/pose-landmarks';
import { SETS_PER_DAY } from '../../lib/challengeUtils';
import { useBet } from '../state/BetContext';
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

/** @param {{exerciseKey: string, target: number, unit: 'reps'|'seconds', setNumber: number, onClose: () => void}} props */
export function CoachGate({ exerciseKey, target, unit, setNumber, onClose }) {
  const { t } = useSession();
  const bet = useBet();
  const CoachScreen = useMemo(loadCoachScreen, []);
  const betRef = useRef(bet);
  betRef.current = bet;

  // The same call as a tap on a set in the task card: the server logs the set. Resolves with
  // {ok}; a retry sends the same number of sets again (the camera part is not repeated).
  const targetRef = useRef(null);
  const markSet = useCallback(async () => {
    const { me, todaySets, setTodaySets } = betRef.current;
    if (!me) return { ok: false };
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
