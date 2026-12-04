// Session, language and sign-in actions.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLocales } from 'expo-localization';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { createTranslator, normalizeLanguage } from '../../lib/i18n';
import { authErrorKey, validateAuthInput } from '../../lib/authErrors';
import { loadJson, saveJson, storageKeys } from '../../lib/storage';

const SessionContext = createContext(null);

const deviceLanguage = () => {
  try {
    return normalizeLanguage(getLocales()?.[0]?.languageCode);
  } catch {
    return 'en';
  }
};

/** @returns {{ok:true, notice?:string} | {ok:false, errorKey:string}} */
const fail = (errorKey) => ({ ok: false, errorKey });

export function SessionProvider({ children }) {
  const [language, setLanguageState] = useState(deviceLanguage);
  const [session, setSession] = useState(null);
  const [isRestoring, setIsRestoring] = useState(isSupabaseConfigured);
  const t = useMemo(() => createTranslator(language), [language]);

  useEffect(() => {
    let alive = true;
    loadJson(storageKeys.language, null).then((saved) => {
      if (alive && saved) setLanguageState(normalizeLanguage(saved));
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (alive) setSession(data?.session ?? null);
      })
      .finally(() => {
        if (alive) setIsRestoring(false);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next ?? null));
    return () => {
      alive = false;
      data?.subscription?.unsubscribe();
    };
  }, []);

  const setLanguage = useCallback((next) => {
    const lang = normalizeLanguage(next);
    setLanguageState(lang);
    saveJson(storageKeys.language, lang);
  }, []);

  const signIn = useCallback(async ({ email, password }) => {
    const invalid = validateAuthInput({ mode: 'signIn', email, password });
    if (invalid) return fail(`auth.errors.${invalid}`);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return error ? fail(authErrorKey(error)) : { ok: true };
  }, []);

  const signUp = useCallback(async ({ name, email, password }) => {
    const invalid = validateAuthInput({ mode: 'signUp', name, email, password });
    if (invalid) return fail(`auth.errors.${invalid}`);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: name.trim() } },
    });
    if (error) return fail(authErrorKey(error));
    return data?.session ? { ok: true } : { ok: true, notice: 'auth.checkEmail' };
  }, []);

  const resetPassword = useCallback(async (email) => {
    if (validateAuthInput({ mode: 'signIn', email, password: 'xxxxxxxx' })) return fail('auth.errors.email_invalid');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    return error ? fail(authErrorKey(error)) : { ok: true };
  }, []);

  const signOut = useCallback(async (scope = 'local') => {
    const { error } = await supabase.auth.signOut({ scope });
    return error ? fail(authErrorKey(error)) : { ok: true };
  }, []);

  const value = useMemo(
    () => ({
      t,
      language,
      setLanguage,
      session,
      user: session?.user ?? null,
      isRestoring,
      isConfigured: isSupabaseConfigured,
      signIn,
      signUp,
      resetPassword,
      signOut,
    }),
    [t, language, setLanguage, session, isRestoring, signIn, signUp, resetPassword, signOut]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
