'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CHUNK_LENGTH, createSecureSessionStorage, splitIntoChunks } = require('../lib/secureSessionStorage');

const MAX_BYTES = 2048;

function fakeSecureStore() {
  const data = new Map();
  return {
    data,
    getItemAsync: async (k) => (data.has(k) ? data.get(k) : null),
    setItemAsync: async (k, v) => {
      assert.ok(Buffer.byteLength(v, 'utf8') <= MAX_BYTES, `value for ${k} is over ${MAX_BYTES} bytes`);
      data.set(k, v);
    },
    deleteItemAsync: async (k) => {
      data.delete(k);
    },
  };
}

function fakeAsyncStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: async (k) => (data.has(k) ? data.get(k) : null),
    setItem: async (k, v) => {
      data.set(k, v);
    },
    removeItem: async (k) => {
      data.delete(k);
    },
  };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Secure store whose calls take a little time, to expose interleaving. */
function slowSecureStore() {
  const base = fakeSecureStore();
  return {
    data: base.data,
    getItemAsync: async (k) => {
      await delay(1);
      return base.getItemAsync(k);
    },
    setItemAsync: async (k, v) => {
      await delay(1);
      return base.setItemAsync(k, v);
    },
    deleteItemAsync: async (k) => {
      await delay(1);
      return base.deleteItemAsync(k);
    },
  };
}

const KEY = 'sb-project-auth-token';
const bigSession = (n) => JSON.stringify({ access_token: 'a'.repeat(n), user: { display_name: 'Алекс 🔥 中文' } });

test('splitIntoChunks never cuts a surrogate pair', () => {
  const text = 'x'.repeat(CHUNK_LENGTH - 1) + '🔥' + 'y'.repeat(10);
  const parts = splitIntoChunks(text);
  assert.equal(parts.join(''), text);
  assert.ok(parts.every((p) => !/[\uD800-\uDBFF]$/.test(p)));
});

test('round-trips a large session in chunks under the size limit', async () => {
  const secure = fakeSecureStore();
  const storage = createSecureSessionStorage({ secureStore: secure });
  const value = bigSession(5000);
  await storage.setItem(KEY, value);
  assert.ok(secure.data.size > 2);
  assert.equal(await storage.getItem(KEY), value);
});

test('worst-case multibyte text still fits each chunk', async () => {
  const secure = fakeSecureStore();
  const storage = createSecureSessionStorage({ secureStore: secure });
  const value = '中'.repeat(3000);
  await storage.setItem(KEY, value);
  assert.equal(await storage.getItem(KEY), value);
});

test('a shorter value removes the old extra chunks', async () => {
  const secure = fakeSecureStore();
  const storage = createSecureSessionStorage({ secureStore: secure });
  await storage.setItem(KEY, bigSession(5000));
  await storage.setItem(KEY, 'short');
  assert.equal(await storage.getItem(KEY), 'short');
  assert.deepEqual([...secure.data.keys()].sort(), [`${KEY}.0`, `${KEY}.n`]);
});

test('removeItem clears chunks and the legacy copy', async () => {
  const secure = fakeSecureStore();
  const legacy = fakeAsyncStorage({ [KEY]: 'old' });
  const storage = createSecureSessionStorage({ secureStore: secure, legacyStore: legacy });
  await storage.setItem(KEY, 'value');
  await storage.removeItem(KEY);
  assert.equal(secure.data.size, 0);
  assert.equal(legacy.data.size, 0);
  assert.equal(await storage.getItem(KEY), null);
});

test('moves a session from plain AsyncStorage once', async () => {
  const secure = fakeSecureStore();
  const legacy = fakeAsyncStorage({ [KEY]: 'legacy-session' });
  const storage = createSecureSessionStorage({ secureStore: secure, legacyStore: legacy });
  assert.equal(await storage.getItem(KEY), 'legacy-session');
  assert.equal(legacy.data.has(KEY), false);
  assert.equal(await storage.getItem(KEY), 'legacy-session');
});

test('a half-written value reads as missing', async () => {
  const secure = fakeSecureStore();
  const storage = createSecureSessionStorage({ secureStore: secure });
  await storage.setItem(KEY, bigSession(3000));
  secure.data.delete(`${KEY}.1`);
  assert.equal(await storage.getItem(KEY), null);
  secure.data.set(`${KEY}.n`, 'garbage');
  assert.equal(await storage.getItem(KEY), null);
});

test('parallel writes and reads never mix two sessions', async () => {
  const secure = slowSecureStore();
  const storage = createSecureSessionStorage({ secureStore: secure });
  const a = bigSession(4000);
  const b = JSON.stringify({ access_token: 'b'.repeat(2500) });
  const [, readDuring] = await Promise.all([storage.setItem(KEY, a), storage.getItem(KEY), storage.setItem(KEY, b)]);
  assert.ok(readDuring === a || readDuring === null);
  assert.equal(await storage.getItem(KEY), b);
});

test('a keystore read error reads as no session', async () => {
  const secure = fakeSecureStore();
  const storage = createSecureSessionStorage({ secureStore: { ...secure, getItemAsync: async () => { throw new Error('decrypt'); } } });
  assert.equal(await storage.getItem(KEY), null);
});

test('a failed move still deletes the plaintext token', async () => {
  const secure = fakeSecureStore();
  const legacy = fakeAsyncStorage({ [KEY]: 'legacy-session' });
  const broken = { ...secure, setItemAsync: async () => { throw new Error('keystore down'); } };
  const storage = createSecureSessionStorage({ secureStore: broken, legacyStore: legacy });
  assert.equal(await storage.getItem(KEY), null);
  assert.equal(legacy.data.has(KEY), false);
});

test('a fresh install wipes a session left in the iOS keychain', async () => {
  const secure = fakeSecureStore();
  const first = createSecureSessionStorage({ secureStore: secure });
  await first.setItem(KEY, 'session-from-before-uninstall');
  const legacy = fakeAsyncStorage(); // AsyncStorage is empty after reinstall
  const fresh = createSecureSessionStorage({ secureStore: secure, legacyStore: legacy, installMarkerKey: 'installed' });
  assert.equal(await fresh.getItem(KEY), null);
  assert.equal(legacy.data.get('installed'), '1');
  await fresh.setItem(KEY, 'new-session');
  const nextLaunch = createSecureSessionStorage({ secureStore: secure, legacyStore: legacy, installMarkerKey: 'installed' });
  assert.equal(await nextLaunch.getItem(KEY), 'new-session');
});

test('rejects keys SecureStore cannot hold', async () => {
  const storage = createSecureSessionStorage({ secureStore: fakeSecureStore() });
  await assert.rejects(storage.setItem('bad key!', 'x'));
});
