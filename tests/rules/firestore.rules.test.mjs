/**
 * Security rules tests (Firestore + Storage) — run against the local emulators:
 *   firebase emulators:start --only firestore,storage   (or emulators:exec)
 *   node --test tests/rules/
 */
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp, Timestamp, arrayUnion, deleteField, writeBatch, increment,
} from 'firebase/firestore';
import { ref, uploadBytes, getBytes } from 'firebase/storage';

let env;
const NOW = () => new Date().toISOString();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 8080 },
    storage: { rules: fs.readFileSync('storage.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 9199 },
  });
});
after(async () => env && (await env.cleanup()));
beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const st = (uid) => (uid ? env.authenticatedContext(uid).storage() : env.unauthenticatedContext().storage());

async function admin(fn) {
  await env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore(), ctx.storage()));
}

const user = (uid, extra = {}) => ({ uid, id: uid, name: uid, username: uid, followersCount: 0, followingCount: 0, loyaltyPoints: 50, streakDays: 1, isPrivate: false, ...extra });
const member = (uid, cid, extra = {}) => ({ uid, communityId: cid, role: 'member', status: 'active', points: 100, currentStreak: 2, longestStreak: 2, medal: 'bronze', totalVisits: 2, ...extra });
const post = (id, extra = {}) => ({ id, authorId: 'alice', ownerId: 'alice', content: 'hi', type: 'text', communityId: 'pub', visibility: 'public', likesCount: 0, commentsCount: 0, savesCount: 0, sharesCount: 0, createdAt: NOW(), ...extra });

async function seed() {
  await admin(async (a) => {
    // users: alice public, priv private, biz business (owns communities), mallory random, blocker blocked mallory
    for (const u of [
      user('alice'),
      user('priv', { isPrivate: true }),
      user('biz', { accountType: 'business', createdCommunitiesCount: 2 }),
      user('mallory'),
      user('bob'),
      user('blocker'),
      user('mgr'),
      user('susp'),
      user('banned'),
    ])
      await setDoc(doc(a, 'users', u.uid), u);
    await setDoc(doc(a, 'users/blocker/blocked/mallory'), { uid: 'mallory', createdAt: NOW() });
    // follows: bob follows priv (accepted), mallory -> priv pending
    await setDoc(doc(a, 'followers/bob_priv'), { id: 'bob_priv', followerId: 'bob', targetId: 'priv', targetType: 'user', status: 'accepted', createdAt: NOW() });
    await setDoc(doc(a, 'followers/mallory_priv'), { id: 'mallory_priv', followerId: 'mallory', targetId: 'priv', targetType: 'user', status: 'pending', createdAt: NOW() });
    // communities
    await setDoc(doc(a, 'communities/pub'), { id: 'pub', name: 'Pub', ownerId: 'biz', type: 'public', managerIds: ['mgr'], silverThreshold: 10000, goldThreshold: 25000, memberCount: 3 });
    await setDoc(doc(a, 'communities/secret'), { id: 'secret', name: 'Secret', ownerId: 'biz', type: 'private', managerIds: ['mgr'], silverThreshold: 10000, goldThreshold: 25000, memberCount: 3, checkInSettings: { enabled: true, streakType: 'daily' } });
    for (const cid of ['pub', 'secret']) {
      await setDoc(doc(a, `communities/${cid}/members/biz`), member('biz', cid, { role: 'owner' }));
      await setDoc(doc(a, `communities/${cid}/members/mgr`), member('mgr', cid, { role: 'manager' }));
      await setDoc(doc(a, `communities/${cid}/members/alice`), member('alice', cid));
      await setDoc(doc(a, `communities/${cid}/members/susp`), member('susp', cid, { status: 'suspended', suspendedUntil: Timestamp.fromMillis(Date.now() + 86400000) }));
      await setDoc(doc(a, `communities/${cid}/members/banned`), member('banned', cid, { status: 'banned', points: 0, medal: null }));
    }
    await setDoc(doc(a, 'communities/secret/moderationLog/l1'), { actorId: 'biz', targetId: 'susp', action: 'suspend', reason: 'Spam', createdAt: NOW() });
    await setDoc(doc(a, 'communityInvites/inv1'), { communityId: 'secret', code: 'ABCDEFGH', createdBy: 'biz', usesCount: 0, revoked: false, maxUses: null, expiresAt: null, createdAt: NOW() });
    // posts
    await setDoc(doc(a, 'posts/p_public'), post('p_public'));
    await setDoc(doc(a, 'posts/p_followers'), post('p_followers', { authorId: 'priv', ownerId: 'priv', visibility: 'followers' }));
    await setDoc(doc(a, 'posts/p_secret'), post('p_secret', { communityId: 'secret', visibility: 'community' }));
    await setDoc(doc(a, 'comments/c_secret'), { postId: 'p_secret', authorId: 'alice', content: 'x', communityId: 'secret', createdAt: NOW() });
    // chats
    await setDoc(doc(a, 'chats/dm_alice_bob'), {
      type: 'direct', participants: ['alice', 'bob'], lastMessage: null, lastMessageAt: Timestamp.now(), unreadCount: { alice: 0, bob: 0 },
      isRequest: false, requestStatus: 'none', requestFrom: null, mutedBy: [], createdBy: 'alice',
    });
    await setDoc(doc(a, 'chats/dm_alice_bob/messages/m1'), { senderId: 'alice', type: 'text', text: 'hello', createdAt: Timestamp.now(), seenBy: ['alice'], reactions: {}, deletedFor: [], isUnsent: false });
    // pending request: mallory -> priv (private account)
    await setDoc(doc(a, 'chats/dm_mallory_priv'), {
      type: 'direct', participants: ['mallory', 'priv'], lastMessage: null, lastMessageAt: Timestamp.now(), unreadCount: {},
      isRequest: true, requestStatus: 'pending', requestFrom: 'mallory', mutedBy: [], createdBy: 'mallory',
    });
  });
}

const msg = (sender, extra = {}) => ({ senderId: sender, type: 'text', text: 'hey', createdAt: serverTimestamp(), seenBy: [sender], reactions: {}, deletedFor: [], isUnsent: false, ...extra });
const newPost = (uid, extra = {}) => ({ ...post('x', { authorId: uid, ownerId: uid }), ...extra });

// ---------------- Users / points ----------------
test('users: client cannot change points, streak, legacyPoints, accountType or counters', async () => {
  for (const field of [{ loyaltyPoints: 99999 }, { streakDays: 50 }, { legacyPoints: 5 }, { accountType: 'business' }, { followersCount: 1000 }]) {
    await assertFails(updateDoc(doc(db('alice'), 'users/alice'), field));
  }
  await assertSucceeds(updateDoc(doc(db('alice'), 'users/alice'), { bio: 'new bio' }));
});
test('users: create cannot start with big points; another user cannot edit me', async () => {
  await assertFails(setDoc(doc(db('newbie'), 'users/newbie'), { uid: 'newbie', name: 'n', loyaltyPoints: 5000 }));
  await assertSucceeds(setDoc(doc(db('newbie2'), 'users/newbie2'), { uid: 'newbie2', name: 'n', loyaltyPoints: 50, streakDays: 0 }));
  await assertFails(updateDoc(doc(db('mallory'), 'users/alice'), { bio: 'hacked' }));
});
test('privacy: business accounts cannot be private; personal can', async () => {
  await assertFails(updateDoc(doc(db('biz'), 'users/biz'), { isPrivate: true }));
  await assertSucceeds(updateDoc(doc(db('alice'), 'users/alice'), { isPrivate: true }));
});
test('block: blocked user cannot read the blocker profile', async () => {
  await assertFails(getDoc(doc(db('mallory'), 'users/blocker')));
  await assertSucceeds(getDoc(doc(db('alice'), 'users/blocker')));
});
test('points: member docs, memberships, history, check-ins and reward history are server-only', async () => {
  await assertFails(updateDoc(doc(db('alice'), 'communities/pub/members/alice'), { points: 999999 }));
  await assertFails(setDoc(doc(db('alice'), 'communities/pub/members/alice'), member('alice', 'pub', { points: 999999, medal: 'gold' })));
  await assertFails(setDoc(doc(db('alice'), 'users/alice/memberships/pub'), { points: 999999 }));
  await assertFails(setDoc(doc(db('alice'), 'communities/pub/members/alice/history/h'), { points: 5 }));
  await assertFails(setDoc(doc(db('alice'), 'check_ins/x'), { userId: 'alice', communityId: 'pub', pointsEarned: 1000 }));
  await assertFails(setDoc(doc(db('alice'), 'reward_history/x'), { userId: 'alice', points: 1000 }));
});

// ---------------- Follows ----------------
test('follow: request to a private account must be pending; to public is accepted', async () => {
  await assertFails(setDoc(doc(db('alice'), 'followers/alice_priv'), { id: 'alice_priv', followerId: 'alice', targetId: 'priv', targetType: 'user', status: 'accepted', createdAt: NOW() }));
  await assertSucceeds(setDoc(doc(db('alice'), 'followers/alice_priv'), { id: 'alice_priv', followerId: 'alice', targetId: 'priv', targetType: 'user', status: 'pending', createdAt: NOW() }));
  await assertSucceeds(setDoc(doc(db('bob'), 'followers/bob_alice'), { id: 'bob_alice', followerId: 'bob', targetId: 'alice', targetType: 'user', status: 'accepted', createdAt: NOW() }));
  await assertFails(setDoc(doc(db('bob'), 'followers/alice_bob'), { id: 'alice_bob', followerId: 'alice', targetId: 'bob', targetType: 'user', status: 'accepted', createdAt: NOW() }));
});
test('follow: only the private account accepts; requester cannot self-approve; requester can cancel', async () => {
  await assertFails(updateDoc(doc(db('mallory'), 'followers/mallory_priv'), { status: 'accepted' }));
  await assertSucceeds(updateDoc(doc(db('priv'), 'followers/mallory_priv'), { status: 'accepted', acceptedAt: NOW() }));
});
test('follow: cancel request (follower) and decline/remove (target)', async () => {
  await assertSucceeds(deleteDoc(doc(db('mallory'), 'followers/mallory_priv')));
  await assertSucceeds(deleteDoc(doc(db('priv'), 'followers/bob_priv')));
});
test('block: blocked user cannot follow the blocker', async () => {
  await assertFails(setDoc(doc(db('mallory'), 'followers/mallory_blocker'), { id: 'mallory_blocker', followerId: 'mallory', targetId: 'blocker', targetType: 'user', status: 'accepted', createdAt: NOW() }));
});
test('privacy: followers list of a private account hidden from non-followers', async () => {
  await assertFails(getDocs(query(collection(db('alice'), 'followers'), where('targetId', '==', 'priv'), where('status', '==', 'accepted'))));
  await assertSucceeds(getDocs(query(collection(db('bob'), 'followers'), where('targetId', '==', 'priv'), where('status', '==', 'accepted'))));
});

// ---------------- Posts ----------------
test('posts: private account posts readable only by accepted followers and the owner', async () => {
  await assertSucceeds(getDoc(doc(db(null), 'posts/p_public')));
  await assertFails(getDoc(doc(db('alice'), 'posts/p_followers')));
  await assertFails(getDoc(doc(db('mallory'), 'posts/p_followers'))); // pending request is not enough
  await assertSucceeds(getDoc(doc(db('bob'), 'posts/p_followers')));
  await assertSucceeds(getDoc(doc(db('priv'), 'posts/p_followers')));
  await assertFails(getDocs(query(collection(db('alice'), 'posts'), where('authorId', '==', 'priv'))));
  await assertSucceeds(getDocs(query(collection(db('alice'), 'posts'), where('visibility', '==', 'public'))));
});
test('posts: private community posts and comments readable only by members', async () => {
  await assertFails(getDoc(doc(db('mallory'), 'posts/p_secret')));
  await assertFails(getDocs(query(collection(db('mallory'), 'posts'), where('communityId', '==', 'secret'))));
  await assertFails(getDoc(doc(db('mallory'), 'comments/c_secret')));
  await assertSucceeds(getDoc(doc(db('alice'), 'posts/p_secret')));
  await assertSucceeds(getDocs(query(collection(db('alice'), 'posts'), where('communityId', '==', 'secret'), where('visibility', '==', 'community'))));
  await assertFails(getDoc(doc(db('banned'), 'posts/p_secret')));
});
test('posts: queries that do not filter by visibility cannot pull private posts (regression)', async () => {
  await assertFails(getDocs(query(collection(db('alice'), 'posts'))));
  await assertFails(getDocs(query(collection(db('alice'), 'posts'), where('communityId', '==', 'pub'))));
  await assertFails(getDocs(query(collection(db('alice'), 'posts'), where('authorId', '==', 'priv'), where('visibility', '==', 'followers'))));
  await assertSucceeds(getDocs(query(collection(db('bob'), 'posts'), where('authorId', 'in', ['priv']), where('visibility', '==', 'followers'))));
  await assertFails(getDocs(query(collection(db('alice'), 'followers'), where('targetId', '==', 'priv'))));
});
test('comments: likesCount cannot be changed by clients', async () => {
  await admin((a) => setDoc(doc(a, 'comments/c_pub'), { postId: 'p_public', authorId: 'alice', content: 'x', communityId: 'pub', likesCount: 0 }));
  await assertFails(updateDoc(doc(db('mallory'), 'comments/c_pub'), { likesCount: 1 }));
  await assertFails(updateDoc(doc(db('alice'), 'comments/c_pub'), { likesCount: 50 }));
});
test('posts: images[] must have 1–5 valid items', async () => {
  const img = { url: 'https://example.com/a.jpg', width: 100, height: 100 };
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/ok5'), newPost('alice', { images: [img, img, img, img, img] })));
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/ok1'), newPost('alice', { images: [img] })));
  await assertFails(setDoc(doc(db('alice'), 'posts/six'), newPost('alice', { images: [img, img, img, img, img, img] })));
  await assertFails(setDoc(doc(db('alice'), 'posts/zero'), newPost('alice', { images: [] })));
  await assertFails(setDoc(doc(db('alice'), 'posts/bad'), newPost('alice', { images: [{ nope: 1 }] })));
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/text'), newPost('alice')));
});
test('posts (v3.5.0): aspectRatio / width / height / communityLogoUrl validated', async () => {
  const img = { url: 'https://example.com/a.jpg', width: 1080, height: 1350 };
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/r1'), newPost('alice', { images: [img], aspectRatio: '4:5', width: 1080, height: 1350, communityLogoUrl: 'https://example.com/logo.png' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/r2'), newPost('alice', { images: [img], aspectRatio: '16:9', width: 1920, height: 1080 })));
  await assertFails(setDoc(doc(db('alice'), 'posts/r3'), newPost('alice', { images: [img], aspectRatio: '1:1' })));
  await assertFails(setDoc(doc(db('alice'), 'posts/r4'), newPost('alice', { images: [img], aspectRatio: '4:5', width: 99999, height: 1350 })));
  await assertFails(setDoc(doc(db('alice'), 'posts/r5'), newPost('alice', { images: [img], communityLogoUrl: 'x'.repeat(3000) })));
  await assertSucceeds(updateDoc(doc(db('alice'), 'posts/p_public'), { communityLogoUrl: 'https://example.com/new.png' }));
  await assertFails(updateDoc(doc(db('mallory'), 'posts/p_public'), { communityLogoUrl: 'https://evil.example/x.png' }));
});
test('posts: counters cannot be spoofed; author/visibility must be right', async () => {
  await assertFails(setDoc(doc(db('alice'), 'posts/c1'), newPost('alice', { likesCount: 500 })));
  await assertFails(setDoc(doc(db('alice'), 'posts/c2'), newPost('bob')));
  await assertFails(updateDoc(doc(db('alice'), 'posts/p_public'), { likesCount: 1000 }));
  await assertFails(updateDoc(doc(db('alice'), 'posts/p_public'), { commentsCount: 1000 }));
  await assertFails(updateDoc(doc(db('mallory'), 'posts/p_public'), { likesCount: increment(1) }));
  // a private account cannot publish a "public" post; a private community post must be "community"
  await assertFails(setDoc(doc(db('priv'), 'posts/v1'), newPost('priv', { visibility: 'public' })));
  await assertSucceeds(setDoc(doc(db('priv'), 'posts/v2'), newPost('priv', { visibility: 'followers' })));
  await assertFails(setDoc(doc(db('alice'), 'posts/v3'), newPost('alice', { communityId: 'secret', visibility: 'public' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/v4'), newPost('alice', { communityId: 'secret', visibility: 'community' })));
});
test('posts: only the author edits/deletes', async () => {
  await assertFails(updateDoc(doc(db('mallory'), 'posts/p_public'), { content: 'hacked' }));
  await assertFails(deleteDoc(doc(db('mallory'), 'posts/p_public')));
  await assertSucceeds(updateDoc(doc(db('alice'), 'posts/p_public'), { content: 'edited', updatedAt: NOW() }));
  await assertSucceeds(deleteDoc(doc(db('alice'), 'posts/p_public')));
});
test('moderation: suspended and banned members cannot post or comment; non-members cannot post in private', async () => {
  await assertFails(setDoc(doc(db('susp'), 'posts/s1'), newPost('susp', { communityId: 'pub' })));
  await assertFails(setDoc(doc(db('banned'), 'posts/b1'), newPost('banned', { communityId: 'pub' })));
  await assertFails(setDoc(doc(db('mallory'), 'posts/m1'), newPost('mallory', { communityId: 'secret', visibility: 'community' })));
  await assertFails(setDoc(doc(db('susp'), 'comments/sc'), { postId: 'p_public', authorId: 'susp', content: 'x', communityId: 'pub', likesCount: 0 }));
  await assertSucceeds(setDoc(doc(db('alice'), 'comments/ac'), { postId: 'p_public', authorId: 'alice', content: 'x', communityId: 'pub', likesCount: 0 }));
  await assertFails(setDoc(doc(db('mallory'), 'comments/mc'), { postId: 'p_secret', authorId: 'mallory', content: 'x', communityId: 'secret', likesCount: 0 }));
});
test('moderation: suspension ends automatically (expired suspendedUntil can post again)', async () => {
  await admin((a) => updateDoc(doc(a, 'communities/pub/members/susp'), { suspendedUntil: Timestamp.fromMillis(Date.now() - 1000) }));
  await assertSucceeds(setDoc(doc(db('susp'), 'posts/s2'), newPost('susp', { communityId: 'pub' })));
});

// ---------------- Communities / roles ----------------
test('communities: only the owner changes settings; gold must be > silver > 0', async () => {
  await assertFails(updateDoc(doc(db('mgr'), 'communities/pub'), { silverThreshold: 5 }));
  await assertFails(updateDoc(doc(db('mallory'), 'communities/pub'), { name: 'pwned' }));
  await assertFails(updateDoc(doc(db('biz'), 'communities/pub'), { silverThreshold: 30000, goldThreshold: 20000 }));
  await assertFails(updateDoc(doc(db('biz'), 'communities/pub'), { silverThreshold: 20000, goldThreshold: 20000 }));
  await assertFails(updateDoc(doc(db('biz'), 'communities/pub'), { silverThreshold: 0, goldThreshold: 100 }));
  await assertSucceeds(updateDoc(doc(db('biz'), 'communities/pub'), { silverThreshold: 500, goldThreshold: 1500 }));
  await assertSucceeds(updateDoc(doc(db('biz'), 'communities/pub'), { type: 'private', isHidden: true, requireApproval: true }));
});
test('roles: managerIds, memberCount and ownerId are server-only (owner cannot write them directly)', async () => {
  await assertFails(updateDoc(doc(db('biz'), 'communities/pub'), { managerIds: ['alice'] }));
  await assertFails(updateDoc(doc(db('biz'), 'communities/pub'), { memberCount: 9999 }));
  await assertFails(updateDoc(doc(db('biz'), 'communities/pub'), { ownerId: 'mallory' }));
});
test('invites: codes not readable by non-admins; nobody writes invites from the client', async () => {
  await assertFails(getDocs(query(collection(db('mallory'), 'communityInvites'), where('communityId', '==', 'secret'))));
  await assertFails(getDocs(query(collection(db('alice'), 'communityInvites'), where('communityId', '==', 'secret'))));
  await assertSucceeds(getDocs(query(collection(db('biz'), 'communityInvites'), where('communityId', '==', 'secret'))));
  await assertSucceeds(getDocs(query(collection(db('mgr'), 'communityInvites'), where('communityId', '==', 'secret'))));
  await assertFails(setDoc(doc(db('biz'), 'communityInvites/x'), { communityId: 'secret', code: 'AAAAAAAA', usesCount: 0 }));
  await assertFails(updateDoc(doc(db('biz'), 'communityInvites/inv1'), { usesCount: 0, maxUses: 1000 }));
});
test('members: private community members hidden from non-members', async () => {
  await assertFails(getDocs(collection(db('mallory'), 'communities/secret/members')));
  await assertSucceeds(getDocs(collection(db('alice'), 'communities/secret/members')));
  await assertSucceeds(getDocs(collection(db('mallory'), 'communities/pub/members')));
});
test('moderation log: owner only; nobody writes it from the client', async () => {
  await assertSucceeds(getDocs(collection(db('biz'), 'communities/secret/moderationLog')));
  await assertFails(getDocs(collection(db('mgr'), 'communities/secret/moderationLog')));
  await assertFails(setDoc(doc(db('biz'), 'communities/secret/moderationLog/fake'), { action: 'ban' }));
  await assertFails(setDoc(doc(db('biz'), 'communities/secret/bans/alice'), { at: NOW() }));
  await assertFails(updateDoc(doc(db('mgr'), 'communities/secret/members/alice'), { status: 'banned' }));
});

// ---------------- Chats ----------------
test('chat: only participants read/write', async () => {
  await assertFails(getDoc(doc(db('mallory'), 'chats/dm_alice_bob')));
  await assertFails(getDocs(collection(db('mallory'), 'chats/dm_alice_bob/messages')));
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_alice_bob/messages/x'), msg('mallory')));
  await assertSucceeds(getDoc(doc(db('bob'), 'chats/dm_alice_bob')));
  await assertSucceeds(getDocs(collection(db('bob'), 'chats/dm_alice_bob/messages')));
  await assertSucceeds(setDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/b1'), msg('bob')));
  await assertFails(getDocs(query(collection(db('mallory'), 'chats'), where('participants', 'array-contains', 'alice'))));
});
test('chat: sender cannot be spoofed; message fields validated', async () => {
  await assertFails(setDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/x1'), msg('alice')));
  await assertFails(setDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/x2'), msg('bob', { text: 'x'.repeat(2001) })));
  await assertFails(setDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/x3'), msg('bob', { type: 'invite' })));
  await assertFails(setDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/x4'), msg('bob', { seenBy: ['bob', 'alice'] })));
});
test('chat: create must use the deterministic id and the right request flag', async () => {
  const base = { type: 'direct', lastMessage: null, lastMessageAt: serverTimestamp(), unreadCount: {}, mutedBy: [], createdAt: serverTimestamp() };
  // alice & mallory don't follow each other -> must be a request
  await assertFails(setDoc(doc(db('alice'), 'chats/dm_alice_mallory'), { ...base, participants: ['alice', 'mallory'], createdBy: 'alice', isRequest: false, requestStatus: 'none', requestFrom: null }));
  await assertFails(setDoc(doc(db('alice'), 'chats/random'), { ...base, participants: ['alice', 'mallory'], createdBy: 'alice', isRequest: true, requestStatus: 'pending', requestFrom: 'alice' }));
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_mallory'), { ...base, participants: ['alice', 'mallory'], createdBy: 'alice', isRequest: true, requestStatus: 'pending', requestFrom: 'alice' }));
  // bob follows priv (accepted) -> direct chat allowed without request
  await assertSucceeds(setDoc(doc(db('bob'), 'chats/dm_bob_priv'), { ...base, participants: ['bob', 'priv'], createdBy: 'bob', isRequest: false, requestStatus: 'none', requestFrom: null }));
  // someone else's chat
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_alice_bob2'), { ...base, participants: ['alice', 'bob'], createdBy: 'mallory', isRequest: false, requestStatus: 'none', requestFrom: null }));
});
test('chat: blocked user cannot start a chat or message the blocker', async () => {
  const base = { type: 'direct', lastMessage: null, lastMessageAt: serverTimestamp(), unreadCount: {}, mutedBy: [], createdAt: serverTimestamp() };
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_blocker_mallory'), { ...base, participants: ['blocker', 'mallory'], createdBy: 'mallory', isRequest: true, requestStatus: 'pending', requestFrom: 'mallory' }));
  await admin((a) =>
    setDoc(doc(a, 'chats/dm_blocker_mallory'), { ...base, lastMessageAt: Timestamp.now(), createdAt: Timestamp.now(), participants: ['blocker', 'mallory'], createdBy: 'mallory', isRequest: true, requestStatus: 'pending', requestFrom: 'mallory' })
  );
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_blocker_mallory/messages/z'), msg('mallory')));
});
test('chat (v3.2.1): private account request: requester may send several TEXT messages; recipient decides', async () => {
  await assertSucceeds(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/random'), msg('mallory')));
  await assertSucceeds(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/req_mallory'), msg('mallory', { text: 'again' })));
  await assertFails(setDoc(doc(db('priv'), 'chats/dm_mallory_priv/messages/r1'), msg('priv'))); // must accept first
  await assertFails(updateDoc(doc(db('mallory'), 'chats/dm_mallory_priv'), { requestStatus: 'accepted', isRequest: false })); // requester can't accept
  await assertSucceeds(updateDoc(doc(db('priv'), 'chats/dm_mallory_priv'), { requestStatus: 'declined' }));
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/after'), msg('mallory')));
});
test('chat: accepted request opens the conversation', async () => {
  await assertSucceeds(updateDoc(doc(db('priv'), 'chats/dm_mallory_priv'), { requestStatus: 'accepted', isRequest: false }));
  await assertSucceeds(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/a1'), msg('mallory')));
  await assertSucceeds(setDoc(doc(db('priv'), 'chats/dm_mallory_priv/messages/a2'), msg('priv')));
});
// ---------------- v3.2.1: text to anyone, photos only after accept ----------------
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const chatBase = () => ({ type: 'direct', lastMessage: null, lastMessageAt: serverTimestamp(), unreadCount: {}, mutedBy: [], createdAt: serverTimestamp() });
test('chat v3.2.1: text to a PUBLIC account you do not follow is allowed (as a request)', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_mallory'), { ...chatBase(), participants: ['alice', 'mallory'], createdBy: 'alice', isRequest: true, requestStatus: 'pending', requestFrom: 'alice' }));
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_mallory/messages/t1'), msg('alice')));
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_mallory/messages/t2'), msg('alice', { type: 'emoji', text: '👋' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_mallory/messages/t3'), msg('alice', { text: 'third one' })));
});
test('chat v3.2.1: text to a PRIVATE account you do not follow is allowed (as a request)', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_priv'), { ...chatBase(), participants: ['alice', 'priv'], createdBy: 'alice', isRequest: true, requestStatus: 'pending', requestFrom: 'alice' }));
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_priv/messages/t1'), msg('alice')));
  await assertSucceeds(setDoc(doc(db('alice'), 'chats/dm_alice_priv/messages/t2'), msg('alice', { text: 'second text' })));
});
test('chat v3.2.1: photo in a PENDING request is denied (image type, or any mediaUrl)', async () => {
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/i1'), msg('mallory', { type: 'image', text: '', mediaUrl: IMG })));
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/i2'), msg('mallory', { type: 'image', text: '' })));
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/i3'), msg('mallory', { mediaUrl: IMG })));
  // the recipient can't sneak media in before accepting either
  await assertFails(setDoc(doc(db('priv'), 'chats/dm_mallory_priv/messages/i4'), msg('priv', { type: 'image', text: '', mediaUrl: IMG })));
  // declined stays locked
  await assertSucceeds(updateDoc(doc(db('priv'), 'chats/dm_mallory_priv'), { requestStatus: 'declined' }));
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/i5'), msg('mallory', { type: 'image', text: '', mediaUrl: IMG })));
});
test('chat v3.2.1: photo AFTER the request is accepted is allowed, both ways; normal chats too', async () => {
  await assertSucceeds(updateDoc(doc(db('priv'), 'chats/dm_mallory_priv'), { requestStatus: 'accepted', isRequest: false }));
  await assertSucceeds(setDoc(doc(db('mallory'), 'chats/dm_mallory_priv/messages/i1'), msg('mallory', { type: 'image', text: '', mediaUrl: IMG })));
  await assertSucceeds(setDoc(doc(db('priv'), 'chats/dm_mallory_priv/messages/i2'), msg('priv', { type: 'image', text: '', mediaUrl: IMG })));
  await assertSucceeds(setDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/i3'), msg('bob', { type: 'image', text: '', mediaUrl: IMG })));
});
test('chat v3.2.1: blocked user still cannot message (text or photo), even after an accepted chat', async () => {
  await admin((a) =>
    setDoc(doc(a, 'chats/dm_blocker_mallory'), { ...chatBase(), lastMessageAt: Timestamp.now(), createdAt: Timestamp.now(), participants: ['blocker', 'mallory'], createdBy: 'mallory', isRequest: false, requestStatus: 'accepted', requestFrom: 'mallory' })
  );
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_blocker_mallory/messages/b1'), msg('mallory')));
  await assertFails(setDoc(doc(db('mallory'), 'chats/dm_blocker_mallory/messages/b2'), msg('mallory', { type: 'image', text: '', mediaUrl: IMG })));
});
test('chat: reactions/seen/delete only for yourself; unsend only by the sender', async () => {
  await assertSucceeds(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { 'reactions.bob': '❤️' }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { 'reactions.alice': '❤️' }));
  await assertSucceeds(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { seenBy: arrayUnion('bob') }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { text: 'edited by bob' }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { isUnsent: true, text: '' }));
  await assertSucceeds(updateDoc(doc(db('alice'), 'chats/dm_alice_bob/messages/m1'), { isUnsent: true, text: '', reactions: {} }));
  await assertSucceeds(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { deletedFor: arrayUnion('bob') }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob/messages/m1'), { deletedFor: arrayUnion('alice') }));
});
test('chat: mute and delete-for-me only touch my own entry', async () => {
  await assertSucceeds(updateDoc(doc(db('bob'), 'chats/dm_alice_bob'), { mutedBy: arrayUnion('bob') }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob'), { mutedBy: arrayUnion('alice') }));
  await assertSucceeds(updateDoc(doc(db('bob'), 'chats/dm_alice_bob'), { 'deletedFor.bob': serverTimestamp() }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob'), { 'deletedFor.alice': serverTimestamp() }));
  await assertFails(updateDoc(doc(db('bob'), 'chats/dm_alice_bob'), { participants: ['bob', 'mallory'] }));
});

// ---------------- Misc ----------------
test('notifications: client cannot fake moderation/medal notifications', async () => {
  await assertFails(setDoc(doc(db('mallory'), 'notifications/n1'), { userId: 'alice', actorId: 'mallory', type: 'moderation', title: 'You are banned' }));
  await assertFails(setDoc(doc(db('mallory'), 'notifications/n2'), { userId: 'alice', actorId: 'mallory', type: 'medal', title: 'Gold!' }));
  await assertSucceeds(setDoc(doc(db('mallory'), 'notifications/n3'), { userId: 'alice', actorId: 'mallory', type: 'follow', title: 'x' }));
});
test('legacy: old messages collection cannot get new writes; rate limits locked', async () => {
  await assertFails(setDoc(doc(db('alice'), 'messages/x'), { senderId: 'alice', receiverId: 'bob', text: 'x' }));
  await assertFails(setDoc(doc(db('alice'), 'rateLimits/alice'), { failures: 0 }));
});

// ---------------- v3.3.0: posts with photos still uploading ----------------
const pending = (uid, extra = {}) => ({ id: 'np1', authorId: uid, communityId: 'pub', status: 'uploading', photoCount: 2, content: 'hi', type: 'text', createdAt: NOW(), updatedAt: NOW(), ...extra });
const photoData = 'data:image/jpeg;base64,' + 'A'.repeat(400);
const photoDoc = (uid, postId = 'np1', extra = {}) => ({ authorId: uid, postId, index: 0, data: photoData, size: 300, width: 10, height: 10, createdAt: NOW(), ...extra });
const img = { url: 'https://example.com/a.jpg', width: 100, height: 100 };

test('pending posts: only the author can read an uploading or failed post', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice')));
  await assertSucceeds(getDoc(doc(db('alice'), 'pendingPosts/np1')));
  await assertFails(getDoc(doc(db('bob'), 'pendingPosts/np1')));
  await assertFails(getDoc(doc(db(null), 'pendingPosts/np1')));
  await assertFails(getDocs(query(collection(db('bob'), 'pendingPosts'), where('communityId', '==', 'pub'))));
  await assertSucceeds(getDocs(query(collection(db('alice'), 'pendingPosts'), where('authorId', '==', 'alice'))));
  await assertSucceeds(updateDoc(doc(db('alice'), 'pendingPosts/np1'), { status: 'failed', error: 'timeout', updatedAt: NOW() }));
  await assertFails(getDoc(doc(db('bob'), 'pendingPosts/np1')));
  // it is not a post: the feed queries can't return it
  await assertSucceeds(getDocs(query(collection(db('bob'), 'posts'), where('visibility', '==', 'public'))));
  const feed = await getDocs(query(collection(db('bob'), 'posts'), where('visibility', '==', 'public')));
  assert.ok(!feed.docs.some((d) => d.id === 'np1'));
});

test('pending posts: create only as the author, status "uploading", 1–5 photos, in a community I can post in', async () => {
  await assertFails(setDoc(doc(db('bob'), 'pendingPosts/np1'), pending('alice')));
  await assertFails(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice', { status: 'published' })));
  await assertFails(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice', { status: 'failed' })));
  await assertFails(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice', { photoCount: 0 })));
  await assertFails(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice', { photoCount: 6 })));
  await assertFails(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice', { likesCount: 5 })));
  await assertFails(setDoc(doc(db('banned'), 'pendingPosts/np1'), pending('banned')));
  await assertFails(setDoc(doc(db('mallory'), 'pendingPosts/np1'), pending('mallory', { communityId: 'secret' })));
  await assertFails(setDoc(doc(db('alice'), 'pendingPosts/p_public'), pending('alice', { id: 'p_public' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'pendingPosts/np1'), pending('alice')));
});

test('pending posts: status moves only uploading <-> failed; other fields are fixed', async () => {
  await admin((a) => setDoc(doc(a, 'pendingPosts/np1'), pending('alice')));
  await assertFails(updateDoc(doc(db('alice'), 'pendingPosts/np1'), { status: 'published' }));
  await assertFails(updateDoc(doc(db('alice'), 'pendingPosts/np1'), { photoCount: 1 }));
  await assertFails(updateDoc(doc(db('alice'), 'pendingPosts/np1'), { authorId: 'bob' }));
  await assertFails(updateDoc(doc(db('bob'), 'pendingPosts/np1'), { status: 'failed' }));
  await assertSucceeds(updateDoc(doc(db('alice'), 'pendingPosts/np1'), { status: 'failed', error: 'x', updatedAt: NOW() }));
  await assertSucceeds(updateDoc(doc(db('alice'), 'pendingPosts/np1'), { status: 'uploading', error: '', updatedAt: NOW() }));
  await assertFails(deleteDoc(doc(db('bob'), 'pendingPosts/np1')));
  await assertSucceeds(deleteDoc(doc(db('alice'), 'pendingPosts/np1')));
});

test('posts: a post document can only be "published"; status can never change', async () => {
  await assertFails(setDoc(doc(db('alice'), 'posts/s1'), newPost('alice', { status: 'uploading' })));
  await assertFails(setDoc(doc(db('alice'), 'posts/s2'), newPost('alice', { status: 'failed' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/s3'), newPost('alice', { status: 'published' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'posts/s4'), newPost('alice'))); // older app versions
  await assertFails(updateDoc(doc(db('alice'), 'posts/s3'), { status: 'uploading' }));
});

test('posts: publishing a pending post needs every photo, in one batch with removing the pending record', async () => {
  await admin((a) => setDoc(doc(a, 'pendingPosts/np1'), pending('alice', { photoCount: 2 })));
  // one photo missing -> refused
  const db1 = db('alice');
  const b1 = writeBatch(db1);
  b1.set(doc(db1, 'posts/np1'), newPost('alice', { id: 'np1', status: 'published', images: [img] }));
  b1.delete(doc(db1, 'pendingPosts/np1'));
  await assertFails(b1.commit());
  // someone else can't publish it
  await assertFails(setDoc(doc(db('bob'), 'posts/np1'), newPost('bob', { id: 'np1', status: 'published', images: [img, img] })));
  // all photos -> published, pending record gone
  const db2 = db('alice');
  const b2 = writeBatch(db2);
  b2.set(doc(db2, 'posts/np1'), newPost('alice', { id: 'np1', status: 'published', images: [img, img] }));
  b2.delete(doc(db2, 'pendingPosts/np1'));
  await assertSucceeds(b2.commit());
  await assertSucceeds(getDoc(doc(db('bob'), 'posts/np1')));
});

test('postPhotos (no-Storage fallback): written only while my post is pending; others read only after publish', async () => {
  await assertFails(setDoc(doc(db('alice'), 'postPhotos/np1_ph0'), photoDoc('alice'))); // no pending post
  await admin((a) => setDoc(doc(a, 'pendingPosts/np1'), pending('alice', { photoCount: 1 })));
  await assertFails(setDoc(doc(db('bob'), 'postPhotos/np1_ph0'), photoDoc('bob')));
  await assertFails(setDoc(doc(db('alice'), 'postPhotos/other_ph0'), photoDoc('alice')));
  await assertFails(setDoc(doc(db('alice'), 'postPhotos/np1_ph1'), photoDoc('alice', 'np1', { data: 'not an image' })));
  await assertSucceeds(setDoc(doc(db('alice'), 'postPhotos/np1_ph0'), photoDoc('alice')));
  await assertSucceeds(setDoc(doc(db('alice'), 'postPhotos/np1_ph1_k3x9q'), photoDoc('alice', 'np1', { index: 1 }))); // the app's id shape
  await assertSucceeds(getDoc(doc(db('alice'), 'postPhotos/np1_ph0')));
  await assertFails(getDoc(doc(db('bob'), 'postPhotos/np1_ph0')));
  await assertFails(updateDoc(doc(db('alice'), 'postPhotos/np1_ph0'), { size: 1 }));
  // publish -> readable by people who can read the post
  await admin(async (a) => {
    await setDoc(doc(a, 'posts/np1'), post('np1', { status: 'published', images: [{ url: photoData, path: 'postPhotos/np1_ph0' }] }));
  });
  await assertSucceeds(getDoc(doc(db('bob'), 'postPhotos/np1_ph0')));
  await assertFails(deleteDoc(doc(db('bob'), 'postPhotos/np1_ph0')));
  await assertSucceeds(deleteDoc(doc(db('alice'), 'postPhotos/np1_ph0')));
});

test('postPhotos: a large (~900 KB) compressed photo fits the rules', async () => {
  await admin((a) => setDoc(doc(a, 'pendingPosts/np1'), pending('alice', { photoCount: 1 })));
  const big = 'data:image/jpeg;base64,' + 'Ab9+/'.repeat(180000);
  await assertSucceeds(setDoc(doc(db('alice'), 'postPhotos/np1_ph0'), photoDoc('alice', 'np1', { data: big, size: 675000 })));
});

// ---------------- Storage ----------------
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
test('storage: post images only by the owner, only jpg/png/webp, max 10 MB', async () => {
  await assertSucceeds(uploadBytes(ref(st('alice'), 'posts/alice/p1/a.jpg'), jpeg, { contentType: 'image/jpeg' }));
  await assertSucceeds(uploadBytes(ref(st('alice'), 'posts/alice/p1/b.webp'), jpeg, { contentType: 'image/webp' }));
  await assertFails(uploadBytes(ref(st('mallory'), 'posts/alice/p1/c.jpg'), jpeg, { contentType: 'image/jpeg' }));
  await assertFails(uploadBytes(ref(st('alice'), 'posts/alice/p1/d.pdf'), jpeg, { contentType: 'application/pdf' }));
  await assertFails(uploadBytes(ref(st('alice'), 'posts/alice/p1/e.gif'), jpeg, { contentType: 'image/gif' }));
  await assertFails(uploadBytes(ref(st('alice'), 'posts/alice/p1/big.jpg'), new Uint8Array(10 * 1024 * 1024 + 10), { contentType: 'image/jpeg' }));
  await assertFails(uploadBytes(ref(st(null), 'posts/alice/p1/anon.jpg'), jpeg, { contentType: 'image/jpeg' }));
});
test('storage (v3.3.0): photos of a post that is still uploading are readable only by the author', async () => {
  // cross-service lookup (posts/{postId}) resolves in the emulator suite's own project, as in the chat test below
  const env3 = await initializeTestEnvironment({
    projectId: 'demo-bizmunity',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 8080 },
    storage: { rules: fs.readFileSync('storage.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 9199 },
  });
  try {
    const s3 = (uid) => env3.authenticatedContext(uid).storage();
    const pid = 'np9_' + Date.now();
    await assertSucceeds(uploadBytes(ref(s3('rt_alice'), `posts/rt_alice/${pid}/a.jpg`), jpeg, { contentType: 'image/jpeg' }));
    await assertSucceeds(getBytes(ref(s3('rt_alice'), `posts/rt_alice/${pid}/a.jpg`)));
    await assertFails(getBytes(ref(s3('rt_bob'), `posts/rt_alice/${pid}/a.jpg`)));
    await env3.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `posts/${pid}`), post(pid, { authorId: 'rt_alice', ownerId: 'rt_alice', status: 'published' })));
    await assertSucceeds(getBytes(ref(s3('rt_bob'), `posts/rt_alice/${pid}/a.jpg`)));
    await env3.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), `posts/${pid}`)));
  } finally {
    await env3.cleanup();
  }
});
test('storage: chat images only for the chat participants (cross-service rule)', async () => {
  // Storage rules read the chat document from Firestore. The Storage emulator resolves that lookup in the
  // emulator suite's own project, so this test uses a separate environment on that project id.
  const env2 = await initializeTestEnvironment({
    projectId: 'demo-bizmunity',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 8080 },
    storage: { rules: fs.readFileSync('storage.rules', 'utf8'), host: process.env.EMU_HOST || '127.0.0.1', port: 9199 },
  });
  try {
    await env2.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'chats/dm_rt_alice_rt_bob'), { type: 'direct', participants: ['rt_alice', 'rt_bob'], isRequest: false, requestStatus: 'none' })
    );
    const s2 = (uid) => env2.authenticatedContext(uid).storage();
    await assertSucceeds(uploadBytes(ref(s2('rt_alice'), 'chats/dm_rt_alice_rt_bob/m9.jpg'), jpeg, { contentType: 'image/jpeg' }));
    await assertSucceeds(getBytes(ref(s2('rt_bob'), 'chats/dm_rt_alice_rt_bob/m9.jpg')));
    await assertFails(getBytes(ref(s2('rt_mallory'), 'chats/dm_rt_alice_rt_bob/m9.jpg')));
    await assertFails(uploadBytes(ref(s2('rt_mallory'), 'chats/dm_rt_alice_rt_bob/m10.jpg'), jpeg, { contentType: 'image/jpeg' }));
    await assertFails(uploadBytes(ref(s2('rt_alice'), 'chats/dm_rt_alice_rt_bob/m11.pdf'), jpeg, { contentType: 'application/pdf' }));
    // v3.2.1: no chat photo uploads while the message request is pending; allowed after accept
    await env2.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'chats/dm_rt_carol_rt_dave'), { type: 'direct', participants: ['rt_carol', 'rt_dave'], isRequest: true, requestStatus: 'pending', requestFrom: 'rt_carol' })
    );
    await assertFails(uploadBytes(ref(s2('rt_carol'), 'chats/dm_rt_carol_rt_dave/p1.jpg'), jpeg, { contentType: 'image/jpeg' }));
    await env2.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'chats/dm_rt_carol_rt_dave'), { isRequest: false, requestStatus: 'accepted' }));
    await assertSucceeds(uploadBytes(ref(s2('rt_carol'), 'chats/dm_rt_carol_rt_dave/p2.jpg'), jpeg, { contentType: 'image/jpeg' }));
  } finally {
    await env2.cleanup();
  }
});
