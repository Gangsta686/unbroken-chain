// Group bet: my groups, the open groups anyone can join, and the members of the group on screen.
// Fees, payouts, closing recruitment and who is out are decided by server RPCs; the app asks the
// server to settle a decided group (sync_group_bet) while my money for it has not moved yet.
//
// Times: the server sends its clock (server_now) with my groups. The difference to the phone's
// clock is measured on every read, and all group times are moved to the phone's clock, so every
// countdown and the day of the bet match the server even when the phone's clock is off.
//
// Test groups (admins only) do not count against the one-group rule: a person may play in a
// regular and a test group at once. One of them is the main group on the tab (`mine`: the one the
// person picked, else the test group); sets are always saved for a named group, never "the current
// one", so a group that changes under the camera cannot get someone else's set.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../../lib/supabase';
import * as api from '../../lib/api';
import { ENTRY_FEE, SETS_PER_DAY } from '../../lib/challengeUtils';
import {
  TEST_GROUP,
  TEST_JOIN_HOURS,
  activeGroup,
  activeGroups,
  groupErrorCode,
  groupNotice,
  groupPhase,
  groupToday,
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
import { applyGroupNotifications, askGroupNotificationPermission } from '../../lib/notifications';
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

/**
 * Group texts first (they differ from the weekly bet's), then the app's usual messages.
 * `fee`: the entry fee the message is about (a test group's is 10 ₽).
 */
export function groupMessageFor(t, error, fee = ENTRY_FEE) {
  const code = groupErrorCode(error) ?? error?.code;
  const key = `groupBet.errors.${code}`;
  const text = t(key, { fee: rub(fee) });
  return text === key ? messageFor(t, error) : text;
}

/** The toast for a groupNotice: money is "paid" only once the server has settled it. A test group gives no XP. */
function noticeToast(t, notice, group) {
  if (notice.kind === 'started') return { kind: 'success', text: t('groupBet.startedToast') };
  if (notice.kind === 'cancelled') {
    return { kind: 'info', text: t(notice.settled ? 'groupBet.cancelledToast' : 'groupBet.cancelledPendingToast', { fee: rub(notice.amount) }) };
  }
  if (notice.kind === 'won') {
    const amount = rub(notice.amount);
    return notice.settled
      ? { kind: 'success', text: t(group?.isTest ? 'groupBet.wonToastNoXp' : 'groupBet.wonToast', { amount }), isWin: true }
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

/** Today of a running group and whether its sets can be logged now (I am in, the day is on). */
function taskState(group, now) {
  const today = group?.status === 'running' ? groupToday(group, now) : null;
  const canLog = Boolean(today && myEffectiveStatus(group, now) === 'active' && groupPhase(group, now) === 'running');
  return { today, canLog, todaySets: today ? group.myDays[today.index] ?? 0 : 0 };
}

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
  const [isAdmin, setAdmin] = useState(false);
  const [selectedId, setSelectedId] = useState(null); // the main group the person picked (null: the default)
  const selectedRef = useRef(null);
  const groupsRef = useRef(groups);
  const mineRef = useRef(null); // the main group, for a set saved without naming a group
  const wantedMembers = useRef(null); // the group whose board was asked for last
  const loadingRef = useRef(null);
  const againRef = useRef(null); // null | 'mine' | 'all': another read asked for while one runs
  const knownRef = useRef(null); // my groups as of the last notices (null before the first read)
  const lastSyncAt = useRef(new Map());
  const settledIds = useRef(new Set());
  const offsetRef = useRef(0); // server clock minus phone clock, ms
  const flights = useRef(new Map()); // groupId -> {queued, promise}: a set request on its way, per group
  const marks = useRef(new Map()); // groupId -> dayIndex of the last set tapped in that group
  const markSeq = useRef(0); // grows with every set tap and every answer to one
  const hiddenRef = useRef(isHidden);
  const pendingToasts = useRef([]);
  const toastTimer = useRef(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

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
    if (marks.current.size === 0 || (flights.current.size === 0 && markSeq.current === seqAtStart)) return list;
    return list.map((g) => {
      const dayIndex = marks.current.get(g.id);
      if (dayIndex === undefined || g.status !== 'running') return g;
      const local = prev.find((p) => p.id === g.id);
      return local ? withDay(g, dayIndex, local.myDays[dayIndex]) : g;
    });
  }, []);

  // The board of one group at a time: an answer for a group no longer on screen is dropped.
  const loadMembers = useCallback(async (groupId) => {
    wantedMembers.current = groupId ?? null;
    if (!groupId) {
      setMembers({ groupId: null, list: [] });
      return;
    }
    try {
      const list = await api.fetchGroupBetMembers(supabase, groupId);
      if (wantedMembers.current === groupId) setMembers({ groupId, list: sortMembers(list) });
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
          // The board on screen: my main group, else the group I am out of, else the last result.
          const at = Date.now();
          const focus = activeGroup(list, at, selectedRef.current) ?? outGroups(list, at)[0] ?? latestResult(list, at);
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
                notify(noticeToast(tRef.current, notice, g));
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
    selectedRef.current = null;
    setSelectedId(null);
    if (!userId) {
      setGroups([]);
      setOpen([]);
      setMembers({ groupId: null, list: [] });
      setStatus('idle');
      setAdmin(false);
      knownRef.current = null;
      pendingToasts.current = [];
      return;
    }
    load('all');
  }, [userId, load]);

  // Admins may open test groups. Asked once per sign-in; an error means "not an admin". The
  // previous account's answer never carries over to the next one.
  useEffect(() => {
    setAdmin(false);
    if (!userId) return undefined;
    let isCurrent = true;
    api
      .fetchIsAdmin(supabase, userId)
      .then((value) => isCurrent && setAdmin(value))
      .catch(() => isCurrent && setAdmin(false));
    return () => {
      isCurrent = false;
    };
  }, [userId]);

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

  // The groups I play in (a test group first); the main one is the one picked, else the first.
  // A running group I am out of and decided groups come below.
  const actives = useMemo(() => activeGroups(groups, clock), [groups, clock]);
  const mine = useMemo(() => actives.find((g) => g.id === selectedId) ?? actives[0] ?? null, [actives, selectedId]);
  const left = useMemo(() => outGroups(groups, clock), [groups, clock]);
  useEffect(() => {
    mineRef.current = mine;
  }, [mine]);

  /**
   * Shows another group I play in as the main one (with its board). Also called for a tapped
   * notification, maybe before my groups are read: the pick is kept, and the first read uses it.
   */
  const selectGroup = useCallback(
    (groupId) => {
      selectedRef.current = groupId ?? null;
      setSelectedId(groupId ?? null);
      if (groupId && activeGroups(groupsRef.current, Date.now()).some((g) => g.id === groupId)) loadMembers(groupId);
    },
    [loadMembers]
  );

  // Re-read at the next boundary: recruitment closing, a new day or the end of a bet in any group I
  // play in, or the end of a bet I am out of (its result and payout to the others).
  useEffect(() => {
    const now = Date.now();
    const watched = [...actives.map((g) => ({ g, isOut: false })), ...left.map((g) => ({ g, isOut: true }))];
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
  }, [actives, left, clock, load]);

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

  // ---- Create and join: errors go back to the sheet (a toast would be hidden under it) ----

  const failure = useCallback(
    (error, fee = ENTRY_FEE) => {
      haptic.error();
      const code = groupErrorCode(error) ?? error?.code ?? null;
      if (code === 'insufficient_balance') refreshProfile();
      return { ok: false, code, message: groupMessageFor(tRef.current, error, fee) };
    },
    [refreshProfile]
  );

  // A new group becomes the main one on the tab (also next to a group of the other kind).
  const showNew = useCallback((groupId) => {
    if (!groupId) return;
    selectedRef.current = groupId;
    setSelectedId(groupId);
  }, []);

  // joinHours TEST_JOIN_HOURS opens a test group (the server lets only admins do it).
  const create = useCallback(
    async ({ joinHours, name }) => {
      setBusy(true);
      try {
        const res = await api.createGroupBet(supabase, { joinHours, name: String(name ?? '').trim() });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('groupBet.created', { code: res.inviteCode ?? '' }));
        showNew(res.groupId);
        await load('all');
        askNotifications();
        return { ok: true };
      } catch (error) {
        return failure(error, joinHours === TEST_JOIN_HOURS ? TEST_GROUP.entryFee : ENTRY_FEE);
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, showToast, showNew, load, failure, askNotifications]
  );

  // `fee`: what the join sheet found for this code (for the "not enough money" text).
  const join = useCallback(
    async ({ code, name, fee = ENTRY_FEE }) => {
      setBusy(true);
      try {
        const res = await api.joinGroupBet(supabase, { code: normalizeInviteCode(code), name: String(name ?? '').trim() });
        if (res.newBalance !== null) applyProfilePatch({ balance: res.newBalance });
        haptic.success();
        showToast('success', tRef.current('groupBet.joined'));
        showNew(res.groupId);
        await load('all');
        askNotifications();
        return { ok: true };
      } catch (error) {
        const res = failure(error, fee);
        // The list may be out of date (closed or full group): read it again.
        if (res.code === 'recruitment_closed' || res.code === 'group_full' || res.code === 'already_in_group_bet') load('all');
        return res;
      } finally {
        setBusy(false);
      }
    },
    [applyProfilePatch, showToast, showNew, load, failure, askNotifications]
  );

  // ---- Today's sets ----

  const mineTask = useMemo(() => taskState(mine, clock), [mine, clock]);
  const { today, todaySets, canLog: canLogSets } = mineTask;
  const myStatus = useMemo(() => (mine ? myEffectiveStatus(mine, clock) : null), [mine, clock]);

  // As in the weekly bet: a tap is shown at once; while a request is on its way the newest value
  // is queued and sent right after. The server counts at most one more set per call, so a rise is
  // sent one set at a time. Resolves once the server has answered: {ok: true, saved} or
  // {ok: false, error}; a call queued behind a request gets that request's outcome.
  // For a named group (`groupId`; without one, the main group), with its own queue: two groups
  // never mix their sets.
  const setTodaySets = useCallback(
    async (sets, forGroupId) => {
      const groupId = forGroupId ?? mineRef.current?.id ?? null;
      const group = groupsRef.current.find((g) => g.id === groupId) ?? null;
      const { today: day, canLog } = taskState(group, Date.now());
      if (!group || !day || !canLog) return { ok: false, error: null };
      const dayIndex = day.index;
      const target = clampSets(sets);
      marks.current.set(groupId, dayIndex);
      markSeq.current += 1;
      setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, dayIndex, target) : g)));
      haptic.light();
      const waiting = flights.current.get(groupId);
      if (waiting) {
        waiting.queued = target;
        return waiting.promise;
      }
      const flight = { queued: target, promise: null };
      const before = clampSets(group.myDays[dayIndex]);
      const wasDone = before >= SETS_PER_DAY;
      const send = async () => {
        let confirmed = before;
        try {
          let saved = null;
          while (flight.queued !== null) {
            const goal = flight.queued;
            const value = nextSetsStep(goal, confirmed);
            if (value === goal) flight.queued = null;
            // eslint-disable-next-line no-await-in-loop -- one step after another, the server allows +1 per call
            saved = await api.logGroupSets(supabase, { groupId, sets: value });
            const done = saved ? clampSets(saved.sets_done) : value;
            confirmed = done;
            // The server kept another number (a new day began, or it refused the step): stop here.
            if (done !== value) flight.queued = null;
          }
          markSeq.current += 1;
          if (saved) {
            const index = Number.isInteger(saved.day_index) ? saved.day_index : dayIndex;
            setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, index, confirmed) : g)));
          }
          // The board shows one group: re-read it only if it is this group's.
          if (Boolean(saved?.completed) !== wasDone && wantedMembers.current === groupId) loadMembers(groupId);
          if (saved?.completed && !wasDone) {
            haptic.success();
            showToast('success', tRef.current('groupBet.dayDone'));
          }
          return { ok: true, saved };
        } catch (error) {
          flight.queued = null;
          markSeq.current += 1;
          // Back to what the server has (steps that went through stay).
          setGroups((list) => list.map((g) => (g.id === groupId ? withDay(g, dayIndex, confirmed) : g)));
          reportGroupError(error);
          const code = groupErrorCode(error);
          if (code === 'participant_out' || code === 'group_not_running' || code === 'not_a_member') load('mine');
          return { ok: false, error };
        } finally {
          flights.current.delete(groupId);
        }
      };
      // Started on the next microtask, so the request is registered before it can finish.
      flight.promise = Promise.resolve().then(send);
      flights.current.set(groupId, flight);
      return flight.promise;
    },
    [showToast, reportGroupError, loadMembers, load]
  );

  /** Today's task of one group (the camera saves into the group it was opened for). */
  const taskFor = useCallback(
    (groupId) => {
      const group = groups.find((g) => g.id === groupId) ?? null;
      return { group, ...taskState(group, clock), setTodaySets: (sets) => setTodaySets(sets, groupId) };
    },
    [groups, clock, setTodaySets]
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
      isAdmin,
      actives,
      mine,
      // Other groups I play in (a regular one next to a test one), shown under the main group.
      others: actives.filter((g) => g.id !== mine?.id),
      selectGroup,
      phase: mine ? groupPhase(mine, clock) : null,
      myStatus,
      today,
      todaySets,
      canLogSets,
      taskFor,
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
  }, [status, loadError, t, busy, clock, groups, isAdmin, actives, mine, selectGroup, left, myStatus, today, todaySets, canLogSets,
    taskFor, isSettled, open, members, reloadAll, reloadMine, reloadOpen, create, join, setTodaySets]);

  return <GroupBetContext.Provider value={value}>{children}</GroupBetContext.Provider>;
}

export function useGroupBet() {
  const ctx = useContext(GroupBetContext);
  if (!ctx) throw new Error('useGroupBet must be used inside GroupBetProvider');
  return ctx;
}
