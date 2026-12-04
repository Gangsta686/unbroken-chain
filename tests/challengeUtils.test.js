'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  EXERCISES,
  buildScoreboard,
  exerciseForDay,
  isWeekOver,
  joinErrorCode,
  joinableWeekStart,
  mapParticipantRow,
  normalizeJoinChallengeResponse,
  weekDays,
  weekPool,
} = require('../lib/challengeUtils');

const WEEK = '2026-11-23';

test('weekDays lists Monday to Sunday', () => {
  assert.deepEqual(weekDays(WEEK), [
    '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29',
  ]);
});

test('exerciseForDay is the same for everyone and rotates daily', () => {
  const monday = exerciseForDay(WEEK, '2026-11-23');
  assert.deepEqual(exerciseForDay(WEEK, '2026-11-23'), monday);
  const keys = weekDays(WEEK).map((d) => exerciseForDay(WEEK, d).key);
  assert.equal(new Set(keys).size, EXERCISES.length);
});

test('joinErrorCode finds known codes inside Postgres messages', () => {
  assert.equal(joinErrorCode({ message: 'P0001: insufficient_balance' }), 'insufficient_balance');
  assert.equal(joinErrorCode(new Error('challenge_full')), 'challenge_full');
  assert.equal(joinErrorCode('something odd'), 'unknown');
  assert.equal(joinErrorCode(null), 'unknown');
});

test('mapParticipantRow reads table rows and RPC rows', () => {
  const tableRow = mapParticipantRow(
    { id: 'p1', user_id: 'u1', week_start: WEEK, display_name: ' Alex ', status: 'in_progress', entry_fee: 500 },
    'u1'
  );
  assert.equal(tableRow.name, 'Alex');
  assert.equal(tableRow.isMe, true);
  const rpcRow = mapParticipantRow({ participant_id: 'p2', participant_user_id: 'u2', participant_display_name: 'Bo' }, 'u1');
  assert.equal(rpcRow.id, 'p2');
  assert.equal(rpcRow.isMe, false);
  assert.equal(rpcRow.entryFee, 500);
  assert.equal(mapParticipantRow(null, 'u1'), null);
});

test('normalizeJoinChallengeResponse handles arrays, objects and empty data', () => {
  const res = normalizeJoinChallengeResponse([{ participant_id: 'p1', participant_user_id: 'u1', new_balance: 750 }], 'u1');
  assert.equal(res.participant.id, 'p1');
  assert.equal(res.newBalance, 750);
  assert.equal(normalizeJoinChallengeResponse({ participant_id: 'p1' }, 'u1').newBalance, null);
  assert.deepEqual(normalizeJoinChallengeResponse(null, 'u1'), { participant: null, newBalance: null });
});

test('buildScoreboard marks days and puts players who are out last', () => {
  const participants = [
    { id: 'a', name: 'Ann', isMe: false, status: 'in_progress' },
    { id: 'b', name: 'Bob', isMe: true, status: 'in_progress' },
    { id: 'c', name: 'Cat', isMe: false, status: 'in_progress' },
  ];
  const mark = (id, date) => ({ participant_id: id, mark_date: date, completed: true });
  const marks = [
    mark('a', '2026-11-23'), mark('a', '2026-11-24'), mark('a', '2026-11-25'),
    mark('b', '2026-11-23'), mark('b', '2026-11-24'), mark('b', '2026-11-25'), mark('b', '2026-11-26'),
    mark('c', '2026-11-23'),
    { participant_id: 'c', mark_date: '2026-11-24', completed: false },
  ];
  const rows = buildScoreboard({ participants, marks, weekStart: WEEK, todayKey: '2026-11-26' });
  assert.deepEqual(rows.map((r) => r.id), ['b', 'a', 'c']);
  assert.deepEqual(rows[0].cells, ['done', 'done', 'done', 'done', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(rows[1].cells.slice(0, 4), ['done', 'done', 'done', 'today']);
  assert.equal(rows[2].isOut, true);
  assert.equal(rows[0].doneDays, 4);
});

test('isWeekOver is true only after Sunday', () => {
  assert.equal(isWeekOver(WEEK, '2026-11-29'), false);
  assert.equal(isWeekOver(WEEK, '2026-11-30'), true);
});

test('joinableWeekStart allows the current week only on Monday', () => {
  assert.equal(joinableWeekStart('2026-11-23'), '2026-11-23');
  assert.equal(joinableWeekStart('2026-11-24'), '2026-11-30');
  assert.equal(joinableWeekStart('2026-11-29'), '2026-11-30');
});

test('weekPool sums entry fees', () => {
  assert.equal(weekPool([{ entryFee: 500 }, { entryFee: 500 }, { entryFee: 'x' }]), 1000);
  assert.equal(weekPool(undefined), 0);
});
