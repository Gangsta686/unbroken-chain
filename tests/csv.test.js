'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCompletionsCsv, buildHabitsCsv, escapeCell } = require('../lib/csv');

test('escapeCell quotes commas, quotes and new lines', () => {
  assert.equal(escapeCell('plain'), 'plain');
  assert.equal(escapeCell('a,b'), '"a,b"');
  assert.equal(escapeCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCell('two\nlines'), '"two\nlines"');
  assert.equal(escapeCell(null), '');
  assert.equal(escapeCell(0), '0');
});

test('escapeCell defuses spreadsheet formulas', () => {
  assert.equal(escapeCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(escapeCell('+1'), "'+1");
  assert.equal(escapeCell('-2'), "'-2");
  assert.equal(escapeCell('@cmd'), "'@cmd");
});

test('buildHabitsCsv writes a header and one row per habit', () => {
  const csv = buildHabitsCsv([
    { id: 'h1', title: 'Read, then sleep', category: 'focus', frequency: 'daily', priority: 'high',
      reminder: { enabled: true, hour: 8, minute: 5 }, createdAt: '2026-11-20' },
    { id: 'h2', title: 'Walk', category: 'sport', frequency: 'weekdays', priority: 'low', reminder: null, createdAt: '2026-11-21' },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines[0], 'id,title,category,frequency,priority,reminder,created_at');
  assert.equal(lines[1], 'h1,"Read, then sleep",focus,daily,high,08:05,2026-11-20');
  assert.equal(lines[2], 'h2,Walk,sport,weekdays,low,,2026-11-21');
});

test('buildCompletionsCsv sorts by date and fills defaults', () => {
  const csv = buildCompletionsCsv([
    { done_date: '2026-11-27', habit_id: 'h1', habit_title: 'Read', habit_category: 'focus', xp_awarded: 20 },
    { done_date: '2026-11-25', habit_id: 'h2', habit_title: 'Walk', habit_category: 'sport', status: 'done', note: 'nice' },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '2026-11-25,h2,Walk,sport,done,0,nice');
  assert.equal(lines[2], '2026-11-27,h1,Read,focus,done,20,');
});

test('empty inputs still give a header', () => {
  assert.equal(buildHabitsCsv(undefined).split('\n').length, 1);
  assert.equal(buildCompletionsCsv([]).split('\n').length, 1);
});
