'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { countedDays, heatLevel, heatmapWeeks } = require('../lib/heatmap');

const habit = (id, frequency = 'daily', createdAt = '2026-01-01') => ({ id, frequency, createdAt });
const daily = [habit('a'), habit('b'), habit('c'), habit('d')];
const DAY = '2026-12-02'; // Wednesday

test('no checks gives level 0', () => {
  assert.equal(heatLevel({ dateKey: DAY, isCounted: false, doneIds: undefined, habits: daily }), 0);
  assert.equal(heatLevel({ dateKey: DAY, isCounted: false, doneIds: new Set(), habits: daily }), 0);
});

test('flexible and deleted habits never raise the level', () => {
  const habits = [...daily, habit('flex', 'threePerWeek')];
  const doneIds = new Set(['flex', 'deleted-1', 'deleted-2']);
  assert.equal(heatLevel({ dateKey: DAY, isCounted: false, doneIds, habits }), 0);
});

test('under half of the required habits is 1, half or more is 2', () => {
  assert.equal(heatLevel({ dateKey: DAY, isCounted: false, doneIds: new Set(['a']), habits: daily }), 1);
  assert.equal(heatLevel({ dateKey: DAY, isCounted: false, doneIds: new Set(['a', 'b']), habits: daily }), 2);
});

test('a counted day is 3', () => {
  assert.equal(heatLevel({ dateKey: DAY, isCounted: true, doneIds: new Set(), habits: daily }), 3);
});

test('heatmapWeeks builds Monday-first weeks and hides the future', () => {
  const weeks = heatmapWeeks({ todayKey: DAY, completeKeys: ['2026-12-01'], completions: [], habits: daily, weeks: 2 });
  assert.equal(weeks.length, 2);
  assert.equal(weeks[1][0].key, '2026-11-30');
  assert.deepEqual(weeks[1].map((d) => d.level), [0, 3, 0, -1, -1, -1, -1]);
  assert.equal(countedDays(weeks), 1);
});
