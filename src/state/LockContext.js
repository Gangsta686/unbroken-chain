// App lock with the phone's fingerprint / Face ID (device passcode as fallback).
// Settings live in the keystore; the lock is per device, not per account.
// When in doubt the lock stays closed: unreadable settings lock, the password path always exists.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import { DEFAULT_SETTINGS, normalizeLockSettings, shouldLockOnResume } from '../../lib/appLock';
import { useSession } from './SessionContext';

const LockContext = createContext(null);
const SETTINGS_KEY = 'unbroken.applock';
const STORE_OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const CAPTURE_KEY = 'unbroken-applock';
const AUTH_TIMEOUT_MS = 60 * 1000;
const UNAVAILABLE_ERRORS = new Set(['not_enrolled', 'passcode_not_set', 'not_available']);
// Fail closed: used when the stored settings cannot be read at all.
const LOCKED_FALLBACK = Object.freeze({ enabled: true, graceMs: 0 });

async function readSettingsOnce() {
  const raw = await SecureStore.getItemAsync(SETTINGS_KEY, STORE_OPTIONS);
  return normalizeLockSettings(raw ? JSON.parse(raw) : null);
}

/** Missing settings mean "off"; a read error (twice) means "locked". */
async function readSettings() {
  try {
    return await readSettingsOnce();
  } catch {
    try {
      return await readSettingsOnce();
    } catch {
      return LOCKED_FALLBACK;
    }
  }
}

/** @returns {Promise<boolean>} whether the phone has biometrics set up */
export async function isBiometryAvailable() {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

/** System-level hiding: FLAG_SECURE on Android, blurred app-switcher snapshot on iOS. */
async function applyCaptureProtection(enabled) {
  try {
    if (enabled) {
      await ScreenCapture.preventScreenCaptureAsync(CAPTURE_KEY);
      await ScreenCapture.enableAppSwitcherProtectionAsync(0.6).catch(() => {});
    } else {
      await ScreenCapture.allowScreenCaptureAsync(CAPTURE_KEY);
      await ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {});
    }
  } catch {
    // not supported here (e.g. some Expo Go builds); the JS cover still hides the content
  }
}

export function LockProvider({ children }) {
  const { t } = useSession();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [isReady, setReady] = useState(false);
  const [isLocked, setLocked] = useState(false);
  const [isCovered, setCovered] = useState(false);
  const [isUnavailable, setUnavailable] = useState(false);
  const backgroundAt = useRef(null);
  const authStartedAt = useRef(0);
  const settingsRef = useRef(settings);
  const tRef = useRef(t);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // A stuck system prompt must not switch the lock off forever.
  const isAuthenticating = () => authStartedAt.current > 0 && Date.now() - authStartedAt.current < AUTH_TIMEOUT_MS;

  // Cold start: if the lock is on (or its settings are unreadable), start locked.
  useEffect(() => {
    let alive = true;
    readSettings().then((loaded) => {
      if (!alive) return;
      setSettings(loaded);
      setLocked(loaded.enabled);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    applyCaptureProtection(settings.enabled);
  }, [settings.enabled]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const current = settingsRef.current;
      if (state === 'active') {
        setCovered(false);
        // The system prompt (and Android's passcode screen) briefly move the app away: not a real leave.
        if (!isAuthenticating()) {
          if (shouldLockOnResume({ ...current, backgroundAt: backgroundAt.current, now: Date.now() })) setLocked(true);
        }
        backgroundAt.current = null;
        return;
      }
      if (isAuthenticating()) return;
      if (state === 'background' && backgroundAt.current === null) backgroundAt.current = Date.now();
      if (current.enabled) setCovered(true);
    });
    return () => sub.remove();
  }, []);

  const authenticate = useCallback(async (promptKey) => {
    if (isAuthenticating()) return false;
    authStartedAt.current = Date.now();
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: tRef.current(promptKey),
        cancelLabel: tRef.current('common.cancel'),
        disableDeviceFallback: false,
      });
      if (!result?.success && UNAVAILABLE_ERRORS.has(result?.error)) setUnavailable(true);
      return Boolean(result?.success);
    } catch {
      return false;
    } finally {
      authStartedAt.current = 0;
    }
  }, []);

  const save = useCallback(async (next) => {
    const normalized = normalizeLockSettings(next);
    await SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(normalized), STORE_OPTIONS);
    setSettings(normalized);
  }, []);

  const unlock = useCallback(async () => {
    const ok = await authenticate('lock.prompt');
    if (ok) {
      setLocked(false);
      setUnavailable(false);
    }
    return ok;
  }, [authenticate]);

  /**
   * A password sign-in already proves who the user is: no extra prompt right after it.
   * If the phone lost its fingerprint / face, the lock is switched off instead of looping.
   */
  const markUnlocked = useCallback(() => {
    setLocked(false);
    setUnavailable(false);
    if (!settingsRef.current.enabled) return;
    isBiometryAvailable().then((available) => {
      if (available) return;
      const off = { ...settingsRef.current, enabled: false };
      // Even if the keystore refuses the write, stop locking for this run: the password was just checked.
      save(off).catch(() => setSettings(normalizeLockSettings(off)));
    });
  }, [save]);

  /** @returns {Promise<{ok:true} | {ok:false, reason:'unavailable'|'failed'|'storage'}>} */
  const setEnabled = useCallback(
    async (enabled) => {
      if (enabled && !(await isBiometryAvailable())) return { ok: false, reason: 'unavailable' };
      // Turning the lock on or off both require the owner's finger / face.
      if (!(await authenticate('lock.confirmPrompt'))) return { ok: false, reason: 'failed' };
      try {
        await save({ ...settingsRef.current, enabled });
        return { ok: true };
      } catch {
        return { ok: false, reason: 'storage' };
      }
    },
    [authenticate, save]
  );

  /** A longer grace period weakens the lock, so it needs the owner too. */
  const setGrace = useCallback(
    async (graceMs) => {
      if (graceMs > settingsRef.current.graceMs && !(await authenticate('lock.confirmPrompt'))) {
        return { ok: false, reason: 'failed' };
      }
      try {
        await save({ ...settingsRef.current, graceMs });
        return { ok: true };
      } catch {
        return { ok: false, reason: 'storage' };
      }
    },
    [authenticate, save]
  );

  const value = useMemo(
    () => ({ settings, isReady, isLocked, isCovered, isUnavailable, unlock, markUnlocked, setEnabled, setGrace }),
    [settings, isReady, isLocked, isCovered, isUnavailable, unlock, markUnlocked, setEnabled, setGrace]
  );

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useLock() {
  const ctx = useContext(LockContext);
  if (!ctx) throw new Error('useLock must be used inside LockProvider');
  return ctx;
}
