// Group bet: my groups, the open groups anyone can join, and the members of the group on screen.
// Fees, payouts, closing recruitment and who is out are decided by server RPCs; the app asks the
// server to settle a decided group (sync_group_bet) while my money for it has not moved yet.
//
// Times: the server sends its clock (server_now) with my groups. The difference to the phone's
// clock is measured on every read, and all group times are moved to the phone's clock, so every
// countdown and the day of the bet match the server even when the phone's clock is off.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../../lib/supabase';
import * as api from '../../lib/api';
import { SETS_PER_DAY } from '../../lib/challengeUtils';
import {
  activeGroup,
  currentGroupDay,
  groupErrorCode,
  groupNotice,
  groupPhase,
  groupsToSync,
  isGroupSettled,
  latestResult,
  measureClockOffset,
  myEffectiveStatus,
  needsSync,
  nextBoundary,
  nextClockOffset,
  nextSetsStep,
  normalizeInviteCode,
  outGroups,
  pastGroups,
  serverNowOf,
  shiftGroupTimes,
  sortMembers,
} from '../../lib/groupBetUtils';
import { groupNotificationContent, groupNotificationData, planGroupNotifications } from '../../lib/groupBetNotifications';
import { applyGroupNotifications, askGroupNotificationPermission, cancelGroupNotifications } from '../../lib/notifications';
import { haptic } from '../../lib/haptics';
import { rub } from '../format';
import { useSession } from './SessionContext';
import { useData } from './DataContext';
import { useToast } from './ToastContext';
import { useLock } from './LockContext';
import { messageFor } from './errorMessage';

const GroupBetContext = createContext(null);

// Reload a little after a boundary so the server's clock has passed it too.
const BOUNDARY_SLACK_MS = 1500;
// When the server has not caught up after a boundary, ask again after this long.
const RETRY_MS = 15 * 1000;
const MAX_TIMER_MS = 6 * 60 * 60 * 1000;
// Toasts kept while the app was locked or away are shown one after another, a little apart.
const TOAST_GAP_MS = 3600;
// After coming back, wait for the lock to cover the screen (if it will) before showing them.
const RESUME_SETTLE_MS = 600;
// Notifications are planned again a moment after the groups change (a load, a set), not on every change.
const NOTIFY_DEBOUNCE_MS = 800;
// The permission question comes after the sheet has closed.
const PERMISSION_DELAY_MS = 500;

/** Group texts first (they differ from the weekly bet's), then the app's usual messages. */
export function groupMessageFor(t, error) {
  const code = groupErrorCode(error) ?? error?.code;
  const key = `groupBet.errors.${code}`;
  const text = t(key);
  return text === key ? messageFor(t, error) : text;
}

/** The toast for a groupNotice: money is "paid" only once the server has settled it. */
function noticeToast(t, notice) {
  if (notice.kind === 'started') return { kind: 'success', text: t('groupBet.startedToast') };
  if (notice.kind === 'cancelled') {
    return { kind: 'info', text: t(notice.settled ? 'groupBet.cancelledToast' : 'groupBet.cancelledPendingToast') };
  }
  if (notice.kind === 'won') {
    const amount = rub(notice.amount);
    return notice.settled
      ? { kind: 'success', text: t('groupBet.wonToast', { amount }), isWin: true }
      : { kind: 'success', text: t('groupBet.wonPendingToast', { amount }) };
  }
  return { kind: 'info', text: t('groupBet.lostToast') };
}

const withDay = (group, index, sets) => {
  const myDays = group.myDays.slice();
  myDays[index] = sets;
  return Object.freeze({ ...group, myDays: Object.freeze(myDays) });
};

const clampSets = (value) => Math.max(0, Math.min(SETS_PER_DAY, Math.floor(Number(value) || 0)));

export function GroupBetProvider({ children }) {
  const { user, t } = useSession();
  const { applyProfilePatch, refreshProfile } = useData();
  const { showToast } = useToast();
  const lock = useLock();
  const isHidden = Boolean(lock.settings.enabled && (lock.isLocked || lock.isCovered));
  const userId = user?.id ?? null;

  const [groups, setGroups] = useState([]);
  const [open, setOpen] = useState([]);
  const [members, setMembers] = useState({ groupId: null, list: [] });
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [loadError, setLoadError] = useState(null);
  const [permissionTick, setPermissionTick] = useState(0);
  const loadingRef = useRef(null);
  const againRef = useRef(null); // null | 'mine' | 'all': another read asked for while one runs
  const knownRef = useRef(null); // my groups as of the last notices (null before the first read)
  const lastSyncAt = useRef(new Map());
  const settledIds = useRef(new Set());
  const offsetRef = useRef(0); // server clock minus phone clock, ms
  const setsInFlight = useRef(null);
  const queuedSets = useRef(null);
  const markRef = useRef(null); // {groupId, dayIndex} of the last set tapped
  const markSeq = useRef(0); // grows with every set tap and every answer to one
  const hiddenRef = useRef(isHidden);
  const pendingToasts = useRef([]);
  const toastTimer = useRef(null);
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

  // ---- Toasts about money and results: never over the lock screen or while the app is away ----

  const canShowNow = () => !hiddenRef.current && AppState.currentState === 'active';

  const showPending = useCallback(() => {
    if (toastTimer.current || !canShowNow()) return;
    const step = () => {
      toastTimer.current = null;
      if (!canShowNow()) return;
      const next = pendingToasts.current.shift();
      if (!next) return;
      if (next.isWin) haptic.success();
      showToast(next.kind, next.text);
      if (pendingToasts.current.length > 0) toastTimer.current = setTimeout(step, TOAST_GAP_MS);
    };
    step();
  }, [showToast]);

  const notify = useCallback(
    (toast) => {
      pendingToasts.current.push(toast);
      showPending();
    },
    [showPending]
  );

  useEffect(() => {
    hiddenRef.current = isHidden;
    if (!isHidden) showPending();
  }, [isHidden, showPending]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // ---- Reading ----

  const toPhoneClock = useCallback((list) => list.map((g) => shiftGroupTimes(g, offsetRef.current)), []);

  /** Updates the clock offset from a get_my_group_bets answer and returns the rows on the phone's clock. */
  const readMine = useCallback(async () => {
    const sentAt = Date.now();
    const rows = await api.fetchMyGroupBets(supabase);
    const measured = measureClockOffset(serverNowOf(rows), sentAt, Date.now());
    offsetRef.current = nextClockOffset(offsetRef.current, measured);
    return toPhoneClock(rows);
  }, [toPhoneClock]);

  // A set tapped while a read was on its way is newer than what the read brought: keep it.
  const keepMarks = useCallback((list, prev, seqAtStart) => {
    const mark = markRef.current;
    if (!mark || (!setsInFlight.current && markSeq.current === seqAtStart)) return list;
    const local = prev.find((g) => g.id === mark.groupId);
    if (!local) return list;
    const sets = local.myDays[mark.dayIndex];
    return list.map((g) => (g.id === mark.groupId && g.status === 'running' ? withDay(g, mark.dayIndex, sets) : g));
  }, []);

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

  /** Settles decided groups whose money has not moved yet, all at once. True if any call went through. */
  const syncDecided = useCallback(
    async (list) => {
      const now = Date.now();
      const toSync = groupsToSync(list, now, {
        settledIds: settledIds.current,
        lastTryAt: lastSyncAt.current,
        minGapMs: RETRY_MS / 2,
      });
      if (toSync.length === 0) return false;
      const results = await Promise.all(
        toSync.map(async (g) => {
          lastSyncAt.current.set(g.id, now);
          try {
            const res = await api.syncGroupBet(supabase, g.id);
            if (res?.status === 'finished' || res?.status === 'cancelled') settledIds.current.add(g.id);
            if (res?.newBalance !== null && res?.newBalance !== undefined) applyProfilePatch({ balance: res.newBalance });
            return true;
          } catch {
            // tried again on a later load; the screen says the money is on its way
            return false;
          }
        })
      );
      return results.some(Boolean);
    },
    [applyProfilePatch]
  );

  // One read at a time. A call made while one runs makes it read once more when it is done
  // (so a create or join never sees data from before it) and resolves after that second read.
  // scope 'mine' reads my groups and the board; 'all' also the open groups.
  const load = useCallback(
    async (scope) => {
      if (!userId) return undefined;
      const wanted = scope === 'mine' ? 'mine' : 'all';
      if (loadingRef.current) {
        againRef.current = againRef.current === 'all' || wanted === 'all' ? 'all' : 'mine';
        return loadingRef.current;
      }
      const run = async (what) => {
        setStatus((s) => (s === 'ready' ? s : 'loading'));
        try {
          const seqAtStart = markSeq.current;
          const [list, openList] = await Promise.all([readMine(), what === 'all' ? api.listOpenGroupBets(supabase) : null]);
          // The data goes on screen first; settling money comes after, without blocking it.
          setGroups((prev) => keepMarks(list, prev, seqAtStart));
          if (openList) setOpen(toPhoneClock(openList));
          setClock(Date.now());
          setStatus('ready');
          // The board on screen: my active group, else the group I am out of, else the last result.
          const at = Date.now();
          const focus = activeGroup(list, at) ?? outGroups(list, at)[0] ?? latestResult(list, at);
          const boardRead = loadMembers(focus?.id ?? null);

          let latest = list;
          const synced = await syncDecided(list);
          if (synced) {
            try {
              latest = await readMine();
              setGroups((prev) => keepMarks(latest, prev, seqAtStart));
              setClock(Date.now());
            } catch {
              // the next read shows it
            }
          }
          // Tell the person what happened to their groups since the last read.
          const known = knownRef.current ? new Map(knownRef.current.map((g) => [g.id, g])) : null;
          let hasNews = false;
          if (known) {
            for (const g of latest) {
              const notice = groupNotice(known.get(g.id), g, settledIds.current);
              if (notice) {
                notify(noticeToast(tRef.current, notice));
                if (notice.kind !== 'started') hasNews = true;
              }
            }
          }
          knownRef.current = latest;
          // A payout or a refund changes the balance, a win also the XP.
          if (synced || hasNews) refreshProfile();
          await boardRead;
        } catch (error) {
          // No toast: this also runs in the background at start; the Groups tab shows the error.
          setLoadError(error);
          setStatus('error');
        }
      };
      loadingRef.current = (async () => {
        let next = wanted;
        while (next) {
          againRef.current = null;
          // eslint-disable-next-line no-await-in-loop -- reads run one after another on purpose
          await run(next);
          next = againRef.current;
        }
      })().finally(() => {
        loadingRef.current = null;
      });
      return loadingRef.current;
    },
    [userId, readMine, keepMarks, toPhoneClock, loadMembers, syncDecided, notify, refreshProfile]
  );

  const reloadMine = useCallback(() => load('mine'), [load]);
  const reloadAll = useCallback(() => load('all'), [load]);

  /** Only the open groups (the list on the tab while I am not playing). */
  const reloadOpen = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await api.listOpenGroupBets(supabase);
      setOpen(toPhoneClock(list));
    } catch {
      // the list stays as it was until the next read
    }
  }, [userId, toPhoneClock]);

  useEffect(() => {
    if (!userId) {
      setGroups([]);
      setOpen([]);
      setMembers({ groupId: null, list: [] });
      setStatus('idle');
      knownRef.current = null;
      pendingToasts.current = [];
      return;
    }
    load('all');
  }, [userId, load]);

  // Coming back to the app: the group may have started, ended or moved to the next day.
  useEffect(() => {
    let resumeTimer = null;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      load('all');
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(showPending, RESUME_SETTLE_MS);
    });
    return () => {
      clearTimeout(resumeTimer);
      sub.remove();
    };
  }, [load, showPending]);

  // My active group is the main one; a running group I am out of and decided groups come below.
  const mine = useMemo(() => activeGroup(groups, clock), [groups, clock]);
  const left = useMemo(() => outGroups(groups, clock), [groups, clock]);

  // Re-read at the next boundary: my group's recruitment closing, a new day, the end of the bet,
  // or the end of a bet I am out of (its result and payout to the others).
  useEffect(() => {
    const now = Date.now();
    const watched = [...(mine ? [{ g: mine, isOut: false }] : []), ...left.map((g) => ({ g, isOut: true }))];
    if (watched.length === 0) return undefined;
    // A group past its time is waiting for the server: ask again soon. Otherwise wake at the nearest boundary.
    const isOverdue = watched.some(({ g }) => needsSync(g, now));
    const next = Math.min(...watched.map(({ g, isOut }) => nextBoundary(g, now, { isOut }) ?? Infinity));
    const wait = isOverdue ? RETRY_MS : Math.min(MAX_TIMER_MS, Math.max(0, next - now + BOUNDARY_SLACK_MS));
    const id = setTimeout(() => {
      setClock(Date.now());
      load('mine');
    }, wait);
    return () => clearTimeout(id);
  }, [mine, left, clock, load]);

  // ---- Local notifications: recruitment closing, 3 hours left in a day, the end of the bet ----

  // Asked when a group is created or joined, if not decided yet; a "no" does not stop anything.
  const askNotifications = useCallback(() => {
    setTimeout(() => {
      askGroupNotificationPermission(tRef.current('groupBet.notify.channel'))
        .then((granted) => granted && setPermissionTick((n) => n + 1))
        .catch(() => {});
    }, PERMISSION_DELAY_MS);
  }, []);

  // Planned again after every read and every set. Only once the groups have been read: an empty
  // or failed read must not cancel what is scheduled.
  useEffect(() => {
    if (!userId || status !== 'ready') return undefined;
    const id = setTimeout(() => {
      const tr = tRef.current;
      const items = planGroupNotifications(groups, Date.now()).map((item) => ({
        ...item,
        ...groupNotificationContent(tr, item),
        data: groupNotificationData(item),
      }));
      applyGroupNotifications(items, tr('groupBet.notify.channel')).catch(() => {});
    }, NOTIFY_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [userId, status, groups, permissionTick, t]);

  // Signing out unmounts the signed-in app: this account's group notifications stop.
  useEffect(() => () => {
    cancelGroupNotifications().catch(() => {});
  }, []);

  // ---- Create and join: errors go back to the sheet (a toast would be hidden under it) ----

  const failure = useCallback(
    (error) => {
      haptic.error();
      const code = groupErrorCode(error) ?? error?.code ?? null;
      if (code === 'insufficient_balance') refreshProfile();
      return { ok: false, code, message: groupMessageFor(tRef.current, error) };
    },
    [refreshProfile]
  );

  const create = useCallback(
    async ({ joinHours, name }) => {
      setBusy(true);
      try {
        const res = await api.createGroupBet(supabase, { joinHours, name: String(name ?? '').trim() });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('groupBet.created', { code: res.inviteCode ?? '' }));
        await load('all');
        askNotifications();
        return { ok: true };
      } catch (error) {
        return failure(error);
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, showToast, load, failure, askNotifications]
  );

  const join = useCallback(
    async ({ code, name }) => {
      setBusy(true);
      try {
        const res = await api.joinGroupBet(supabase, { code: normalizeInviteCode(code), name: String(name ?? '').trim() });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('groupBet.joined'));
        await load('all');
        askNotifications();
        return { ok: true };
      } catch (error) {
        const res = failure(error);
        // The list may be out of date (closed or full group): read it again.
        if (res.code === 'recruitment_closed' || res.code === 'group_full' || res.code === 'already_in_group_bet') load('all');
        return res;
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, showToast, load, failure, askNotifications]
  );

  // ---- Today's sets ----

  const today = useMemo(() => (mine?.status === 'running' ? currentGroupDay(mine.startsAt, clock) : null), [mine, clock]);
  const todaySets = mine && today ? mine.myDays[today.index] ?? 0 : 0;
  const myStatus = useMemo(() => (mine ? myEffectiveStatus(mine, clock) : null), [mine, clock]);
  const canLogSets = Boolean(mine && today && myStatus === 'active' && groupPhase(mine, clock) === 'running');

  // As in the weekly bet: a tap is shown at once; while a request is on its way the newest value
  // is queued and sent right after. The server counts at most one more set per call, so a rise is
  // sent one set at a time. Resolves once the server has answered: {ok: true, saved} or
  // {ok: false, error}; a call queued behind a request gets that request's outcome.
  const setTodaySets = useCallback(
    async (sets) => {
      if (!mine || !today) return { ok: false, error: null };
      const groupId = mine.id;
      const dayIndex = today.index;
      const target = clampSets(sets);
      markRef.current = { groupId, dayIndex };
      markSeq.current += 1;
      setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, dayIndex, target) : g)));
      haptic.light();
      queuedSets.current = target;
      if (setsInFlight.current) return setsInFlight.current;
      const before = clampSets(mine.myDays[dayIndex]);
      const wasDone = before >= SETS_PER_DAY;
      const send = async () => {
        let confirmed = before;
        try {
          let saved = null;
          while (queuedSets.current !== null) {
            const goal = queuedSets.current;
            const value = nextSetsStep(goal, confirmed);
            if (value === goal) queuedSets.current = null;
            // eslint-disable-next-line no-await-in-loop -- one step after another, the server allows +1 per call
            saved = await api.logGroupSets(supabase, { groupId, sets: value });
            const done = saved ? clampSets(saved.sets_done) : value;
            confirmed = done;
            // The server kept another number (a new day began, or it refused the step): stop here.
            if (done !== value) queuedSets.current = null;
          }
          markSeq.current += 1;
          if (saved) {
            const index = Number.isInteger(saved.day_index) ? saved.day_index : dayIndex;
            setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, index, confirmed) : g)));
          }
          if (Boolean(saved?.completed) !== wasDone) loadMembers(groupId);
          if (saved?.completed && !wasDone) {
            haptic.success();
            showToast('success', tRef.current('groupBet.dayDone'));
          }
          return { ok: true, saved };
        } catch (error) {
          queuedSets.current = null;
          markSeq.current += 1;
          // Back to what the server has (steps that went through stay).
          setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, dayIndex, confirmed) : g)));
          reportGroupError(error);
          const code = groupErrorCode(error);
          if (code === 'participant_out' || code === 'group_not_running' || code === 'not_a_member') load('mine');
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

  const isSettled = useCallback((group) => isGroupSettled(group, settledIds.current), []);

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
      isSettled,
      open,
      members: members.groupId === focusId ? members.list : [],
      reload: reloadAll,
      reloadMine,
      reloadOpen,
      create,
      join,
      setTodaySets,
    };
  }, [status, loadError, t, busy, clock, groups, mine, left, myStatus, today, todaySets, canLogSets, isSettled, open, members,
    reloadAll, reloadMine, reloadOpen, create, join, setTodaySets]);

  return <GroupBetContext.Provider value={value}>{children}</GroupBetContext.Provider>;
}

export function useGroupBet() {
  const ctx = useContext(GroupBetContext);
  if (!ctx) throw new Error('useGroupBet must be used inside GroupBetProvider');
  return ctx;
}
