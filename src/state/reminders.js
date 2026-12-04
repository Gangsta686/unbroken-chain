// Keeps scheduled habit reminders in sync with the habit list.
// A map habitId -> notificationId is stored per user so reminders can be cancelled later.
// All map changes run one after another (promise chain), so parallel calls cannot lose an id.

import { cancelReminder, ensureReminderChannel, requestReminderPermission, scheduleHabitReminder } from '../../lib/notifications';
import { loadJson, saveJson, storageKeys } from '../../lib/storage';

let queue = Promise.resolve();
const serial = (task) => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

async function scheduleUnlocked(userId, habit, t) {
  if (!habit.reminder) return true;
  const granted = await requestReminderPermission();
  if (!granted) return false;
  await ensureReminderChannel(t('notifications.channel'));
  const id = await scheduleHabitReminder({
    title: 'Unbroken Chain',
    body: t('notifications.habitBody', { title: habit.title }),
    hour: habit.reminder.hour,
    minute: habit.reminder.minute,
  });
  const map = await loadJson(storageKeys.reminders(userId), {});
  await saveJson(storageKeys.reminders(userId), { ...map, [habit.id]: id });
  return true;
}

async function cancelUnlocked(userId, habitId) {
  const map = await loadJson(storageKeys.reminders(userId), {});
  if (!map[habitId]) return;
  await cancelReminder(map[habitId]).catch(() => {});
  const { [habitId]: _removed, ...rest } = map;
  await saveJson(storageKeys.reminders(userId), rest);
}

async function cancelAllUnlocked(userId) {
  const map = await loadJson(storageKeys.reminders(userId), {});
  await Promise.all(Object.values(map).map((id) => cancelReminder(id).catch(() => {})));
  await saveJson(storageKeys.reminders(userId), {});
}

/** @returns {Promise<boolean>} false when the OS denied notifications */
export const scheduleFor = (userId, habit, t) => serial(() => scheduleUnlocked(userId, habit, t));

/** Cancels the old reminder of a habit and schedules the new one (if any). */
export const replaceFor = (userId, habit, t) =>
  serial(async () => {
    await cancelUnlocked(userId, habit.id);
    return scheduleUnlocked(userId, habit, t);
  });

export const cancelFor = (userId, habitId) => serial(() => cancelUnlocked(userId, habitId));

export const cancelAllFor = (userId) => serial(() => cancelAllUnlocked(userId));

/** @returns {Promise<boolean>} false when the OS denied notifications */
export const rescheduleAll = (userId, habits, t) =>
  serial(async () => {
    await cancelAllUnlocked(userId);
    let granted = true;
    for (const habit of habits) {
      if (habit.reminder && granted) granted = await scheduleUnlocked(userId, habit, t);
    }
    return granted;
  });
