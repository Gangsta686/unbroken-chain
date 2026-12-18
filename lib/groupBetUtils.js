'use strict';

/**
 * Group bet ("групповое пари"): pure helpers.
 *
 * Someone opens a group; for 3 or 4 hours anyone can join (from the open list or by invite code),
 * then recruitment closes by itself and the bet starts at once: 7 days of 24 hours counted from the
 * start, 3 sets a day. Money and statuses are decided on the server; these helpers only shape the
 * server's rows for the screen and work out times, the current day and the exercise of the day.
 */

const { ENTRY_FEE, EXERCISES, SETS_PER_DAY, hashString } = require('./challengeUtils');
const { addDays, toDateKey } = require('./streak');

const GROUP_DAYS = 7;
const GROUP_MAX_PARTICIPANTS = 10;
const GROUP_MIN_PARTICIPANTS = 2;
const JOIN_HOURS_OPTIONS = Object.freeze([3, 4]);
const DEFAULT_JOIN_HOURS = 3;
const WIN_XP = 150;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** A finished or cancelled group stays on top of the tab for this long, then moves to the past list. */
const RESULT_VISIBLE_MS = 3 * DAY_MS;

const GROUP_STATUSES = Object.freeze(['recruiting', 'running', 'cancelled', 'finished']);
const MY_STATUSES = Object.freeze(['active', 'out', 'won', 'lost', 'refunded']);

/** Errors the group RPCs raise (the text of the exception). */
const GROUP_ERROR_CODES = Object.freeze([
  'insufficient_balance',
  'group_not_found',
  'recruitment_closed',
  'group_full',
  'already_joined',
  'already_in_group_bet',
  'invalid_join_hours',
  'not_a_member',
  'group_not_running',
  'participant_out',
  'invalid_sets',
]);

const toMs = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

const toCount = (value, fallback = 0) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const firstRow = (data) => (Array.isArray(data) ? data[0] ?? null : data ?? null);

/** Seven numbers: sets done on each day of the bet (missing days are 0, values kept within 0..3). */
function normalizeDays(days) {
  const list = Array.isArray(days) ? days : [];
  return Array.from({ length: GROUP_DAYS }, (_, i) => Math.min(SETS_PER_DAY, toCount(list[i])));
}

/**
 * Invite code as the person typed or pasted it: spaces and dashes dropped, upper case.
 * The server is expected to compare codes case-insensitively.
 */
function normalizeInviteCode(text) {
  return String(text ?? '')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
}

/** A get_my_group_bets row for the screen. */
function mapMyGroupRow(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.group_id ?? row.id ?? null,
    inviteCode: String(row.invite_code ?? ''),
    status: GROUP_STATUSES.includes(row.status) ? row.status : 'recruiting',
    createdAt: toMs(row.created_at),
    closesAt: toMs(row.closes_at),
    startsAt: toMs(row.starts_at),
    endsAt: toMs(row.ends_at),
    participants: toCount(row.participants),
    maxParticipants: toCount(row.max_participants, GROUP_MAX_PARTICIPANTS) || GROUP_MAX_PARTICIPANTS,
    myStatus: MY_STATUSES.includes(row.my_status) ? row.my_status : 'active',
    myPayout: Number(row.my_payout) || 0,
    myDays: Object.freeze(normalizeDays(row.my_days)),
  });
}

/** A list_open_group_bets row for the screen. */
function mapOpenGroupRow(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.group_id ?? row.id ?? null,
    inviteCode: String(row.invite_code ?? ''),
    creatorName: String(row.creator_name ?? '').trim() || '—',
    participants: toCount(row.participants),
    maxParticipants: toCount(row.max_participants, GROUP_MAX_PARTICIPANTS) || GROUP_MAX_PARTICIPANTS,
    closesAt: toMs(row.closes_at),
    isMember: Boolean(row.is_member),
  });
}

/** A get_group_bet_members row for the screen. */
function mapMemberRow(row) {
  if (!row) return null;
  return Object.freeze({
    name: String(row.display_name ?? '').trim() || '—',
    daysCompleted: Math.min(GROUP_DAYS, toCount(row.days_completed)),
    status: MY_STATUSES.includes(row.status) ? row.status : 'active',
    isMe: Boolean(row.is_me),
  });
}

/** create_group_bet / join_group_bet answer: the group, its invite code (create only) and the new balance. */
function normalizeEntryResponse(data) {
  const row = firstRow(data);
  if (!row) return { groupId: null, inviteCode: null, closesAt: null, newBalance: null };
  const balance = row.new_balance === null || row.new_balance === undefined ? NaN : Number(row.new_balance);
  return {
    groupId: row.group_id ?? null,
    inviteCode: row.invite_code ? String(row.invite_code) : null,
    closesAt: toMs(row.closes_at),
    newBalance: Number.isFinite(balance) ? balance : null,
  };
}

/** sync_group_bet answer. */
function normalizeSyncResponse(data) {
  const row = firstRow(data);
  if (!row) return null;
  const balance = row.new_balance === null || row.new_balance === undefined ? NaN : Number(row.new_balance);
  return {
    status: GROUP_STATUSES.includes(row.status) ? row.status : null,
    myPayout: Number(row.my_payout) || 0,
    newBalance: Number.isFinite(balance) ? balance : null,
  };
}

/** Day of the bet (0-based) at `now`; below 0 before the start, 7 or more after the end. */
function groupDayIndex(startsAt, now) {
  const start = toMs(startsAt);
  if (start === null) return 0;
  return Math.floor((now - start) / DAY_MS);
}

/**
 * The current day of a running bet: index 0..6, number 1..7, when it ends and how much is left.
 * Before the start this is day 1; after the end, day 7 with nothing left.
 */
function currentGroupDay(startsAt, now) {
  const start = toMs(startsAt) ?? now;
  const index = Math.min(GROUP_DAYS - 1, Math.max(0, groupDayIndex(start, now)));
  const endsAt = start + (index + 1) * DAY_MS;
  return { index, number: index + 1, endsAt, msLeft: Math.max(0, endsAt - now) };
}

/** Exercise of a group's day: the same for everyone in the group, rotating day by day. */
function exerciseForGroupDay(groupId, dayIndex) {
  const offset = hashString(String(groupId ?? '')) % EXERCISES.length;
  const day = Math.max(0, Math.floor(Number(dayIndex) || 0));
  return EXERCISES[(offset + day) % EXERCISES.length];
}

/**
 * What the group is doing now. The server may not have caught up yet: recruitment whose time is up
 * is 'closing', a bet past its end is 'finishing'; both call sync_group_bet.
 * @returns {'recruiting'|'closing'|'running'|'finishing'|'cancelled'|'finished'}
 */
function groupPhase(group, now) {
  if (!group) return null;
  if (group.status === 'cancelled' || group.status === 'finished') return group.status;
  if (group.status === 'running') {
    const endsAt = group.endsAt ?? (group.startsAt !== null && group.startsAt !== undefined ? group.startsAt + GROUP_DAYS * DAY_MS : null);
    return endsAt !== null && now >= endsAt ? 'finishing' : 'running';
  }
  return group.closesAt !== null && group.closesAt !== undefined && now >= group.closesAt ? 'closing' : 'recruiting';
}

/** Should the app ask the server to settle this group (recruitment over or the bet over)? */
function needsSync(group, now) {
  const phase = groupPhase(group, now);
  return phase === 'closing' || phase === 'finishing';
}

/**
 * Groups the app should ask the server to settle (sync_group_bet) now. The server reports status
 * by the clock but moves money only when a group is settled, so: my group once its time is up, and
 * every decided group (finished or cancelled) until one call has settled it. `lastTryAt` keeps
 * repeated loads from calling again within `minGapMs`.
 */
function groupsToSync(groups, now, { settledIds = new Set(), lastTryAt = new Map(), minGapMs = 0 } = {}) {
  return (groups ?? []).filter((g) => {
    if (!g || !g.id) return false;
    const isDecided = g.status === 'finished' || g.status === 'cancelled';
    if (isDecided ? settledIds.has(g.id) : !needsSync(g, now)) return false;
    return now - (lastTryAt.get(g.id) ?? -Infinity) > minGapMs;
  });
}

/** Has a past day been left unfinished (so the person is out, even if the server has not said so yet)? */
function missedDayIndex(myDays, dayIndex) {
  const days = normalizeDays(myDays);
  for (let i = 0; i < Math.min(dayIndex, GROUP_DAYS); i += 1) {
    if (days[i] < SETS_PER_DAY) return i;
  }
  return -1;
}

/**
 * The person's own state in the group: the server's status, made stricter when a past day is
 * visibly unfinished. @returns {'active'|'out'|'won'|'lost'|'refunded'}
 */
function myEffectiveStatus(group, now) {
  if (!group) return null;
  if (group.myStatus !== 'active') return group.myStatus;
  if (group.status !== 'running') return 'active';
  const passed = Math.min(GROUP_DAYS, Math.max(0, groupDayIndex(group.startsAt, now)));
  return missedDayIndex(group.myDays, passed) >= 0 ? 'out' : 'active';
}

/** The group the person is in right now (recruiting or running), the newest first. */
function currentGroup(groups) {
  const active = (groups ?? []).filter((g) => g && (g.status === 'recruiting' || g.status === 'running'));
  return active.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null;
}

/**
 * The group I am playing in now: recruiting, or running with me still in the game. A person who
 * is out may already join or create another group, so a group I am out of is not "mine".
 */
function activeGroup(groups, now) {
  const live = (groups ?? []).filter(
    (g) => g && (g.status === 'recruiting' || g.status === 'running') && myEffectiveStatus(g, now) === 'active'
  );
  return live.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null;
}

/** Running groups I am out of (their result comes when the 7 days are over), the newest first. */
function outGroups(groups, now) {
  return (groups ?? [])
    .filter((g) => g && g.status === 'running' && myEffectiveStatus(g, now) === 'out')
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

/** Whether a moment is today, tomorrow or later in the device's calendar (for "tomorrow at 15:40"). */
function relativeDay(ms, now) {
  const today = toDateKey(new Date(now));
  const key = toDateKey(new Date(ms));
  if (key === today) return 'today';
  if (key === addDays(today, 1)) return 'tomorrow';
  return 'later';
}

/** When a group was decided: the end of the bet, or the end of recruitment for a cancelled one. */
function groupEndedAt(group) {
  if (!group) return null;
  if (group.status === 'cancelled') return group.closesAt ?? group.createdAt ?? null;
  return group.endsAt ?? group.closesAt ?? group.createdAt ?? null;
}

/** The newest finished or cancelled group, if it ended recently enough to show its result on top. */
function latestResult(groups, now) {
  const done = (groups ?? []).filter((g) => g && (g.status === 'finished' || g.status === 'cancelled'));
  const newest = done.sort((a, b) => (groupEndedAt(b) ?? 0) - (groupEndedAt(a) ?? 0))[0] ?? null;
  if (!newest) return null;
  const ended = groupEndedAt(newest);
  return ended !== null && now - ended <= RESULT_VISIBLE_MS ? newest : null;
}

/**
 * How a decided group ended for the person. A finished group with a payout counts as won even if
 * the status row lags. @returns {'cancelled'|'won'|'lost'|'refunded'|null}
 */
function resultKind(group) {
  if (!group) return null;
  if (group.status === 'cancelled') return 'cancelled';
  if (group.status !== 'finished') return null;
  if (group.myStatus === 'won' || (group.myStatus !== 'lost' && group.myPayout > 0)) return 'won';
  if (group.myStatus === 'refunded') return 'refunded';
  return 'lost';
}

/** Past groups (finished or cancelled), the newest first. */
function pastGroups(groups) {
  return (groups ?? [])
    .filter((g) => g && (g.status === 'finished' || g.status === 'cancelled'))
    .sort((a, b) => (groupEndedAt(b) ?? 0) - (groupEndedAt(a) ?? 0));
}

/** Open groups worth showing: not mine, not full, recruitment still on; the soonest to close first. */
function joinableGroups(open, now) {
  return (open ?? [])
    .filter((g) => g && !g.isMember && g.participants < g.maxParticipants && g.closesAt !== null && g.closesAt > now)
    .sort((a, b) => a.closesAt - b.closesAt);
}

/** Pool of the group: every participant's entry fee. */
function groupPool(participants) {
  return toCount(participants) * ENTRY_FEE;
}

/**
 * What each person who finishes would get if everyone still in the game finishes: the pool split
 * between them. It only grows if someone else drops out.
 */
function estimatedPayout(participants, stillIn) {
  const total = toCount(participants);
  const left = Math.min(toCount(stillIn), total);
  if (left <= 0) return ENTRY_FEE;
  return Math.floor(groupPool(total) / left);
}

/**
 * Seven cells of a member's progress for the board: done days, the missed day of someone who is
 * out, today, and days ahead. Missing a day ends the run, so done days are always the first ones.
 */
function memberCells({ daysCompleted, status }, dayIndex, isRunning = true) {
  const done = Math.min(GROUP_DAYS, toCount(daysCompleted));
  const isOut = status === 'out' || status === 'lost';
  return Array.from({ length: GROUP_DAYS }, (_, i) => {
    if (i < done) return 'done';
    if (isOut) return i === done ? 'missed' : 'upcoming';
    if (!isRunning) return 'upcoming';
    if (i === dayIndex) return 'today';
    return i < dayIndex ? 'missed' : 'upcoming';
  });
}

const STATUS_ORDER = Object.freeze({ won: 0, active: 1, refunded: 2, lost: 3, out: 3 });

/** Members for the board: still in the game first, then by days done, then by name. */
function sortMembers(members) {
  return (members ?? [])
    .slice()
    .sort(
      (a, b) =>
        (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
        b.daysCompleted - a.daysCompleted ||
        a.name.localeCompare(b.name)
    );
}

/** Hours, minutes and seconds in a span of time (never negative). */
function splitDuration(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  return { hours: Math.floor(total / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 };
}

/** "2:14:07" for a live countdown (hours are not padded, minutes and seconds are). */
function formatClock(ms) {
  const { hours, minutes, seconds } = splitDuration(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${hours}:${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Time left in words, to the minute (rounded down): "2 ч 14 мин", "45 мин", "меньше минуты".
 * @param {Function} t translator with groupBet.durationHM / durationH / durationM / durationLessMinute
 */
function formatDuration(t, ms) {
  const { hours, minutes } = splitDuration(ms);
  if (hours === 0 && minutes === 0) return t('groupBet.durationLessMinute');
  if (hours === 0) return t('groupBet.durationM', { m: minutes });
  if (minutes === 0) return t('groupBet.durationH', { h: hours });
  return t('groupBet.durationHM', { h: hours, m: minutes });
}

/** The next moment the screen has to be re-read: recruitment closing, the day ending, the bet ending. */
function nextBoundary(group, now) {
  if (!group) return null;
  const phase = groupPhase(group, now);
  if (phase === 'recruiting') return group.closesAt;
  if (phase === 'running') return Math.min(currentGroupDay(group.startsAt, now).endsAt, group.endsAt ?? Infinity);
  return null;
}

/** One of GROUP_ERROR_CODES found in an error (ApiError code or raw message), or null. */
function groupErrorCode(error) {
  const text = String(error?.code ?? '') + ' ' + String(error?.message ?? error ?? '');
  // Longest first, so "group_not_found" is never read as a shorter code inside it.
  const sorted = GROUP_ERROR_CODES.slice().sort((a, b) => b.length - a.length);
  return sorted.find((code) => text.includes(code)) ?? null;
}

module.exports = {
  DAY_MS,
  DEFAULT_JOIN_HOURS,
  GROUP_DAYS,
  GROUP_ERROR_CODES,
  GROUP_MAX_PARTICIPANTS,
  GROUP_MIN_PARTICIPANTS,
  JOIN_HOURS_OPTIONS,
  MINUTE_MS,
  RESULT_VISIBLE_MS,
  WIN_XP,
  activeGroup,
  currentGroup,
  currentGroupDay,
  estimatedPayout,
  exerciseForGroupDay,
  formatClock,
  formatDuration,
  groupDayIndex,
  groupEndedAt,
  groupErrorCode,
  groupPhase,
  groupPool,
  groupsToSync,
  joinableGroups,
  latestResult,
  mapMemberRow,
  mapMyGroupRow,
  mapOpenGroupRow,
  memberCells,
  missedDayIndex,
  myEffectiveStatus,
  needsSync,
  nextBoundary,
  normalizeDays,
  normalizeEntryResponse,
  normalizeInviteCode,
  normalizeSyncResponse,
  outGroups,
  pastGroups,
  relativeDay,
  resultKind,
  sortMembers,
  splitDuration,
};
