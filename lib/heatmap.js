'use strict';

/**
 * Activity heatmap of the profile: the last weeks as columns (Monday first),
 * one shade per day. Only habits required on that day raise the shade;
 * flexible ("3 times a week") and deleted habits never do.
 */

const { addDays } = require('./streak');
const { isoWeekday, isRequiredOn } = require('./habits');

const HEAT_WEEKS = 13;
const FUTURE = -1;
const COUNTED = 3;

/** Habit ids marked done on each day: Map<dateKey, Set<habitId>>. */
function doneIdsByDay(completions) {
  const byDay = new Map();
  for (const c of completions ?? []) {
    if (!c || (c.status ?? 'done') !== 'done') continue;
    const ids = byDay.get(c.done_date) ?? new Set();
    ids.add(String(c.habit_id));
    byDay.set(c.done_date, ids);
  }
  return byDay;
}

/**
 * Shade of one day.
 * 0: none of the required habits done, 1: under half of them, 2: half or more, 3: the day counted.
 * @param {{dateKey:string, isCounted:boolean, doneIds?:Set<string>, habits:object[]}} input
 * @returns {0|1|2|3}
 */
function heatLevel({ dateKey, isCounted, doneIds, habits }) {
  if (isCounted) return COUNTED;
  const required = (habits ?? []).filter((h) => isRequiredOn(h, dateKey));
  if (required.length === 0 || !doneIds) return 0;
  const done = required.filter((h) => doneIds.has(h.id)).length;
  if (done === 0) return 0;
  return done * 2 >= required.length ? 2 : 1;
}

/**
 * The grid: `weeks` columns ending with the current week, 7 days each, Monday first.
 * Days after todayKey get level -1.
 * @returns {{key:string, level:number}[][]}
 */
function heatmapWeeks({ todayKey, completeKeys, completions, habits, weeks = HEAT_WEEKS }) {
  const counted = new Set(completeKeys ?? []);
  const byDay = doneIdsByDay(completions);
  const lastMonday = addDays(todayKey, 1 - isoWeekday(todayKey));
  const firstMonday = addDays(lastMonday, -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (__, d) => {
      const key = addDays(firstMonday, w * 7 + d);
      if (key > todayKey) return { key, level: FUTURE };
      return { key, level: heatLevel({ dateKey: key, isCounted: counted.has(key), doneIds: byDay.get(key), habits }) };
    })
  );
}

/** How many days of the grid counted. */
function countedDays(grid) {
  return grid.reduce((sum, week) => sum + week.filter((day) => day.level === COUNTED).length, 0);
}

module.exports = { HEAT_WEEKS, countedDays, heatLevel, heatmapWeeks };
