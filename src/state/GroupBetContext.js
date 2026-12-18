// Group bet: my groups, the open groups anyone can join, and the members of the group on screen.
// Fees, payouts, closing recruitment and who is out are decided by server RPCs; the app asks the
// server to settle a group (sync_group_bet) when its time is up, on load and when the app comes back.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../../lib/supabase';
import * as api from '../../lib/api';
import { SETS_PER_DAY } from '../../lib/challengeUtils';
import {
  activeGroup,
  currentGroupDay,
  groupErrorCode,
  groupPhase,
  groupsToSync,
  latestResult,
  myEffectiveStatus,
  needsSync,
  nextBoundary,
  normalizeInviteCode,
  outGroups,
  pastGroups,
  sortMembers,
} from '../../lib/groupBetUtils';
import { haptic } from '../../lib/haptics';
import { rub } from '../format';
import { useSession } from './SessionContext';
import { useData } from './DataContext';
import { useToast } from './ToastContext';
import { messageFor } from './errorMessage';

const GroupBetContext = createContext(null);

// Reload a little after a boundary so the server's clock has passed it too.
const BOUNDARY_SLACK_MS = 1500;
// When the server has not caught up after a boundary, ask again after this long.
const RETRY_MS = 15 * 1000;
const MAX_TIMER_MS = 6 * 60 * 60 * 1000;

/** Group texts first (they differ from the weekly bet's), then the app's usual messages. */
export function groupMessageFor(t, error) {
  const code = groupErrorCode(error) ?? error?.code;
  const key = `groupBet.errors.${code}`;
  const text = t(key);
  return text === key ? messageFor(t, error) : text;
}

const withDay = (group, index, sets) => {
  const myDays = group.myDays.slice();
  myDays[index] = sets;
  return { ...group, myDays: Object.freeze(myDays) };
};

export function GroupBetProvider({ children }) {
  const { user, t } = useSession();
  const { applyProfilePatch, refreshProfile } = useData();
  const { showToast } = useToast();
  const userId = user?.id ?? null;

  const [groups, setGroups] = useState([]);
  const [open, setOpen] = useState([]);
  const [members, setMembers] = useState({ groupId: null, list: [] });
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const [loadError, setLoadError] = useState(null);
  const loadingRef = useRef(null);
  const againRef = useRef(false);
  const lastSyncAt = useRef(new Map());
  const settledIds = useRef(new Set());
  const setsInFlight = useRef(null);
  const queuedSets = useRef(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const reportGroupError = useCallback(
    (error) => {
      showToast('error', groupMessageFor(tRef.current, error));
      haptic.error();
    },
    [showToast]
  );

  /** Tells the person what happened to their group while they were away (once, on the change). */
  const announce = useCallback(
    (before, after) => {
      if (!before || !after || before.status === after.status) return;
      const tr = tRef.current;
      if (after.status === 'running') showToast('success', tr('groupBet.startedToast'));
      else if (after.status === 'cancelled') showToast('info', tr('groupBet.cancelledToast'));
      else if (after.status === 'finished' && after.myStatus === 'won') {
        haptic.success();
        showToast('success', tr('groupBet.wonToast', { amount: rub(after.myPayout) }));
      } else if (after.status === 'finished') showToast('info', tr('groupBet.lostToast'));
    },
    [showToast]
  );

  const loadMembers = useCallback(async (groupId) => {
    if (!groupId) {
      setMembers({ groupId: null, list: [] });
      return;
    }
    try {
      const list = await api.fetchGroupBetMembers(supabase, groupId);
      setMembers({ groupId, list: sortMembers(list) });
    } catch {
      // the board stays as it was until the next reload
    }
  }, []);

  // One load at a time. A call made while one runs makes it read once more when it is done
  // (so a create or join never sees data from before it) and resolves after that second read.
  const load = useCallback(async () => {
    if (!userId) return undefined;
    if (loadingRef.current) {
      againRef.current = true;
      return loadingRef.current;
    }
    const run = async () => {
      setStatus((s) => (s === 'ready' ? s : 'loading'));
      try {
        const before = groupsRef.current;
        let [list, openList] = await Promise.all([api.fetchMyGroupBets(supabase), api.listOpenGroupBets(supabase)]);
        const now = Date.now();
        // The server reports a group's status by the clock, but moves money (refunds, payouts) only
        // in sync_group_bet (or its optional cron). So it is called for my group once its time is
        // up, and once per session for every decided group (a no-op for settled ones).
        const toSync = groupsToSync(list, now, {
          settledIds: settledIds.current,
          lastTryAt: lastSyncAt.current,
          minGapMs: RETRY_MS / 2,
        });
        let synced = false;
        for (const g of toSync) {
          lastSyncAt.current.set(g.id, now);
          try {
            // eslint-disable-next-line no-await-in-loop -- one group after another, rarely more than one
            const res = await api.syncGroupBet(supabase, g.id);
            synced = true;
            if (res?.status === 'finished' || res?.status === 'cancelled') settledIds.current.add(g.id);
            if (res?.newBalance !== null && res?.newBalance !== undefined) applyProfilePatch({ balance: res.newBalance });
          } catch {
            // tried again on a later load; the screen says the result is being worked out
          }
        }
        if (synced) [list, openList] = await Promise.all([api.fetchMyGroupBets(supabase), api.listOpenGroupBets(supabase)]);
        // Tell the person what happened to their group since the last read.
        const known = new Map(before.map((g) => [g.id, g]));
        let decided = false;
        for (const g of list) {
          const old = known.get(g.id);
          if (old && old.status !== g.status) {
            announce(old, g);
            if (g.status === 'finished' || g.status === 'cancelled') decided = true;
          }
        }
        // A payout or a refund changes the balance, a win also the XP.
        if (decided || synced) refreshProfile();
        setGroups(list);
        setOpen(openList);
        setClock(Date.now());
        setStatus('ready');
        // The board on screen: my active group, else the group I am out of, else the last result.
        const at = Date.now();
        const focus = activeGroup(list, at) ?? outGroups(list, at)[0] ?? latestResult(list, at);
        await loadMembers(focus?.id ?? null);
      } catch (error) {
        // No toast: this also runs in the background at start; the Groups tab shows the error.
        setLoadError(error);
        setStatus('error');
      }
    };
    loadingRef.current = (async () => {
      do {
        againRef.current = false;
        // eslint-disable-next-line no-await-in-loop -- reads run one after another on purpose
        await run();
      } while (againRef.current);
    })().finally(() => {
      loadingRef.current = null;
    });
    return loadingRef.current;
  }, [userId, applyProfilePatch, refreshProfile, announce, loadMembers]);

  useEffect(() => {
    if (!userId) {
      setGroups([]);
      setOpen([]);
      setMembers({ groupId: null, list: [] });
      setStatus('idle');
      return;
    }
    load();
  }, [userId, load]);

  // Coming back to the app: the group may have started, ended or moved to the next day.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => sub.remove();
  }, [load]);

  // My active group is the main one; a running group I am out of and decided groups come below.
  const mine = useMemo(() => activeGroup(groups, clock), [groups, clock]);
  const left = useMemo(() => outGroups(groups, clock), [groups, clock]);

  // Re-read at the next boundary: my group's recruitment closing, a new day, the end of the bet,
  // or the end of a bet I am out of (its result and payout to the others).
  useEffect(() => {
    const now = Date.now();
    const watched = [mine, ...left].filter(Boolean);
    if (watched.length === 0) return undefined;
    // A group past its time is waiting for the server: ask again soon. Otherwise wake at the nearest boundary.
    const isOverdue = watched.some((g) => needsSync(g, now));
    const next = Math.min(...watched.map((g) => nextBoundary(g, now) ?? Infinity));
    const wait = isOverdue ? RETRY_MS : Math.min(MAX_TIMER_MS, Math.max(0, next - now + BOUNDARY_SLACK_MS));
    const id = setTimeout(() => {
      setClock(Date.now());
      load();
    }, wait);
    return () => clearTimeout(id);
  }, [mine, left, clock, load]);

  const create = useCallback(
    async ({ joinHours, name }) => {
      setBusy(true);
      try {
        const res = await api.createGroupBet(supabase, { joinHours, name: String(name ?? '').trim() });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('groupBet.created', { code: res.inviteCode ?? '' }));
        await load();
        return { ok: true };
      } catch (error) {
        reportGroupError(error);
        if (groupErrorCode(error) === 'insufficient_balance') refreshProfile();
        return { ok: false, code: groupErrorCode(error) ?? error?.code ?? null };
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, showToast, load, reportGroupError, refreshProfile]
  );

  const join = useCallback(
    async ({ code, name }) => {
      setBusy(true);
      try {
        const res = await api.joinGroupBet(supabase, { code: normalizeInviteCode(code), name: String(name ?? '').trim() });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('groupBet.joined'));
        await load();
        return { ok: true };
      } catch (error) {
        reportGroupError(error);
        const errCode = groupErrorCode(error) ?? error?.code ?? null;
        if (errCode === 'insufficient_balance') refreshProfile();
        // The list may be out of date (closed or full group): read it again.
        if (errCode === 'recruitment_closed' || errCode === 'group_full' || errCode === 'already_in_group_bet') load();
        return { ok: false, code: errCode };
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, showToast, load, reportGroupError, refreshProfile]
  );

  const today = useMemo(() => (mine?.status === 'running' ? currentGroupDay(mine.startsAt, clock) : null), [mine, clock]);
  const todaySets = mine && today ? mine.myDays[today.index] ?? 0 : 0;
  const myStatus = useMemo(() => (mine ? myEffectiveStatus(mine, clock) : null), [mine, clock]);
  const canLogSets = Boolean(mine && today && myStatus === 'active' && groupPhase(mine, clock) === 'running');

  // As in the weekly bet: a tap is shown at once; while a request is on its way the newest value
  // is queued and sent right after. Resolves once the server has answered: {ok: true, saved} or
  // {ok: false, error}; a call queued behind a request gets that request's outcome.
  const setTodaySets = useCallback(
    async (sets) => {
      if (!mine || !today) return { ok: false, error: null };
      const groupId = mine.id;
      const dayIndex = today.index;
      const target = Math.max(0, Math.min(SETS_PER_DAY, Math.floor(Number(sets) || 0)));
      setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, dayIndex, target) : g)));
      haptic.light();
      queuedSets.current = target;
      if (setsInFlight.current) return setsInFlight.current;
      const before = mine.myDays[dayIndex] ?? 0;
      const wasDone = before >= SETS_PER_DAY;
      const send = async () => {
        try {
          let saved = null;
          while (queuedSets.current !== null) {
            const value = queuedSets.current;
            queuedSets.current = null;
            saved = await api.logGroupSets(supabase, { groupId, sets: value });
          }
          if (saved) {
            const index = Number.isInteger(saved.day_index) ? saved.day_index : dayIndex;
            const done = Math.max(0, Math.min(SETS_PER_DAY, Number(saved.sets_done) || 0));
            setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, index, done) : g)));
          }
          if (Boolean(saved?.completed) !== wasDone) loadMembers(groupId);
          if (saved?.completed && !wasDone) {
            haptic.success();
            showToast('success', tRef.current('groupBet.dayDone'));
          }
          return { ok: true, saved };
        } catch (error) {
          queuedSets.current = null;
          setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, dayIndex, before) : g)));
          reportGroupError(error);
          const code = groupErrorCode(error);
          if (code === 'participant_out' || code === 'group_not_running' || code === 'not_a_member') load();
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
    [mine, today, showToast, reportGroupError, loadMembers, load]
  );

  const value = useMemo(() => {
    const out = left[0] ?? null;
    const result = mine ? null : latestResult(groups, clock);
    const focusId = mine?.id ?? out?.id ?? result?.id ?? null;
    // Below the main block: groups I am out of and decided groups, without the one shown on top.
    const shownOnTop = mine ? null : out?.id ?? result?.id ?? null;
    const history = [...left, ...pastGroups(groups)].filter((g) => g.id !== shownOnTop && g.id !== result?.id);
    return {
      status,
      errorText: status === 'error' ? groupMessageFor(t, loadError) : null,
      busy,
      clock,
      groups,
      mine,
      phase: mine ? groupPhase(mine, clock) : null,
      myStatus,
      today,
      todaySets,
      canLogSets,
      outGroup: mine ? null : out,
      result,
      history,
      isSettled: (groupId) => settledIds.current.has(groupId),
      open,
      members: members.groupId === focusId ? members.list : [],
      reload: load,
      create,
      join,
      setTodaySets,
    };
  }, [status, loadError, t, busy, clock, groups, mine, left, myStatus, today, todaySets, canLogSets, open, members, load, create, join,
    setTodaySets]);

  return <GroupBetContext.Provider value={value}>{children}</GroupBetContext.Provider>;
}

export function useGroupBet() {
  const ctx = useContext(GroupBetContext);
  if (!ctx) throw new Error('useGroupBet must be used inside GroupBetProvider');
  return ctx;
}
