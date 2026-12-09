/**
 * Cloud Functions tests against the Emulator Suite (auth, firestore, functions):
 *   firebase emulators:start --project demo-bizmunity --only auth,firestore,functions,storage
 *   node --test tests/functions/
 * Calls the real callables with real signed-in emulator users; triggers run in the functions emulator.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { initializeFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

process.env.FIRESTORE_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':8080';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
const PROJECT = 'demo-bizmunity';
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
const adb = admin.firestore();

const RUN = Date.now().toString(36);
const apps = [];
const users = {};

async function makeUser(key, extra = {}) {
  const app = initializeApp({ apiKey: 'fake-key', projectId: PROJECT, authDomain: 'x' }, `${key}-${RUN}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.EMU_HOST || '127.0.0.1'}:9099`, { disableWarnings: true });
  const cred = await createUserWithEmailAndPassword(auth, `${key}-${RUN}@test.dev`, 'password123');
  const uid = cred.user.uid;
  const fns = getFunctions(app, 'asia-south1');
  connectFunctionsEmulator(fns, process.env.EMU_HOST || '127.0.0.1', 5001);
  const db = initializeFirestore(app, {});
  connectFirestoreEmulator(db, process.env.EMU_HOST || '127.0.0.1', 8080);
  await adb.doc(`users/${uid}`).set({ uid, id: uid, name: key, username: `${key}_${RUN}`, avatar: '', loyaltyPoints: 0, streakDays: 0, followersCount: 0, followingCount: 0, isPrivate: false, ...extra });
  const call = (name) => async (data) => (await httpsCallable(fns, name)(data)).data;
  users[key] = { uid, call, db, app };
  return users[key];
}

async function expectError(p, codeOrText) {
  try {
    await p;
  } catch (e) {
    const s = `${e.code} ${e.message}`;
    assert.ok(s.includes(codeOrText), `expected "${codeOrText}" in "${s}"`);
    return e;
  }
  assert.fail(`expected an error containing "${codeOrText}"`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 15000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    last = await fn();
    if (last) return last;
    await sleep(300);
  }
  return last;
}
const member = async (cid, uid) => (await adb.doc(`communities/${cid}/members/${uid}`).get()).data();

let PUB, PRIV, OTHER;
before(async () => {
  for (const k of ['owner', 'mgr', 'alice', 'bob', 'eve', 'carol', 'priv', 'fan', 'guesser']) await makeUser(k);
  await adb.doc(`users/${users.priv.uid}`).update({ isPrivate: true });
  PUB = `pub_${RUN}`;
  PRIV = `priv_${RUN}`;
  OTHER = `other_${RUN}`;
  const base = (id, type, extra = {}) => ({
    id, name: id, handle: id, ownerId: users.owner.uid, type, isHidden: false, requireApproval: false, managerIds: [], memberCount: 0,
    silverThreshold: 500, goldThreshold: 1000, rules: '• Be kind', engagementPoints: { post: 20, comment: 5, join: 15 },
    checkInSettings: { enabled: true, pointsPerCheckIn: 300, streakType: 'daily', milestones: [] }, ...extra,
  });
  // created by the owner through the client -> onCommunityCreated adds the owner member
  await setDoc(doc(users.owner.db, 'communities', PUB), base(PUB, 'public'));
  await setDoc(doc(users.owner.db, 'communities', PRIV), base(PRIV, 'private'));
  await setDoc(doc(users.owner.db, 'communities', OTHER), base(OTHER, 'public'));
  await waitFor(async () => (await member(PUB, users.owner.uid)) && (await member(PRIV, users.owner.uid)));
});
after(async () => {
  for (const a of apps) await deleteApp(a).catch(() => {});
  await Promise.all(admin.apps.map((a) => a.delete()));
});

test('onCommunityCreated: owner becomes an owner member; owner account becomes business (always public)', async () => {
  const m = await member(PUB, users.owner.uid);
  assert.equal(m.role, 'owner');
  const u = await waitFor(async () => {
    const d = (await adb.doc(`users/${users.owner.uid}`).get()).data();
    return d.accountType === 'business' ? d : null;
  });
  assert.equal(u.accountType, 'business');
});

test('joinCommunity: public joins with one tap + join points + Bronze; private cannot be joined directly', async () => {
  const r = await users.alice.call('joinCommunity')({ communityId: PUB });
  assert.equal(r.joined, true);
  const m = await member(PUB, users.alice.uid);
  assert.equal(m.status, 'active');
  assert.equal(m.points, 15);
  assert.equal(m.medal, 'bronze');
  const mirror = (await adb.doc(`users/${users.alice.uid}/memberships/${PUB}`).get()).data();
  assert.equal(mirror.points, 15);
  await expectError(users.alice.call('joinCommunity')({ communityId: PRIV }), 'invite');
});

test('invites: only admins create; code joins; revoked/expired/used-up codes fail; wrong codes rate-limited', async () => {
  await expectError(users.alice.call('createInvite')({ communityId: PRIV }), 'permission');
  const inv = await users.owner.call('createInvite')({ communityId: PRIV, expiresInHours: 24, maxUses: 1 });
  assert.match(inv.code, /^[A-Z0-9]{8}$/);
  const r = await users.bob.call('redeemInvite')({ code: inv.code });
  assert.equal(r.communityId, PRIV);
  assert.equal((await member(PRIV, users.bob.uid)).status, 'active');
  await expectError(users.carol.call('redeemInvite')({ code: inv.code }), 'maximum uses');
  // revoked
  const inv2 = await users.owner.call('createInvite')({ communityId: PRIV });
  await users.owner.call('revokeInvite')({ inviteId: inv2.id });
  await expectError(users.carol.call('redeemInvite')({ code: inv2.code }), 'revoked');
  // expired
  const inv3 = await users.owner.call('createInvite')({ communityId: PRIV, expiresInHours: 24 });
  await adb.doc(`communityInvites/${inv3.id}`).update({ expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() - 1000) });
  await expectError(users.carol.call('redeemInvite')({ code: inv3.code }), 'expired');
  // guessing: 10 wrong codes per hour, then blocked
  let blocked = false;
  for (let i = 0; i < 12; i++) {
    try {
      await users.guesser.call('redeemInvite')({ code: `ZZZZZZ${String(i).padStart(2, '2')}`.slice(0, 8) });
    } catch (e) {
      if (String(e.message).toLowerCase().includes('too many')) blocked = true;
    }
  }
  assert.ok(blocked, 'expected rate limit after repeated wrong codes');
});

test('invites: manager can create; regenerate revokes older codes', async () => {
  await users.mgr.call('joinCommunity')({ communityId: PUB });
  await users.owner.call('setManager')({ communityId: PUB, uid: users.mgr.uid, make: true });
  const a = await users.mgr.call('createInvite')({ communityId: PUB });
  const b = await users.owner.call('createInvite')({ communityId: PUB, revokeExisting: true });
  const old = (await adb.doc(`communityInvites/${a.id}`).get()).data();
  assert.equal(old.revoked, true);
  assert.equal((await adb.doc(`communityInvites/${b.id}`).get()).data().revoked, false);
});

test('direct invite: admin invites a user -> notification + chat message with the invite', async () => {
  const r = await users.owner.call('inviteUser')({ communityId: PRIV, uid: users.carol.uid });
  assert.ok(r.code);
  const n = await waitFor(async () => {
    const s = await adb.collection('notifications').where('userId', '==', users.carol.uid).get();
    return s.docs.find((d) => (d.data().type || '').includes('invite'));
  });
  assert.ok(n, 'invite notification');
  const ids = [users.owner.uid, users.carol.uid].sort();
  const msgs = await adb.collection(`chats/dm_${ids[0]}_${ids[1]}/messages`).where('type', '==', 'invite').get();
  assert.equal(msgs.size, 1);
  await users.carol.call('redeemInvite')({ code: r.code });
  assert.equal((await member(PRIV, users.carol.uid)).status, 'active');
});

test('request to join: only when the admin enables it; admin approves', async () => {
  await expectError(users.fan.call('requestToJoin')({ communityId: PRIV }), 'invite');
  await adb.doc(`communities/${PRIV}`).update({ requireApproval: true });
  await users.fan.call('requestToJoin')({ communityId: PRIV });
  assert.ok((await adb.doc(`communities/${PRIV}/joinRequests/${users.fan.uid}`).get()).exists);
  await expectError(users.alice.call('respondJoinRequest')({ communityId: PRIV, uid: users.fan.uid, approve: true }), 'permission');
  await users.owner.call('respondJoinRequest')({ communityId: PRIV, uid: users.fan.uid, approve: true });
  assert.equal((await member(PRIV, users.fan.uid)).status, 'active');
});

test('points & medals: per-community points, Silver/Gold at custom thresholds, never demoted', async () => {
  // alice: 15 (join) in PUB. Thresholds 500/1000, 300 per check-in.
  let r = await users.alice.call('checkIn')({ communityId: PUB });
  assert.equal(r.success, true);
  let m = await member(PUB, users.alice.uid);
  assert.equal(m.points, 315);
  assert.equal(m.medal, 'bronze');
  // same day again is refused
  r = await users.alice.call('checkIn')({ communityId: PUB });
  assert.equal(r.success, false);
  // simulate following days by removing the day marker (server-side only)
  const day = async () => {
    const s = await adb.collection('check_ins').where('userId', '==', users.alice.uid).where('communityId', '==', PUB).get();
    await Promise.all(s.docs.map((d) => d.ref.delete()));
    await adb.doc(`communities/${PUB}/members/${users.alice.uid}`).update({ lastScanDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10) });
  };
  await day();
  await users.alice.call('checkIn')({ communityId: PUB });
  m = await member(PUB, users.alice.uid);
  assert.equal(m.points, 615);
  assert.equal(m.medal, 'silver');
  assert.equal(m.currentStreak, 2);
  await day();
  await users.alice.call('checkIn')({ communityId: PUB });
  m = await member(PUB, users.alice.uid);
  assert.equal(m.points, 915);
  assert.equal(m.medal, 'silver');
  await day();
  await users.alice.call('checkIn')({ communityId: PUB });
  m = await member(PUB, users.alice.uid);
  assert.equal(m.points, 1215);
  assert.equal(m.medal, 'gold');
  assert.deepEqual(m.medalHistory.map((h) => h.medal), ['bronze', 'silver', 'gold']);
  const medalNote = await waitFor(async () => {
    const s = await adb.collection('notifications').where('userId', '==', users.alice.uid).get();
    return s.docs.find((d) => /gold/i.test(JSON.stringify(d.data())));
  });
  assert.ok(medalNote, 'medal notification');
  // owner raises thresholds -> alice keeps Gold
  await updateDoc(doc(users.owner.db, 'communities', PUB), { silverThreshold: 50000, goldThreshold: 90000 });
  await day();
  await users.alice.call('checkIn')({ communityId: PUB });
  m = await member(PUB, users.alice.uid);
  assert.equal(m.medal, 'gold');
  // points in OTHER are separate
  const o = await member(OTHER, users.alice.uid);
  assert.equal(o, undefined);
  const hist = await adb.collection(`communities/${PUB}/members/${users.alice.uid}/history`).get();
  assert.ok(hist.size >= 5);
});

test('default thresholds are 10,000 / 25,000', async () => {
  const id = `def_${RUN}`;
  await setDoc(doc(users.owner.db, 'communities', id), { id, name: id, handle: id, ownerId: users.owner.uid, type: 'public', checkInSettings: { enabled: true, pointsPerCheckIn: 10 } });
  await users.bob.call('joinCommunity')({ communityId: id });
  const mm = (await adb.doc(`users/${users.bob.uid}/memberships/${id}`).get()).data();
  assert.equal(mm.silverThreshold, 10000);
  assert.equal(mm.goldThreshold, 25000);
});

test('redeem: a community reward can only be paid with that community’s points', async () => {
  await adb.doc(`rewards/rw_${RUN}`).set({ id: `rw_${RUN}`, title: 'Free coffee', pointsCost: 100, communityId: OTHER, communityName: OTHER, active: true, businessId: users.owner.uid });
  await adb.doc(`rewards/rw2_${RUN}`).set({ id: `rw2_${RUN}`, title: 'Cookie', pointsCost: 100, communityId: PUB, communityName: PUB, active: true, businessId: users.owner.uid });
  // alice has 1500+ points in PUB, none in OTHER
  await expectError(users.alice.call('redeemReward')({ rewardId: `rw_${RUN}` }), 'members');
  // even as a member of OTHER (15 join points) her PUB points can't pay for OTHER's reward
  await users.alice.call('joinCommunity')({ communityId: OTHER });
  await expectError(users.alice.call('redeemReward')({ rewardId: `rw_${RUN}` }), 'point');
  const before = (await member(PUB, users.alice.uid)).points;
  await users.alice.call('redeemReward')({ rewardId: `rw2_${RUN}` });
  assert.equal((await member(PUB, users.alice.uid)).points, before - 100);
});

test('roles: owner appoints/removes managers; managers cannot ban, appoint, or change settings', async () => {
  await users.bob.call('joinCommunity')({ communityId: PUB });
  await expectError(users.mgr.call('setManager')({ communityId: PUB, uid: users.bob.uid, make: true }), 'permission');
  await expectError(
    users.mgr.call('moderateMember')({ communityId: PUB, uid: users.bob.uid, action: 'ban', reasonPreset: 'Spam', acknowledgedWarning: true }),
    'owner'
  );
  // settings are owner-only (security rules)
  await assert.rejects(updateDoc(doc(users.mgr.db, 'communities', PUB), { silverThreshold: 1, goldThreshold: 2 }));
  await users.owner.call('setManager')({ communityId: PUB, uid: users.bob.uid, make: true });
  assert.ok((await adb.doc(`communities/${PUB}`).get()).data().managerIds.includes(users.bob.uid));
  await users.owner.call('setManager')({ communityId: PUB, uid: users.bob.uid, make: false });
  assert.ok(!(await adb.doc(`communities/${PUB}`).get()).data().managerIds.includes(users.bob.uid));
});

test('suspend: needs warning + preset reason (+ text for Other) + 1/7/30 days; keeps points; logs + notifies', async () => {
  const target = users.alice.uid;
  const base = { communityId: PUB, uid: target, action: 'suspend', durationDays: 7 };
  await expectError(users.mgr.call('moderateMember')({ ...base, reasonPreset: 'Spam' }), 'warning');
  await expectError(users.mgr.call('moderateMember')({ ...base, acknowledgedWarning: true }), 'reason');
  await expectError(users.mgr.call('moderateMember')({ ...base, acknowledgedWarning: true, reasonPreset: 'Other' }), 'reason');
  await expectError(users.mgr.call('moderateMember')({ ...base, acknowledgedWarning: true, reasonPreset: 'Spam', durationDays: 3 }), '30');
  const pointsBefore = (await member(PUB, target)).points;
  await users.mgr.call('moderateMember')({ ...base, acknowledgedWarning: true, reasonPreset: 'Other', reasonText: 'Posting phone numbers' });
  const m = await member(PUB, target);
  assert.equal(m.status, 'suspended');
  assert.equal(m.points, pointsBefore);
  assert.equal(m.medal, 'gold');
  assert.ok(m.suspendedUntil.toMillis() > Date.now() + 6 * 86400000);
  const log = await adb.collection(`communities/${PUB}/moderationLog`).where('targetId', '==', target).get();
  const e = log.docs.map((d) => d.data()).find((x) => x.action === 'suspend');
  assert.equal(e.reason, 'Posting phone numbers');
  assert.equal(e.duration, 7);
  assert.equal(e.actorId, users.mgr.uid);
  const note = await waitFor(async () => {
    const s = await adb.collection('notifications').where('userId', '==', target).get();
    return s.docs.find((d) => JSON.stringify(d.data()).includes('Posting phone numbers'));
  });
  assert.ok(note, 'member notified with the reason');
  // suspended member cannot post (security rules) or check in
  await assert.rejects(
    setDoc(doc(users.alice.db, 'posts', `sp_${RUN}`), { id: `sp_${RUN}`, authorId: target, ownerId: target, content: 'x', type: 'text', communityId: PUB, visibility: 'public', likesCount: 0, commentsCount: 0, savesCount: 0, sharesCount: 0 })
  );
  const ci = await users.alice.call('checkIn')({ communityId: PUB });
  assert.equal(ci.success, false);
  // lift
  await users.mgr.call('moderateMember')({ communityId: PUB, uid: target, action: 'unsuspend' });
  assert.equal((await member(PUB, target)).status, 'active');
});

test('ban: owner only; points + medal removed; cannot rejoin (tap, invite or check-in)', async () => {
  await users.eve.call('joinCommunity')({ communityId: PUB });
  await users.owner.call('moderateMember')({ communityId: PUB, uid: users.eve.uid, action: 'ban', reasonPreset: 'Spam', acknowledgedWarning: true });
  const m = await member(PUB, users.eve.uid);
  assert.equal(m.status, 'banned');
  assert.equal(m.points, 0);
  assert.equal(m.medal, null);
  await expectError(users.eve.call('joinCommunity')({ communityId: PUB }), 'banned');
  const inv = await users.owner.call('createInvite')({ communityId: PUB });
  await expectError(users.eve.call('redeemInvite')({ code: inv.code }), 'banned');
  const ci = await users.eve.call('checkIn')({ communityId: PUB });
  assert.equal(ci.success, false);
});

test('kick: private community member needs a new invite to come back', async () => {
  await users.owner.call('moderateMember')({ communityId: PRIV, uid: users.bob.uid, action: 'kick' });
  assert.equal((await member(PRIV, users.bob.uid)).status, 'kicked');
  await expectError(users.bob.call('joinCommunity')({ communityId: PRIV }), 'invite');
  const inv = await users.owner.call('createInvite')({ communityId: PRIV });
  await users.bob.call('redeemInvite')({ code: inv.code });
  assert.equal((await member(PRIV, users.bob.uid)).status, 'active');
});

test('moderator delete post/comment is logged; members cannot use it', async () => {
  const pid = `mp_${RUN}`;
  await adb.doc(`posts/${pid}`).set({ id: pid, authorId: users.fan.uid, content: 'spam', communityId: PRIV, visibility: 'community', type: 'text', createdAt: new Date().toISOString() });
  await expectError(users.carol.call('moderatorDeletePost')({ postId: pid }), 'permission');
  await users.owner.call('moderatorDeletePost')({ postId: pid });
  assert.equal((await adb.doc(`posts/${pid}`).get()).exists, false);
  const log = await adb.collection(`communities/${PRIV}/moderationLog`).where('action', '==', 'delete_post').get();
  assert.ok(log.size >= 1);
});

test('triggers: likes/comments counters + engagement points are applied by the server', async () => {
  const pid = `tp_${RUN}`;
  await setDoc(doc(users.carol.db, 'posts', pid), {
    id: pid, authorId: users.carol.uid, ownerId: users.carol.uid, content: 'hello', type: 'text', communityId: PRIV, visibility: 'community',
    likesCount: 0, commentsCount: 0, savesCount: 0, sharesCount: 0, createdAt: new Date().toISOString(),
  });
  const before = (await member(PRIV, users.carol.uid)).points;
  await waitFor(async () => (await member(PRIV, users.carol.uid)).points >= before + 20);
  assert.equal((await member(PRIV, users.carol.uid)).points, before + 20);
  await setDoc(doc(users.fan.db, 'likes', `${users.fan.uid}_${pid}`), { userId: users.fan.uid, targetId: pid, targetType: 'post', createdAt: new Date().toISOString() });
  const liked = await waitFor(async () => ((await adb.doc(`posts/${pid}`).get()).data().likesCount === 1 ? 1 : 0));
  assert.equal(liked, 1);
  await setDoc(doc(users.fan.db, 'comments', `cm_${RUN}`), { postId: pid, authorId: users.fan.uid, content: 'nice', communityId: PRIV, likesCount: 0, createdAt: new Date().toISOString() });
  const commented = await waitFor(async () => ((await adb.doc(`posts/${pid}`).get()).data().commentsCount === 1 ? 1 : 0));
  assert.equal(commented, 1);
});

test('privacy triggers: private -> public auto-approves pending follow requests', async () => {
  await setDoc(doc(users.fan.db, 'followers', `${users.fan.uid}_${users.priv.uid}`), {
    id: `${users.fan.uid}_${users.priv.uid}`, followerId: users.fan.uid, targetId: users.priv.uid, targetType: 'user', status: 'pending', createdAt: new Date().toISOString(),
  });
  await updateDoc(doc(users.priv.db, 'users', users.priv.uid), { isPrivate: false });
  const ok = await waitFor(async () => (await adb.doc(`followers/${users.fan.uid}_${users.priv.uid}`).get()).data()?.status === 'accepted');
  assert.ok(ok);
});

test('block trigger: blocking removes follow edges both ways', async () => {
  await setDoc(doc(users.fan.db, 'followers', `${users.fan.uid}_${users.carol.uid}`), {
    id: `${users.fan.uid}_${users.carol.uid}`, followerId: users.fan.uid, targetId: users.carol.uid, targetType: 'user', status: 'accepted', createdAt: new Date().toISOString(),
  });
  await setDoc(doc(users.carol.db, 'users', users.carol.uid, 'blocked', users.fan.uid), { uid: users.fan.uid, createdAt: new Date().toISOString() });
  const gone = await waitFor(async () => !(await adb.doc(`followers/${users.fan.uid}_${users.carol.uid}`).get()).exists);
  assert.ok(gone);
});
