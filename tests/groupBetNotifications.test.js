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

test('running: today done means no reminder for today; inside the last 3 hours none either', () => {
  const now = START + 2 * DAY + 5 * H;
  const done = n.planGroupNotifications([group({ my_days: [3, 3, 3, 0, 0, 0, 0] })], now);
  assert.equal(ids(done).includes('group:g1:day:2'), false);
  assert.equal(ids(done)[0], 'group:g1:day:3');
  const late = n.planGroupNotifications([group()], START + 3 * DAY - 2 * H); // 2 h left of day 3
  assert.equal(ids(late).includes('group:g1:day:2'), false);
  // Less than a minute ahead: not scheduled.
  const edge = n.planGroupNotifications([group()], START + 3 * DAY - 3 * H - 30 * 1000);
  assert.equal(ids(edge).includes('group:g1:day:2'), false);
  const justIn = n.planGroupNotifications([group()], START + 3 * DAY - 3 * H - 61 * 1000);
  assert.equal(ids(justIn)[0], 'group:g1:day:2');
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

test('recruiting: the closing; with 2+ players also the days and the end, alone only the closing', () => {
  const now = START - 2 * H;
  const recruiting = (participants) => group({ status: 'recruiting', starts_at: null, ends_at: null, participants, my_days: [] });
  const alone = n.planGroupNotifications([recruiting(1)], now);
  assert.deepEqual(ids(alone), ['group:g1:close']);
  assert.equal(alone[0].at, START);
  assert.equal(alone[0].participants, 1);
  const two = n.planGroupNotifications([recruiting(2)], now);
  assert.deepEqual(ids(two), ['group:g1:close', ...Array.from({ length: 7 }, (_, d) => `group:g1:day:${d}`), 'group:g1:end']);
  assert.equal(two[1].at, START + DAY - 3 * H);
  assert.equal(two[1].setsLeft, 3);
  assert.equal(two[two.length - 1].at, START + 7 * DAY);
  // Recruitment closing in less than a minute: no closing notification.
  assert.deepEqual(n.planGroupNotifications([recruiting(1)], START - 30 * 1000), []);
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

test('identifiers: fixed per group, all of them known for cancelling', () => {
  const all = n.groupNotificationIds('g1');
  assert.equal(all.length, 9);
  assert.equal(all[0], 'group:g1:close');
  assert.equal(all[8], 'group:g1:end');
  assert.equal(all.every(n.isGroupNotificationId), true);
  assert.equal(n.isGroupNotificationId('3f2a-habit'), false);
  const plan = n.planGroupNotifications([group()], START + 2 * DAY + 5 * H);
  assert.equal(plan.every((i) => all.includes(i.id)), true);
});

test('texts: closing with and without other players, sets left, the end; tap data', () => {
  const ru = createTranslator('ru');
  const en = createTranslator('en');
  assert.match(n.groupNotificationContent(ru, { kind: 'close', participants: 3 }).body, /Пари началось/);
  assert.match(n.groupNotificationContent(ru, { kind: 'close', participants: 1 }).body, /Без новых участников группа отменяется/);
  assert.deepEqual(n.groupNotificationContent(ru, { kind: 'day', setsLeft: 2 }), {
    title: 'Осталось 3 часа',
    body: 'Сделайте ещё 2 подхода в групповом пари, иначе вы выбываете.',
  });
  assert.equal(n.groupNotificationContent(ru, { kind: 'day', setsLeft: 1 }).body, 'Сделайте ещё 1 подход в групповом пари, иначе вы выбываете.');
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
