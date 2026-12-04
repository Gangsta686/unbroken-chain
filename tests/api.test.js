'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../lib/api');

/** Fake supabase client: records every call and answers from a queue. */
function fakeClient(answers) {
  const calls = [];
  const queue = answers.slice();
  const next = () => queue.shift() ?? { data: null, error: null };
  const builder = (table) => {
    const chain = { table, ops: [] };
    calls.push(chain);
    const proxy = new Proxy(chain, {
      get(target, prop) {
        if (prop === 'then') {
          const answer = next();
          return (resolve) => resolve(answer);
        }
        if (prop === 'maybeSingle' || prop === 'single') {
          return () => Promise.resolve(next());
        }
        return (...args) => {
          target.ops.push([prop, ...args]);
          return proxy;
        };
      },
    });
    return proxy;
  };
  return {
    calls,
    from: (table) => builder(table),
    rpc: (name, params) => {
      calls.push({ rpc: name, params });
      return Promise.resolve(next());
    },
  };
}

test('errorCode maps server and network errors', () => {
  assert.equal(api.errorCode({ message: 'P0001: insufficient_balance' }), 'insufficient_balance');
  assert.equal(api.errorCode(new TypeError('Network request failed')), 'network');
  assert.equal(api.errorCode({ message: 'weird' }), 'unknown');
});

test('updateProfile never sends balance, xp or level', async () => {
  const client = fakeClient([{ data: { id: 'u1' }, error: null }]);
  await api.updateProfile(client, 'u1', { display_name: 'Alex', balance: 999999, xp: 5, level: 99 });
  const update = client.calls[0].ops.find(([op]) => op === 'update');
  assert.deepEqual(update[1], { display_name: 'Alex' });
});

test('updateProfile with nothing editable just reads the profile', async () => {
  const client = fakeClient([{ data: { id: 'u1' }, error: null }]);
  const profile = await api.updateProfile(client, 'u1', { balance: 1 });
  assert.equal(profile.id, 'u1');
  assert.equal(client.calls[0].ops.some(([op]) => op === 'update'), false);
});

test('ensureProfile inserts only safe columns for a new user', async () => {
  const client = fakeClient([
    { data: null, error: null },
    { data: { id: 'u1', balance: 0 }, error: null },
  ]);
  await api.ensureProfile(client, { userId: 'u1', displayName: 'Alex', language: 'ru', timezone: 'Europe/Moscow' });
  const insert = client.calls[1].ops.find(([op]) => op === 'insert');
  assert.deepEqual(insert[1], { id: 'u1', display_name: 'Alex', language: 'ru', timezone: 'Europe/Moscow' });
});

test('ensureProfile updates a changed time zone of an existing profile', async () => {
  const client = fakeClient([
    { data: { id: 'u1', timezone: 'UTC' }, error: null },
    { data: { id: 'u1', timezone: 'Asia/Tbilisi' }, error: null },
  ]);
  const profile = await api.ensureProfile(client, { userId: 'u1', timezone: 'Asia/Tbilisi' });
  assert.equal(profile.timezone, 'Asia/Tbilisi');
});

test('completeHabit calls the server RPC and returns the first row', async () => {
  const client = fakeClient([{ data: [{ xp_awarded: 15, total_xp: 15 }], error: null }]);
  const row = await api.completeHabit(client, {
    habit: { id: 'h1', title: 'Read', category: 'focus', priority: 'medium' },
    dateKey: '2026-11-28',
  });
  assert.equal(row.xp_awarded, 15);
  assert.deepEqual(client.calls[0], {
    rpc: 'complete_habit',
    params: { p_habit_id: 'h1', p_habit_title: 'Read', p_habit_category: 'focus', p_priority: 'medium', p_done_date: '2026-11-28' },
  });
});

test('RPC errors become ApiError with a known code', async () => {
  const client = fakeClient([{ data: null, error: { message: 'already_done' } }]);
  await assert.rejects(
    api.completeHabit(client, { habit: { id: 'h1' }, dateKey: '2026-11-28' }),
    (e) => e instanceof api.ApiError && e.code === 'already_done'
  );
});

test('fetchWeek skips the marks query when nobody joined', async () => {
  const client = fakeClient([{ data: [], error: null }]);
  const week = await api.fetchWeek(client, { weekStart: '2026-11-23', userId: 'u1' });
  assert.deepEqual(week, { participants: [], marks: [] });
  assert.equal(client.calls.length, 1);
});

test('fetchWeek maps participants and loads their marks', async () => {
  const client = fakeClient([
    { data: [{ id: 'p1', user_id: 'u1', display_name: 'Me', status: 'in_progress', entry_fee: 500 }], error: null },
    { data: [{ participant_id: 'p1', mark_date: '2026-11-23', completed: true }], error: null },
  ]);
  const week = await api.fetchWeek(client, { weekStart: '2026-11-23', userId: 'u1' });
  assert.equal(week.participants[0].isMe, true);
  assert.equal(week.marks.length, 1);
});

test('joinWeekly returns the participant and new balance', async () => {
  const client = fakeClient([{ data: [{ participant_id: 'p9', participant_user_id: 'u1', new_balance: 700 }], error: null }]);
  const res = await api.joinWeekly(client, { name: 'Me', weekStart: '2026-11-30', userId: 'u1' });
  assert.equal(res.participant.id, 'p9');
  assert.equal(res.newBalance, 700);
  assert.deepEqual(client.calls[0].params, { participant_name: 'Me', target_week_start: '2026-11-30' });
});
