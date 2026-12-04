'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  completedDayKeys,
  createHabit,
  dayProgress,
  habitHistory,
  isoWeekday,
  normalizeCategoryKey,
  normalizeFrequencyKey,
  normalizePriorityKey,
  reviveHabit,
  weekStartOf,
  weekStrip,
  weeklyCount,
} = require('../lib/habits');

const fixedDeps = (id = 'h1') => ({ now: new Date(2026, 10, 23, 10), makeId: () => id });
const make = (title, extra = {}, id = title) => createHabit({ title, ...extra }, fixedDeps(id)).habit;
const done = (habitId, date) => ({ habit_id: habitId, done_date: date, status: 'done' });

test('normalizers map ids, Russian labels and junk', () => {
  assert.equal(normalizeCategoryKey('sport'), 'sport');
  assert.equal(normalizeCategoryKey('Сон'), 'sleep');
  assert.equal(normalizeCategoryKey('???'), 'health');
  assert.equal(normalizeFrequencyKey('Будни'), 'weekdays');
  assert.equal(normalizeFrequencyKey(undefined), 'daily');
  assert.equal(normalizePriorityKey('высокий'), 'high');
  assert.equal(normalizePriorityKey(42), 'medium');
});

test('createHabit validates and cleans the title', () => {
  assert.deepEqual(createHabit({ title: '   ' }), { ok: false, error: 'title_required' });
  assert.deepEqual(createHabit({ title: 'x'.repeat(81) }), { ok: false, error: 'title_too_long' });
  const { ok, habit } = createHabit({ title: '  Read   20 pages ', priority: 'high' }, fixedDeps());
  assert.equal(ok, true);
  assert.equal(habit.title, 'Read 20 pages');
  assert.equal(habit.priority, 'high');
  assert.equal(habit.createdAt, '2026-11-23');
  assert.equal(habit.reminder, null);
  assert.ok(Object.isFrozen(habit));
});

test('createHabit keeps only a valid reminder', () => {
  const ok = createHabit({ title: 'Walk', reminder: { enabled: true, hour: 8, minute: 30 } }, fixedDeps());
  assert.deepEqual(ok.habit.reminder, { enabled: true, hour: 8, minute: 30 });
  const bad = createHabit({ title: 'Walk', reminder: { enabled: true, hour: 25, minute: 0 } }, fixedDeps());
  assert.equal(bad.habit.reminder, null);
});

test('reviveHabit restores stored habits and drops junk', () => {
  assert.equal(reviveHabit(null), null);
  assert.equal(reviveHabit({ id: 'a', title: '' }), null);
  const habit = reviveHabit({ id: 'a', title: 'Run', category: 'Спорт', createdAt: 'bad' });
  assert.equal(habit.category, 'sport');
  assert.equal(habit.createdAt, '1970-01-01');
});

test('isoWeekday and weekStartOf use Monday as the first day', () => {
  assert.equal(isoWeekday('2026-11-23'), 1);
  assert.equal(isoWeekday('2026-11-29'), 7);
  assert.equal(weekStartOf('2026-11-27'), '2026-11-23');
  assert.equal(weekStartOf('2026-11-23'), '2026-11-23');
});

test('a day counts when every daily habit is done', () => {
  const habits = [make('water'), make('read')];
  const half = dayProgress({ habits, completions: [done('water', '2026-11-27')], dateKey: '2026-11-27' });
  assert.equal(half.isComplete, false);
  assert.equal(half.done, 1);
  assert.equal(half.remaining[0].id, 'read');
  const full = dayProgress({
    habits,
    completions: [done('water', '2026-11-27'), done('read', '2026-11-27')],
    dateKey: '2026-11-27',
  });
  assert.equal(full.isComplete, true);
});

test('weekday habits do not block weekends, flexible habits never block', () => {
  const habits = [make('work', { frequency: 'weekdays' }), make('gym', { frequency: 'threePerWeek' })];
  const saturday = dayProgress({ habits, completions: [done('gym', '2026-11-28')], dateKey: '2026-11-28' });
  assert.equal(saturday.required, 0);
  assert.equal(saturday.isComplete, true);
  const emptySaturday = dayProgress({ habits, completions: [], dateKey: '2026-11-28' });
  assert.equal(emptySaturday.isComplete, false);
});

test('a habit created later does not block earlier days', () => {
  const old = make('old');
  const fresh = { ...make('fresh'), createdAt: '2026-11-26' };
  const p = dayProgress({ habits: [old, fresh], completions: [done('old', '2026-11-24')], dateKey: '2026-11-24' });
  assert.equal(p.isComplete, true);
});

test('no habits means no day counts', () => {
  assert.equal(dayProgress({ habits: [], completions: [], dateKey: '2026-11-27' }).isComplete, false);
});

test('completedDayKeys lists only complete days, oldest first', () => {
  const habits = [make('a'), make('b')];
  const completions = [
    done('a', '2026-11-25'), done('b', '2026-11-25'),
    done('a', '2026-11-24'),
    done('b', '2026-11-26'), done('a', '2026-11-26'),
    { habit_id: 'a', done_date: '2026-11-27', status: 'skipped' },
  ];
  assert.deepEqual(completedDayKeys({ habits, completions }), ['2026-11-25', '2026-11-26']);
});

test('weeklyCount counts distinct days in the same week', () => {
  const completions = [done('gym', '2026-11-23'), done('gym', '2026-11-23'), done('gym', '2026-11-25'), done('gym', '2026-11-30')];
  assert.equal(weeklyCount('gym', completions, '2026-11-27'), 2);
});

test('habitHistory gives the chain, last 7 days and weekly count', () => {
  const habit = { ...make('run', { frequency: 'weekdays' }), createdAt: '2026-11-20' };
  const completions = [done('run', '2026-11-24'), done('run', '2026-11-25'), done('run', '2026-11-26'), done('other', '2026-11-26')];
  const h = habitHistory(habit, completions, '2026-11-27');
  assert.equal(h.streak, 3);
  assert.deepEqual(h.last7, ['upcoming', 'upcoming', 'missed', 'done', 'done', 'done', 'today']);
  assert.equal(h.weekCount, 3);
});

test('weekStrip does not mark a day missed when nothing was required', () => {
  const weekdayHabit = { ...make('work', { frequency: 'weekdays' }), createdAt: '2026-11-25' };
  const strip = weekStrip('2026-11-30', [], { habits: [weekdayHabit], completions: [] });
  // Week of Nov 30 starts on Monday Nov 30 itself; use the previous week instead.
  const prev = weekStrip('2026-11-29', [], { habits: [weekdayHabit], completions: [] });
  assert.deepEqual(prev.map((d) => d.state), ['rest', 'rest', 'missed', 'missed', 'missed', 'rest', 'today']);
  assert.equal(strip[0].state, 'today');
});

test('weekStrip marks done, missed, today and upcoming', () => {
  const strip = weekStrip('2026-11-27', ['2026-11-23', '2026-11-24', '2026-11-26']);
  assert.deepEqual(strip.map((d) => d.state), ['done', 'done', 'missed', 'done', 'today', 'upcoming', 'upcoming']);
  assert.equal(strip[0].dayOfMonth, 23);
  assert.equal(weekStrip('2026-11-27', ['2026-11-27'])[4].state, 'done');
});
