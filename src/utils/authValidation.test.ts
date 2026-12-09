import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateNewUsername, normalizeUsername, looksLikeEmail, isValidEmail, ageOn, validateDob, passwordStrength, friendlyAuthError, maskEmail,
} from './authValidation';

test('usernames are trimmed, "@" dropped and lowercased', () => {
  assert.equal(normalizeUsername('  @Aryan.T_85 '), 'aryan.t_85');
});

test('username rules', () => {
  for (const ok of ['abc', 'a.b', 'a_b', 'aryan85', 'ARYAN.t', 'a'.repeat(20)]) assert.equal(validateNewUsername(ok).ok, true, ok);
  for (const bad of ['ab', 'a'.repeat(21), '_abc', 'abc_', '.abc', 'abc.', 'ab c', 'ab-c', 'ab@c', 'abç', '']) assert.equal(validateNewUsername(bad).ok, false, bad);
});

test('email vs username detection', () => {
  assert.equal(looksLikeEmail('a@b.com'), true);
  assert.equal(looksLikeEmail('aryan'), false);
  assert.equal(looksLikeEmail('@aryan'), false); // a leading @ is a username handle
  assert.equal(isValidEmail('a@b.co'), true);
  assert.equal(isValidEmail('a@b'), false);
});

test('age check: 13+ only, birthday boundary', () => {
  const today = new Date(2026, 9, 29); // 29 Oct 2026
  assert.equal(ageOn('2013-10-29', today), 13);
  assert.equal(ageOn('2013-10-30', today), 12);
  assert.equal(validateDob('2013-10-30', today), 'You must be at least 13 to use Bizmunity');
  assert.equal(validateDob('2013-10-29', today), null);
  assert.equal(validateDob('2030-01-01', today), 'Please enter a valid date of birth');
  assert.equal(validateDob('2001-02-30', today), 'Please enter a valid date of birth');
  assert.equal(validateDob('', today), 'Please enter your date of birth');
});

test('password strength hint', () => {
  assert.equal(passwordStrength('short').score, 0);
  assert.equal(passwordStrength('abcdefgh').score, 1);
  assert.equal(passwordStrength('Abcdefg1').score, 2);
  assert.equal(passwordStrength('Abcdefgh12#x').score, 3);
});

test('inline error messages from Firebase error codes', () => {
  assert.equal(friendlyAuthError({ code: 'auth/wrong-password' }, 'username-login'), 'Incorrect password');
  assert.equal(friendlyAuthError({ code: 'auth/invalid-credential' }, 'username-login'), 'Incorrect password');
  assert.equal(friendlyAuthError({ code: 'auth/invalid-credential' }, 'email-login'), 'Incorrect email or password');
  assert.equal(friendlyAuthError({ code: 'auth/user-not-found' }, 'username-login'), 'No account found with this username');
  assert.equal(friendlyAuthError({ code: 'auth/invalid-email' }), 'Invalid email');
  assert.equal(friendlyAuthError({ code: 'auth/too-many-requests' }), 'Too many attempts, try again later');
  assert.match(friendlyAuthError({ code: 'auth/network-request-failed' }), /internet connection/);
  assert.match(friendlyAuthError({ code: 'unavailable', message: 'client is offline' }), /internet connection/);
});

test('email masking for username resets', () => {
  assert.equal(maskEmail('rahul@biz.test'), 'r***l@biz.test');
});
