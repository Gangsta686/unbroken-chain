'use strict';

/** Validation and error mapping for sign-in / sign-up (pure, testable). */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_NAME_LENGTH = 40;

/**
 * @param {{mode:'signIn'|'signUp', name?:string, email:string, password:string}} input
 * @returns {string|null} key under auth.errors, or null when valid
 */
function validateAuthInput({ mode, name, email, password }) {
  if (mode === 'signUp') {
    const clean = String(name ?? '').trim();
    if (!clean || clean.length > MAX_NAME_LENGTH) return 'name_required';
  }
  if (!EMAIL_PATTERN.test(String(email ?? '').trim())) return 'email_invalid';
  if (String(password ?? '').length < MIN_PASSWORD_LENGTH) return 'password_short';
  return null;
}

/**
 * Maps a Supabase auth error to a translation key.
 * @returns {string} 'auth.errors.*' or 'common.*'
 */
function authErrorKey(error) {
  const text = String(error?.message ?? error ?? '').toLowerCase();
  const status = Number(error?.status);
  if (text.includes('invalid login credentials')) return 'auth.errors.invalid_credentials';
  if (text.includes('email not confirmed')) return 'auth.errors.email_not_confirmed';
  if (text.includes('already registered') || text.includes('already exists')) return 'auth.errors.user_exists';
  if (status === 429 || text.includes('rate limit')) return 'auth.errors.rate_limit';
  if (text.includes('password') && text.includes('characters')) return 'auth.errors.password_short';
  if (text.includes('network') || text.includes('fetch')) return 'common.network';
  return 'common.errorGeneric';
}

module.exports = { MAX_NAME_LENGTH, MIN_PASSWORD_LENGTH, authErrorKey, validateAuthInput };
