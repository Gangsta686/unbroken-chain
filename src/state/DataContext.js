// Profile, habits and habit checks of the signed-in user.
// Habits live on the device; checks, XP and balance live on the server.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getCalendars } from 'expo-localization';
import { supabase } from '../../lib/supabase';
import * as api from '../../lib/api';
import { addDays, calculateStreak, longestStreak } from '../../lib/streak';
import { completedDayKeys, createHabit, dayProgress, reviveHabit } from '../../lib/habits';
import { levelFromXP } from '../../lib/xp';
import { loadJson, saveJson, storageKeys } from '../../lib/storage';
import { haptic } from '../../lib/haptics';
import { useSession } from './SessionContext';
import { useToast } from './ToastContext';
import { useTodayKey } from '../hooks/useTodayKey';
import { cancelAllFor, cancelFor, replaceFor, rescheduleAll, scheduleFor } from './reminders';
import { messageFor } from './errorMessage';

const DataContext = createContext(null);
const HISTORY_DAYS = 120;
const CELEBRATE_WINDOW_MS = 5000;

const deviceTimezone = () => {
  try {
    return getCalendars()?.[0]?.timeZone ?? 'UTC';
  } catch {
    return 'UTC';
  }
};

const sameCheck = (habitId, dateKey) => (c) => c.habit_id === habitId && c.done_date === dateKey;
const withoutCheck = (list, habitId, dateKey) => list.filter((c) => !sameCheck(habitId, dateKey)(c));

export function DataProvider({ children }) {
  const { user, t, language } = useSession();
  const { showToast } = useToast();
  const todayKey = useTodayKey();
  const userId = user?.id ?? null;

  const [profile, setProfile] = useState(null);
  const [habits, setHabits] = useState([]);
  const [completions, setCompletions] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const pending = useRef(new Set());
  const lastToggleAt = useRef(0);
  // Keep the latest translator in a ref so changing the language does not re-create loaders.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const reportError = useCallback(
    (error) => {
      showToast('error', messageFor(tRef.current, error));
      haptic.error();
    },
    [showToast]
  );

  const load = useCallback(async () => {
    if (!userId) return;
    setStatus('loading');
    try {
      const storedHabits = await loadJson(storageKeys.habits(userId), []);
      setHabits((Array.isArray(storedHabits) ? storedHabits : []).map(reviveHabit).filter(Boolean));
      const [nextProfile, rows] = await Promise.all([
        api.ensureProfile(supabase, {
          userId,
          displayName: user?.user_metadata?.display_name ?? '',
          language,
          timezone: deviceTimezone(),
        }),
        api.fetchCompletions(supabase, userId, addDays(todayKey, -HISTORY_DAYS)),
      ]);
      setProfile(nextProfile);
      // A check that is still on its way to the server must not be wiped by this reload.
      if (pending.current.size === 0) setCompletions(rows ?? []);
      setStatus('ready');
    } catch (error) {
      setStatus('error');
      reportError(error);
    }
  }, [userId, user, language, todayKey, reportError]);

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setHabits([]);
      setCompletions([]);
      setStatus('idle');
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on user change or a new day only
  }, [userId, todayKey]);

  /** Re-reads balance/XP, e.g. after returning from a payment page. */
  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    try {
      const fresh = await api.fetchProfile(supabase, userId);
      if (fresh) setProfile(fresh);
    } catch {
      // stale numbers are fine until the next full reload
    }
  }, [userId]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshProfile();
    });
    return () => sub.remove();
  }, [refreshProfile]);

  const persistHabits = useCallback(
    (next) => {
      setHabits(next);
      if (userId) saveJson(storageKeys.habits(userId), next);
    },
    [userId]
  );

  const applyProfilePatch = useCallback((patch) => {
    setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const toggleHabit = useCallback(
    async (habit, dateKey) => {
      const key = `${habit.id}|${dateKey}`;
      if (pending.current.has(key)) return null;
      pending.current.add(key);
      lastToggleAt.current = Date.now();
      const original = completions.find(sameCheck(habit.id, dateKey)) ?? null;
      const optimistic = {
        habit_id: habit.id,
        habit_title: habit.title,
        habit_category: habit.category,
        done_date: dateKey,
        status: 'done',
        xp_awarded: 0,
        created_at: new Date().toISOString(),
      };
      setCompletions((prev) => (original ? withoutCheck(prev, habit.id, dateKey) : [...withoutCheck(prev, habit.id, dateKey), optimistic]));
      haptic.light();
      try {
        const res = original
          ? await api.uncompleteHabit(supabase, { habitId: habit.id, dateKey })
          : await api.completeHabit(supabase, { habit, dateKey });
        if (res) applyProfilePatch({ xp: res.total_xp, level: res.new_level, current_streak: res.current_streak });
        if (!original && res) {
          setCompletions((prev) =>
            prev.map((c) => (sameCheck(habit.id, dateKey)(c) ? { ...c, xp_awarded: res.xp_awarded } : c))
          );
        }
        return { ok: true, done: !original, xp: res?.xp_awarded ?? 0 };
      } catch (error) {
        lastToggleAt.current = 0;
        setCompletions((prev) => (original ? [...withoutCheck(prev, habit.id, dateKey), original] : withoutCheck(prev, habit.id, dateKey)));
        reportError(error);
        return { ok: false };
      } finally {
        pending.current.delete(key);
      }
    },
    [completions, applyProfilePatch, reportError]
  );

  const remindersOn = profile?.notifications_enabled !== false;
  const warnIfDenied = useCallback(
    (granted) => {
      if (granted === false) showToast('info', tRef.current('profile.remindersDenied'));
    },
    [showToast]
  );

  const addHabit = useCallback(
    async (input) => {
      if (status !== 'ready') return { ok: false, error: 'not_ready' };
      const result = createHabit(input);
      if (!result.ok) return result;
      persistHabits([...habits, result.habit]);
      haptic.medium();
      if (result.habit.reminder && remindersOn) {
        scheduleFor(userId, result.habit, tRef.current).then(warnIfDenied, () => {});
      }
      return result;
    },
    [status, habits, persistHabits, remindersOn, userId, warnIfDenied]
  );

  const removeHabit = useCallback(
    (habitId) => {
      persistHabits(habits.filter((h) => h.id !== habitId));
      cancelFor(userId, habitId).catch(() => {});
    },
    [habits, persistHabits, userId]
  );

  const setHabitReminder = useCallback(
    async (habitId, reminder) => {
      const next = habits.map((h) => (h.id === habitId ? reviveHabit({ ...h, reminder }) : h));
      persistHabits(next);
      const habit = next.find((h) => h.id === habitId);
      if (!habit) return;
      const task = habit.reminder && remindersOn ? replaceFor(userId, habit, tRef.current) : cancelFor(userId, habitId);
      task.then(warnIfDenied, () => {});
    },
    [habits, persistHabits, userId, remindersOn, warnIfDenied]
  );

  const updateProfileFields = useCallback(
    async (patch) => {
      let next;
      try {
        next = await api.updateProfile(supabase, userId, patch);
        setProfile(next);
      } catch (error) {
        reportError(error);
        return false;
      }
      if ('notifications_enabled' in patch) {
        // The setting is saved; reminder scheduling problems are reported on their own.
        try {
          if (patch.notifications_enabled) warnIfDenied(await rescheduleAll(userId, habits, tRef.current));
          else await cancelAllFor(userId);
        } catch {
          showToast('error', tRef.current('common.errorGeneric'));
        }
      }
      return true;
    },
    [userId, habits, reportError, warnIfDenied, showToast]
  );

  /** Called before signing out so this account's reminders stop firing on the device. */
  const cancelAllReminders = useCallback(() => (userId ? cancelAllFor(userId).catch(() => {}) : Promise.resolve()), [userId]);

  const derived = useMemo(() => {
    const completeKeys = completedDayKeys({ habits, completions });
    return {
      completeKeys,
      today: dayProgress({ habits, completions, dateKey: todayKey }),
      chain: calculateStreak(completeKeys, todayKey, 0),
      bestChain: longestStreak(completeKeys, 0),
      levelInfo: levelFromXP(profile?.xp ?? 0),
    };
  }, [habits, completions, todayKey, profile]);

  // "The day counts by itself": celebrate when the user's own check closes the day.
  const dayWatch = useRef({ key: todayKey, complete: null });
  useEffect(() => {
    const now = derived.today.isComplete;
    const prev = dayWatch.current;
    const recentToggle = Date.now() - lastToggleAt.current < CELEBRATE_WINDOW_MS;
    if (prev.key === todayKey && prev.complete === false && now && recentToggle) {
      haptic.success();
      showToast('success', tRef.current('today.dayCounted', { count: derived.chain.current }));
    }
    dayWatch.current = { key: todayKey, complete: now };
  }, [derived.today.isComplete, derived.chain, todayKey, showToast]);

  const value = useMemo(
    () => ({
      status,
      profile,
      habits,
      completions,
      todayKey,
      ...derived,
      reload: load,
      refreshProfile,
      toggleHabit,
      addHabit,
      removeHabit,
      setHabitReminder,
      updateProfileFields,
      applyProfilePatch,
      cancelAllReminders,
      reportError,
    }),
    [status, profile, habits, completions, todayKey, derived, load, refreshProfile, toggleHabit, addHabit, removeHabit,
      setHabitReminder, updateProfileFields, applyProfilePatch, cancelAllReminders, reportError]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}
