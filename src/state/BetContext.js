// Weekly bet: current week, the week a new player can join, and past bets.
// Joining, daily marks and payouts are decided by server RPCs.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import * as api from '../../lib/api';
import { SETS_PER_DAY, buildScoreboard, isWeekOver, joinableWeekStart, weekPool, weekStartOf } from '../../lib/challengeUtils';
import { haptic } from '../../lib/haptics';
import { useSession } from './SessionContext';
import { useData } from './DataContext';
import { useToast } from './ToastContext';

const BetContext = createContext(null);
const EMPTY_WEEK = Object.freeze({ participants: [], marks: [] });

/** Marks with the given participant/day mark replaced (or added). */
const replaceMark = (marks, mark) => [
  ...marks.filter((m) => !(m.participant_id === mark.participant_id && m.mark_date === mark.mark_date)),
  mark,
];

export function BetProvider({ children }) {
  const { user, t } = useSession();
  const { todayKey, applyProfilePatch, refreshProfile, reportError } = useData();
  const { showToast } = useToast();
  const userId = user?.id ?? null;
  const currentWeek = weekStartOf(todayKey);
  const joinWeek = joinableWeekStart(todayKey);

  const [week, setWeek] = useState(EMPTY_WEEK);
  const [myBets, setMyBets] = useState([]);
  const [status, setStatus] = useState('idle');
  const [busy, setBusy] = useState(false);
  const setsInFlight = useRef(null); // promise of the request on its way
  const queuedSets = useRef(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    if (!userId) return;
    setStatus((s) => (s === 'ready' ? s : 'loading'));
    try {
      const [nextWeek, bets] = await Promise.all([
        api.fetchWeek(supabase, { weekStart: currentWeek, userId }),
        api.fetchMyBets(supabase, userId),
      ]);
      setWeek(nextWeek);
      setMyBets(bets);
      setStatus('ready');
    } catch (error) {
      setStatus('error');
      reportError(error);
    }
  }, [userId, currentWeek, reportError]);

  useEffect(() => {
    if (!userId) {
      setWeek(EMPTY_WEEK);
      setMyBets([]);
      setStatus('idle');
      return;
    }
    load();
  }, [userId, load]);

  const join = useCallback(
    async (name) => {
      setBusy(true);
      try {
        const res = await api.joinWeekly(supabase, { name: String(name ?? '').trim(), weekStart: joinWeek, userId });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('bet.joined'));
        await load();
        return true;
      } catch (error) {
        reportError(error);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [joinWeek, userId, applyProfilePatch, showToast, load, reportError]
  );

  const me = useMemo(() => week.participants.find((p) => p.isMe) ?? null, [week]);
  const todayMark = useMemo(
    () => (me ? week.marks.find((m) => m.participant_id === me.id && m.mark_date === todayKey) ?? null : null),
    [me, week, todayKey]
  );

  // Taps are applied at once; while a request is on its way the newest value is queued
  // and sent right after, so fast taps are never lost. Resolves once the server has answered:
  // {ok: true, saved} or {ok: false, error}; a call queued behind a request gets that request's outcome.
  const setTodaySets = useCallback(
    async (sets) => {
      if (!me) return { ok: false, error: null };
      const mark = (value) => ({ participant_id: me.id, mark_date: todayKey, sets_done: value, completed: value >= SETS_PER_DAY });
      setWeek((w) => ({ ...w, marks: replaceMark(w.marks, mark(sets)) }));
      haptic.light();
      queuedSets.current = sets;
      if (setsInFlight.current) return setsInFlight.current;
      const before = week.marks;
      const wasCompleted = Boolean(todayMark?.completed);
      const send = async () => {
        try {
          let saved = null;
          while (queuedSets.current !== null) {
            const target = queuedSets.current;
            queuedSets.current = null;
            saved = await api.logChallengeSets(supabase, { weekStart: currentWeek, sets: target });
          }
          if (saved) setWeek((w) => ({ ...w, marks: replaceMark(w.marks, { participant_id: me.id, ...saved }) }));
          if (saved?.completed && !wasCompleted) {
            haptic.success();
            showToast('success', tRef.current('bet.setsDone'));
          }
          return { ok: true, saved };
        } catch (error) {
          queuedSets.current = null;
          setWeek((w) => ({ ...w, marks: before }));
          reportError(error);
          return { ok: false, error };
        } finally {
          setsInFlight.current = null;
        }
      };
      // Started on the next microtask, so the request is registered before it can finish.
      const flight = Promise.resolve().then(send);
      setsInFlight.current = flight;
      return flight;
    },
    [me, week, todayKey, todayMark, currentWeek, showToast, reportError]
  );

  const settle = useCallback(
    async (weekStart) => {
      setBusy(true);
      try {
        const res = await api.settleWeek(supabase, weekStart);
        if (res?.new_balance !== undefined && res?.new_balance !== null) applyProfilePatch({ balance: res.new_balance });
        await refreshProfile();
        await load();
        if (res?.outcome === 'success') haptic.success();
        return res;
      } catch (error) {
        reportError(error);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, refreshProfile, load, reportError]
  );

  const value = useMemo(() => {
    const board = buildScoreboard({ participants: week.participants, marks: week.marks, weekStart: currentWeek, todayKey });
    const myRow = board.find((r) => r.isMe) ?? null;
    return {
      status,
      busy,
      currentWeek,
      joinWeek,
      participants: week.participants,
      board,
      me,
      myRow,
      todaySets: todayMark?.sets_done ?? 0,
      pool: weekPool(week.participants),
      myBets,
      upcoming: joinWeek !== currentWeek ? myBets.find((b) => b.weekStart === joinWeek) ?? null : null,
      toSettle: myBets.find((b) => b.status === 'in_progress' && !b.settledAt && isWeekOver(b.weekStart, todayKey)) ?? null,
      reload: load,
      join,
      setTodaySets,
      settle,
    };
  }, [status, busy, currentWeek, joinWeek, week, me, todayMark, myBets, todayKey, load, join, setTodaySets, settle]);

  return <BetContext.Provider value={value}>{children}</BetContext.Provider>;
}

export function useBet() {
  const ctx = useContext(BetContext);
  if (!ctx) throw new Error('useBet must be used inside BetProvider');
  return ctx;
}
