// Local notifications, no push server involved: daily habit reminders, and one-off group bet
// notifications with fixed identifiers (what to plan: lib/groupBetNotifications.js).

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { isGroupNotificationId } from './groupBetNotifications';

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


// ---- Group bets: one-off local notifications with fixed identifiers ----

const GROUP_CHANNEL_ID = 'group-bets';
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

async function cancelScheduledGroupNotifications(keep = new Map()) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const present = new Set(scheduled.map((r) => r.identifier).filter(isGroupNotificationId));
  for (const id of present) {
    if (keep.has(id)) continue;
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
      present.delete(id);
    } catch {
      // the next plan tries again
    }
    scheduledGroupItems.delete(id);
  }
  for (const id of scheduledGroupItems.keys()) if (!present.has(id)) scheduledGroupItems.delete(id);
  return present;
}

/**
 * Makes the scheduled group notifications match `items` ({id, at, isSoon, title, body, data}):
 * ones not in the list are cancelled, new or changed ones are scheduled (the same identifier
 * replaces). An item closer than a minute (`isSoon`) is not scheduled anew, but kept if it is
 * already there. Without the permission nothing new is scheduled. One failing item does not stop
 * the others.
 */
export const applyGroupNotifications = (items, channelName) =>
  serialGroup(async () => {
    if (!isNative) return;
    const wanted = new Map(items.map((item) => [item.id, item]));
    const present = await cancelScheduledGroupNotifications(wanted);
    if (items.length === 0) return;
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    await ensureGroupChannel(channelName).catch(() => {});
    for (const item of items) {
      const signature = `${item.at}|${item.title}|${item.body}`;
      const isThere = present.has(item.id);
      if (isThere && (item.isSoon || scheduledGroupItems.get(item.id) === signature)) continue;
      if (item.isSoon) continue;
      try {
        await Notifications.scheduleNotificationAsync({
          identifier: item.id,
          content: { title: item.title, body: item.body, data: item.data },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(item.at), channelId: GROUP_CHANNEL_ID },
        });
        scheduledGroupItems.set(item.id, signature);
      } catch {
        // the next plan tries again
      }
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

/** Signing out: cancels every scheduled group notification and removes the ones already shown. */
export const clearGroupNotifications = () =>
  serialGroup(async () => {
    if (!isNative) return;
    await cancelScheduledGroupNotifications().catch(() => {});
    try {
      const shown = await Notifications.getPresentedNotificationsAsync();
      for (const n of shown) {
        const id = n.request?.identifier;
        if (isGroupNotificationId(id)) await Notifications.dismissNotificationAsync(id).catch(() => {});
      }
    } catch {
      // nothing shown, or not supported here
    }
  });

/** The tap on a notification that started the app (it stays until forgetLastNotificationResponse). */
export function lastNotificationResponse() {
  if (!isNative) return null;
  try {
    return Notifications.getLastNotificationResponse() ?? null;
  } catch {
    return null;
  }
}

export function forgetLastNotificationResponse() {
  if (!isNative) return;
  try {
    Notifications.clearLastNotificationResponse();
  } catch {
    // nothing to forget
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
