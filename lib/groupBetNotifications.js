'use strict';

/**
 * Local notifications of group bets: what to schedule and when, from my groups and the time now.
 * Pure: lib/notifications.js schedules the plan with expo-notifications.
 *
 * Times are on the phone's clock: the groups come from GroupBetContext, which has already moved
 * the server's times by the measured clock offset.
 *
 * Identifiers are fixed per group and moment, so scheduling again replaces the old notification
 * and nothing has to be stored:
 *   group:<id>:close   recruitment closes (and the bet starts, or the group is cancelled)
 *   group:<id>:day:<d> 3 hours before the end of day d, while its 3 sets are not done
 *                      (a test group, whose "day" is 5 minutes: 1 minute before, and only for
 *                      today and tomorrow, so dropping out while the app is closed leaves at
 *                      most two reminders that no longer apply; the rest come on later reads)
 *   group:<id>:end     the bet is over: the result is in the app
 *
 * Day length and fee come from the group (dayMs, entryFee), so a test group is planned the same way.
 */

const { SETS_PER_DAY } = require('./challengeUtils');
const { formatAmount } = require('./payments');
const {
  GROUP_DAYS,
  groupDayMs,
  groupEntryFee,
  groupMinParticipants,
  myEffectiveStatus,
  normalizeDays,
} = require('./groupBetUtils');

const GROUP_NOTIFICATION_PREFIX = 'group:';
/** The day reminder comes this long before the day ends. */
const DAY_REMINDER_LEAD_MS = 3 * 60 * 60 * 1000;
/** In a test group (a "day" of 5 minutes) it comes this long before. Android may deliver it late. */
const TEST_DAY_REMINDER_LEAD_MS = 60 * 1000;
/** A test group plans day reminders this many days ahead (today and tomorrow). */
const TEST_DAYS_AHEAD = 2;
/**
 * A new notification closer than this is not scheduled (the app is open and shows it anyway); one
 * that is already scheduled for a moment still ahead is kept.
 */
const MIN_AHEAD_MS = 60 * 1000;
/** Marks a notification of a group bet in its data (a tap opens Bet → Groups). */
const GROUP_NOTIFICATION_TYPE = 'groupBet';

const closeId = (groupId) => `${GROUP_NOTIFICATION_PREFIX}${groupId}:close`;
const dayId = (groupId, dayIndex) => `${GROUP_NOTIFICATION_PREFIX}${groupId}:day:${dayIndex}`;
const endId = (groupId) => `${GROUP_NOTIFICATION_PREFIX}${groupId}:end`;

const formatRub = (amount) => formatAmount(amount, 'RUB');

const isGroupNotificationId = (id) => typeof id === 'string' && id.startsWith(GROUP_NOTIFICATION_PREFIX);

/**
 * Day reminders and the end of the bet for a group that runs (or will surely start) from
 * `startsAt`, with my sets per day in `myDays`.
 */
function runningItems(group, startsAt, myDays, now) {
  const items = [];
  const days = normalizeDays(myDays);
  const dayMs = groupDayMs(group);
  const lead = group.isTest ? TEST_DAY_REMINDER_LEAD_MS : DAY_REMINDER_LEAD_MS;
  const firstDay = Math.max(0, Math.floor((now - startsAt) / dayMs));
  const lastDay = group.isTest ? Math.min(GROUP_DAYS, firstDay + TEST_DAYS_AHEAD) : GROUP_DAYS;
  for (let d = firstDay; d < lastDay; d += 1) {
    const setsLeft = SETS_PER_DAY - days[d];
    const at = startsAt + (d + 1) * dayMs - lead;
    if (setsLeft > 0) items.push(item(group, 'day', at, now, { dayIndex: d, setsLeft }));
  }
  items.push(item(group, 'end', group.endsAt ?? startsAt + GROUP_DAYS * dayMs, now));
  return items;
}

const ID_OF = { close: (g) => closeId(g.id), end: (g) => endId(g.id), day: (g, extra) => dayId(g.id, extra.dayIndex) };

/**
 * A planned notification; `isSoon`: too close to schedule anew (kept if it is already scheduled).
 * `isTest` and `entryFee` pick the texts (a test group's reminder and its 10 ₽ fee).
 */
function item(group, kind, at, now, extra = {}) {
  return {
    id: ID_OF[kind](group, extra),
    groupId: group.id,
    kind,
    at,
    isSoon: at - now < MIN_AHEAD_MS,
    isTest: Boolean(group.isTest),
    entryFee: groupEntryFee(group),
    ...extra,
  };
}

/**
 * What should be scheduled for my groups now: every moment still ahead (`isSoon` marks the ones
 * closer than a minute). Only groups I still play in get notifications: a group that is cancelled,
 * finished or that I am out of gets none (its old ones are cancelled).
 * - Recruiting: when recruitment closes. With 2+ players the bet will surely start (nobody can
 *   leave), so its day reminders and its end are planned too; alone, only the closing. A group
 *   whose recruitment time is up with 2+ players is running (the server says so on the next read).
 * - Running and I am in: a reminder 3 hours before the end of each day that still needs sets
 *   (today: as many as are left), and the end of the bet. A test group: 1 minute before, today
 *   and tomorrow only.
 * @returns {Array<{id: string, groupId: string, kind: 'close'|'day'|'end', at: number,
 *   isSoon: boolean, isTest: boolean, entryFee: number, participants?: number, dayIndex?: number,
 *   setsLeft?: number}>} sorted by time
 */
function planGroupNotifications(groups, now) {
  const items = [];
  for (const group of groups ?? []) {
    if (!group || !group.id) continue;
    if (myEffectiveStatus(group, now) !== 'active') continue;
    if (group.status === 'recruiting') {
      if (group.closesAt === null || group.closesAt === undefined) continue;
      const isFull = group.participants >= groupMinParticipants(group);
      if (group.closesAt > now) items.push(item(group, 'close', group.closesAt, now, { participants: group.participants }));
      if (isFull) items.push(...runningItems(group, group.startsAt ?? group.closesAt, group.myDays, now));
    } else if (group.status === 'running' && group.startsAt !== null && group.startsAt !== undefined) {
      items.push(...runningItems(group, group.startsAt, group.myDays, now));
    }
  }
  return items.filter((i) => i.at > now).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** Title and text of a planned notification. */
function groupNotificationContent(t, item) {
  if (item.kind === 'close') {
    // Alone when planned: friends may have joined since, so the text does not say how it ended.
    const alone = !item.isTest && (item.participants ?? 0) < groupMinParticipants(null);
    const fee = formatRub(item.entryFee ?? groupEntryFee(null));
    return { title: t('groupBet.notify.closeTitle'), body: t(alone ? 'groupBet.notify.closeAloneBody' : 'groupBet.notify.closeBody', { fee }) };
  }
  if (item.kind === 'day') {
    // The time is not promised: Android may deliver a scheduled notification late.
    const title = t(item.isTest ? 'groupBet.notify.dayTitleTest' : 'groupBet.notify.dayTitle');
    return { title, body: t('groupBet.notify.dayBody', { count: item.setsLeft }) };
  }
  return { title: t('groupBet.notify.endTitle'), body: t('groupBet.notify.endBody') };
}

/** Data carried by a group notification: a tap opens Bet → Groups. */
const groupNotificationData = (item) => ({ type: GROUP_NOTIFICATION_TYPE, groupId: item.groupId, kind: item.kind });

const isGroupNotificationData = (data) => Boolean(data) && data.type === GROUP_NOTIFICATION_TYPE;

module.exports = {
  DAY_REMINDER_LEAD_MS,
  TEST_DAY_REMINDER_LEAD_MS,
  GROUP_NOTIFICATION_PREFIX,
  GROUP_NOTIFICATION_TYPE,
  MIN_AHEAD_MS,
  groupNotificationContent,
  groupNotificationData,
  isGroupNotificationData,
  isGroupNotificationId,
  planGroupNotifications,
};
