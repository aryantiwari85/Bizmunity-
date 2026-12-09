/**
 * v3.1 auth rules tests: usernames/ and users/ (+ users/{uid}/private/account).
 * Run against the Firestore emulator:  firebase emulators:exec --only firestore "node --test tests/rules/auth.rules.test.mjs"
 */
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, runTransaction, serverTimestamp } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-authrules',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 8080 },
  });
});
after(async () => env && (await env.cleanup()));
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'usernames/taken_one'), { uid: 'bob', email: 'bob@x.test' });
    await setDoc(doc(db, 'usernames/legacyname'), { uid: 'old', createdAt: new Date() }); // pre-3.1 doc, no email
    await setDoc(doc(db, 'users/bob'), { uid: 'bob', id: 'bob', username: 'taken_one', email: 'bob@x.test', loyaltyPoints: 100, followersCount: 0, createdAt: '2026-01-01T00:00:00Z' });
    await setDoc(doc(db, 'users/bob/private/account'), { dob: '1990-01-01', gender: 'Male' });
  });
});

const as = (uid, email) => (uid ? env.authenticatedContext(uid, email ? { email } : {}).firestore() : env.unauthenticatedContext().firestore());
const newProfile = (uid, username, email) => ({
  id: uid, uid, username, name: username, email, followersCount: 0, followingCount: 0,
  joinedCommunitiesCount: 0, createdCommunitiesCount: 0, loyaltyPoints: 100, onboardingComplete: true,
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});

// ---------------- usernames/
test('usernames: get allowed for anyone, even signed out', async () => {
  await assertSucceeds(getDoc(doc(as(null), 'usernames/taken_one')));
  await assertSucceeds(getDoc(doc(as('alice', 'a@x.test'), 'usernames/taken_one')));
  await assertSucceeds(getDoc(doc(as(null), 'usernames/does_not_exist')));
});
test('usernames: list/query is denied', async () => {
  await assertFails(getDocs(collection(as(null), 'usernames')));
  await assertFails(getDocs(collection(as('alice', 'a@x.test'), 'usernames')));
  await assertFails(getDocs(query(collection(as('alice', 'a@x.test'), 'usernames'), where('email', '==', 'bob@x.test'))));
});
test('usernames: create own uid with own email, only if absent', async () => {
  const db = as('alice', 'alice@x.test');
  await assertSucceeds(setDoc(doc(db, 'usernames/alice.new'), { uid: 'alice', email: 'alice@x.test', createdAt: serverTimestamp() }));
});
test('usernames: create for another uid is denied', async () => {
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/someone'), { uid: 'bob', email: 'alice@x.test' }));
});
test('usernames: create with someone else\'s email is denied', async () => {
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/someone'), { uid: 'alice', email: 'victim@x.test' }));
});
test('usernames: signed-out create is denied', async () => {
  await assertFails(setDoc(doc(as(null), 'usernames/anon'), { uid: 'x' }));
});
test('usernames: create over an existing username is denied (incl. by its owner)', async () => {
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/taken_one'), { uid: 'alice', email: 'alice@x.test' }));
  await assertFails(setDoc(doc(as('bob', 'bob@x.test'), 'usernames/taken_one'), { uid: 'bob', email: 'bob@x.test' }));
});
test('usernames: uppercase / invalid ids are denied (case-insensitive uniqueness)', async () => {
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/Taken_One'), { uid: 'alice', email: 'alice@x.test' }));
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/ab'), { uid: 'alice', email: 'alice@x.test' }));
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/has space'), { uid: 'alice', email: 'alice@x.test' }));
});
test('usernames: extra fields are denied', async () => {
  await assertFails(setDoc(doc(as('alice', 'alice@x.test'), 'usernames/alice2'), { uid: 'alice', email: 'alice@x.test', admin: true }));
});
test('usernames: update denied (own doc with email, other\'s doc)', async () => {
  await assertFails(updateDoc(doc(as('bob', 'bob@x.test'), 'usernames/taken_one'), { email: 'bob2@x.test' }));
  await assertFails(updateDoc(doc(as('bob', 'bob@x.test'), 'usernames/taken_one'), { uid: 'alice' }));
  await assertFails(updateDoc(doc(as('alice', 'alice@x.test'), 'usernames/taken_one'), { uid: 'alice' }));
});
test('usernames: delete denied, even for the owner', async () => {
  await assertFails(deleteDoc(doc(as('bob', 'bob@x.test'), 'usernames/taken_one')));
  await assertFails(deleteDoc(doc(as('alice', 'alice@x.test'), 'usernames/taken_one')));
});
test('usernames: legacy doc without email — owner may add own email once, nobody else, nothing else', async () => {
  await assertFails(updateDoc(doc(as('alice', 'alice@x.test'), 'usernames/legacyname'), { email: 'alice@x.test' }));
  await assertFails(updateDoc(doc(as('old', 'old@x.test'), 'usernames/legacyname'), { email: 'other@x.test' }));
  await assertFails(updateDoc(doc(as('old', 'old@x.test'), 'usernames/legacyname'), { email: 'old@x.test', uid: 'old2' }));
  await assertSucceeds(updateDoc(doc(as('old', 'old@x.test'), 'usernames/legacyname'), { email: 'old@x.test' }));
  // once it has an email, no further changes
  await assertFails(updateDoc(doc(as('old', 'old@x.test'), 'usernames/legacyname'), { email: 'OLD@x.test' }));
});
test('usernames: transaction (reserve + profile) fails when the username exists', async () => {
  const db = as('carol', 'carol@x.test');
  await assertFails(runTransaction(db, async (tx) => {
    tx.set(doc(db, 'usernames/taken_one'), { uid: 'carol', email: 'carol@x.test' });
    tx.set(doc(db, 'users/carol'), newProfile('carol', 'taken_one', 'carol@x.test'));
  }));
  // nothing was written
  const snap = await env.withSecurityRulesDisabled(async (ctx) => (await getDoc(doc(ctx.firestore(), 'users/carol'))).exists());
  if (snap) throw new Error('profile was written although the transaction failed');
});
test('usernames: transaction (reserve + profile + private) succeeds for a free username', async () => {
  const db = as('carol', 'carol@x.test');
  await assertSucceeds(runTransaction(db, async (tx) => {
    tx.set(doc(db, 'usernames/carol.k'), { uid: 'carol', email: 'carol@x.test', createdAt: serverTimestamp() });
    tx.set(doc(db, 'users/carol'), newProfile('carol', 'carol.k', 'carol@x.test'));
    tx.set(doc(db, 'users/carol/private/account'), { dob: '2000-02-02', gender: 'Female', updatedAt: new Date().toISOString() });
  }));
});

// ---------------- users/
test('users: owner can create and update own profile', async () => {
  const db = as('dave', 'dave@x.test');
  await assertSucceeds(setDoc(doc(db, 'users/dave'), newProfile('dave', 'dave', 'dave@x.test')));
  await assertSucceeds(updateDoc(doc(db, 'users/dave'), { onboardingComplete: true, accountPromptDismissed: true }));
});
test('users: nobody else can create, update or delete a profile', async () => {
  await assertFails(setDoc(doc(as('eve', 'eve@x.test'), 'users/dave'), newProfile('dave', 'dave', 'dave@x.test')));
  await assertFails(updateDoc(doc(as('eve', 'eve@x.test'), 'users/bob'), { username: 'pwned' }));
  await assertFails(deleteDoc(doc(as('eve', 'eve@x.test'), 'users/bob')));
  await assertFails(setDoc(doc(as(null), 'users/x'), newProfile('x', 'x', '')));
});
test('users: signed-out users cannot read profiles', async () => {
  await assertFails(getDoc(doc(as(null), 'users/bob')));
});
test('users/private/account: owner only (read + write); others and signed-out denied', async () => {
  await assertSucceeds(getDoc(doc(as('bob', 'bob@x.test'), 'users/bob/private/account')));
  await assertFails(getDoc(doc(as('eve', 'eve@x.test'), 'users/bob/private/account')));
  await assertFails(getDoc(doc(as(null), 'users/bob/private/account')));
  await assertFails(getDocs(collection(as('eve', 'eve@x.test'), 'users/bob/private')));
  await assertFails(setDoc(doc(as('eve', 'eve@x.test'), 'users/bob/private/account'), { dob: '2001-01-01', gender: 'Other' }));
  await assertSucceeds(setDoc(doc(as('bob', 'bob@x.test'), 'users/bob/private/account'), { dob: '1991-01-01', gender: 'Other' }, { merge: true }));
  await assertFails(setDoc(doc(as('bob', 'bob@x.test'), 'users/bob/private/account'), { dob: 'yesterday', gender: 'Other' }));
  await assertFails(setDoc(doc(as('bob', 'bob@x.test'), 'users/bob/private/other'), { dob: '1991-01-01' }));
  await assertFails(deleteDoc(doc(as('bob', 'bob@x.test'), 'users/bob/private/account')));
});
