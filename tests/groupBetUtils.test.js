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

test('latestResult and pastGroups pick the right groups', () => {
  const now = START + 10 * 24 * H;
  const old = group({ group_id: 'old', status: 'finished', my_status: 'won', my_payout: 500, ends_at: new Date(now - 5 * 24 * H).toISOString() });
  const recent = group({ group_id: 'recent', status: 'cancelled', closes_at: new Date(now - H).toISOString() });
  const live = group({ group_id: 'live', status: 'recruiting', created_at: new Date(now).toISOString() });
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

test('joinableGroups hides mine, full and closed groups and keeps the server order', () => {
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
  // The server sorts by the number of players; the app does not sort again.
  assert.deepEqual(list.map((x) => x.id), ['late', 'soon']);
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
  // A group I am out of only matters at its end.
  assert.equal(g.nextBoundary(group(), START + 30 * H, { isOut: true }), START + 7 * 24 * H);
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

test('groupsToSync asks only for decided groups whose money is not settled (my_settled)', () => {
  const now = START + 8 * 24 * H;
  const live = group({ group_id: 'live', status: 'recruiting', closes_at: new Date(now + H).toISOString(), my_settled: false });
  const overdue = group({ group_id: 'overdue', status: 'running', ends_at: new Date(now - 1).toISOString(), my_settled: false });
  const done = group({ group_id: 'done', status: 'finished', my_status: 'won', my_payout: 625, my_settled: false });
  const paid = group({ group_id: 'paid', status: 'finished', my_status: 'won', my_payout: 625, my_settled: true });
  const cancelled = group({ group_id: 'cancelled', status: 'cancelled', my_status: 'refunded', my_settled: false });
  const refunded = group({ group_id: 'refunded', status: 'cancelled', my_status: 'refunded', my_settled: true });
  const all = [live, overdue, done, paid, cancelled, refunded];
  // Running and recruiting groups move no money; settled groups are left alone.
  assert.deepEqual(g.groupsToSync(all, now).map((x) => x.id), ['done', 'cancelled']);
  // The server's my_settled wins over what this session remembers.
  assert.deepEqual(g.groupsToSync(all, now, { settledIds: new Set(['done']) }).map((x) => x.id), ['done', 'cancelled']);
  // A recent try waits for the gap.
  const lastTryAt = new Map([['done', now - 1000]]);
  assert.deepEqual(g.groupsToSync(all, now, { lastTryAt, minGapMs: 7500 }).map((x) => x.id), ['cancelled']);
  assert.deepEqual(g.groupsToSync(all, now + 8000, { lastTryAt, minGapMs: 7500 }).map((x) => x.id), ['done', 'cancelled']);
  assert.deepEqual(g.groupsToSync(null, now), []);
});

test('without my_settled from the server a decided group is synced once per session', () => {
  const now = START + 8 * 24 * H;
  const done = group({ group_id: 'done', status: 'finished', my_status: 'won', my_payout: 625 });
  assert.equal(done.mySettled, null);
  assert.deepEqual(g.groupsToSync([done], now).map((x) => x.id), ['done']);
  assert.deepEqual(g.groupsToSync([done], now, { settledIds: new Set(['done']) }), []);
  assert.equal(g.isGroupSettled(done, new Set(['done'])), true);
  assert.equal(g.isGroupSettled(group({ status: 'finished', my_settled: true })), true);
  assert.equal(g.isGroupSettled(group({ status: 'finished', my_settled: false }), new Set(['g-1'])), false);
});

test('mapMyGroupRow reads my_settled and server_now', () => {
  const row = group({ my_settled: true, server_now: '2026-12-18T12:00:05Z' });
  assert.equal(row.mySettled, true);
  assert.equal(row.serverNow, Date.parse('2026-12-18T12:00:05Z'));
  assert.equal(group({ my_settled: false }).mySettled, false);
  assert.equal(group().serverNow, null);
});

test('clock offset: the server time is compared with the middle of the request', () => {
  const sent = Date.parse('2026-12-18T12:00:00Z');
  // The phone is 90 s behind the server; the request took 400 ms.
  assert.equal(g.measureClockOffset('2026-12-18T12:01:30.200Z', sent, sent + 400), 90 * 1000);
  // The phone is 5 min ahead.
  assert.equal(g.measureClockOffset(sent - 5 * 60 * 1000 + 100, sent, sent + 200), -5 * 60 * 1000);
  assert.equal(g.measureClockOffset(null, sent, sent + 200), null);
  assert.equal(g.measureClockOffset('not a date', sent, sent + 200), null);
  // Jitter below a second keeps the offset; a real change or the first measurement replaces it.
  assert.equal(g.nextClockOffset(0, 400), 0);
  assert.equal(g.nextClockOffset(90000, 90600), 90000);
  assert.equal(g.nextClockOffset(0, 90000), 90000);
  assert.equal(g.nextClockOffset(90000, null), 90000);
  assert.equal(g.nextClockOffset(undefined, null), 0);
  assert.equal(g.serverNowOf([group(), group({ server_now: '2026-12-18T12:00:00Z' })]), Date.parse('2026-12-18T12:00:00Z'));
  assert.equal(g.serverNowOf([]), null);
});

test('with the clock offset, countdowns and the day of the bet follow the server on a wrong phone clock', () => {
  const offset = -2 * H; // the phone is 2 hours ahead of the server
  const serverNow = START + 23 * H + 30 * 60 * 1000; // server: 30 minutes left of day 1
  const phoneNow = serverNow - offset;
  const shifted = g.shiftGroupTimes(group(), offset);
  assert.equal(shifted.startsAt, START + 2 * H);
  assert.equal(shifted.endsAt, START + 7 * 24 * H + 2 * H);
  assert.equal(shifted.myDays.length, 7);
  // Without the shift the phone would think day 2 has begun.
  assert.equal(g.currentGroupDay(group().startsAt, phoneNow).number, 2);
  const day = g.currentGroupDay(shifted.startsAt, phoneNow);
  assert.equal(day.number, 1);
  assert.equal(day.msLeft, 30 * 60 * 1000);
  // Recruitment countdown of an open group.
  const open = g.mapOpenGroupRow({ group_id: 'o', invite_code: 'R4T8PW', participants: 2, closes_at: new Date(serverNow + H).toISOString() });
  assert.equal(g.shiftGroupTimes(open, offset).closesAt - phoneNow, H);
  // No offset: the same object; nulls stay null.
  const recruiting = group({ status: 'recruiting', starts_at: null, ends_at: null });
  assert.equal(g.shiftGroupTimes(recruiting, 0), recruiting);
  assert.equal(g.shiftGroupTimes(recruiting, offset).startsAt, null);
});

test('nextSetsStep raises one set at a time and lowers straight away', () => {
  assert.equal(g.nextSetsStep(1, 0), 1);
  assert.equal(g.nextSetsStep(3, 1), 2);
  assert.equal(g.nextSetsStep(3, 2), 3);
  assert.equal(g.nextSetsStep(0, 3), 0);
  assert.equal(g.nextSetsStep(2, 2), 2);
});

test('groupNotice: money is "paid" only when my_settled says so', () => {
  const running = group({ my_settled: false });
  const wonPending = group({ status: 'finished', my_status: 'won', my_payout: 625, my_settled: false });
  const wonPaid = group({ status: 'finished', my_status: 'won', my_payout: 625, my_settled: true });
  assert.deepEqual(g.groupNotice(running, wonPending), { kind: 'won', settled: false, amount: 625 });
  assert.deepEqual(g.groupNotice(running, wonPaid), { kind: 'won', settled: true, amount: 625 });
  // Already told it is coming: once the money arrives, tell again; then nothing more.
  assert.deepEqual(g.groupNotice(wonPending, wonPaid), { kind: 'won', settled: true, amount: 625 });
  assert.equal(g.groupNotice(wonPaid, wonPaid), null);
  const recruiting = group({ status: 'recruiting', my_settled: false });
  assert.deepEqual(g.groupNotice(recruiting, group({ status: 'cancelled', my_status: 'refunded', my_settled: false })), {
    kind: 'cancelled',
    settled: false,
    amount: 500,
  });
  assert.equal(g.groupNotice(recruiting, running).kind, 'started');
  const lost = group({ status: 'finished', my_status: 'lost', my_settled: true });
  assert.equal(g.groupNotice(running, lost).kind, 'lost');
  assert.equal(g.groupNotice(group({ status: 'finished', my_status: 'lost', my_settled: false }), lost), null);
  assert.equal(g.groupNotice(null, running), null);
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

// ---- test groups (admin only): a "day" of 5 minutes, a 10 ₽ fee ----

const M = 60 * 1000;
/** A test group as get_my_group_bets sends it: 300-second days, 10 ₽, 7 days = 35 minutes. */
const testGroup = (over = {}) =>
  group({
    group_id: 't-1',
    invite_code: 'T3ST42',
    is_test: true,
    day_seconds: 300,
    entry_fee: 10,
    closes_at: new Date(START).toISOString(),
    starts_at: new Date(START).toISOString(),
    ends_at: new Date(START + 35 * M).toISOString(),
    my_days: [3, 0, 0, 0, 0, 0, 0],
    ...over,
  });

test('mapMyGroupRow reads is_test, day_seconds and entry_fee; without them a regular group', () => {
  const t = testGroup();
  assert.equal(t.isTest, true);
  assert.equal(t.dayMs, 5 * M);
  assert.equal(t.entryFee, 10);
  const plain = group();
  assert.equal(plain.isTest, false);
  assert.equal(plain.dayMs, 24 * H);
  assert.equal(plain.entryFee, 500);
  // Broken values fall back to a regular day and fee; a day is never 0.
  const odd = group({ day_seconds: 0, entry_fee: null });
  assert.equal(odd.dayMs, 24 * H);
  assert.equal(odd.entryFee, 500);
  assert.equal(g.groupDayMs(null), 24 * H);
  assert.equal(g.groupEntryFee(undefined), 500);
});

test('day of a test group: 5-minute days counted from the start, 7 of them in 35 minutes', () => {
  const t = testGroup();
  assert.equal(g.groupDayIndex(t.startsAt, START + 4 * M + 59 * 1000, t.dayMs), 0);
  assert.equal(g.groupDayIndex(t.startsAt, START + 5 * M, t.dayMs), 1);
  const day3 = g.groupToday(t, START + 12 * M);
  assert.deepEqual(day3, { index: 2, number: 3, endsAt: START + 15 * M, msLeft: 3 * M });
  assert.equal(g.groupToday(t, START + 40 * M).number, 7);
  // A regular group at the same moment is still on day 1.
  assert.equal(g.groupToday(group(), START + 12 * M).number, 1);
  // The end of the bet and its phases follow the group's day.
  assert.equal(g.groupPhase(t, START + 34 * M), 'running');
  assert.equal(g.groupPhase(t, START + 35 * M), 'finishing');
  assert.equal(g.groupPhase(testGroup({ ends_at: null }), START + 35 * M), 'finishing');
  assert.equal(g.nextBoundary(t, START + 12 * M), START + 15 * M);
});

test('a test group: a missed 5-minute day means out, the next day is not yet a miss', () => {
  const t = testGroup({ my_days: [3, 1, 0, 0, 0, 0, 0] });
  assert.equal(g.myEffectiveStatus(t, START + 9 * M), 'active'); // day 2 still on
  assert.equal(g.myEffectiveStatus(t, START + 10 * M), 'out'); // day 2 is over with 1 set
  assert.equal(g.myEffectiveStatus(group({ my_days: [3, 1, 0, 0, 0, 0, 0] }), START + 10 * M), 'active');
});

test('pool and payout estimate use the group fee: 10 ₽ in a test group', () => {
  assert.equal(g.groupPool(4, 10), 40);
  assert.equal(g.estimatedPayout(4, 4, 10), 10); // everyone finishes: the fee comes back
  assert.equal(g.estimatedPayout(4, 3, 10), 13); // whole rubles
  assert.equal(g.estimatedPayout(3, 0, 10), 10);
  assert.equal(g.estimatedPayout(5, 4), 625); // a regular group as before
  const recruiting = testGroup({ status: 'recruiting', my_settled: false });
  assert.deepEqual(g.groupNotice(recruiting, testGroup({ status: 'cancelled', my_status: 'refunded', my_settled: false })), {
    kind: 'cancelled',
    settled: false,
    amount: 10,
  });
  assert.equal(g.groupNotice(recruiting, testGroup({ status: 'finished', my_status: 'won', my_payout: 0, my_settled: true })).amount, 10);
});

test('a regular and a test group at once: the test group is the main one unless the other is picked', () => {
  const now = START + 12 * M;
  const regular = group({ group_id: 'r', created_at: new Date(now - M).toISOString() });
  const test1 = testGroup({ created_at: new Date(now - 30 * M).toISOString(), my_days: [3, 3, 0, 0, 0, 0, 0] });
  assert.deepEqual(g.activeGroups([regular, test1], now).map((x) => x.id), ['t-1', 'r']);
  assert.equal(g.activeGroup([regular, test1], now).id, 't-1');
  assert.equal(g.activeGroup([regular, test1], now, 'r').id, 'r');
  // A pick that is no longer played falls back to the first one.
  assert.equal(g.activeGroup([regular, test1], now, 'gone').id, 't-1');
  const testOut = testGroup({ my_days: [3, 0, 0, 0, 0, 0, 0] });
  assert.equal(g.activeGroup([regular, testOut], START + 11 * M, 't-1').id, 'r');
});

test('the test option of the create sheet is for admins only, and only without a test group', () => {
  assert.deepEqual(g.createChoices({ isAdmin: false }), [3, 4]);
  assert.deepEqual(g.createChoices(), [3, 4]);
  assert.deepEqual(g.createChoices({ isAdmin: true }), [3, 4, g.TEST_JOIN_HOURS]);
  assert.equal(g.TEST_JOIN_HOURS, 0);
  // In a regular group: an admin can still open a test group, others nothing.
  assert.deepEqual(g.createChoices({ isAdmin: true, canRegular: false }), [0]);
  assert.deepEqual(g.createChoices({ isAdmin: false, canRegular: false }), []);
  // In a test group: only a regular group.
  assert.deepEqual(g.createChoices({ isAdmin: true, canTest: false }), [3, 4]);
});

test('formatDayLength: "24 часа" for a regular day, "5 минут" for a test one', () => {
  const ru = createTranslator('ru');
  const en = createTranslator('en');
  assert.equal(g.formatDayLength(ru, 24 * H), '24 часа');
  assert.equal(g.formatDayLength(ru, 5 * M), '5 минут');
  assert.equal(g.formatDayLength(ru, M), '1 минуту');
  assert.equal(g.formatDayLength(en, 24 * H), '24 hours');
  assert.equal(g.formatDayLength(en, 5 * M), '5 minutes');
  assert.equal(ru('groupBet.missWarning', { day: g.formatDayLength(ru, 5 * M) }).startsWith('День пари длится 5 минут'), true);
});

// ---- the join sheet: the group behind a code (peek_group_bet) ----

const peekRow = (over = {}) => ({
  group_id: 'p1',
  invite_code: 'T3ST42',
  creator_name: ' Артём ',
  status: 'recruiting',
  participants: 2,
  max_participants: 10,
  closes_at: new Date(START + 90 * 1000).toISOString(),
  entry_fee: 10,
  is_test: true,
  day_seconds: 300,
  is_member: false,
  server_now: new Date(START).toISOString(),
  ...over,
});

test('mapPeekRow reads the group behind a code, with the usual defaults', () => {
  const p = g.mapPeekRow(peekRow());
  assert.equal(p.id, 'p1');
  assert.equal(p.creatorName, 'Артём');
  assert.equal(p.status, 'recruiting');
  assert.equal(p.participants, 2);
  assert.equal(p.closesAt, START + 90 * 1000);
  assert.equal(p.serverNow, START);
  assert.equal(p.entryFee, 10);
  assert.equal(p.isTest, true);
  assert.equal(p.dayMs, 5 * M);
  assert.equal(p.isMember, false);
  const old = g.mapPeekRow({ group_id: 'p2', invite_code: 'K7M2QX', status: 'running', creator_name: '' });
  assert.deepEqual([old.entryFee, old.isTest, old.dayMs, old.maxParticipants, old.creatorName], [500, false, 24 * H, 10, '—']);
  assert.equal(g.mapPeekRow({ status: 'weird' }).status, 'recruiting');
  assert.equal(g.mapPeekRow(null), null);
});

test('joinSheetState: a test group can be joined next to a regular one, for its own fee', () => {
  const now = START;
  const ready = (over) => ({ state: 'ready', group: g.mapPeekRow(peekRow(over)) });
  assert.deepEqual(g.joinSheetState({ peek: ready(), balance: 1250, inRegular: true, now }), { kind: 'pay', fee: 10, isTest: true });
  // A regular group while I play in one: no.
  const regular = ready({ is_test: false, entry_fee: 500, day_seconds: 86400 });
  assert.deepEqual(g.joinSheetState({ peek: regular, balance: 1250, inRegular: true, now }), { kind: 'busy', fee: 500, isTest: false });
  assert.equal(g.joinSheetState({ peek: regular, balance: 1250, inRegular: false, now }).kind, 'pay');
  // The balance is checked against the group's fee.
  assert.equal(g.joinSheetState({ peek: ready(), balance: 40, now }).kind, 'pay');
  assert.equal(g.joinSheetState({ peek: ready(), balance: 9, now }).kind, 'topup');
  assert.equal(g.joinSheetState({ peek: regular, balance: 400, now }).kind, 'topup');
});

test('joinSheetState: closed, full, already in it, unknown code, still looking', () => {
  const now = START;
  const ready = (over) => ({ state: 'ready', group: g.mapPeekRow(peekRow(over)) });
  assert.equal(g.joinSheetState({ peek: ready({ status: 'running' }), balance: 1000, now }).kind, 'closed');
  assert.equal(g.joinSheetState({ peek: ready({ status: 'cancelled' }), balance: 1000, now }).kind, 'closed');
  // Recruiting by the server's clock when looked at, but its time is up on the phone now.
  assert.equal(g.joinSheetState({ peek: ready(), balance: 1000, now: START + 91 * 1000 }).kind, 'closed');
  assert.equal(g.joinSheetState({ peek: ready({ participants: 10 }), balance: 1000, now }).kind, 'full');
  assert.equal(g.joinSheetState({ peek: ready({ is_member: true }), balance: 1000, now }).kind, 'member');
  assert.equal(g.joinSheetState({ peek: ready({ is_member: true, status: 'running' }), balance: 1000, now }).kind, 'member');
  assert.equal(g.joinSheetState({ peek: ready({ is_member: true, status: 'finished' }), balance: 1000, now }).kind, 'closed');
  assert.deepEqual(g.joinSheetState({ peek: { state: 'notFound', group: null }, balance: 1000, now }), { kind: 'notFound', fee: 500, isTest: false });
  assert.equal(g.joinSheetState({ peek: { state: 'loading', group: null }, balance: 1000, now }).kind, 'loading');
});

test('joinSheetState: when the group cannot be looked at, the sheet works as before (500 ₽)', () => {
  const failed = { state: 'failed', group: null };
  assert.deepEqual(g.joinSheetState({ peek: failed, balance: 1000, now: START }), { kind: 'pay', fee: 500, isTest: false });
  assert.equal(g.joinSheetState({ peek: failed, balance: 300, now: START }).kind, 'topup');
  assert.equal(g.joinSheetState({ peek: failed, balance: 1000, inRegular: true, now: START }).kind, 'busy');
  assert.equal(g.joinSheetState({ peek: undefined, balance: 1000, now: START }).kind, 'pay');
});

test('latestResult: a test result stays on top for 15 minutes and never hides an older regular one', () => {
  const regularEnded = START - 24 * H; // a regular group decided a day ago: shown for 3 days
  const regular = group({ group_id: 'r', status: 'finished', my_status: 'won', ends_at: new Date(regularEnded).toISOString() });
  const testEnded = START;
  const test1 = testGroup({ group_id: 't', status: 'finished', my_status: 'won', ends_at: new Date(testEnded).toISOString() });
  assert.equal(g.latestResult([regular, test1], testEnded + 10 * M).id, 't'); // the newest, still shown
  assert.equal(g.latestResult([regular, test1], testEnded + 16 * M).id, 'r'); // 3 × 5 minutes are over
  assert.equal(g.latestResult([test1], testEnded + 16 * M), null);
  assert.equal(g.latestResult([regular], regularEnded + 3 * 24 * H + 1), null);
});

test('groupMinParticipants: a test group runs alone, a normal one needs 2', () => {
  const g = require('../lib/groupBetUtils');
  assert.equal(g.groupMinParticipants({ isTest: true }), 1);
  assert.equal(g.groupMinParticipants({ isTest: false }), 2);
  assert.equal(g.groupMinParticipants(null), 2);
});
