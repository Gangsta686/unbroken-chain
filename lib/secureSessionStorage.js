'use strict';

/**
 * Storage adapter for the Supabase session backed by the device keystore
 * (expo-secure-store: iOS Keychain / Android Keystore).
 *
 * - SecureStore keeps at most ~2048 bytes per value, a session is bigger:
 *   `<key>.n` holds the chunk count, `<key>.<i>` the parts.
 * - All operations on one key run one after another, so a token refresh and a
 *   sign-in can never interleave their chunks.
 * - Writes drop the count first and add it last: an interrupted write reads as
 *   "no session" (sign in again) instead of a corrupted one.
 * - A session left in plain AsyncStorage by an older build is moved once and deleted
 *   there; if the move fails it is deleted anyway (re-login beats a plaintext token).
 * - The iOS Keychain survives uninstall: on the first run of a fresh install
 *   (AsyncStorage has no marker yet) old keystore values are wiped.
 */

// 600 UTF-16 units stay under 2048 bytes even if every unit takes 3 bytes in UTF-8.
const CHUNK_LENGTH = 600;
const MAX_CHUNKS = 64;
const KEY_PATTERN = /^[\w.-]+$/;

/** Splits text into pieces without cutting a surrogate pair in half. */
function splitIntoChunks(text, size = CHUNK_LENGTH) {
  const parts = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}

function assertKey(key) {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    throw new Error('secure storage key must use letters, digits, ".", "-" or "_"');
  }
}

/**
 * @param {{secureStore: {getItemAsync:Function, setItemAsync:Function, deleteItemAsync:Function},
 *          legacyStore?: {getItem:Function, setItem?:Function, removeItem:Function},
 *          options?: object, installMarkerKey?: string}} deps
 */
function createSecureSessionStorage({ secureStore, legacyStore, options, installMarkerKey }) {
  const countKey = (key) => `${key}.n`;
  const chunkKey = (key, i) => `${key}.${i}`;
  const queues = new Map();
  const installChecked = new Set();

  const serial = (key, task) => {
    const previous = queues.get(key) ?? Promise.resolve();
    const run = previous.then(task, task);
    queues.set(key, run.catch(() => {}));
    return run;
  };

  const safeGet = async (k) => {
    try {
      return (await secureStore.getItemAsync(k, options)) ?? null;
    } catch {
      return null; // unreadable (e.g. key lost after a backup restore): treat as missing
    }
  };
  const safeDelete = async (k) => {
    try {
      await secureStore.deleteItemAsync(k, options);
    } catch {
      // best effort: a leftover fragment is never read without its count
    }
  };

  async function readCount(key) {
    const raw = await safeGet(countKey(key));
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= MAX_CHUNKS ? n : null;
  }

  async function readChunks(key) {
    const n = await readCount(key);
    if (n === null) return null;
    const parts = [];
    for (let i = 0; i < n; i += 1) {
      const part = await safeGet(chunkKey(key, i));
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  }

  async function removeAll(key) {
    const n = (await readCount(key)) ?? 0;
    await safeDelete(countKey(key));
    for (let i = 0; i < n; i += 1) await safeDelete(chunkKey(key, i));
  }

  async function writeValue(key, value) {
    const parts = splitIntoChunks(value);
    if (parts.length > MAX_CHUNKS) throw new Error('value too large for secure storage');
    const oldCount = (await readCount(key)) ?? 0;
    await safeDelete(countKey(key));
    for (let i = 0; i < parts.length; i += 1) await secureStore.setItemAsync(chunkKey(key, i), parts[i], options);
    await secureStore.setItemAsync(countKey(key), String(parts.length), options);
    for (let i = parts.length; i < oldCount; i += 1) await safeDelete(chunkKey(key, i));
  }

  async function handleFreshInstall(key) {
    if (installChecked.has(key) || !installMarkerKey || !legacyStore?.setItem) return;
    installChecked.add(key);
    let marker = 'unknown';
    try {
      marker = await legacyStore.getItem(installMarkerKey);
    } catch {
      return; // cannot tell: never wipe on a read error
    }
    if (marker) return;
    await removeAll(key);
    try {
      await legacyStore.setItem(installMarkerKey, '1');
    } catch {
      // the wipe simply runs again next launch
    }
  }

  async function moveFromLegacy(key) {
    let old = null;
    try {
      old = await legacyStore.getItem(key);
    } catch {
      return null;
    }
    if (old === null || old === undefined) return null;
    let moved = false;
    try {
      await writeValue(key, String(old));
      moved = (await readChunks(key)) === String(old);
    } catch {
      moved = false;
    }
    try {
      await legacyStore.removeItem(key);
    } catch {
      // nothing more we can do; the next launch tries again
    }
    return moved ? String(old) : null;
  }

  // async so that a bad key becomes a rejected promise, as callers of a storage adapter expect.
  async function getItem(key) {
    assertKey(key);
    return serial(key, async () => {
      await handleFreshInstall(key);
      const value = await readChunks(key);
      if (value !== null || !legacyStore) return value;
      return moveFromLegacy(key);
    });
  }

  async function setItem(key, value) {
    assertKey(key);
    return serial(key, async () => {
      await handleFreshInstall(key);
      await writeValue(key, String(value));
      if (legacyStore) await legacyStore.removeItem(key).catch(() => {});
    });
  }

  async function removeItem(key) {
    assertKey(key);
    return serial(key, async () => {
      await removeAll(key);
      if (legacyStore) await legacyStore.removeItem(key).catch(() => {});
    });
  }

  return { getItem, setItem, removeItem };
}

module.exports = { CHUNK_LENGTH, createSecureSessionStorage, splitIntoChunks };
