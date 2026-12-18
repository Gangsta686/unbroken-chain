'use strict';

/**
 * Data access over Supabase (repository layer). The client is passed in so the
 * functions can be tested with a fake one. Money, XP and bet results are only
 * changed through server RPCs; the app never writes those columns.
 */

const { mapParticipantRow, normalizeJoinChallengeResponse, weekDays } = require('./challengeUtils');
const {
  GROUP_ERROR_CODES,
  mapMemberRow,
  mapMyGroupRow,
  mapOpenGroupRow,
  mapPeekRow,
  normalizeEntryResponse,
  normalizeSyncResponse,
} = require('./groupBetUtils');

// Group bet codes come first: "group_not_found" must not be read as the shorter "not_found".
const KNOWN_ERROR_CODES = Object.freeze([
  ...GROUP_ERROR_CODES.filter((code) => code !== 'insufficient_balance' && code !== 'already_joined'),
  'auth_required', 'name_required', 'week_invalid', 'profile_not_found', 'already_joined',
  'name_taken', 'challenge_full', 'insufficient_balance', 'challenge_not_found', 'not_joined',
  'challenge_closed', 'week_not_active', 'already_out', 'week_not_over', 'date_invalid',
  'already_done', 'daily_limit', 'not_found', 'habit_invalid', 'photo_invalid',
]);

const PROFILE_COLUMNS =
  'id, display_name, balance, xp, level, current_streak, best_streak, language, notifications_enabled, timezone';
const EDITABLE_PROFILE_FIELDS = Object.freeze(['display_name', 'language', 'notifications_enabled', 'timezone']);
const PARTICIPANT_COLUMNS = 'id, user_id, week_start, display_name, status, entry_fee, joined_at, settled_at, payout';

class ApiError extends Error {
  constructor(code, cause) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.cause = cause;
  }
}

function errorCode(error) {
  const text = String(error?.message ?? error ?? '');
  const known = KNOWN_ERROR_CODES.find((code) => text.includes(code));
  if (known) return known;
  if (/network|fetch|timeout|Failed to fetch/i.test(text)) return 'network';
  return 'unknown';
}

async function run(query) {
  const { data, error } = await query;
  if (error) throw new ApiError(errorCode(error), error);
  return data;
}

const firstRow = (data) => (Array.isArray(data) ? data[0] ?? null : data ?? null);

// ---- profile ---------------------------------------------------------------

async function fetchProfile(client, userId) {
  return run(client.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle());
}

/** Creates the profile row on first sign-in (only harmless columns are allowed). */
async function ensureProfile(client, { userId, displayName, language, timezone }) {
  const existing = await fetchProfile(client, userId);
  if (existing) {
    if (timezone && existing.timezone !== timezone) {
      return updateProfile(client, userId, { timezone });
    }
    return existing;
  }
  return run(
    client
      .from('profiles')
      .insert({ id: userId, display_name: displayName || null, language, timezone })
      .select(PROFILE_COLUMNS)
      .single()
  );
}

/** Updates only the columns users may change themselves. */
async function updateProfile(client, userId, patch) {
  const safe = Object.fromEntries(
    Object.entries(patch ?? {}).filter(([key]) => EDITABLE_PROFILE_FIELDS.includes(key))
  );
  if (Object.keys(safe).length === 0) return fetchProfile(client, userId);
  return run(client.from('profiles').update(safe).eq('id', userId).select(PROFILE_COLUMNS).single());
}

// ---- habit checks ----------------------------------------------------------

async function fetchCompletions(client, userId, sinceKey) {
  return run(
    client
      .from('habit_completions')
      .select('habit_id, habit_title, habit_category, done_date, status, xp_awarded, created_at')
      .eq('user_id', userId)
      .gte('done_date', sinceKey)
      .order('done_date', { ascending: true })
  );
}

/** @returns {Promise<{completion_id:string, xp_awarded:number, total_xp:number, new_level:number, current_streak:number}>} */
async function completeHabit(client, { habit, dateKey }) {
  const data = await run(
    client.rpc('complete_habit', {
      p_habit_id: habit.id,
      p_habit_title: habit.title,
      p_habit_category: habit.category,
      p_priority: habit.priority,
      p_done_date: dateKey,
    })
  );
  return firstRow(data);
}

async function uncompleteHabit(client, { habitId, dateKey }) {
  const data = await run(client.rpc('uncomplete_habit', { p_habit_id: habitId, p_done_date: dateKey }));
  return firstRow(data);
}

// ---- weekly bet ------------------------------------------------------------

/** Participants and daily marks of one week. */
async function fetchWeek(client, { weekStart, userId }) {
  const rows = await run(
    client
      .from('weekly_challenge_participants')
      .select(PARTICIPANT_COLUMNS)
      .eq('week_start', weekStart)
      .order('joined_at', { ascending: true })
  );
  const participants = (rows ?? []).map((row) => mapParticipantRow(row, userId));
  if (participants.length === 0) return { participants, marks: [] };
  const days = weekDays(weekStart);
  const marks = await run(
    client
      .from('weekly_challenge_marks')
      .select('participant_id, mark_date, sets_done, completed')
      .in('participant_id', participants.map((p) => p.id))
      .gte('mark_date', days[0])
      .lte('mark_date', days[days.length - 1])
  );
  return { participants, marks: marks ?? [] };
}

async function fetchMyBets(client, userId, limit = 20) {
  const rows = await run(
    client
      .from('weekly_challenge_participants')
      .select(PARTICIPANT_COLUMNS)
      .eq('user_id', userId)
      .order('week_start', { ascending: false })
      .limit(limit)
  );
  return (rows ?? []).map((row) => ({ ...mapParticipantRow(row, userId), settledAt: row.settled_at, payout: row.payout ?? 0 }));
}

async function joinWeekly(client, { name, weekStart, userId }) {
  const data = await run(
    client.rpc('join_weekly_challenge', { participant_name: name, target_week_start: weekStart })
  );
  return normalizeJoinChallengeResponse(data, userId);
}

async function logChallengeSets(client, { weekStart, sets }) {
  return firstRow(await run(client.rpc('log_challenge_set', { p_week_start: weekStart, p_sets_done: sets })));
}

async function settleWeek(client, weekStart) {
  return firstRow(await run(client.rpc('settle_weekly_challenge', { p_week_start: weekStart })));
}

// ---- group bet -------------------------------------------------------------

/**
 * Opens a group (the fee is taken at once). joinHours 0 opens a test group: admins only, the
 * server refuses others with invalid_join_hours. @returns {Promise<{groupId, inviteCode, closesAt, newBalance}>}
 */
async function createGroupBet(client, { joinHours, name }) {
  const data = await run(client.rpc('create_group_bet', { p_join_hours: joinHours, p_display_name: name }));
  return normalizeEntryResponse(data);
}

/** Joins a group by its invite code (the open list joins by code too). @returns {Promise<{groupId, closesAt, newBalance}>} */
async function joinGroupBet(client, { code, name }) {
  const data = await run(client.rpc('join_group_bet', { p_code: code, p_display_name: name }));
  return normalizeEntryResponse(data);
}

/**
 * The group behind an invite code, before joining: creator, players, closing time, fee and mode.
 * Charges nothing. Fails with group_not_found for an unknown or malformed code.
 */
async function fetchGroupByCode(client, code) {
  return mapPeekRow(firstRow(await run(client.rpc('peek_group_bet', { p_code: code }))));
}

/** Whether this user is an admin (may open test groups): is_admin(uid). Anything but true is "no". */
async function fetchIsAdmin(client, userId) {
  return (await run(client.rpc('is_admin', { uid: userId }))) === true;
}

async function listOpenGroupBets(client) {
  const rows = await run(client.rpc('list_open_group_bets'));
  return (rows ?? []).map(mapOpenGroupRow).filter(Boolean);
}

async function fetchMyGroupBets(client) {
  const rows = await run(client.rpc('get_my_group_bets'));
  return (rows ?? []).map(mapMyGroupRow).filter(Boolean);
}

async function fetchGroupBetMembers(client, groupId) {
  const rows = await run(client.rpc('get_group_bet_members', { p_group_id: groupId }));
  return (rows ?? []).map(mapMemberRow).filter(Boolean);
}

/** Sets the number of sets done today (0..3). @returns {Promise<{day_index, sets_done, completed}|null>} */
async function logGroupSets(client, { groupId, sets }) {
  return firstRow(await run(client.rpc('log_group_set', { p_group_id: groupId, p_sets_done: sets })));
}

/** Idempotent: closes recruitment or settles the bet once its time is up. */
async function syncGroupBet(client, groupId) {
  return normalizeSyncResponse(await run(client.rpc('sync_group_bet', { p_group_id: groupId })));
}

// ---- rating & payments -----------------------------------------------------

async function fetchLeaderboard(client, limit = 50) {
  return run(
    client
      .from('all_time_leaderboard')
      .select('user_id, display_name, xp, level, current_streak, best_streak, wins')
      .limit(limit)
  );
}

async function fetchInvoices(client, limit = 20) {
  return run(
    client
      .from('my_invoices')
      .select('id, provider, source_currency, source_amount_minor, balance_amount_minor, status, created_at, paid_at')
      .order('created_at', { ascending: false })
      .limit(limit)
  );
}

module.exports = {
  ApiError,
  EDITABLE_PROFILE_FIELDS,
  completeHabit,
  createGroupBet,
  ensureProfile,
  errorCode,
  fetchCompletions,
  fetchGroupBetMembers,
  fetchGroupByCode,
  fetchIsAdmin,
  fetchInvoices,
  fetchLeaderboard,
  fetchMyBets,
  fetchMyGroupBets,
  fetchProfile,
  fetchWeek,
  joinGroupBet,
  joinWeekly,
  listOpenGroupBets,
  logChallengeSets,
  logGroupSets,
  settleWeek,
  syncGroupBet,
  uncompleteHabit,
  updateProfile,
};
