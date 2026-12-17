// JSON helpers over AsyncStorage. Storage may be unavailable or corrupted:
// reads fall back to the given default, writes report failure instead of throwing.

import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'unbroken:';

export const storageKeys = Object.freeze({
  habits: (userId) => `${PREFIX}habits:${userId}`,
  reminders: (userId) => `${PREFIX}reminders:${userId}`,
  language: `${PREFIX}language`,
  theme: `${PREFIX}theme`,
});

export async function loadJson(key, fallback) {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch (error) {
    if (__DEV__) console.warn('storage read failed', key, error);
    return fallback;
  }
}

export async function saveJson(key, value) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    if (__DEV__) console.warn('storage write failed', key, error);
    return false;
  }
}
