'use strict';

/**
 * Weekly bet ("Пари недели"): pure helpers.
 * Money and statuses are decided on the server; these helpers only shape data for the screen.
 */

const { addDays, toDateKey } = require('./streak');
const { weekStartOf } = require('./habits');

const ENTRY_FEE = 500;
const MAX_PARTICIPANTS = 10;
const SETS_PER_DAY = 3;
const WEEK_DAYS = 7;

const KNOWN_JOIN_ERRORS = Object.freeze([
  'auth_required',
  'name_required',
  'week_invalid',
  'profile_not_found',
  'already_joined',
  'name_taken',
  'challenge_full',
  'insufficient_balance',
  'challenge_not_found',
]);

/** Exercises rotate through the week; every participant gets the same one on the same day. */
const EXERCISES = Object.freeze([
  Object.freeze({ key: 'squats', amount: 20, unit: 'reps' }),
  Object.freeze({ key: 'pushups', amount: 15, unit: 'reps' }),
  Object.freeze({ key: 'plank', amount: 60, unit: 'seconds' }),
  Object.freeze({ key: 'lunges', amount: 16, unit: 'reps' }),
  Object.freeze({ key: 'crunches', amount: 20, unit: 'reps' }),
  Object.freeze({ key: 'burpees', amount: 10, unit: 'reps' }),
  Object.freeze({ key: 'jumpingJacks', amount: 30, unit: 'reps' }),
]);

const formatDateKey = (date) => toDateKey(date);

/** Seven date keys of the week that starts on weekStart (a Monday). */
function weekDays(weekStart) {
  return Array.from({ length: WEEK_DAYS }, (_, i) => addDays(weekStart, i));
}

function hashString(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** The exercise for a given day of a given week. */
function exerciseForDay(weekStart, dateKey) {
  const offset = hashString(weekStart) % EXERCISES.length;
  const dayIndex = Math.max(0, weekDays(weekStart).indexOf(dateKey));
  return EXERCISES[(offset + dayIndex) % EXERCISES.length];
}

/** Turns a Postgres / network error into one of KNOWN_JOIN_ERRORS or 'unknown'. */
function joinErrorCode(error) {
  const text = String(error?.message ?? error ?? '');
  return KNOWN_JOIN_ERRORS.find((code) => text.includes(code)) ?? 'unknown';
}

/**
 * @param {object} row weekly_challenge_participants row or join RPC row
 * @param {string|null} currentUserId
 */
function mapParticipantRow(row, currentUserId) {
  if (!row) return null;
  const userId = row.user_id ?? row.participant_user_id ?? null;
  return Object.freeze({
    id: row.id ?? row.participant_id,
    userId,
    weekStart: row.week_start ?? row.participant_week_start ?? null,
    name: String(row.display_name ?? row.participant_display_name ?? '').trim() || '—',
    status: row.status ?? row.participant_status ?? 'in_progress',
    entryFee: Number(row.entry_fee ?? row.participant_entry_fee ?? ENTRY_FEE),
    joinedAt: row.joined_at ?? row.participant_joined_at ?? null,
    isMe: Boolean(currentUserId) && userId === currentUserId,
  });
}

/** join_weekly_challenge returns a one-row table; supabase-js gives an array or an object. */
function normalizeJoinChallengeResponse(data, currentUserId) {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { participant: null, newBalance: null };
  const balance = Number(row.new_balance);
  return {
    participant: mapParticipantRow(row, currentUserId),
    newBalance: Number.isFinite(balance) ? balance : null,
  };
}

function cellState(dateKey, todayKey, isComplete) {
  if (isComplete) return 'done';
  if (dateKey === todayKey) return 'today';
  return dateKey < todayKey ? 'missed' : 'upcoming';
}

/**
 * Builds the scoreboard: one row per participant, seven cells each.
 * @param {{participants: object[], marks: {participant_id:string, mark_date:string, completed:boolean}[],
 *   weekStart: string, todayKey: string}} input
 */
function buildScoreboard({ participants, marks, weekStart, todayKey }) {
  const days = weekDays(weekStart);
  const doneByParticipant = new Map();
  for (const m of marks ?? []) {
    if (!m || !m.completed) continue;
    const set = doneByParticipant.get(m.participant_id) ?? new Set();
    set.add(m.mark_date);
    doneByParticipant.set(m.participant_id, set);
  }
  const rows = (participants ?? []).map((p) => {
    const done = doneByParticipant.get(p.id) ?? new Set();
    const cells = days.map((d) => cellState(d, todayKey, done.has(d)));
    return {
      id: p.id,
      name: p.name,
      isMe: p.isMe,
      status: p.status,
      cells,
      doneDays: cells.filter((c) => c === 'done').length,
      isOut: p.status === 'fail' || cells.includes('missed'),
    };
  });
  return rows
    .slice()
    .sort((a, b) => Number(a.isOut) - Number(b.isOut) || b.doneDays - a.doneDays || a.name.localeCompare(b.name));
}

/** Has the week ended (so the result can be settled)? */
function isWeekOver(weekStart, todayKey) {
  return todayKey > addDays(weekStart, WEEK_DAYS - 1);
}

/**
 * Which week a new player may join: the current one only on its Monday,
 * otherwise the next one (a bet always covers all seven days).
 */
function joinableWeekStart(todayKey) {
  const monday = weekStartOf(todayKey);
  return monday === todayKey ? monday : addDays(monday, WEEK_DAYS);
}

/** Pool of the week shown on the card. */
function weekPool(participants) {
  return (participants ?? []).reduce((sum, p) => sum + (Number(p.entryFee) || 0), 0);
}

module.exports = {
  ENTRY_FEE,
  EXERCISES,
  KNOWN_JOIN_ERRORS,
  MAX_PARTICIPANTS,
  SETS_PER_DAY,
  WEEK_DAYS,
  buildScoreboard,
  exerciseForDay,
  formatDateKey,
  hashString,
  isWeekOver,
  joinErrorCode,
  joinableWeekStart,
  mapParticipantRow,
  normalizeJoinChallengeResponse,
  weekDays,
  weekPool,
  weekStartOf,
};
