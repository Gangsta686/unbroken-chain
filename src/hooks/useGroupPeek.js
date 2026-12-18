// The group behind an invite code, looked at before joining (peek_group_bet charges nothing):
// its fee, whether it is a test group, how many joined, when recruitment closes.
//
// Returns {code, state, group}: state 'idle' (no code), 'loading', 'ready' (group on the phone's
// clock), 'notFound' (a malformed or unknown code), or 'failed' (network, an older server without
// peek_group_bet, or no answer in time): the join sheet then works as before, assuming 500 ₽.
// A new code is looked at after a short pause; an answer for a code no longer on screen is dropped.

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import * as api from '../../lib/api';
import { isInviteCode } from '../../lib/groupBetLinks';
import { groupErrorCode, measureClockOffset, normalizeInviteCode, shiftGroupTimes } from '../../lib/groupBetUtils';

const PEEK_DEBOUNCE_MS = 250;
// Without an answer by then the sheet stops waiting (an answer that comes later still counts).
const PEEK_TIMEOUT_MS = 6000;

const IDLE = Object.freeze({ code: null, state: 'idle', group: null });

export function useGroupPeek(code) {
  const [peek, setPeek] = useState(IDLE);

  useEffect(() => {
    if (!code) {
      setPeek(IDLE);
      return undefined;
    }
    const clean = normalizeInviteCode(code);
    if (!isInviteCode(clean)) {
      setPeek({ code, state: 'notFound', group: null });
      return undefined;
    }
    let isCurrent = true;
    setPeek({ code, state: 'loading', group: null });
    const giveUp = setTimeout(() => {
      setPeek((p) => (p.code === code && p.state === 'loading' ? { code, state: 'failed', group: null } : p));
    }, PEEK_TIMEOUT_MS);
    const start = setTimeout(async () => {
      const sentAt = Date.now();
      try {
        const group = await api.fetchGroupByCode(supabase, clean);
        if (!isCurrent) return;
        // Times on the phone's clock, as for my groups: the countdown matches the server's.
        const offset = measureClockOffset(group?.serverNow, sentAt, Date.now()) ?? 0;
        setPeek({ code, state: group ? 'ready' : 'notFound', group: group ? shiftGroupTimes(group, offset) : null });
      } catch (error) {
        if (!isCurrent) return;
        setPeek({ code, state: groupErrorCode(error) === 'group_not_found' ? 'notFound' : 'failed', group: null });
      } finally {
        clearTimeout(giveUp);
      }
    }, PEEK_DEBOUNCE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(start);
      clearTimeout(giveUp);
    };
  }, [code]);

  // Until this code has its own answer, it is loading (never the previous code's answer).
  if (peek.code === code) return peek;
  return code ? { code, state: 'loading', group: null } : IDLE;
}
