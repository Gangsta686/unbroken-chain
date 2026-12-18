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

test('group bet RPCs send the contract parameter names and shape the answers', async () => {
  const client = fakeClient([
    { data: [{ group_id: 'g1', invite_code: 'K7M2QX', closes_at: '2026-12-18T13:00:00Z', new_balance: 750 }], error: null },
    { data: [{ group_id: 'g1', closes_at: '2026-12-18T13:00:00Z', new_balance: 250 }], error: null },
    { data: [{ group_id: 'g1', invite_code: 'K7M2QX', creator_name: 'Оля', participants: 2, max_participants: 10, closes_at: '2026-12-18T13:00:00Z', is_member: false }], error: null },
    { data: [{ group_id: 'g1', status: 'running', my_days: [3, 1], my_status: 'active', my_settled: false, server_now: '2026-12-18T12:00:00Z' }], error: null },
    { data: [{ display_name: 'Оля', days_completed: 1, status: 'active', is_me: false }], error: null },
    { data: [{ day_index: 1, sets_done: 2, completed: false }], error: null },
    { data: [{ status: 'finished', my_payout: 625, new_balance: 1875 }], error: null },
  ]);
  const created = await api.createGroupBet(client, { joinHours: 4, name: 'Артём' });
  assert.deepEqual(client.calls[0], { rpc: 'create_group_bet', params: { p_join_hours: 4, p_display_name: 'Артём' } });
  assert.equal(created.inviteCode, 'K7M2QX');
  assert.equal(created.newBalance, 750);

  const joined = await api.joinGroupBet(client, { code: 'K7M2QX', name: 'Артём' });
  assert.deepEqual(client.calls[1], { rpc: 'join_group_bet', params: { p_code: 'K7M2QX', p_display_name: 'Артём' } });
  assert.equal(joined.newBalance, 250);

  const open = await api.listOpenGroupBets(client);
  assert.equal(client.calls[2].rpc, 'list_open_group_bets');
  assert.equal(open[0].creatorName, 'Оля');

  const mine = await api.fetchMyGroupBets(client);
  assert.equal(client.calls[3].rpc, 'get_my_group_bets');
  assert.deepEqual(mine[0].myDays, [3, 1, 0, 0, 0, 0, 0]);
  assert.equal(mine[0].mySettled, false);
  assert.equal(mine[0].serverNow, Date.parse('2026-12-18T12:00:00Z'));

  const members = await api.fetchGroupBetMembers(client, 'g1');
  assert.deepEqual(client.calls[4], { rpc: 'get_group_bet_members', params: { p_group_id: 'g1' } });
  assert.equal(members[0].daysCompleted, 1);

  const saved = await api.logGroupSets(client, { groupId: 'g1', sets: 2 });
  assert.deepEqual(client.calls[5], { rpc: 'log_group_set', params: { p_group_id: 'g1', p_sets_done: 2 } });
  assert.equal(saved.sets_done, 2);

  const synced = await api.syncGroupBet(client, 'g1');
  assert.deepEqual(client.calls[6], { rpc: 'sync_group_bet', params: { p_group_id: 'g1' } });
  assert.deepEqual(synced, { status: 'finished', myPayout: 625, newBalance: 1875 });
});

test('group bet errors keep their own codes', async () => {
  for (const code of ['group_not_found', 'recruitment_closed', 'group_full', 'already_in_group_bet', 'invalid_join_hours',
    'not_a_member', 'group_not_running', 'participant_out', 'invalid_sets', 'insufficient_balance', 'already_joined',
    'too_many_groups', 'set_too_soon']) {
    const client = fakeClient([{ data: null, error: { message: code } }]);
    await assert.rejects(api.joinGroupBet(client, { code: 'X', name: 'Y' }), (err) => err.code === code);
  }
});

test('fetchIsAdmin asks is_admin(uid) for the user; anything but true is "no"', async () => {
  const client = fakeClient([
    { data: true, error: null },
    { data: false, error: null },
    { data: null, error: null },
    { data: null, error: { message: 'permission denied for function is_admin' } },
  ]);
  assert.equal(await api.fetchIsAdmin(client, 'u1'), true);
  assert.deepEqual(client.calls[0], { rpc: 'is_admin', params: { uid: 'u1' } });
  assert.equal(await api.fetchIsAdmin(client, 'u1'), false);
  assert.equal(await api.fetchIsAdmin(client, 'u1'), false);
  await assert.rejects(api.fetchIsAdmin(client, 'u1')); // the app treats an error as "not an admin"
});

test('createGroupBet with 0 hours asks for a test group', async () => {
  const client = fakeClient([{ data: [{ group_id: 't1', invite_code: 'T3ST42', closes_at: '2026-12-18T10:02:00Z', new_balance: 990 }], error: null }]);
  const res = await api.createGroupBet(client, { joinHours: 0, name: '' });
  assert.deepEqual(client.calls[0], { rpc: 'create_group_bet', params: { p_join_hours: 0, p_display_name: '' } });
  assert.equal(res.newBalance, 990);
});

test('fetchGroupByCode looks at the group behind a code (peek_group_bet)', async () => {
  const client = fakeClient([
    { data: [{ group_id: 't1', invite_code: 'T3ST42', creator_name: 'Артём', status: 'recruiting', participants: 1, max_participants: 10, closes_at: '2026-12-18T10:02:00Z', entry_fee: 10, is_test: true, day_seconds: 300, is_member: false, server_now: '2026-12-18T10:00:30Z' }], error: null },
    { data: null, error: { message: 'P0001: group_not_found' } },
  ]);
  const group = await api.fetchGroupByCode(client, 'T3ST42');
  assert.deepEqual(client.calls[0], { rpc: 'peek_group_bet', params: { p_code: 'T3ST42' } });
  assert.deepEqual([group.id, group.entryFee, group.isTest, group.dayMs, group.isMember], ['t1', 10, true, 300000, false]);
  await assert.rejects(api.fetchGroupByCode(client, 'ZZZZZZ'), (e) => e.code === 'group_not_found');
});
