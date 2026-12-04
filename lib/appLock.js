'use strict';

/** App lock rules (pure): when the app must ask for the fingerprint / face again. */

const GRACE_OPTIONS = Object.freeze([0, 60 * 1000, 5 * 60 * 1000]);
const DEFAULT_SETTINGS = Object.freeze({ enabled: false, graceMs: 0 });

/** Settings read from storage; anything unexpected falls back to safe defaults. */
function normalizeLockSettings(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const graceMs = GRACE_OPTIONS.includes(raw.graceMs) ? raw.graceMs : 0;
  return Object.freeze({ enabled: raw.enabled === true, graceMs });
}

/**
 * Lock again after the app was in the background for at least the grace period.
 * @param {{enabled:boolean, graceMs:number, backgroundAt:number|null, now:number}} input
 */
function shouldLockOnResume({ enabled, graceMs, backgroundAt, now }) {
  if (!enabled || backgroundAt === null || backgroundAt === undefined) return false;
  const away = now - backgroundAt;
  // A clock that moved backwards is suspicious: lock rather than trust it.
  if (away < 0) return true;
  return away >= graceMs;
}

module.exports = { DEFAULT_SETTINGS, GRACE_OPTIONS, normalizeLockSettings, shouldLockOnResume };
