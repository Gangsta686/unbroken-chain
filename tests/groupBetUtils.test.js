'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EXERCISES } = require('../lib/challengeUtils');
const { createTranslator } = require('../lib/i18n');
const g = require('../lib/groupBetUtils');

const H = 60 * 60 * 1000;
const START = Date.parse('2026-12-18T10:00:00Z');

/** A get_my_group_bets row mapped for the screen, with overrides. */
const group = (over = {}) =>
  g.mapMyGroupRow({
    group_id: 'g-1',
    invite_code: 'K7M2QX',
    status: 'running',
    created_at: new Date(START - 3 * H).toISOString(),
    closes_at: new Date(START).toISOString(),
    starts_at: new Date(START).toISOString(),
    ends_at: new Date(START + 7 * 24 * H).toISOString(),
    participants: 5,
    max_participants: 10,
    my_status: 'active',
    my_payout: 0,
    my_days: [3, 3, 0, 0, 0, 0, 0],
    ...over,
  });

test('groupDayIndex counts 24-hour days from the start', () => {
  assert.equal(g.groupDayIndex(START, START), 0);
  assert.equal(g.groupDayIndex(START, START + 23 * H + 59 * 60 * 1000), 0);
  assert.equal(g.groupDayIndex(START, START + 24 * H), 1);
  assert.equal(g.groupDayIndex(START, START + 6 * 24 * H + 1), 6);
  assert.equal(g.groupDayIndex(START, START + 7 * 24 * H), 7);
  assert.equal(g.groupDayIndex(START, START - 1), -1);
  assert.equal(g.groupDayIndex(new Date(START).toISOString(), START + 25 * H), 1);
});

test('currentGroupDay gives the day number, its end and the time left, kept within 1..7', () => {
  const day3 = g.currentGroupDay(START, START + 2 * 24 * H + 5 * H);
  assert.deepEqual(day3, { index: 2, number: 3, endsAt: START + 3 * 24 * H, msLeft: 19 * H });
  assert.equal(g.currentGroupDay(START, START - H).number, 1);
  const after = g.currentGroupDay(START, START + 9 * 24 * H);
  assert.equal(after.number, 7);
  assert.equal(after.msLeft, 0);
});

test('splitDuration and formatClock show a live countdown', () => {
  assert.deepEqual(g.splitDuration(2 * H + 14 * 60 * 1000 + 7000), { hours: 2, minutes: 14, seconds: 7 });
  assert.equal(g.formatClock(2 * H + 14 * 60 * 1000 + 7000), '2:14:07');
  assert.equal(g.formatClock(59 * 1000), '0:00:59');
  assert.equal(g.formatClock(-5000), '0:00:00');
  assert.equal(g.formatClock(999), '0:00:00');
});

test('formatDuration says the time left to the minute in both languages', () => {
  const ru = createTranslator('ru');
  const en = createTranslator('en');
  assert.equal(g.formatDuration(ru, 2 * H + 14 * 60 * 1000 + 59 * 1000), '2 ч 14 мин');
  assert.equal(g.formatDuration(ru, 3 * H), '3 ч');
  assert.equal(g.formatDuration(ru, 45 * 60 * 1000), '45 мин');
  assert.equal(g.formatDuration(ru, 30 * 1000), 'меньше минуты');
  assert.equal(g.formatDuration(ru, -1), 'меньше минуты');
  assert.equal(g.formatDuration(en, 2 * H + 5 * 60 * 1000), '2 h 5 min');
  assert.equal(g.formatDuration(en, 10 * 1000), 'under a minute');
});

test('exerciseForGroupDay is the same for everyone in a group and covers every exercise in 7 days', () => {
  const day0 = g.exerciseForGroupDay('3f2b-uuid', 0);
  assert.deepEqual(g.exerciseForGroupDay('3f2b-uuid', 0), day0);
  const keys = Array.from({ length: 7 }, (_, i) => g.exerciseForGroupDay('3f2b-uuid', i).key);
  assert.equal(new Set(keys).size, EXERCISES.length);
  assert.ok(EXERCISES.includes(day0));
  // Bad input still gives an exercise.
  assert.ok(EXERCISES.includes(g.exerciseForGroupDay(null, -3)));
  assert.deepEqual(g.exerciseForGroupDay('x', -3), g.exerciseForGroupDay('x', 0));
});

test('exerciseForGroupDay differs between groups (it follows the group id)', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const firstDays = new Set(ids.map((id) => g.exerciseForGroupDay(id, 0).key));
  assert.ok(firstDays.size > 1);
});

test('mapMyGroupRow normalizes the server row', () => {
  const row = group({ my_days: [3, 5, -1], max_participants: null, status: 'weird', my_status: null });
  assert.equal(row.id, 'g-1');
  assert.deepEqual(row.myDays, [3, 3, 0, 0, 0, 0, 0]);
  assert.equal(row.maxParticipants, 10);
  assert.equal(row.status, 'recruiting');
  assert.equal(row.myStatus, 'active');
  assert.equal(row.startsAt, START);
  assert.equal(g.mapMyGroupRow(null), null);
});

test('mapOpenGroupRow and mapMemberRow fill in safe defaults', () => {
  const open = g.mapOpenGroupRow({ group_id: 'g-2', invite_code: 'ABC123', creator_name: '  ', participants: '3', closes_at: '2026-12-18T12:00:00Z' });
  assert.equal(open.creatorName, '—');
  assert.equal(open.participants, 3);
  assert.equal(open.maxParticipants, 10);
  assert.equal(open.isMember, false);
  const member = g.mapMemberRow({ display_name: 'Оля', days_completed: 9, status: 'out', is_me: 1 });
  assert.deepEqual(member, { name: 'Оля', daysCompleted: 7, status: 'out', isMe: true });
});

test('normalizeEntryResponse and normalizeSyncResponse read one-row answers', () => {
  assert.deepEqual(
    g.normalizeEntryResponse([{ group_id: 'g', invite_code: 'K7M2QX', closes_at: '2026-12-18T13:00:00Z', new_balance: '750' }]),
    { groupId: 'g', inviteCode: 'K7M2QX', closesAt: Date.parse('2026-12-18T13:00:00Z'), newBalance: 750 }
  );
  assert.equal(g.normalizeEntryResponse({ group_id: 'g', new_balance: null }).newBalance, null);
  assert.deepEqual(g.normalizeEntryResponse([]), { groupId: null, inviteCode: null, closesAt: null, newBalance: null });
  assert.deepEqual(g.normalizeSyncResponse([{ status: 'finished', my_payout: 625, new_balance: 1875 }]), {
    status: 'finished',
    myPayout: 625,
    newBalance: 1875,
  });
  assert.equal(g.normalizeSyncResponse(null), null);
});

test('normalizeInviteCode drops spaces and dashes and uses capitals', () => {
  assert.equal(g.normalizeInviteCode(' k7m-2qx '), 'K7M2QX');
  assert.equal(g.normalizeInviteCode('k7 m2 qx'), 'K7M2QX');
  assert.equal(g.normalizeInviteCode(null), '');
});

test('groupPhase tells what the group is doing, including when the server has not caught up', () => {
  const recruiting = group({ status: 'recruiting', starts_at: null, ends_at: null, closes_at: new Date(START).toISOString() });
  assert.equal(g.groupPhase(recruiting, START - H), 'recruiting');
  assert.equal(g.groupPhase(recruiting, START), 'closing');
  assert.equal(g.needsSync(recruiting, START - 1), false);
  assert.equal(g.needsSync(recruiting, START + 1), true);
  const running = group();
  assert.equal(g.groupPhase(running, START + H), 'running');
  assert.equal(g.groupPhase(running, START + 7 * 24 * H), 'finishing');
  assert.equal(g.needsSync(running, START + 7 * 24 * H + 1), true);
  // Without ends_at the end is 7 days after the start.
  assert.equal(g.groupPhase(group({ ends_at: null }), START + 7 * 24 * H), 'finishing');
  assert.equal(g.groupPhase(group({ status: 'finished' }), START), 'finished');
  assert.equal(g.groupPhase(group({ status: 'cancelled' }), START), 'cancelled');
  assert.equal(g.needsSync(group({ status: 'cancelled' }), START + 100 * H), false);
  assert.equal(g.groupPhase(null, START), null);
});

test('myEffectiveStatus marks the person out as soon as a past day is unfinished', () => {
  const now = START + 2 * 24 * H + H; // day 3
  assert.equal(g.myEffectiveStatus(group(), now), 'active');
  assert.equal(g.myEffectiveStatus(group({ my_days: [3, 2, 0, 0, 0, 0, 0] }), now), 'out');
  // Today unfinished is not a miss yet.
  assert.equal(g.myEffectiveStatus(group({ my_days: [3, 3, 1, 0, 0, 0, 0] }), now), 'active');
  // The server's word wins when it is not "active".
  assert.equal(g.myEffectiveStatus(group({ my_status: 'out', my_days: [3, 3, 3, 0, 0, 0, 0] }), now), 'out');
  assert.equal(g.myEffectiveStatus(group({ status: 'finished', my_status: 'won' }), now), 'won');
  // Recruiting groups have no days yet.
  assert.equal(g.myEffectiveStatus(group({ status: 'recruiting', my_days: [] }), now), 'active');
  assert.equal(g.missedDayIndex([3, 2, 0], 2), 1);
  assert.equal(g.missedDayIndex([3, 3, 0], 2), -1);
});

test('currentGroup, latestResult and pastGroups pick the right groups', () => {
  const now = START + 10 * 24 * H;
  const old = group({ group_id: 'old', status: 'finished', my_status: 'won', my_payout: 500, ends_at: new Date(now - 5 * 24 * H).toISOString() });
  const recent = group({ group_id: 'recent', status: 'cancelled', closes_at: new Date(now - H).toISOString() });
  const live = group({ group_id: 'live', status: 'recruiting', created_at: new Date(now).toISOString() });
  assert.equal(g.currentGroup([old, recent, live]).id, 'live');
  assert.equal(g.currentGroup([old, recent]), null);
  assert.equal(g.latestResult([old, recent], now).id, 'recent');
  assert.equal(g.latestResult([old], now), null); // ended more than 3 days ago
  assert.deepEqual(g.pastGroups([old, live, recent]).map((x) => x.id), ['recent', 'old']);
});

test('resultKind reads how a decided group ended', () => {
  assert.equal(g.resultKind(group({ status: 'cancelled', my_status: 'refunded' })), 'cancelled');
  assert.equal(g.resultKind(group({ status: 'finished', my_status: 'won', my_payout: 750 })), 'won');
  assert.equal(g.resultKind(group({ status: 'finished', my_status: 'active', my_payout: 625 })), 'won');
  assert.equal(g.resultKind(group({ status: 'finished', my_status: 'lost' })), 'lost');
  assert.equal(g.resultKind(group({ status: 'finished', my_status: 'out' })), 'lost');
  assert.equal(g.resultKind(group({ status: 'finished', my_status: 'refunded' })), 'refunded');
  assert.equal(g.resultKind(group({ status: 'running' })), null);
});

test('joinableGroups hides mine, full and closed groups and sorts by closing time', () => {
  const now = START;
  const row = (id, over) => g.mapOpenGroupRow({ group_id: id, invite_code: id, creator_name: id, participants: 2, max_participants: 10, ...over });
  const list = g.joinableGroups(
    [
      row('late', { closes_at: new Date(now + 3 * H).toISOString() }),
      row('soon', { closes_at: new Date(now + H).toISOString() }),
      row('mine', { closes_at: new Date(now + H).toISOString(), is_member: true }),
      row('full', { closes_at: new Date(now + H).toISOString(), participants: 10 }),
      row('closed', { closes_at: new Date(now - 1).toISOString() }),
    ],
    now
  );
  assert.deepEqual(list.map((x) => x.id), ['soon', 'late']);
});

test('estimatedPayout splits the pool between those still in', () => {
  assert.equal(g.groupPool(5), 2500);
  assert.equal(g.estimatedPayout(5, 5), 500); // everyone finishes: the fee comes back
  assert.equal(g.estimatedPayout(5, 4), 625);
  assert.equal(g.estimatedPayout(3, 2), 750);
  assert.equal(g.estimatedPayout(3, 0), 500);
  assert.equal(g.estimatedPayout(3, 9), 500); // never more players than in the group
});

test('memberCells draws done days, the miss, today and the days ahead', () => {
  assert.deepEqual(g.memberCells({ daysCompleted: 2, status: 'active' }, 2), ['done', 'done', 'today', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(g.memberCells({ daysCompleted: 3, status: 'active' }, 2), ['done', 'done', 'done', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(g.memberCells({ daysCompleted: 1, status: 'out' }, 3), ['done', 'missed', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  // The server has not marked them out yet, but a past day is not done.
  assert.deepEqual(g.memberCells({ daysCompleted: 1, status: 'active' }, 2), ['done', 'missed', 'today', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(g.memberCells({ daysCompleted: 7, status: 'won' }, -1, false), Array(7).fill('done'));
  assert.deepEqual(g.memberCells({ daysCompleted: 4, status: 'lost' }, -1, false), ['done', 'done', 'done', 'done', 'missed', 'upcoming', 'upcoming']);
});

test('sortMembers puts players still in first, then by days', () => {
  const sorted = g.sortMembers([
    { name: 'Оля', daysCompleted: 1, status: 'out', isMe: false },
    { name: 'Денис', daysCompleted: 2, status: 'active', isMe: false },
    { name: 'Артём', daysCompleted: 3, status: 'active', isMe: true },
  ]);
  assert.deepEqual(sorted.map((m) => m.name), ['Артём', 'Денис', 'Оля']);
});

test('nextBoundary is the end of recruitment, then the end of the current day', () => {
  const recruiting = group({ status: 'recruiting', closes_at: new Date(START).toISOString() });
  assert.equal(g.nextBoundary(recruiting, START - H), START);
  assert.equal(g.nextBoundary(group(), START + 30 * H), START + 48 * H);
  assert.equal(g.nextBoundary(group(), START + 7 * 24 * H + 1), null); // finishing: sync, no timer
  assert.equal(g.nextBoundary(null, START), null);
});

test('groupErrorCode finds the group error even when it contains a shorter code', () => {
  assert.equal(g.groupErrorCode({ message: 'P0001: group_not_found' }), 'group_not_found');
  assert.equal(g.groupErrorCode({ code: 'already_in_group_bet' }), 'already_in_group_bet');
  assert.equal(g.groupErrorCode({ code: 'unknown', message: 'recruitment_closed' }), 'recruitment_closed');
  assert.equal(g.groupErrorCode(new Error('boom')), null);
});

test('every group error has a Russian and an English text', () => {
  const ru = createTranslator('ru');
  const en = createTranslator('en');
  for (const code of g.GROUP_ERROR_CODES) {
    assert.notEqual(ru(`groupBet.errors.${code}`), `groupBet.errors.${code}`, code);
    assert.notEqual(en(`groupBet.errors.${code}`), `groupBet.errors.${code}`, code);
  }
});

test('groupsToSync settles my group when its time is up and every decided group once', () => {
  const now = START + 8 * 24 * H;
  const live = group({ group_id: 'live', status: 'recruiting', closes_at: new Date(now + H).toISOString() });
  const overdue = group({ group_id: 'overdue', status: 'running', ends_at: new Date(now - 1).toISOString() });
  const done = group({ group_id: 'done', status: 'finished', my_status: 'won', my_payout: 625 });
  const cancelled = group({ group_id: 'cancelled', status: 'cancelled', my_status: 'refunded' });
  const all = [live, overdue, done, cancelled];
  assert.deepEqual(g.groupsToSync(all, now).map((x) => x.id), ['overdue', 'done', 'cancelled']);
  // Settled groups are not asked again; a recent try waits for the gap.
  const settledIds = new Set(['done', 'cancelled']);
  assert.deepEqual(g.groupsToSync(all, now, { settledIds }).map((x) => x.id), ['overdue']);
  const lastTryAt = new Map([['overdue', now - 1000]]);
  assert.deepEqual(g.groupsToSync(all, now, { settledIds, lastTryAt, minGapMs: 7500 }), []);
  assert.deepEqual(g.groupsToSync(all, now + 8000, { settledIds, lastTryAt, minGapMs: 7500 }).map((x) => x.id), ['overdue']);
  assert.deepEqual(g.groupsToSync(null, now), []);
});

test('activeGroup is the group I still play in; a group I am out of is not it', () => {
  const now = START + 2 * 24 * H + H; // day 3 of the old group
  const outOld = group({ group_id: 'old', created_at: new Date(START - 3 * H).toISOString(), my_status: 'out', my_days: [3, 1, 0, 0, 0, 0, 0] });
  const lateOut = group({ group_id: 'late', created_at: new Date(START - 4 * H).toISOString(), my_days: [3, 2, 0, 0, 0, 0, 0] }); // server not caught up
  const fresh = group({ group_id: 'new', status: 'recruiting', created_at: new Date(now - H).toISOString(), closes_at: new Date(now + 2 * H).toISOString(), my_days: [] });
  assert.equal(g.activeGroup([outOld, fresh], now).id, 'new');
  assert.equal(g.activeGroup([outOld, lateOut], now), null);
  assert.deepEqual(g.outGroups([outOld, fresh, lateOut], now).map((x) => x.id), ['old', 'late']);
  assert.equal(g.activeGroup([group()], now).id, 'g-1');
  assert.deepEqual(g.outGroups([group({ status: 'finished', my_status: 'lost' })], now), []);
  assert.equal(g.activeGroup(null, now), null);
});

test('relativeDay says today, tomorrow or later in the local calendar', () => {
  const now = new Date(2026, 11, 18, 22, 30).getTime();
  assert.equal(g.relativeDay(new Date(2026, 11, 18, 23, 59).getTime(), now), 'today');
  assert.equal(g.relativeDay(new Date(2026, 11, 19, 1, 45).getTime(), now), 'tomorrow');
  assert.equal(g.relativeDay(new Date(2026, 11, 20, 1, 45).getTime(), now), 'later');
  assert.equal(g.relativeDay(new Date(2027, 0, 1, 9, 0).getTime(), new Date(2026, 11, 31, 22, 0).getTime()), 'tomorrow');
});
