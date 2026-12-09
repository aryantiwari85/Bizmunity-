/**
 * v3.5.0 sub-communities — Firestore rules tests (run against the running emulator):
 *   EMU_HOST=127.0.0.2 node --test tests/rules/subcommunities.rules.test.mjs
 * Uses its own project id so it never clears the e2e (demo-bizmunity) or main rules-test data.
 */
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, query, where, getDocs, serverTimestamp, Timestamp, writeBatch, deleteField,
} from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-subrules',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 8080 },
  });
});
after(async () => env && (await env.cleanup()));
beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const admin = (fn) => env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore()));
const NOW = () => new Date().toISOString();

const mem = (uid, cid, extra = {}) => ({ uid, communityId: cid, role: 'member', status: 'active', points: 0, ...extra });
const subMem = (uid, subId, extra = {}) => ({
  uid, subId, parentCommunityId: 'brew', role: 'member', status: 'active', joinedAt: Timestamp.now(), invitedBy: null,
  notificationsMuted: false, chatMutedUntil: null, name: uid, username: uid, avatar: '', updatedAt: Timestamp.now(), ...extra,
});
const subDoc = (extra = {}) => ({
  parentCommunityId: 'brew', parentName: 'Brew Lab', name: 'Regulars', description: 'd', logoUrl: null, type: 'public', createdBy: 'rohan',
  createdAt: Timestamp.now(), updatedAt: Timestamp.now(), memberCount: 2, memberCountBy: 'rohan', pinnedMessage: null, inviteCode: null, ...extra,
});

// rohan = main owner; mgr = manager with create permission; mgr2 = manager without; priya, meera = members;
// outsider = not a member of Brew Lab; kicked = banned from Brew Lab
async function seed() {
  await admin(async (a) => {
    await setDoc(doc(a, 'communities/brew'), { name: 'Brew Lab', handle: 'brewlab', ownerId: 'rohan', type: 'public', managerIds: ['mgr', 'mgr2'], subCommunityCreatorIds: ['mgr'], subCommunityCount: 2, memberCount: 6 });
    await setDoc(doc(a, 'communities/full'), { name: 'Full', handle: 'full', ownerId: 'rohan', type: 'public', managerIds: [], subCommunityCount: 10, memberCount: 1 });
    for (const [u, extra] of [['rohan', { role: 'owner' }], ['mgr', { role: 'manager' }], ['mgr2', { role: 'manager' }], ['priya', {}], ['meera', {}], ['kicked', { status: 'banned' }]]) {
      await setDoc(doc(a, `communities/brew/members/${u}`), mem(u, 'brew', extra));
    }
    await setDoc(doc(a, 'communities/full/members/rohan'), mem('rohan', 'full', { role: 'owner' }));
    // a public sub: rohan owner, priya member
    await setDoc(doc(a, 'subCommunities/pub'), subDoc());
    await setDoc(doc(a, 'subCommunities/pub/subMembers/rohan'), subMem('rohan', 'pub', { role: 'owner' }));
    await setDoc(doc(a, 'subCommunities/pub/subMembers/priya'), subMem('priya', 'pub'));
    await setDoc(doc(a, 'subCommunities/pub/messages/m1'), { senderId: 'rohan', senderName: 'Rohan', type: 'text', text: 'hello', createdAt: Timestamp.now() });
    // a private sub: mgr owner, meera member, invite code
    await setDoc(doc(a, 'subCommunities/priv'), subDoc({ name: 'Staff Room', type: 'private', createdBy: 'mgr', inviteCode: 'ABCD2345', memberCount: 2 }));
    await setDoc(doc(a, 'subCommunities/priv/subMembers/mgr'), subMem('mgr', 'priv', { role: 'owner' }));
    await setDoc(doc(a, 'subCommunities/priv/subMembers/meera'), subMem('meera', 'priv'));
    await setDoc(doc(a, 'subCommunities/priv/messages/p1'), { senderId: 'mgr', senderName: 'Mgr', type: 'text', text: 'staff only', createdAt: Timestamp.now() });
    await setDoc(doc(a, 'subInviteCodes/ABCD2345'), { subId: 'priv', parentCommunityId: 'brew', subName: 'Staff Room', ownerId: 'mgr', createdBy: 'mgr', createdAt: Timestamp.now() });
  });
}

function createBatch(d, uid, { cid = 'brew', id = 'newsub', type = 'public', count = 2, code = null, owner = uid } = {}) {
  const b = writeBatch(d);
  b.set(doc(d, `subCommunities/${id}`), subDoc({ parentCommunityId: cid, createdBy: uid, type, memberCount: 1, memberCountBy: uid, inviteCode: code, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  b.set(doc(d, `subCommunities/${id}/subMembers/${owner}`), subMem(owner, id, { parentCommunityId: cid, role: 'owner' }));
  b.update(doc(d, `communities/${cid}`), { subCommunityCount: count + 1, lastSubCommunityId: id });
  if (code) b.set(doc(d, `subInviteCodes/${code}`), { subId: id, parentCommunityId: cid, subName: 'Regulars', ownerId: uid, createdBy: uid, createdAt: serverTimestamp() });
  return b;
}
const countBatch = (d, subId, uid, n) => (b) => b.update(doc(d, `subCommunities/${subId}`), { memberCount: n, memberCountBy: uid });

// ---------------- create & the 10-per-community limit ----------------
test('main owner creates a public sub (with the counter), private one with an invite code', async () => {
  await assertSucceeds(createBatch(db('rohan'), 'rohan').commit());
  await assertSucceeds(createBatch(db('rohan'), 'rohan', { id: 'priv2', type: 'private', count: 3, code: 'QWER2345' }).commit());
  await admin(async (a) => assert.equal((await getDoc(doc(a, 'communities/brew'))).data().subCommunityCount, 4));
});
test('a manager with the permission can create; one without, or a member, cannot', async () => {
  await assertSucceeds(createBatch(db('mgr'), 'mgr').commit());
  await assertFails(createBatch(db('mgr2'), 'mgr2', { id: 'x2', count: 3 }).commit());
  await assertFails(createBatch(db('priya'), 'priya', { id: 'x3', count: 3 }).commit());
  await assertFails(createBatch(db('outsider'), 'outsider', { id: 'x4', count: 3 }).commit());
});
test('no 11th sub-community; the counter must move with the create; no create without counter', async () => {
  await assertFails(createBatch(db('rohan'), 'rohan', { cid: 'full', count: 10 }).commit());
  const d = db('rohan');
  const b = writeBatch(d);
  b.set(doc(d, 'subCommunities/nocount'), subDoc({ createdBy: 'rohan', memberCount: 1, createdAt: serverTimestamp() }));
  b.set(doc(d, 'subCommunities/nocount/subMembers/rohan'), subMem('rohan', 'nocount', { role: 'owner' }));
  await assertFails(b.commit());
  // counter can't be bumped without a new sub, and the owner can't reset it through the normal edit path
  await assertFails(updateDoc(doc(d, 'communities/brew'), { subCommunityCount: 3, lastSubCommunityId: 'pub' }));
  await assertFails(updateDoc(doc(d, 'communities/brew'), { subCommunityCount: 0 }));
  // the owner may grant / revoke the create permission
  await assertSucceeds(updateDoc(doc(d, 'communities/brew'), { subCommunityCreatorIds: ['mgr', 'mgr2'] }));
  await assertFails(updateDoc(doc(db('mgr'), 'communities/brew'), { subCommunityCreatorIds: ['mgr', 'priya'] }));
});
test('cannot create the owner member doc for someone else or a sub with a spoofed creator', async () => {
  await assertFails(createBatch(db('rohan'), 'rohan', { owner: 'priya' }).commit());
  const d = db('priya');
  const b = createBatch(d, 'priya');
  await assertFails(b.commit());
});

// ---------------- visibility ----------------
test('public sub: main members read the card; non-members of the main community cannot read anything', async () => {
  await assertSucceeds(getDoc(doc(db('meera'), 'subCommunities/pub')));
  await assertSucceeds(getDocs(query(collection(db('meera'), 'subCommunities'), where('parentCommunityId', '==', 'brew'), where('type', '==', 'public'))));
  await assertFails(getDoc(doc(db('outsider'), 'subCommunities/pub')));
  await assertFails(getDoc(doc(db('kicked'), 'subCommunities/pub')));
  await assertFails(getDocs(query(collection(db('outsider'), 'subCommunities'), where('parentCommunityId', '==', 'brew'), where('type', '==', 'public'))));
  await assertFails(getDocs(collection(db('outsider'), 'subCommunities/pub/messages')));
  await assertFails(getDoc(doc(db(null), 'subCommunities/pub')));
  // joined members read the chat; main members who haven't joined don't
  await assertSucceeds(getDocs(collection(db('priya'), 'subCommunities/pub/messages')));
  await assertFails(getDocs(collection(db('meera'), 'subCommunities/pub/messages')));
});
test('private sub: hidden from non-invited users (no get, no list, no content); visible to its members and the main owner', async () => {
  for (const u of ['priya', 'outsider', 'mgr2']) {
    if (u !== 'mgr2') await assertFails(getDoc(doc(db(u), 'subCommunities/priv')));
    await assertFails(getDocs(collection(db(u), 'subCommunities/priv/messages')));
    await assertFails(getDocs(collection(db(u), 'subCommunities/priv/subMembers')));
  }
  // listing every sub of the community (no type filter) is refused for a plain member
  await assertFails(getDocs(query(collection(db('priya'), 'subCommunities'), where('parentCommunityId', '==', 'brew'))));
  await assertFails(getDocs(query(collection(db('priya'), 'subCommunities'), where('parentCommunityId', '==', 'brew'), where('type', '==', 'private'))));
  await assertSucceeds(getDoc(doc(db('meera'), 'subCommunities/priv')));
  await assertSucceeds(getDocs(collection(db('meera'), 'subCommunities/priv/messages')));
  await assertSucceeds(getDocs(query(collection(db('rohan'), 'subCommunities'), where('parentCommunityId', '==', 'brew'))));
  await assertSucceeds(getDocs(collection(db('rohan'), 'subCommunities/priv/messages')));
});
test('invite codes: get by code only, never listed', async () => {
  await assertSucceeds(getDoc(doc(db('priya'), 'subInviteCodes/ABCD2345')));
  await assertFails(getDocs(collection(db('priya'), 'subInviteCodes')));
  await assertFails(getDoc(doc(db(null), 'subInviteCodes/ABCD2345')));
  await assertFails(setDoc(doc(db('priya'), 'subInviteCodes/ZZZZ2345'), { subId: 'priv', parentCommunityId: 'brew', subName: 'x', ownerId: 'priya', createdBy: 'priya', createdAt: serverTimestamp() }));
});
test('my sub-memberships via collection group: mine only; main admins for the cascade', async () => {
  await assertSucceeds(getDocs(query(collectionGroup(db('meera'), 'subMembers'), where('uid', '==', 'meera'))));
  await assertFails(getDocs(query(collectionGroup(db('priya'), 'subMembers'), where('uid', '==', 'meera'))));
  await assertSucceeds(getDocs(query(collectionGroup(db('mgr2'), 'subMembers'), where('uid', '==', 'meera'), where('parentCommunityId', '==', 'brew'))));
});

// ---------------- join / invite / request ----------------
test('one-tap join of a public sub (counter +1); outsider / banned cannot; private needs an invite', async () => {
  const d = db('meera');
  const b = writeBatch(d);
  b.set(doc(d, 'subCommunities/pub/subMembers/meera'), subMem('meera', 'pub', { joinedAt: serverTimestamp() }));
  countBatch(d, 'pub', 'meera', 3)(b);
  await assertSucceeds(b.commit());
  // without the counter
  await assertFails(setDoc(doc(db('mgr2'), 'subCommunities/pub/subMembers/mgr2'), subMem('mgr2', 'pub')));
  // a counter bump without a membership change
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub'), { memberCount: 10, memberCountBy: 'priya' }));
  for (const u of ['outsider', 'kicked']) {
    const x = db(u);
    const bb = writeBatch(x);
    bb.set(doc(x, `subCommunities/pub/subMembers/${u}`), subMem(u, 'pub'));
    countBatch(x, 'pub', u, 4)(bb);
    await assertFails(bb.commit());
  }
  const p = db('priya');
  const bp = writeBatch(p);
  bp.set(doc(p, 'subCommunities/priv/subMembers/priya'), subMem('priya', 'priv'));
  countBatch(p, 'priv', 'priya', 3)(bp);
  await assertFails(bp.commit());
});
test('invite by an admin + notification; a member cannot invite; outsiders cannot be invited', async () => {
  const d = db('mgr');
  const b = writeBatch(d);
  b.set(doc(d, 'subCommunities/priv/subMembers/priya'), subMem('priya', 'priv', { status: 'invited', invitedBy: 'mgr', joinedAt: null }));
  b.set(doc(collection(d, 'notifications')), { userId: 'priya', actorId: 'mgr', actorName: 'Mgr', actorUsername: 'mgr', actorAvatar: '', type: 'sub_invite', title: 'Invitation', message: 'join', targetId: 'priv', data: { subId: 'priv', subName: 'Staff Room', parentCommunityId: 'brew' }, read: false, createdAt: NOW() });
  await assertSucceeds(b.commit());
  await assertFails(setDoc(doc(db('meera'), 'subCommunities/priv/subMembers/mgr2'), subMem('mgr2', 'priv', { status: 'invited', invitedBy: 'meera' })));
  await assertFails(setDoc(doc(db('mgr'), 'subCommunities/priv/subMembers/outsider'), subMem('outsider', 'priv', { status: 'invited', invitedBy: 'mgr' })));
  // invitee now sees the card (not yet the chat), accepts with the counter
  await assertSucceeds(getDoc(doc(db('priya'), 'subCommunities/priv')));
  await assertFails(getDocs(collection(db('priya'), 'subCommunities/priv/messages')));
  const p = db('priya');
  const bp = writeBatch(p);
  bp.update(doc(p, 'subCommunities/priv/subMembers/priya'), { status: 'active', joinedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  countBatch(p, 'priv', 'priya', 3)(bp);
  await assertSucceeds(bp.commit());
  await assertSucceeds(getDocs(collection(db('priya'), 'subCommunities/priv/messages')));
  // an invite notification cannot be faked by a non-admin
  await assertFails(setDoc(doc(collection(db('meera'), 'notifications')), { userId: 'mgr2', actorId: 'meera', actorName: 'M', actorUsername: '', actorAvatar: '', type: 'sub_invite', title: 't', message: 'm', targetId: 'priv', data: { subId: 'priv' }, read: false, createdAt: NOW() }));
});
test('invitee can decline (delete) but cannot make themselves a manager', async () => {
  await admin((a) => setDoc(doc(a, 'subCommunities/priv/subMembers/priya'), subMem('priya', 'priv', { status: 'invited', invitedBy: 'mgr' })));
  const p = db('priya');
  const bp = writeBatch(p);
  bp.update(doc(p, 'subCommunities/priv/subMembers/priya'), { status: 'active', role: 'manager' });
  countBatch(p, 'priv', 'priya', 3)(bp);
  await assertFails(bp.commit());
  await assertSucceeds(deleteDoc(doc(p, 'subCommunities/priv/subMembers/priya')));
});
test('request to join with the invite code; wrong code fails; owner approves (counter +1) or rejects', async () => {
  await assertFails(setDoc(doc(db('priya'), 'subCommunities/priv/subMembers/priya'), subMem('priya', 'priv', { status: 'requested', viaCode: 'WRONG234' })));
  await assertFails(setDoc(doc(db('outsider'), 'subCommunities/priv/subMembers/outsider'), subMem('outsider', 'priv', { status: 'requested', viaCode: 'ABCD2345' })));
  await assertSucceeds(setDoc(doc(db('priya'), 'subCommunities/priv/subMembers/priya'), subMem('priya', 'priv', { status: 'requested', viaCode: 'ABCD2345', joinedAt: null })));
  // requester notifies the sub owner
  await assertSucceeds(setDoc(doc(collection(db('priya'), 'notifications')), { userId: 'mgr', actorId: 'priya', actorName: 'Priya', actorUsername: 'priya', actorAvatar: '', type: 'sub_join_request', title: 'Request', message: 'asked', targetId: 'priv', data: { subId: 'priv', requesterId: 'priya' }, read: false, createdAt: NOW() }));
  // ... but not a random member
  await assertFails(setDoc(doc(collection(db('priya'), 'notifications')), { userId: 'meera', actorId: 'priya', actorName: 'Priya', actorUsername: 'priya', actorAvatar: '', type: 'sub_join_request', title: 'Request', message: 'asked', targetId: 'priv', data: { subId: 'priv' }, read: false, createdAt: NOW() }));
  // a member can't approve
  const m = db('meera');
  const bm = writeBatch(m);
  bm.update(doc(m, 'subCommunities/priv/subMembers/priya'), { status: 'active', joinedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  countBatch(m, 'priv', 'priya', 3)(bm);
  await assertFails(bm.commit());
  const o = db('mgr');
  const bo = writeBatch(o);
  bo.update(doc(o, 'subCommunities/priv/subMembers/priya'), { status: 'active', joinedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  countBatch(o, 'priv', 'priya', 3)(bo);
  await assertSucceeds(bo.commit());
});

// ---------------- chat ----------------
const msg = (uid, extra = {}) => ({ senderId: uid, senderName: uid, type: 'text', text: 'hi', createdAt: serverTimestamp(), ...extra });
test('chat: active members send text / image / reply; spoofing, non-members and muted members cannot', async () => {
  await assertSucceeds(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya')));
  await assertSucceeds(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya', { type: 'image', text: '', imageUrl: 'data:image/jpeg;base64,' + 'A'.repeat(1000) })));
  await assertSucceeds(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya', { replyTo: { id: 'm1', text: 'hello', senderName: 'Rohan' } })));
  await assertFails(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('rohan')));
  await assertFails(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya', { createdAt: Timestamp.fromMillis(1) })));
  await assertFails(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya', { type: 'image', text: '', imageUrl: 'x'.repeat(400001) })));
  await assertFails(setDoc(doc(collection(db('meera'), 'subCommunities/pub/messages')), msg('meera')));
  await assertFails(setDoc(doc(collection(db('outsider'), 'subCommunities/pub/messages')), msg('outsider')));
  await admin((a) => updateDoc(doc(a, 'subCommunities/pub/subMembers/priya'), { chatMutedUntil: Timestamp.fromMillis(Date.now() + 86400000) }));
  await assertFails(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya')));
});
test('chat: delete own; only admins delete others and pin', async () => {
  await admin((a) => setDoc(doc(a, 'subCommunities/pub/messages/pm'), { senderId: 'priya', senderName: 'p', type: 'text', text: 'mine', createdAt: Timestamp.now() }));
  await assertFails(deleteDoc(doc(db('priya'), 'subCommunities/pub/messages/m1')));
  await assertSucceeds(deleteDoc(doc(db('priya'), 'subCommunities/pub/messages/pm')));
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub'), { pinnedMessage: { id: 'm1', text: 'hello', senderName: 'Rohan' } }));
  await assertSucceeds(updateDoc(doc(db('rohan'), 'subCommunities/pub'), { pinnedMessage: { id: 'm1', text: 'hello', senderName: 'Rohan' } }));
  await admin((a) => setDoc(doc(a, 'subCommunities/pub/messages/pm2'), { senderId: 'priya', senderName: 'p', type: 'text', text: 'x', createdAt: Timestamp.now() }));
  await assertSucceeds(deleteDoc(doc(db('rohan'), 'subCommunities/pub/messages/pm2')));
});

// ---------------- announcements & offers ----------------
const ann = (uid, extra = {}) => ({ authorId: uid, authorName: uid, text: 'News', reactions: {}, createdAt: serverTimestamp(), ...extra });
test('announcements: only admins post; members read and react with their own key only', async () => {
  await assertFails(setDoc(doc(db('priya'), 'subCommunities/pub/announcements/a1'), ann('priya')));
  await assertSucceeds(setDoc(doc(db('rohan'), 'subCommunities/pub/announcements/a1'), ann('rohan')));
  await assertSucceeds(getDocs(collection(db('priya'), 'subCommunities/pub/announcements')));
  await assertFails(getDocs(collection(db('outsider'), 'subCommunities/pub/announcements')));
  await assertSucceeds(updateDoc(doc(db('priya'), 'subCommunities/pub/announcements/a1'), { 'reactions.priya': '🔥' }));
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub/announcements/a1'), { 'reactions.rohan': '👎' }));
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub/announcements/a1'), { text: 'hacked' }));
  await assertSucceeds(updateDoc(doc(db('priya'), 'subCommunities/pub/announcements/a1'), { 'reactions.priya': deleteField() }));
  await assertFails(deleteDoc(doc(db('priya'), 'subCommunities/pub/announcements/a1')));
  await assertSucceeds(deleteDoc(doc(db('rohan'), 'subCommunities/pub/announcements/a1')));
});
const offer = (uid, days, extra = {}) => ({ title: '20% off', description: 'Weekdays', validTill: Timestamp.fromMillis(Date.now() + days * 86400000), createdBy: uid, createdAt: serverTimestamp(), ...extra });
test('offers: only admins post, valid-till must be in the future; members read', async () => {
  await assertFails(setDoc(doc(db('priya'), 'subCommunities/pub/offers/o1'), offer('priya', 3)));
  await assertFails(setDoc(doc(db('rohan'), 'subCommunities/pub/offers/o1'), offer('rohan', -1)));
  await assertSucceeds(setDoc(doc(db('rohan'), 'subCommunities/pub/offers/o1'), offer('rohan', 3, { code: 'BREW20' })));
  await assertSucceeds(getDocs(query(collection(db('priya'), 'subCommunities/pub/offers'), where('validTill', '>', Timestamp.now()))));
  await assertFails(getDocs(collection(db('meera'), 'subCommunities/pub/offers')));
  await assertFails(deleteDoc(doc(db('priya'), 'subCommunities/pub/offers/o1')));
  await assertSucceeds(deleteDoc(doc(db('rohan'), 'subCommunities/pub/offers/o1')));
});

// ---------------- members: remove / mute / promote / leave ----------------
test('admin removes (counter -1), mutes and promotes; members cannot; managers cannot touch the owner or promote', async () => {
  const r = db('rohan');
  await assertSucceeds(updateDoc(doc(r, 'subCommunities/pub/subMembers/priya'), { chatMutedUntil: Timestamp.fromMillis(Date.now() + 86400000), updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(r, 'subCommunities/pub/subMembers/priya'), { role: 'manager', updatedAt: serverTimestamp() }));
  // priya is now a manager: may mute a member but not the owner, may not promote
  await admin((a) => setDoc(doc(a, 'subCommunities/pub/subMembers/meera'), subMem('meera', 'pub')));
  const p = db('priya');
  await assertSucceeds(updateDoc(doc(p, 'subCommunities/pub/subMembers/meera'), { chatMutedUntil: Timestamp.fromMillis(Date.now() + 86400000), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(p, 'subCommunities/pub/subMembers/meera'), { role: 'manager', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(p, 'subCommunities/pub/subMembers/rohan'), { chatMutedUntil: Timestamp.fromMillis(Date.now() + 86400000) }));
  // a plain member can't mute anyone
  await assertFails(updateDoc(doc(db('meera'), 'subCommunities/pub/subMembers/priya'), { chatMutedUntil: Timestamp.fromMillis(Date.now() + 86400000) }));
  // remove meera (by the manager) with the counter
  const b = writeBatch(p);
  b.update(doc(p, 'subCommunities/pub/subMembers/meera'), { status: 'removed', role: 'member', removedVia: 'sub', removedReason: 'Spam', removedBy: 'priya', updatedAt: serverTimestamp() });
  countBatch(p, 'pub', 'meera', 1)(b);
  await assertSucceeds(b.commit());
  // removed member: no content, cannot rejoin a public sub on their own
  await assertFails(getDocs(collection(db('meera'), 'subCommunities/pub/messages')));
  const m = db('meera');
  const bm = writeBatch(m);
  bm.update(doc(m, 'subCommunities/pub/subMembers/meera'), { status: 'active', role: 'member', joinedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  countBatch(m, 'pub', 'meera', 2)(bm);
  await assertFails(bm.commit());
});
test('leave: member leaves (counter -1) and can rejoin a public one; the owner cannot leave; main membership untouched', async () => {
  const p = db('priya');
  const b = writeBatch(p);
  b.update(doc(p, 'subCommunities/pub/subMembers/priya'), { status: 'left', role: 'member', updatedAt: serverTimestamp() });
  countBatch(p, 'pub', 'priya', 1)(b);
  await assertSucceeds(b.commit());
  await assertSucceeds(getDoc(doc(p, 'communities/brew/members/priya')));
  await admin(async (a) => assert.equal((await getDoc(doc(a, 'communities/brew/members/priya'))).data().status, 'active'));
  const b2 = writeBatch(p);
  b2.update(doc(p, 'subCommunities/pub/subMembers/priya'), { status: 'active', role: 'member', joinedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  countBatch(p, 'pub', 'priya', 2)(b2);
  await assertSucceeds(b2.commit());
  const r = db('rohan');
  const b3 = writeBatch(r);
  b3.update(doc(r, 'subCommunities/pub/subMembers/rohan'), { status: 'left', role: 'member', updatedAt: serverTimestamp() });
  countBatch(r, 'pub', 'rohan', 1)(b3);
  await assertFails(b3.commit());
});
test('notification mute: only my own flag', async () => {
  await assertSucceeds(updateDoc(doc(db('priya'), 'subCommunities/pub/subMembers/priya'), { notificationsMuted: true, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub/subMembers/rohan'), { notificationsMuted: true }));
});

// ---------------- settings / delete ----------------
test('settings: admins edit details; only the owner switches type; only the owner deletes (with the counter)', async () => {
  await admin((a) => updateDoc(doc(a, 'subCommunities/pub/subMembers/priya'), { role: 'manager' }));
  await assertSucceeds(updateDoc(doc(db('priya'), 'subCommunities/pub'), { name: 'Regulars Club', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub'), { type: 'private' }));
  await assertFails(updateDoc(doc(db('meera'), 'subCommunities/pub'), { name: 'nope' }));
  await assertFails(updateDoc(doc(db('rohan'), 'subCommunities/pub'), { name: 'x' }));
  // owner: go private with a new invite code in one batch
  const r = db('rohan');
  const b = writeBatch(r);
  b.update(doc(r, 'subCommunities/pub'), { type: 'private', inviteCode: 'NEWC2345', updatedAt: serverTimestamp() });
  b.set(doc(r, 'subInviteCodes/NEWC2345'), { subId: 'pub', parentCommunityId: 'brew', subName: 'Regulars', ownerId: 'rohan', createdBy: 'rohan', createdAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  // delete: manager cannot; owner can, together with the counter
  const pd = db('priya');
  const bp = writeBatch(pd);
  bp.delete(doc(pd, 'subCommunities/pub'));
  bp.update(doc(pd, 'communities/brew'), { subCommunityCount: 1, lastSubCommunityId: 'pub' });
  await assertFails(bp.commit());
  await assertFails(deleteDoc(doc(r, 'subCommunities/pub')));
  const bd = writeBatch(r);
  bd.delete(doc(r, 'subCommunities/pub/subMembers/rohan'));
  bd.delete(doc(r, 'subInviteCodes/NEWC2345'));
  bd.delete(doc(r, 'subCommunities/pub'));
  bd.update(doc(r, 'communities/brew'), { subCommunityCount: 1, lastSubCommunityId: 'pub' });
  await assertSucceeds(bd.commit());
});
test('delete flow: owner marks deleting then clears members and content', async () => {
  const d = db('mgr');
  await assertSucceeds(updateDoc(doc(d, 'subCommunities/priv'), { deleting: true, updatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(d, 'subCommunities/priv/messages/p1')));
  await assertSucceeds(deleteDoc(doc(d, 'subCommunities/priv/subMembers/meera')));
  await assertFails(deleteDoc(doc(db('meera'), 'subCommunities/pub/subMembers/priya')));
  // a plain member can't start the deletion
  await assertFails(updateDoc(doc(db('priya'), 'subCommunities/pub'), { deleting: true }));
});

// ---------------- connection rule: main-community kick / ban ----------------
test('cascade: a main-community admin marks the kicked user removed in every sub (counter -1); others cannot', async () => {
  await admin((a) => setDoc(doc(a, 'subCommunities/priv/subMembers/priya'), subMem('priya', 'priv', { status: 'invited' })));
  const d = db('mgr2'); // a manager of the main community who isn't in either sub
  const list = await assertSucceeds(getDocs(query(collectionGroup(d, 'subMembers'), where('uid', '==', 'priya'), where('parentCommunityId', '==', 'brew'))));
  assert.equal(list.size, 2);
  const b = writeBatch(d);
  b.update(doc(d, 'subCommunities/pub/subMembers/priya'), { status: 'removed', removedVia: 'parent', removedReason: 'Spam', removedBy: 'mgr2', updatedAt: serverTimestamp() });
  countBatch(d, 'pub', 'priya', 1)(b);
  await assertSucceeds(b.commit());
  await assertSucceeds(updateDoc(doc(d, 'subCommunities/priv/subMembers/priya'), { status: 'removed', removedVia: 'parent', removedBy: 'mgr2', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('meera'), 'subCommunities/pub/subMembers/rohan'), { status: 'removed', removedVia: 'parent', updatedAt: serverTimestamp() }));
});
test('cascade by the main owner after the kick already happened (main status kicked)', async () => {
  await admin((a) => updateDoc(doc(a, 'communities/brew/members/priya'), { status: 'kicked' }));
  const d = db('rohan');
  const list = await assertSucceeds(getDocs(query(collectionGroup(d, 'subMembers'), where('uid', '==', 'priya'), where('parentCommunityId', '==', 'brew'))));
  assert.equal(list.size, 1);
  await assertSucceeds(getDoc(doc(d, 'subCommunities/pub')));
  const b = writeBatch(d);
  b.update(doc(d, 'subCommunities/pub/subMembers/priya'), { status: 'removed', removedVia: 'parent', removedReason: 'Spam', removedBy: 'rohan', updatedAt: serverTimestamp() });
  countBatch(d, 'pub', 'priya', 1)(b);
  await assertSucceeds(b.commit());
});
test('a kicked / banned user loses sub-community access even before the cascade runs', async () => {
  await admin((a) => updateDoc(doc(a, 'communities/brew/members/priya'), { status: 'banned' }));
  await assertFails(getDocs(collection(db('priya'), 'subCommunities/pub/messages')));
  await assertFails(setDoc(doc(collection(db('priya'), 'subCommunities/pub/messages')), msg('priya')));
  await assertFails(getDoc(doc(db('priya'), 'subCommunities/pub')));
});

// ---------------- notifications ----------------
const notif = (from, to, type, extra = {}) => ({ userId: to, actorId: from, actorName: from, actorUsername: from, actorAvatar: '', type, title: 't', message: 'm', targetId: 'pub', data: { subId: 'pub', subName: 'Regulars', parentCommunityId: 'brew' }, read: false, createdAt: NOW(), ...extra });
test('notifications: announcement / offer from admins to members only; chat pings collapse into one doc per recipient', async () => {
  await assertSucceeds(setDoc(doc(collection(db('rohan'), 'notifications')), notif('rohan', 'priya', 'sub_announcement')));
  await assertSucceeds(setDoc(doc(collection(db('rohan'), 'notifications')), notif('rohan', 'priya', 'sub_offer')));
  await assertFails(setDoc(doc(collection(db('priya'), 'notifications')), notif('priya', 'rohan', 'sub_announcement')));
  await assertFails(setDoc(doc(collection(db('rohan'), 'notifications')), notif('rohan', 'meera', 'sub_offer')));
  await assertFails(setDoc(doc(collection(db('rohan'), 'notifications')), notif('rohan', 'priya', 'sub_offer', { actorId: 'mgr' })));
  await assertSucceeds(setDoc(doc(db('priya'), 'notifications/subchat_pub_rohan'), notif('priya', 'rohan', 'sub_message')));
  await assertSucceeds(setDoc(doc(db('priya'), 'notifications/subchat_pub_rohan'), notif('priya', 'rohan', 'sub_message', { message: 'again' })));
  await assertFails(setDoc(doc(db('priya'), 'notifications/random1'), notif('priya', 'rohan', 'sub_message')));
  await assertFails(setDoc(doc(db('meera'), 'notifications/subchat_pub_rohan'), notif('meera', 'rohan', 'sub_message')));
  await assertFails(setDoc(doc(db('priya'), 'notifications/subchat_pub_meera'), notif('priya', 'meera', 'sub_message')));
  // the recipient reads and marks read
  await assertSucceeds(getDoc(doc(db('rohan'), 'notifications/subchat_pub_rohan')));
  await assertSucceeds(updateDoc(doc(db('rohan'), 'notifications/subchat_pub_rohan'), { read: true }));
  await assertFails(getDoc(doc(db('priya'), 'notifications/subchat_pub_rohan')));
});
