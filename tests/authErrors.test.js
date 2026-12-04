'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { authErrorKey, validateAuthInput } = require('../lib/authErrors');

test('validateAuthInput checks name, email and password', () => {
  assert.equal(validateAuthInput({ mode: 'signUp', name: ' ', email: 'a@b.co', password: '12345678' }), 'name_required');
  assert.equal(validateAuthInput({ mode: 'signIn', email: 'not-an-email', password: '12345678' }), 'email_invalid');
  assert.equal(validateAuthInput({ mode: 'signIn', email: 'a@b.co', password: 'short' }), 'password_short');
  assert.equal(validateAuthInput({ mode: 'signUp', name: 'Alex', email: ' a@b.co ', password: '12345678' }), null);
  assert.equal(validateAuthInput({ mode: 'signUp', name: 'x'.repeat(41), email: 'a@b.co', password: '12345678' }), 'name_required');
});

test('authErrorKey maps Supabase auth messages', () => {
  assert.equal(authErrorKey({ message: 'Invalid login credentials' }), 'auth.errors.invalid_credentials');
  assert.equal(authErrorKey({ message: 'Email not confirmed' }), 'auth.errors.email_not_confirmed');
  assert.equal(authErrorKey({ message: 'User already registered' }), 'auth.errors.user_exists');
  assert.equal(authErrorKey({ message: 'x', status: 429 }), 'auth.errors.rate_limit');
  assert.equal(authErrorKey(new TypeError('Network request failed')), 'common.network');
  assert.equal(authErrorKey({ message: '???' }), 'common.errorGeneric');
});
