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
 *   group:<id>:end     the bet is over: the result is in the app
 */

const { SETS_PER_DAY } = require('./challengeUtils');
const { DAY_MS, GROUP_DAYS, GROUP_MIN_PARTICIPANTS, myEffectiveStatus, normalizeDays } = require('./groupBetUtils');

const GROUP_NOTIFICATION_PREFIX = 'group:';
/** The day reminder comes this long before the day ends. */
const DAY_REMINDER_LEAD_MS = 3 * 60 * 60 * 1000;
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

const isGroupNotificationId = (id) => typeof id === 'string' && id.startsWith(GROUP_NOTIFICATION_PREFIX);

/**
 * Day reminders and the end of the bet for a group that runs (or will surely start) from
 * `startsAt`, with my sets per day in `myDays`.
 */
function runningItems(group, startsAt, myDays, now) {
  const items = [];
  const days = normalizeDays(myDays);
  const firstDay = Math.max(0, Math.floor((now - startsAt) / DAY_MS));
  for (let d = firstDay; d < GROUP_DAYS; d += 1) {
    const setsLeft = SETS_PER_DAY - days[d];
    const at = startsAt + (d + 1) * DAY_MS - DAY_REMINDER_LEAD_MS;
    if (setsLeft > 0) items.push(item(group, 'day', at, now, { dayIndex: d, setsLeft }));
  }
  items.push(item(group, 'end', group.endsAt ?? startsAt + GROUP_DAYS * DAY_MS, now));
  return items;
}

const ID_OF = { close: (g) => closeId(g.id), end: (g) => endId(g.id), day: (g, extra) => dayId(g.id, extra.dayIndex) };

/** A planned notification; `isSoon`: too close to schedule anew (kept if it is already scheduled). */
function item(group, kind, at, now, extra = {}) {
  return { id: ID_OF[kind](group, extra), groupId: group.id, kind, at, isSoon: at - now < MIN_AHEAD_MS, ...extra };
}

/**
 * What should be scheduled for my groups now: every moment still ahead (`isSoon` marks the ones
 * closer than a minute). Only groups I still play in get notifications: a group that is cancelled,
 * finished or that I am out of gets none (its old ones are cancelled).
 * - Recruiting: when recruitment closes. With 2+ players the bet will surely start (nobody can
 *   leave), so its day reminders and its end are planned too; alone, only the closing. A group
 *   whose recruitment time is up with 2+ players is running (the server says so on the next read).
 * - Running and I am in: a reminder 3 hours before the end of each day that still needs sets
 *   (today: as many as are left), and the end of the bet.
 * @returns {Array<{id: string, groupId: string, kind: 'close'|'day'|'end', at: number,
 *   isSoon: boolean, participants?: number, dayIndex?: number, setsLeft?: number}>} sorted by time
 */
function planGroupNotifications(groups, now) {
  const items = [];
  for (const group of groups ?? []) {
    if (!group || !group.id) continue;
    if (myEffectiveStatus(group, now) !== 'active') continue;
    if (group.status === 'recruiting') {
      if (group.closesAt === null || group.closesAt === undefined) continue;
      const isFull = group.participants >= GROUP_MIN_PARTICIPANTS;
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
    const alone = (item.participants ?? 0) < GROUP_MIN_PARTICIPANTS;
    return { title: t('groupBet.notify.closeTitle'), body: t(alone ? 'groupBet.notify.closeAloneBody' : 'groupBet.notify.closeBody') };
  }
  if (item.kind === 'day') {
    return { title: t('groupBet.notify.dayTitle'), body: t('groupBet.notify.dayBody', { count: item.setsLeft }) };
  }
  return { title: t('groupBet.notify.endTitle'), body: t('groupBet.notify.endBody') };
}

/** Data carried by a group notification: a tap opens Bet → Groups. */
const groupNotificationData = (item) => ({ type: GROUP_NOTIFICATION_TYPE, groupId: item.groupId, kind: item.kind });

const isGroupNotificationData = (data) => Boolean(data) && data.type === GROUP_NOTIFICATION_TYPE;

module.exports = {
  DAY_REMINDER_LEAD_MS,
  GROUP_NOTIFICATION_PREFIX,
  GROUP_NOTIFICATION_TYPE,
  MIN_AHEAD_MS,
  groupNotificationContent,
  groupNotificationData,
  isGroupNotificationData,
  isGroupNotificationId,
  planGroupNotifications,
};
