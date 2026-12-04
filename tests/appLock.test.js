'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SETTINGS, normalizeLockSettings, shouldLockOnResume } = require('../lib/appLock');

test('normalizeLockSettings keeps only known values', () => {
  assert.deepEqual(normalizeLockSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeLockSettings({ enabled: 'yes', graceMs: 7 }), { enabled: false, graceMs: 0 });
  assert.deepEqual(normalizeLockSettings({ enabled: true, graceMs: 60000 }), { enabled: true, graceMs: 60000 });
});

test('shouldLockOnResume respects the grace period', () => {
  const base = { enabled: true, graceMs: 60000, backgroundAt: 1000 };
  assert.equal(shouldLockOnResume({ ...base, now: 1000 + 59999 }), false);
  assert.equal(shouldLockOnResume({ ...base, now: 1000 + 60000 }), true);
  assert.equal(shouldLockOnResume({ ...base, graceMs: 0, now: 1001 }), true);
});

test('shouldLockOnResume does nothing when off or never backgrounded', () => {
  assert.equal(shouldLockOnResume({ enabled: false, graceMs: 0, backgroundAt: 1, now: 999999 }), false);
  assert.equal(shouldLockOnResume({ enabled: true, graceMs: 0, backgroundAt: null, now: 5 }), false);
});

test('a clock that went backwards locks', () => {
  assert.equal(shouldLockOnResume({ enabled: true, graceMs: 300000, backgroundAt: 5000, now: 1000 }), true);
});
