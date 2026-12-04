'use strict';

/**
 * Habits and the "day counts by itself" rule:
 * a day is complete when every habit scheduled for it is done.
 * Habits on a "3 times a week" plan are flexible and never block a day.
 */

const { isDateKey, toDateKey, uniqueSortedKeys, addDays } = require('./streak');

const CATEGORY_IDS = Object.freeze(['health', 'sport', 'focus', 'sleep']);
const FREQUENCY_IDS = Object.freeze(['daily', 'weekdays', 'threePerWeek']);
const PRIORITY_IDS = Object.freeze(['low', 'medium', 'high']);
const TITLE_MAX_LENGTH = 80;
const THREE_PER_WEEK_TARGET = 3;

const CATEGORY_ALIASES = Object.freeze({
  здоровье: 'health',
  спорт: 'sport',
  фокус: 'focus',
  сон: 'sleep',
});
const FREQUENCY_ALIASES = Object.freeze({
  ежедневно: 'daily',
  'каждый день': 'daily',
  будни: 'weekdays',
  'по будням': 'weekdays',
  '3 раза в неделю': 'threePerWeek',
});
const PRIORITY_ALIASES = Object.freeze({
  низкий: 'low',
  средний: 'medium',
  высокий: 'high',
});

function normalizeFrom(ids, aliases, fallback, value) {
  const raw = String(value ?? '').trim();
  if (ids.includes(raw)) return raw;
  const lower = raw.toLowerCase();
  return aliases[lower] ?? fallback;
}

const normalizeCategoryKey = (v) => normalizeFrom(CATEGORY_IDS, CATEGORY_ALIASES, 'health', v);
const normalizeFrequencyKey = (v) => normalizeFrom(FREQUENCY_IDS, FREQUENCY_ALIASES, 'daily', v);
const normalizePriorityKey = (v) => normalizeFrom(PRIORITY_IDS, PRIORITY_ALIASES, 'medium', v);

function normalizeReminder(reminder) {
  if (!reminder || !reminder.enabled) return null;
  const hour = Math.floor(Number(reminder.hour));
  const minute = Math.floor(Number(reminder.minute));
  if (!(hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59)) return null;
  return Object.freeze({ enabled: true, hour, minute });
}

const defaultId = () => `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * @param {{title:string, category?:string, frequency?:string, priority?:string, reminder?:object}} input
 * @param {{now?: Date, makeId?: () => string}} [deps]
 * @returns {{ok:true, habit:object} | {ok:false, error:'title_required'|'title_too_long'}}
 */
function createHabit(input, deps = {}) {
  const title = String(input?.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return { ok: false, error: 'title_required' };
  if (title.length > TITLE_MAX_LENGTH) return { ok: false, error: 'title_too_long' };
  const now = deps.now ?? new Date();
  const makeId = deps.makeId ?? defaultId;
  return {
    ok: true,
    habit: Object.freeze({
      id: makeId(),
      title,
      category: normalizeCategoryKey(input.category),
      frequency: normalizeFrequencyKey(input.frequency),
      priority: normalizePriorityKey(input.priority),
      reminder: normalizeReminder(input.reminder),
      createdAt: toDateKey(now),
    }),
  };
}

/** Restores a habit read from storage; returns null for junk. */
function reviveHabit(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const title = String(raw.title ?? '').trim().slice(0, TITLE_MAX_LENGTH);
  if (!title) return null;
  return Object.freeze({
    id: raw.id,
    title,
    category: normalizeCategoryKey(raw.category),
    frequency: normalizeFrequencyKey(raw.frequency),
    priority: normalizePriorityKey(raw.priority),
    reminder: normalizeReminder(raw.reminder),
    createdAt: isDateKey(raw.createdAt) ? raw.createdAt : '1970-01-01',
  });
}

/** ISO weekday, Monday = 1 ... Sunday = 7. */
function isoWeekday(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Monday of the week that contains dateKey. */
function weekStartOf(dateKey) {
  return addDays(dateKey, 1 - isoWeekday(dateKey));
}

/** Does this habit have to be done on this day for the day to count? */
function isRequiredOn(habit, dateKey) {
  if (habit.createdAt > dateKey) return false;
  if (habit.frequency === 'daily') return true;
  if (habit.frequency === 'weekdays') return isoWeekday(dateKey) <= 5;
  return false;
}

function doneHabitIdsOn(completions, dateKey) {
  const ids = new Set();
  for (const c of completions ?? []) {
    if (c && c.done_date === dateKey && (c.status ?? 'done') === 'done') ids.add(String(c.habit_id));
  }
  return ids;
}

/**
 * @returns {{required:number, done:number, doneIds:Set<string>, remaining:object[], isComplete:boolean}}
 */
function dayProgress({ habits, completions, dateKey }) {
  const list = Array.isArray(habits) ? habits : [];
  const doneIds = doneHabitIdsOn(completions, dateKey);
  const required = list.filter((h) => isRequiredOn(h, dateKey));
  const remaining = required.filter((h) => !doneIds.has(h.id));
  const isComplete = required.length > 0 ? remaining.length === 0 : doneIds.size > 0;
  return {
    required: required.length,
    done: required.length - remaining.length,
    doneIds,
    remaining,
    isComplete,
  };
}

/** All days that counted by themselves, oldest first. */
function completedDayKeys({ habits, completions }) {
  const candidates = uniqueSortedKeys((completions ?? []).map((c) => c && c.done_date));
  return candidates.filter((dateKey) => dayProgress({ habits, completions, dateKey }).isComplete);
}

/** How many times a flexible habit was done in the week of dateKey. */
function weeklyCount(habitId, completions, dateKey) {
  const start = weekStartOf(dateKey);
  const end = addDays(start, 6);
  const days = new Set();
  for (const c of completions ?? []) {
    if (c && String(c.habit_id) === habitId && c.done_date >= start && c.done_date <= end) {
      days.add(c.done_date);
    }
  }
  return days.size;
}

/**
 * Seven cells, Monday first, for the strip on the Today screen.
 * With `context` ({habits, completions}) a past day on which nothing was required
 * (before the first habit, or only flexible / weekday habits) is 'rest', not 'missed'.
 * @returns {{key:string, dayOfMonth:number, weekday:number, state:'done'|'missed'|'rest'|'today'|'upcoming'}[]}
 */
function weekStrip(todayKey, completeKeys, context) {
  const complete = new Set(completeKeys ?? []);
  const start = weekStartOf(todayKey);
  const nothingRequired = (dateKey) => {
    if (!context) return false;
    const p = dayProgress({ habits: context.habits, completions: context.completions, dateKey });
    return p.required === 0 && p.doneIds.size === 0;
  };
  return Array.from({ length: 7 }, (_, i) => {
    const key = addDays(start, i);
    let state = 'upcoming';
    if (complete.has(key)) state = 'done';
    else if (key === todayKey) state = 'today';
    else if (key < todayKey) state = nothingRequired(key) ? 'rest' : 'missed';
    return { key, dayOfMonth: Number(key.slice(8)), weekday: i + 1, state };
  });
}

/**
 * Per-habit history for cards: its own chain, the last 7 days and the weekly count.
 * Days a habit was not required (or did not exist yet) are 'upcoming', not 'missed'.
 * @returns {{streak:number, last7:string[], weekCount:number}}
 */
function habitHistory(habit, completions, todayKey) {
  const done = new Set(
    (completions ?? [])
      .filter((c) => c && String(c.habit_id) === habit.id && (c.status ?? 'done') === 'done')
      .map((c) => c.done_date)
  );
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(todayKey, i - 6)).map((key) => {
    if (done.has(key)) return 'done';
    if (key === todayKey) return 'today';
    if (key < habit.createdAt || !isRequiredOn(habit, key)) return 'upcoming';
    return 'missed';
  });
  let streak = 0;
  let cursor = done.has(todayKey) ? todayKey : addDays(todayKey, -1);
  while (done.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return { streak, last7, weekCount: weeklyCount(habit.id, completions, todayKey) };
}

module.exports = {
  CATEGORY_IDS,
  habitHistory,
  FREQUENCY_IDS,
  PRIORITY_IDS,
  THREE_PER_WEEK_TARGET,
  TITLE_MAX_LENGTH,
  completedDayKeys,
  createHabit,
  dayProgress,
  isRequiredOn,
  isoWeekday,
  normalizeCategoryKey,
  normalizeFrequencyKey,
  normalizePriorityKey,
  reviveHabit,
  weekStartOf,
  weekStrip,
  weeklyCount,
};
