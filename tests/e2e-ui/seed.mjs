// Seeds the Firebase EMULATORS (project demo-bizmunity) with realistic demo data for the v3.2 UI tests.
// Never points at the live project. Run with the emulators up:  node tests/e2e-ui/seed.mjs
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.FIRESTORE_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':9099';
process.env.GCLOUD_PROJECT = 'demo-bizmunity';
const admin = require('firebase-admin');
const PROJECT = 'demo-bizmunity';
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();
const auth = admin.auth();
const M = 'http://127.0.0.1:4173/demo/';
const FN = `http://${process.env.EMU_HOST || '127.0.0.1'}:5001/${PROJECT}/asia-south1`;
const now = Date.now();
const iso = (minsAgo) => new Date(now - minsAgo * 60000).toISOString();
const ts = (minsAgo) => admin.firestore.Timestamp.fromMillis(now - minsAgo * 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wipe() {
  await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}
async function idToken(email, password) {
  const r = await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function callable(name, token, data) {
  const r = await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ data }) });
  const j = await r.json();
  if (j.error) throw new Error(`${name}: ${j.error.message}`);
  return j.result;
}

export const PASSWORD = 'Demo#2026pass';
export const USERS = {
  demo: { name: 'Aryan Tiwari', username: 'bizmunity2', avatar: 'avatar3.jpg', bio: 'Building Bizmunity · coffee, community and good design ☕', location: 'Ahmedabad', minsAgo: 60 * 24 * 120 },
  rohan: { name: 'Rohan Mehta', username: 'rohan.brews', avatar: 'avatar1.jpg', bio: 'Owner, Brew & Bean Café', accountType: 'business', minsAgo: 60 * 24 * 300 },
  meera: { name: 'Meera Shah', username: 'meera.bakes', avatar: 'avatar2.jpg', bio: 'Head baker at Crumb', accountType: 'business', minsAgo: 60 * 24 * 280 },
  kabir: { name: 'Kabir Singh', username: 'kabir.fit', avatar: 'avatar5.jpg', bio: 'Coach · FitZone Studio', accountType: 'business', minsAgo: 60 * 24 * 260 },
  ananya: { name: 'Ananya Rao', username: 'ananya.founder', avatar: 'avatar6.jpg', bio: 'Founder · Founders Circle', minsAgo: 60 * 24 * 200 },
  priya: { name: 'Priya Nair', username: 'priya.n', avatar: 'avatar7.jpg', bio: 'Latte lover', minsAgo: 60 * 24 * 90 },
  dev: { name: 'Dev Patel', username: 'devpatel', avatar: 'avatar8.jpg', bio: 'Product designer', minsAgo: 60 * 24 * 80 },
  sana: { name: 'Sana Khan', username: 'sana.k', avatar: 'avatar9.jpg', bio: 'Runner & reader', minsAgo: 60 * 24 * 70 },
  arjun: { name: 'Arjun Verma', username: 'arjun.v', avatar: 'avatar10.jpg', bio: 'Startup ops', minsAgo: 60 * 24 * 60 },
  neha: { name: 'Neha Joshi', username: 'neha.j', avatar: 'avatar11.jpg', bio: 'Food photographer', minsAgo: 60 * 24 * 50, isPrivate: true },
};

export async function seed() {
  await wipe();
  const uid = {};
  for (const [k, u] of Object.entries(USERS)) {
    const email = `${k}@demo.bizmunity.test`;
    const rec = await auth.createUser({ email, password: PASSWORD, displayName: u.name, photoURL: M + u.avatar });
    uid[k] = rec.uid;
    await db.doc(`users/${rec.uid}`).set({
      id: rec.uid, uid: rec.uid, username: u.username, name: u.name, email, phone: '', bio: u.bio, avatar: M + u.avatar,
      followersCount: 0, followingCount: 0, joinedCommunitiesCount: 0, createdCommunitiesCount: 0,
      loyaltyPoints: 100, badge: 'Member', streakDays: 0, location: u.location || '', isPrivate: !!u.isPrivate,
      accountType: u.accountType || 'personal', onboardingComplete: true, showActivityStatus: true,
      lastSeenAt: ts(k === 'rohan' || k === 'priya' ? 1 : 300),
      createdAt: iso(u.minsAgo), updatedAt: iso(10),
    });
    await db.doc(`usernames/${u.username}`).set({ uid: rec.uid, email });
    await db.doc(`users/${rec.uid}/private/account`).set({ dob: '1998-04-12', gender: 'Prefer not to say', updatedAt: iso(10) });
  }

  const C = {
    brew: { owner: 'rohan', name: 'Brew & Bean Café', handle: 'brewandbean', category: 'Cafe & Coffee', description: 'Specialty coffee, fresh bakes and the friendliest regulars in town. Check in every visit to earn points.', logo: 'coffee2.jpg', cover: 'cafe1.jpg', verified: true, location: 'CG Road, Ahmedabad', silver: 1000, gold: 2500 },
    crumb: { owner: 'meera', name: 'Crumb Bakery', handle: 'crumbbakery', category: 'Bakery', description: 'Small-batch croissants and sourdough, baked every morning at 6.', logo: 'croissant1.jpg', cover: 'bread1.jpg', verified: true, location: 'Bodakdev, Ahmedabad', silver: 800, gold: 2000 },
    fit: { owner: 'kabir', name: 'FitZone Studio', handle: 'fitzone', category: 'Fitness', description: 'Strength, yoga and HIIT classes for every level. Streaks earn free classes.', logo: 'gym1.jpg', cover: 'gym2.jpg', verified: false, location: 'Satellite, Ahmedabad', silver: 1500, gold: 4000 },
    founders: { owner: 'ananya', name: 'Founders Circle', handle: 'founderscircle', category: 'Startups', description: 'A private circle for early-stage founders. Weekly AMAs and deal flow.', logo: 'cafe3.jpg', cover: 'cafe4.jpg', verified: false, private: true, location: 'Ahmedabad', silver: 500, gold: 1500 },
  };
  const cid = {};
  for (const [k, c] of Object.entries(C)) {
    const ref = db.collection('communities').doc();
    cid[k] = ref.id;
    await ref.set({
      id: ref.id, name: c.name, handle: c.handle, description: c.description, category: c.category,
      logoUrl: M + c.logo, coverUrl: M + c.cover, ownerId: uid[c.owner], ownerName: USERS[c.owner].name, ownerAvatar: M + USERS[c.owner].avatar,
      memberCount: 1, followerCount: 0, postsCount: 0, offersCount: 0, rewardsCount: 0, viewsCount: 0,
      location: c.location, website: '', phone: '', maxDailyCheckIns: 1, verified: !!c.verified,
      rules: 'Be respectful, support fellow members, and keep content business-focused.',
      checkInSettings: { enabled: true, pointsPerCheckIn: 10, maxDailyCheckIns: 1, streakProtection: false, checkInCode: `CHK_${ref.id.slice(0, 6).toUpperCase()}_DEMO`, milestones: [{ day: 3, reward: '30 Bonus Points', bonusPoints: 30 }, { day: 5, reward: 'Free Coffee' }, { day: 10, reward: '100 Bonus Points', bonusPoints: 100 }], streakType: 'daily' },
      type: c.private ? 'private' : 'public', isHidden: false, requireApproval: false, managerIds: [],
      silverThreshold: c.silver, goldThreshold: c.gold,
      vipPerks: [{ title: 'Priority seating', description: 'Gold members skip the queue' }],
      engagementPoints: { post: 20, comment: 5, join: 15 },
      createdAt: iso(60 * 24 * 100), updatedAt: iso(60),
    });
    await db.doc(`communityAnalytics/${ref.id}`).set({ communityId: ref.id, totalViews: 0, totalFollowers: 0, totalPosts: 0, totalCheckins: 0, totalOffers: 0, totalRewards: 0, totalPointsAwarded: 0, totalRedemptions: 0, weeklyGrowth: 0, updatedAt: iso(60) });
  }
  await sleep(2500); // onCommunityCreated → owner member records

  // members join through the real joinCommunity callable
  const tokens = {};
  for (const k of Object.keys(USERS)) tokens[k] = await idToken(`${k}@demo.bizmunity.test`, PASSWORD);
  const joins = { brew: ['demo', 'priya', 'dev', 'sana', 'arjun', 'neha', 'meera'], crumb: ['demo', 'priya', 'sana', 'rohan'], fit: ['demo', 'dev', 'arjun'] };
  for (const [ck, list] of Object.entries(joins)) for (const k of list) await callable('joinCommunity', tokens[k], { communityId: cid[ck] });
  // private community: owner invites → demo redeems the invite code (real callables)
  const inv = await callable('createInvite', tokens.ananya, { communityId: cid.founders, maxUses: 10 });
  await callable('redeemInvite', tokens.demo, { code: inv.code });
  await callable('redeemInvite', tokens.dev, { code: inv.code });

  // demo user's progress per community (points / streak / medal), written by the server side in real life
  const progress = { brew: { points: 1840, currentStreak: 6, longestStreak: 14, medal: 'silver', totalVisits: 31 }, crumb: { points: 420, currentStreak: 2, longestStreak: 5, medal: 'bronze', totalVisits: 9 }, fit: { points: 4200, currentStreak: 11, longestStreak: 21, medal: 'gold', totalVisits: 48 }, founders: { points: 120, currentStreak: 1, longestStreak: 3, medal: 'bronze', totalVisits: 3 } };
  for (const [ck, p] of Object.entries(progress)) {
    await db.doc(`communities/${cid[ck]}/members/${uid.demo}`).set(p, { merge: true });
    await db.doc(`users/${uid.demo}/memberships/${cid[ck]}`).set(p, { merge: true });
  }
  await db.doc(`users/${uid.demo}`).set({ loyaltyPoints: 6580, streakDays: 11 }, { merge: true });

  // posts (multi-photo)
  const P = [
    { by: 'rohan', c: 'brew', type: 'announcement', imgs: ['coffee1.jpg', 'cafe2.jpg', 'coffee3.jpg', 'cafe1.jpg'], text: 'Our new single-origin from Chikmagalur is here ☕ Bright, chocolatey, and perfect as a flat white. Come try it this week! #SpecialtyCoffee #NewArrival', mins: 45 },
    { by: 'meera', c: 'crumb', type: 'offer', imgs: ['croissant2.jpg', 'croissant3.jpg', 'bread2.jpg'], text: 'Weekend special: buy 2 croissants, get a sourdough loaf at 30% off 🥐 Show this post at the counter. #Bakery #WeekendOffer', mins: 160, offer: { code: 'CRUMB30', discountPercent: 30, discount: '30% off', expiresAt: iso(-60 * 24 * 5) } },
    { by: 'kabir', c: 'fit', type: 'image', imgs: ['gym3.jpg', 'yoga1.jpg'], text: 'Saturday strength session was 🔥 Thanks to everyone who showed up. New 6am yoga batch starts Monday. #FitZone #MorningYoga', mins: 300 },
    { by: 'rohan', c: 'brew', type: 'image', imgs: ['cafe3.jpg'], text: 'Rainy evenings call for a window seat and a cortado. See you at the café! #CafeLife', mins: 60 * 26 },
    { by: 'meera', c: 'crumb', type: 'announcement', imgs: ['bread3.jpg', 'croissant1.jpg'], text: 'We now open at 7am on weekdays. Fresh sourdough out of the oven by 7:30. #Sourdough', mins: 60 * 30 },
    { by: 'kabir', c: 'fit', type: 'image', imgs: ['yoga2.jpg', 'yoga3.jpg', 'gym2.jpg'], text: 'Mobility Monday: 20 minutes a day keeps the back pain away. Join the 7pm class! #Wellness', mins: 60 * 50 },
    { by: 'ananya', c: 'founders', type: 'image', imgs: ['cafe4.jpg'], text: 'This week’s AMA: raising a pre-seed round in India. Bring your questions. #Founders', mins: 90, visibility: 'community' },
  ];
  const postIds = [];
  for (const p of P) {
    const ref = db.collection('posts').doc();
    postIds.push(ref.id);
    const u = USERS[p.by];
    await ref.set({
      id: ref.id, authorId: uid[p.by], ownerId: uid[p.by], authorName: u.name, authorUsername: u.username, authorAvatar: M + u.avatar,
      communityId: cid[p.c], communityName: C[p.c].name, content: p.text,
      mediaUrls: p.imgs.map((i) => M + i), images: p.imgs.map((i) => ({ url: M + i, width: 900, height: 1125 })),
      visibility: p.visibility || 'public', type: p.type, likesCount: 0, commentsCount: 0, savesCount: 0, sharesCount: 0,
      pinned: false, archived: false, tag: p.type === 'announcement' ? 'Announcement' : p.type === 'offer' ? 'Special Offer' : 'Discussion',
      eventDetails: null, offerDetails: p.offer || null, timestamp: now - p.mins * 60000, createdAt: iso(p.mins), updatedAt: iso(p.mins),
    });
  }
  await sleep(1500);
  // likes (onLikeCreated keeps likesCount), saves, comments
  const likers = ['priya', 'dev', 'sana', 'arjun', 'neha', 'meera', 'kabir'];
  for (let i = 0; i < 6; i++) for (const k of likers.slice(0, 7 - i)) {
    if (USERS[k] && k !== P[i].by) await db.doc(`likes/${uid[k]}_${postIds[i]}`).set({ userId: uid[k], targetId: postIds[i], targetType: 'post', createdAt: iso(10) });
  }
  await db.doc(`likes/${uid.demo}_${postIds[2]}`).set({ userId: uid.demo, targetId: postIds[2], targetType: 'post', createdAt: iso(5) });
  await db.doc(`savedPosts/${uid.demo}_${postIds[1]}`).set({ userId: uid.demo, postId: postIds[1], createdAt: iso(5) });
  const comments = [
    [0, 'priya', 'Had it this morning, the flat white is unreal 😍', 30],
    [0, 'dev', 'Is it available as beans to take home?', 25],
    [0, 'rohan', 'Yes! 250g bags at the counter from tomorrow.', 20, 1],
    [0, 'sana', 'Saving this for Saturday ☕', 12],
    [1, 'arjun', 'Picked up two this morning. Worth it.', 100],
    [1, 'meera', 'Thank you Arjun! See you next weekend 🥐', 90, 0],
    [2, 'dev', 'Signing up for the 6am batch!', 200],
  ];
  const cIds = [];
  for (const [pi, k, text, mins, parent] of comments) {
    const ref = db.collection('comments').doc();
    cIds.push(ref.id);
    const u = USERS[k];
    const parentId = undefined;
    await ref.set({ id: ref.id, postId: postIds[pi], authorId: uid[k], authorName: u.name, authorUsername: u.username, authorAvatar: M + u.avatar, content: text, communityId: cid[P[pi].c], likesCount: 0, createdAt: iso(mins), updatedAt: iso(mins), ...(parentId ? { parentCommentId: parentId } : {}) });
  }
  // fix reply targets explicitly (rohan replies to dev, meera replies to arjun)
  await db.doc(`comments/${cIds[2]}`).update({ parentCommentId: cIds[1] });
  await db.doc(`comments/${cIds[5]}`).update({ parentCommentId: cIds[4] });

  // follows (onFollowWritten keeps counts)
  const follows = [['priya', 'demo'], ['dev', 'demo'], ['sana', 'demo'], ['arjun', 'demo'], ['rohan', 'demo'], ['demo', 'rohan'], ['demo', 'meera'], ['demo', 'kabir'], ['demo', 'priya']];
  for (const [a, b] of follows) await db.doc(`followers/${uid[a]}_${uid[b]}`).set({ followerId: uid[a], targetId: uid[b], targetType: 'user', status: 'accepted', createdAt: iso(1000) });
  // pending follow request to the private account
  await db.doc(`followers/${uid.demo}_${uid.neha}`).set({ followerId: uid.demo, targetId: uid.neha, targetType: 'user', status: 'pending', createdAt: iso(100) });

  // chats: primary (accepted / non-request) and requests
  const info = (k) => ({ name: USERS[k].name, username: USERS[k].username, avatar: M + USERS[k].avatar, isBusiness: USERS[k].accountType === 'business' });
  async function chat(a, b, msgs, { request = false, from = a, unreadFor = 0, typing = false } = {}) {
    const [x, y] = [uid[a], uid[b]];
    const id = x < y ? `dm_${x}_${y}` : `dm_${y}_${x}`;
    const last = msgs[msgs.length - 1];
    await db.doc(`chats/${id}`).set({
      type: 'direct', participants: [x, y].sort(), participantInfo: { [x]: info(a), [y]: info(b) },
      lastMessage: { text: last.text || (last.type === 'post' ? 'Shared a post' : 'Photo'), senderId: uid[last.from], type: last.type || 'text', createdAt: ts(last.mins) },
      lastMessageAt: ts(last.mins), unreadCount: { [x]: 0, [y]: 0, [uid.demo]: unreadFor },
      isRequest: request, requestStatus: request ? 'pending' : 'none', requestFrom: request ? uid[from] : null, mutedBy: [], createdBy: uid[from], createdAt: ts(msgs[0].mins),
      lastReadAt: { [uid.rohan]: ts(1) }, ...(typing ? { typing: { [uid[b]]: admin.firestore.Timestamp.now() } } : {}),
    });
    for (const m of msgs) {
      const r = db.collection(`chats/${id}/messages`).doc();
      await r.set({ senderId: uid[m.from], type: m.type || 'text', text: m.text || '', createdAt: ts(m.mins), seenBy: m.seen ? [uid[a], uid[b]] : [uid[m.from]], reactions: {}, deletedFor: [], isUnsent: false, ...(m.sharedPost ? { sharedPost: m.sharedPost } : {}) });
    }
    return id;
  }
  await chat('demo', 'rohan', [
    { from: 'rohan', text: 'Hey Aryan! Thanks for checking in today 🙌', mins: 50, seen: true },
    { from: 'demo', text: 'Loved the new single-origin. Do you have it as beans?', mins: 40, seen: true },
    { from: 'rohan', text: 'Yes, from tomorrow. Here’s the post:', mins: 35, seen: true },
    { from: 'rohan', type: 'post', text: '', mins: 34, seen: true, sharedPost: { id: postIds[0], content: P[0].text, authorName: 'Rohan Mehta', image: M + P[0].imgs[0], imageCount: 4 } },
    { from: 'demo', text: 'Perfect, I’ll grab a bag on Saturday ☕', mins: 3, seen: true },
  ], { typing: true });
  await chat('demo', 'priya', [
    { from: 'priya', text: 'Are you going to the FitZone yoga batch?', mins: 120 },
    { from: 'priya', text: 'We could go together 🙂', mins: 118 },
  ], { unreadFor: 2 });
  await chat('demo', 'meera', [{ from: 'meera', text: 'Your croissant order is ready for pickup!', mins: 60 * 20, seen: true }]);
  await chat('dev', 'demo', [{ from: 'dev', text: 'Hi! Loved your post about the café meetup. Can we connect?', mins: 200 }], { request: true, from: 'dev', unreadFor: 1 });
  await chat('arjun', 'demo', [{ from: 'arjun', text: 'Hey, I run ops at a startup. Would love to collaborate on an event.', mins: 400 }], { request: true, from: 'arjun', unreadFor: 1 });

  // notifications for the demo user
  const notes = [
    ['like', 'priya', 'Liked Your Post', 'Priya Nair liked your post', 15, false],
    ['comment', 'dev', 'New Comment', 'Dev Patel commented: “Signing up for the 6am batch!”', 60, false],
    ['follow', 'sana', 'New Follower', 'Sana Khan started following you', 180, false],
    ['medal', 'kabir', 'Gold medal unlocked', 'You reached Gold in FitZone Studio 🏅', 60 * 24, true],
    ['offer', 'meera', 'New offer', 'Crumb Bakery: 30% off sourdough this weekend', 60 * 30, true],
  ];
  for (const [type, k, title, message, mins, read] of notes) {
    const r = db.collection('notifications').doc();
    await r.set({ id: r.id, userId: uid.demo, actorId: uid[k], actorName: USERS[k].name, actorUsername: USERS[k].username, actorAvatar: M + USERS[k].avatar, type, title, message, read, createdAt: iso(mins) });
  }

  // offers, rewards, events
  const offers = [['brew', 'Free cookie with any latte', 100, 'BREWCOOKIE'], ['crumb', '30% off sourdough', 30, 'CRUMB30'], ['fit', 'First class free', 100, 'FITFREE']];
  for (const [ck, title, pct, code] of offers) {
    const r = db.collection('offers').doc();
    await r.set({ id: r.id, businessId: uid[C[ck].owner], communityId: cid[ck], communityName: C[ck].name, title, discountPercent: pct, description: `${title} for community members.`, code, expiresAt: iso(-60 * 24 * 14), active: true, createdAt: iso(600) });
  }
  const rewards = [['brew', 'Free flat white', 300], ['brew', 'Bag of house beans', 1200], ['crumb', 'Free croissant', 250], ['fit', 'Free personal training session', 2000]];
  for (const [ck, title, cost] of rewards) {
    const r = db.collection('rewards').doc();
    await r.set({ id: r.id, businessId: uid[C[ck].owner], communityId: cid[ck], communityName: C[ck].name, title, pointsCost: cost, description: `Redeem at ${C[ck].name}.`, active: true, createdAt: iso(700) });
  }
  const ev = db.collection('events').doc();
  await ev.set({ id: ev.id, communityId: cid.brew, communityName: C.brew.name, organizerId: uid.rohan, title: 'Latte art workshop', date: iso(-60 * 24 * 3), location: 'Brew & Bean Café', description: 'Learn to pour hearts and tulips with our head barista.', rsvpCount: 12, createdAt: iso(800) });
  const rh = db.collection('rewardHistory').doc();
  await rh.set({ id: rh.id, userId: uid.demo, rewardId: 'demo', rewardTitle: 'Free flat white', pointsSpent: 300, redeemedAt: iso(60 * 24 * 4), status: 'active' });

  await sleep(2500); // let the counter triggers settle
  return { uid, cid, postIds, chats: true };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed().then((r) => { console.log(JSON.stringify(r, null, 1)); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
}
