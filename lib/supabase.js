// Supabase client for React Native.
// Only public values come from the bundle (URL + anon key); every rule that
// protects money and progress is enforced in the database (RLS + RPCs).

import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { createSecureSessionStorage } from './secureSessionStorage';

// The session (with its refresh token) lives in the Keychain / Keystore, not in plain storage.
// AFTER_FIRST_UNLOCK lets the token refresh while the phone is locked but never leaves the device.
const sessionStorage = createSecureSessionStorage({
  secureStore: SecureStore,
  legacyStore: AsyncStorage,
  options: { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY },
  installMarkerKey: 'unbroken:installed',
});

export const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const isSupabaseConfigured = /^https:\/\/\S+$/.test(supabaseUrl) && supabaseKey.length > 20;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        storage: sessionStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

// Refresh the session only while the app is in the foreground (Supabase guidance for RN).
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
