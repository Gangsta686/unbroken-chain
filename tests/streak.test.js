'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  addDays,
  calculateStreak,
  daysBetween,
  isDateKey,
  longestStreak,
  toDateKey,
} = require('../lib/streak');

test('toDateKey formats a local date', () => {
  assert.equal(toDateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('toDateKey throws on an invalid date', () => {
  assert.throws(() => toDateKey('not a date'), TypeError);
});

test('isDateKey rejects impossible dates and junk', () => {
  assert.equal(isDateKey('2026-02-28'), true);
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('2026-2-3'), false);
  assert.equal(isDateKey(null), false);
});

test('addDays and daysBetween cross month and year borders', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-01-30', '2026-02-02'), 3);
});

test('calculateStreak counts consecutive days ending today', () => {
  const result = calculateStreak(['2026-11-25', '2026-11-26', '2026-11-27'], '2026-11-27');
  assert.equal(result.current, 3);
  assert.equal(result.isTodayDone, true);
  assert.equal(result.freezesUsed, 0);
});

test('calculateStreak keeps the chain while today is still in progress', () => {
  const result = calculateStreak(['2026-11-25', '2026-11-26'], '2026-11-27');
  assert.equal(result.current, 2);
  assert.equal(result.isTodayDone, false);
});

test('calculateStreak breaks on a missed day without freezes', () => {
  const result = calculateStreak(['2026-11-24', '2026-11-26', '2026-11-27'], '2026-11-27');
  assert.equal(result.current, 2);
});

test('calculateStreak bridges one missed day with a freeze', () => {
  const result = calculateStreak(['2026-11-24', '2026-11-26', '2026-11-27'], '2026-11-27', 1);
  assert.equal(result.current, 3);
  assert.equal(result.freezesUsed, 1);
});

test('calculateStreak never bridges two missed days in a row', () => {
  const result = calculateStreak(['2026-11-23', '2026-11-26', '2026-11-27'], '2026-11-27', 1);
  assert.equal(result.current, 2);
});

test('calculateStreak ignores future dates, duplicates and junk', () => {
  const keys = ['2026-11-27', '2026-11-27', '2026-11-28', 'oops', null];
  const result = calculateStreak(keys, '2026-11-27');
  assert.equal(result.current, 1);
  assert.equal(result.lastDoneKey, '2026-11-27');
});

test('calculateStreak returns zero for an empty history', () => {
  const result = calculateStreak([], '2026-11-27', 1);
  assert.deepEqual(result, { current: 0, freezesUsed: 0, isTodayDone: false, lastDoneKey: null });
});

test('longestStreak finds the best run', () => {
  const keys = ['2026-11-01', '2026-11-02', '2026-11-05', '2026-11-06', '2026-11-07'];
  assert.equal(longestStreak(keys), 3);
});

test('longestStreak uses freezes inside a run', () => {
  const keys = ['2026-11-01', '2026-11-02', '2026-11-04', '2026-11-05', '2026-11-07'];
  assert.equal(longestStreak(keys, 0), 2);
  assert.equal(longestStreak(keys, 1), 4);
  assert.equal(longestStreak(keys, 2), 5);
});

test('longestStreak handles empty input', () => {
  assert.equal(longestStreak([]), 0);
  assert.equal(longestStreak(undefined), 0);
});
