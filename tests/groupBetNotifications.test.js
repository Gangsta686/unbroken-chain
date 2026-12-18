'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTranslator } = require('../lib/i18n');
const g = require('../lib/groupBetUtils');
const n = require('../lib/groupBetNotifications');

const H = 60 * 60 * 1000;
const DAY = 24 * H;
const START = Date.parse('2026-12-18T10:00:00Z');

const group = (over = {}) =>
  g.mapMyGroupRow({
    group_id: 'g1',
    invite_code: 'K7M2QX',
    status: 'running',
    created_at: new Date(START - 3 * H).toISOString(),
    closes_at: new Date(START).toISOString(),
    starts_at: new Date(START).toISOString(),
    ends_at: new Date(START + 7 * DAY).toISOString(),
    participants: 4,
    max_participants: 10,
    my_status: 'active',
    my_payout: 0,
    my_days: [3, 3, 1, 0, 0, 0, 0],
    my_settled: false,
    ...over,
  });

const ids = (items) => items.map((i) => i.id);

test('running: a reminder 3 hours before the end of each day still to do, and the end', () => {
  const now = START + 2 * DAY + 5 * H; // day 3, 1 of 3 sets done
  const plan = n.planGroupNotifications([group()], now);
  assert.deepEqual(ids(plan), ['group:g1:day:2', 'group:g1:day:3', 'group:g1:day:4', 'group:g1:day:5', 'group:g1:day:6', 'group:g1:end']);
  const today = plan[0];
  assert.equal(today.at, START + 3 * DAY - 3 * H);
  assert.equal(today.setsLeft, 2);
  assert.equal(plan[1].setsLeft, 3);
  assert.equal(plan[plan.length - 1].at, START + 7 * DAY);
});

test('running: today done means no reminder for today; once its moment has passed, none', () => {
  const now = START + 2 * DAY + 5 * H;
  const done = n.planGroupNotifications([group({ my_days: [3, 3, 3, 0, 0, 0, 0] })], now);
  assert.equal(ids(done).includes('group:g1:day:2'), false);
  assert.equal(ids(done)[0], 'group:g1:day:3');
  const late = n.planGroupNotifications([group()], START + 3 * DAY - 2 * H); // 2 h left of day 3
  assert.equal(ids(late).includes('group:g1:day:2'), false);
});

test('less than a minute ahead: still in the plan (a scheduled one is kept) but marked as soon', () => {
  const edge = n.planGroupNotifications([group()], START + 3 * DAY - 3 * H - 30 * 1000);
  assert.equal(edge[0].id, 'group:g1:day:2');
  assert.equal(edge[0].isSoon, true);
  const later = n.planGroupNotifications([group()], START + 3 * DAY - 3 * H - 61 * 1000);
  assert.equal(later[0].id, 'group:g1:day:2');
  assert.equal(later[0].isSoon, false);
  assert.equal(later.slice(1).some((i) => i.isSoon), false);
});

test('nothing for groups I am out of, cancelled or finished groups', () => {
  const now = START + 2 * DAY + 5 * H;
  assert.deepEqual(n.planGroupNotifications([group({ my_status: 'out' })], now), []);
  // Out by a missed day even before the server says so.
  assert.deepEqual(n.planGroupNotifications([group({ my_days: [3, 2, 0, 0, 0, 0, 0] })], now), []);
  assert.deepEqual(n.planGroupNotifications([group({ status: 'cancelled', my_status: 'refunded' })], now), []);
  assert.deepEqual(n.planGroupNotifications([group({ status: 'finished', my_status: 'won', my_payout: 625 })], now), []);
  assert.deepEqual(n.planGroupNotifications(null, now), []);
});

const recruiting = (participants, over = {}) =>
  group({ status: 'recruiting', starts_at: null, ends_at: null, participants, my_days: [], ...over });

test('recruiting alone: only the closing, no day reminders (the group may still be cancelled)', () => {
  const alone = n.planGroupNotifications([recruiting(1)], START - 2 * H);
  assert.deepEqual(ids(alone), ['group:g1:close']);
  assert.equal(alone[0].at, START);
  assert.equal(alone[0].participants, 1);
  assert.equal(alone[0].isSoon, false);
  // Closing in less than a minute: kept in the plan, marked as soon.
  const soon = n.planGroupNotifications([recruiting(1)], START - 30 * 1000);
  assert.deepEqual(ids(soon), ['group:g1:close']);
  assert.equal(soon[0].isSoon, true);
  // Recruitment time is up and still alone: nothing (no start is certain).
  assert.deepEqual(n.planGroupNotifications([recruiting(1)], START + 10 * 1000), []);
});

test('recruiting with 2+ players: the closing, the days and the end; past its closing it counts as running', () => {
  const two = n.planGroupNotifications([recruiting(2)], START - 2 * H);
  assert.deepEqual(ids(two), ['group:g1:close', ...Array.from({ length: 7 }, (_, d) => `group:g1:day:${d}`), 'group:g1:end']);
  assert.equal(two[1].at, START + DAY - 3 * H);
  assert.equal(two[1].setsLeft, 3);
  assert.equal(two[two.length - 1].at, START + 7 * DAY);
  // The server has not said "running" yet: the closing is gone, the days and the end stay.
  const overdue = n.planGroupNotifications([recruiting(3)], START + 5 * 60 * 1000);
  assert.deepEqual(ids(overdue), [...Array.from({ length: 7 }, (_, d) => `group:g1:day:${d}`), 'group:g1:end']);
  assert.equal(overdue.some((i) => i.isSoon), false);
});

test('several groups: my active group only, sorted by time', () => {
  const now = START + 2 * DAY + 5 * H;
  const old = group({ group_id: 'old', my_status: 'out' });
  const fresh = group({ group_id: 'new', status: 'recruiting', closes_at: new Date(now + H).toISOString(), starts_at: null, ends_at: null, participants: 1, my_days: [] });
  assert.deepEqual(ids(n.planGroupNotifications([old, fresh], now)), ['group:new:close']);
});

test('plan times follow the server clock once the group times are moved by the offset', () => {
  const offset = -2 * H; // the phone is 2 hours ahead
  const serverNow = START + 2 * DAY + 5 * H;
  const phoneNow = serverNow - offset;
  const shifted = g.shiftGroupTimes(group(), offset);
  const [today] = n.planGroupNotifications([shifted], phoneNow);
  // 3 hours before the end of the server's day 3, on the phone's clock.
  assert.equal(today.at - phoneNow, START + 3 * DAY - 3 * H - serverNow);
});

test('identifiers: fixed per group and moment, recognised as group ones', () => {
  const plan = n.planGroupNotifications([recruiting(2)], START - 2 * H);
  assert.equal(new Set(ids(plan)).size, plan.length);
  assert.equal(plan.every((i) => n.isGroupNotificationId(i.id)), true);
  assert.deepEqual(ids(n.planGroupNotifications([recruiting(2)], START - H)), ids(plan)); // the same next time
  assert.equal(n.isGroupNotificationId('3f2a-habit'), false);
  assert.equal(n.isGroupNotificationId(undefined), false);
});

test('texts: closing with and without other players, sets left, the end; tap data', () => {
  const ru = createTranslator('ru');
  const en = createTranslator('en');
  assert.match(n.groupNotificationContent(ru, { kind: 'close', participants: 3 }).body, /Пари началось/);
  // Alone when planned: friends may have joined since, so it does not say the group is cancelled.
  assert.deepEqual(n.groupNotificationContent(ru, { kind: 'close', participants: 1 }), {
    title: 'Набор закрыт',
    body: 'Откройте приложение: если в группу кто-то вступил, пари уже началось и идёт первый день. Если нет — группа отменится, а взнос 500\u00a0₽ вернётся на баланс.',
  });
  assert.match(n.groupNotificationContent(en, { kind: 'close', participants: 1 }).body, /^Open the app: if someone joined/);
  // Android may deliver late: no exact time promised.
  assert.deepEqual(n.groupNotificationContent(ru, { kind: 'day', setsLeft: 2 }), {
    title: 'Осталось меньше 3 часов',
    body: 'Сделайте ещё 2 подхода в групповом пари до конца дня, иначе вы выбываете.',
  });
  assert.equal(n.groupNotificationContent(ru, { kind: 'day', setsLeft: 1 }).body, 'Сделайте ещё 1 подход в групповом пари до конца дня, иначе вы выбываете.');
  assert.equal(n.groupNotificationContent(en, { kind: 'day', setsLeft: 3 }).title, 'Less than 3 hours left');
  assert.equal(n.groupNotificationContent(en, { kind: 'end' }).title, 'The group bet is over');
  for (const t of [ru, en]) {
    for (const item of [{ kind: 'close', participants: 1 }, { kind: 'close', participants: 2 }, { kind: 'day', setsLeft: 3 }, { kind: 'end' }]) {
      const { title, body } = n.groupNotificationContent(t, item);
      assert.equal(/groupBet\./.test(title + body), false, `${item.kind}: text found`);
      assert.equal(/!/.test(title + body), false, 'no exclamation marks');
    }
    assert.notEqual(t('groupBet.notify.channel'), 'groupBet.notify.channel');
  }
  const data = n.groupNotificationData({ groupId: 'g1', kind: 'day' });
  assert.equal(n.isGroupNotificationData(data), true);
  assert.equal(n.isGroupNotificationData({}), false);
  assert.equal(n.isGroupNotificationData(null), false);
});

// ---- test groups: a "day" of 5 minutes, the reminder 1 minute before its end ----

const M = 60 * 1000;
const testGroup = (over = {}) =>
  group({
    group_id: 't1',
    is_test: true,
    day_seconds: 300,
    entry_fee: 10,
    ends_at: new Date(START + 35 * M).toISOString(),
    my_days: [3, 1, 0, 0, 0, 0, 0],
    ...over,
  });

test('test group (day_seconds 300): a reminder 1 minute before the end of today and tomorrow, the end after 35 minutes', () => {
  const now = START + 6 * M; // day 2, 1 of 3 sets done
  const plan = n.planGroupNotifications([testGroup()], now);
  // Only today and tomorrow: dropping out with the app closed leaves at most two stale reminders.
  assert.deepEqual(ids(plan), ['group:t1:day:1', 'group:t1:day:2', 'group:t1:end']);
  assert.equal(plan[0].at, START + 10 * M - M);
  assert.equal(plan[0].setsLeft, 2);
  assert.equal(plan[1].at, START + 15 * M - M);
  assert.equal(plan[2].at, START + 35 * M);
  // Later reads plan the next days.
  assert.deepEqual(ids(n.planGroupNotifications([testGroup({ my_days: [3, 3, 3, 3, 3, 0, 0] })], START + 26 * M)), ['group:t1:day:5', 'group:t1:day:6', 'group:t1:end']);
  // A regular group still gets all its days at once.
  assert.equal(n.planGroupNotifications([group()], START + 2 * DAY + 5 * H).length, 6);
  assert.equal(plan.every((i) => i.isTest && i.entryFee === 10), true);
  assert.equal(n.TEST_DAY_REMINDER_LEAD_MS, M);
  // Under a minute before the end of today: kept if scheduled, not scheduled anew.
  const late = n.planGroupNotifications([testGroup()], START + 8 * M + 30 * 1000);
  assert.equal(late[0].id, 'group:t1:day:1');
  assert.equal(late[0].isSoon, true);
  // Without an end from the server: 7 days of 5 minutes.
  const noEnd = n.planGroupNotifications([testGroup({ ends_at: null })], now);
  assert.equal(noEnd[noEnd.length - 1].at, START + 35 * M);
});

test('test group recruiting: closing after 2 minutes, then its 5-minute days (alone too)', () => {
  const created = START - 2 * M;
  const rec = (participants) =>
    testGroup({ status: 'recruiting', created_at: new Date(created).toISOString(), starts_at: null, ends_at: null, participants, my_days: [] });
  assert.deepEqual(ids(n.planGroupNotifications([rec(1)], created + 1000)), ['group:t1:close', 'group:t1:day:0', 'group:t1:day:1', 'group:t1:end']);
  const plan = n.planGroupNotifications([rec(2)], created + 1000);
  assert.equal(plan[0].id, 'group:t1:close');
  assert.equal(plan[0].at, START);
  assert.equal(plan[1].id, 'group:t1:day:0');
  assert.equal(plan[1].at, START + 4 * M);
  assert.deepEqual(ids(plan), ['group:t1:close', 'group:t1:day:0', 'group:t1:day:1', 'group:t1:end']);
  assert.equal(plan[plan.length - 1].at, START + 35 * M);
});

test('test group texts: "less than a minute" without a time promised; no refund promise when alone', () => {
  const ru = createTranslator('ru');
  const en = createTranslator('en');
  const day = { kind: 'day', setsLeft: 2, isTest: true, entryFee: 10 };
  assert.deepEqual(n.groupNotificationContent(ru, day), {
    title: 'Осталось меньше минуты',
    body: 'Сделайте ещё 2 подхода в групповом пари до конца дня, иначе вы выбываете.',
  });
  assert.equal(n.groupNotificationContent(en, day).title, 'Less than a minute left');
  // A test group starts even alone, so its closing never promises a refund.
  const alone = n.groupNotificationContent(ru, { kind: 'close', participants: 1, isTest: true, entryFee: 10 });
  assert.equal(alone.body, 'Пари началось: 7 дней по 3 подхода в день. Первый день уже идёт.');
  const normalAlone = n.groupNotificationContent(ru, { kind: 'close', participants: 1, isTest: false, entryFee: 500 });
  assert.match(normalAlone.body, /взнос 500\u00a0₽ вернётся/);
  for (const t of [ru, en]) {
    const { title, body } = n.groupNotificationContent(t, day);
    assert.equal(/!|\d{1,2}:\d{2}/.test(title + body), false, 'no exclamation marks, no clock time');
  }
});

test('a lone test group plans its days while recruiting (it starts alone)', () => {
  const MIN = 60 * 1000;
  const lone = recruiting(1, {
    is_test: true,
    day_seconds: 300,
    entry_fee: 10,
    closes_at: new Date(START).toISOString(),
    starts_at: new Date(START).toISOString(),
    ends_at: new Date(START + 35 * MIN).toISOString(),
  });
  const plan = n.planGroupNotifications([lone], START - MIN);
  assert.equal(plan[0].id, 'group:g1:close');
  assert.ok(plan.some((i) => i.kind === 'day'), 'day reminders are planned');
  // A lone normal group still waits for a second player.
  assert.deepEqual(ids(n.planGroupNotifications([recruiting(1)], START - MIN)), ['group:g1:close']);
});
