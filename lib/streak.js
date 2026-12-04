'use strict';

/**
 * Streak math on calendar-date keys ('YYYY-MM-DD').
 * A "freeze" forgives one missed day between two done days.
 * Today is never counted as missed: it is still in progress.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const pad2 = (n) => String(n).padStart(2, '0');

/** @param {Date|number|string} date @returns {string} local calendar date key */
function toDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    throw new TypeError('toDateKey: invalid date');
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function keyToUtcMs(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcMsToKey(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** True for real calendar dates only (rejects '2026-02-30'). */
function isDateKey(value) {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false;
  return utcMsToKey(keyToUtcMs(value)) === value;
}

/** @param {string} key @param {number} days */
function addDays(key, days) {
  return utcMsToKey(keyToUtcMs(key) + days * DAY_MS);
}

/** Whole days from a to b (b - a). */
function daysBetween(a, b) {
  return Math.round((keyToUtcMs(b) - keyToUtcMs(a)) / DAY_MS);
}

function uniqueSortedKeys(keys) {
  if (!Array.isArray(keys)) return [];
  return Array.from(new Set(keys.filter(isDateKey))).sort();
}

function normalizeFreezes(freezes) {
  const n = Math.floor(Number(freezes) || 0);
  return n > 0 ? n : 0;
}

/**
 * Current streak ending today (or yesterday, while today is in progress).
 * @param {string[]} keys done dates
 * @param {string} todayKey
 * @param {number} [freezes=0] missed days that may be bridged
 * @returns {{current:number, freezesUsed:number, isTodayDone:boolean, lastDoneKey:string|null}}
 */
function calculateStreak(keys, todayKey, freezes = 0) {
  const today = isDateKey(todayKey) ? todayKey : toDateKey(new Date());
  const allowed = normalizeFreezes(freezes);
  const sorted = uniqueSortedKeys(keys).filter((k) => k <= today);
  const done = new Set(sorted);
  const isTodayDone = done.has(today);

  let cursor = isTodayDone ? today : addDays(today, -1);
  let current = 0;
  let freezesUsed = 0;

  for (;;) {
    if (done.has(cursor)) {
      current += 1;
      cursor = addDays(cursor, -1);
      continue;
    }
    const previous = addDays(cursor, -1);
    const canBridge = freezesUsed < allowed && done.has(previous);
    if (!canBridge) break;
    freezesUsed += 1;
    cursor = previous;
  }

  return {
    current,
    freezesUsed,
    isTodayDone,
    lastDoneKey: sorted.length ? sorted[sorted.length - 1] : null,
  };
}

/**
 * Longest run of done days, allowing up to `freezes` single missed days inside it.
 * @param {string[]} keys
 * @param {number} [freezes=0]
 * @returns {number}
 */
function longestStreak(keys, freezes = 0) {
  const days = uniqueSortedKeys(keys);
  if (days.length === 0) return 0;
  const allowed = normalizeFreezes(freezes);

  let best = 1;
  let left = 0;
  let bridgedGaps = 0;

  for (let right = 1; right < days.length; right += 1) {
    const gap = daysBetween(days[right - 1], days[right]);
    if (gap > 2) {
      left = right;
      bridgedGaps = 0;
      continue;
    }
    if (gap === 2) bridgedGaps += 1;
    while (bridgedGaps > allowed) {
      if (daysBetween(days[left], days[left + 1]) === 2) bridgedGaps -= 1;
      left += 1;
    }
    best = Math.max(best, right - left + 1);
  }
  return best;
}

module.exports = {
  addDays,
  calculateStreak,
  daysBetween,
  isDateKey,
  longestStreak,
  toDateKey,
  uniqueSortedKeys,
};
