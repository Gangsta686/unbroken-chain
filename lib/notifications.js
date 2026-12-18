// Local daily reminders for habits (no push server involved).

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

const CHANNEL_ID = 'reminders';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function ensureReminderChannel(channelName) {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: channelName,
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Asks for permission only when it is not decided yet. */
export async function requestReminderPermission() {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return Boolean(asked.granted);
}

/**
 * @returns {Promise<string|null>} scheduled notification id
 */
export async function scheduleHabitReminder({ title, body, hour, minute }) {
  return Notifications.scheduleNotificationAsync({
    content: { title, body },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: CHANNEL_ID,
    },
  });
}

export async function cancelReminder(notificationId) {
  if (!notificationId) return;
  await Notifications.cancelScheduledNotificationAsync(notificationId);
}

export async function cancelAllReminders() {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

// ---- Group bets: one-off local notifications with fixed identifiers (see lib/groupBetNotifications.js) ----

const GROUP_CHANNEL_ID = 'group-bets';
const GROUP_PREFIX = 'group:';
const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

// identifier -> what was scheduled under it in this run of the app, so a reload that plans the
// same thing does not schedule it again.
const scheduledGroupItems = new Map();
let groupQueue = Promise.resolve();
const serialGroup = (task) => {
  const run = groupQueue.then(task, task);
  groupQueue = run.catch(() => {});
  return run;
};

async function ensureGroupChannel(channelName) {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(GROUP_CHANNEL_ID, {
    name: channelName,
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/**
 * Makes the scheduled group notifications match `items` ({id, at, title, body, data}): ones not
 * in the list are cancelled, new or changed ones are scheduled (the same identifier replaces).
 * Without the permission nothing new is scheduled.
 */
export const applyGroupNotifications = (items, channelName) =>
  serialGroup(async () => {
    if (!isNative) return;
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const present = new Set(scheduled.map((r) => r.identifier).filter((id) => id && id.startsWith(GROUP_PREFIX)));
    const wanted = new Map(items.map((item) => [item.id, item]));
    for (const id of present) {
      if (!wanted.has(id)) {
        await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
        scheduledGroupItems.delete(id);
      }
    }
    for (const id of scheduledGroupItems.keys()) if (!present.has(id)) scheduledGroupItems.delete(id);
    if (items.length === 0) return;
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    await ensureGroupChannel(channelName);
    for (const item of items) {
      const signature = `${item.at}|${item.title}|${item.body}`;
      if (present.has(item.id) && scheduledGroupItems.get(item.id) === signature) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: item.id,
        content: { title: item.title, body: item.body, data: item.data },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(item.at), channelId: GROUP_CHANNEL_ID },
      });
      scheduledGroupItems.set(item.id, signature);
    }
  });

/**
 * Asks for the notification permission if it is not decided yet. On Android 13+ the system asks
 * only once a channel exists, so the group channel is made first.
 */
export async function askGroupNotificationPermission(channelName) {
  if (!isNative) return false;
  await ensureGroupChannel(channelName).catch(() => {});
  return requestReminderPermission();
}

/** Cancels every group notification (signing out). */
export const cancelGroupNotifications = () => applyGroupNotifications([], '');

/** The tap on a notification that started the app, if any (then forgotten, so it is handled once). */
export function takeLastNotificationResponse() {
  if (!isNative) return null;
  try {
    const response = Notifications.getLastNotificationResponse();
    if (response) Notifications.clearLastNotificationResponse();
    return response ?? null;
  } catch {
    return null;
  }
}

/** Taps on notifications while the app runs (or is in the background). */
export function addNotificationTapListener(listener) {
  if (!isNative) return { remove: () => {} };
  try {
    return Notifications.addNotificationResponseReceivedListener(listener);
  } catch {
    return { remove: () => {} };
  }
}
