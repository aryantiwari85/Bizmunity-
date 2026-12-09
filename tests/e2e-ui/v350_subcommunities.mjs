// v3.5.0 e2e: sub-communities on the emulators (project demo-bizmunity, seeded by seed.mjs).
// Serve an emulator build (VITE_USE_EMULATORS=true VITE_EMULATOR_HOST=127.0.0.2) on PORT_ (default 4196), then:
//   EMU_HOST=127.0.0.2 node tests/e2e-ui/v350_subcommunities.mjs
// Users: rohan = owner of "Brew & Bean Café"; priya, demo = members; kabir = NOT a member.
// Screenshots (390x844) go to SHOTS_DIR (default /home/user/tab/files/bizmunity_v350/screenshots).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const EMU = process.env.EMU_HOST || '127.0.0.1';
process.env.FIRESTORE_EMULATOR_HOST = EMU + ':8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = EMU + ':9099';
process.env.GCLOUD_PROJECT = 'demo-bizmunity';
const admin = require('firebase-admin');
if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-bizmunity' });
const adb = admin.firestore();
const lib = await import('./lib.mjs');
const { newPage, waitFor, closeBrowser, consoleErrors } = lib;
const BASE = `http://${EMU}:${process.env.PORT_ || '4196'}/`;
const SH = process.env.SHOTS_DIR || '/home/user/tab/files/bizmunity_v350/screenshots';
const IMG = process.env.TEST_IMG || '/tmp/sub_test_img.jpg';
const LOGO = process.env.TEST_LOGO || '/tmp/sub_test_logo.jpg';
fs.mkdirSync(SH, { recursive: true });
const results = [];
const rec = (name, ok, note = '') => {
  results.push({ name, ok: !!ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name, wait = 500) => {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${SH}/${name}.png` });
};
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const has = async (page, sel) => (await page.locator(sel).count()) > 0;

// ---------- emulator data helpers (admin SDK, emulator only) ----------
const uidOf = async (u) => (await admin.auth().getUserByEmail(`${u}@demo.bizmunity.test`)).uid;
async function brewId() {
  const s = await adb.collection('communities').where('handle', '==', 'brewandbean').get();
  return s.docs[0].id;
}
async function resetSubs(cid) {
  const subs = await adb.collection('subCommunities').where('parentCommunityId', '==', cid).get();
  for (const d of subs.docs) await adb.recursiveDelete(d.ref);
  const codes = await adb.collection('subInviteCodes').where('parentCommunityId', '==', cid).get();
  for (const d of codes.docs) await d.ref.delete();
  const n = await adb.collection('notifications').where('type', 'in', ['sub_invite', 'sub_join_request', 'sub_announcement', 'sub_offer', 'sub_message', 'sub_update']).get();
  for (const d of n.docs) await d.ref.delete();
  await adb.doc(`communities/${cid}`).update({ subCommunityCount: 0, subCommunityCreatorIds: [] });
}
const subByName = async (cid, name) => {
  const s = await adb.collection('subCommunities').where('parentCommunityId', '==', cid).where('name', '==', name).get();
  return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() };
};

// Undo a kick of `uid` from the main community (the kick test changes shared seed data; put it back).
async function restoreMain(cid, uid) {
  const ref = adb.doc(`communities/${cid}/members/${uid}`);
  const m = (await ref.get()).data();
  if (!m || m.status === 'active') return false;
  const FV = admin.firestore.FieldValue;
  const c = (await adb.doc(`communities/${cid}`).get()).data();
  await ref.set({ status: 'active', role: 'member', kickedAt: FV.delete(), kickedBy: FV.delete(), updatedAt: new Date().toISOString() }, { merge: true });
  const mm = { ...m, status: 'active', role: 'member' };
  delete mm.kickedAt; delete mm.kickedBy;
  await adb.doc(`users/${uid}/memberships/${cid}`).set({
    ...mm, communityName: c.name, communityHandle: c.handle, communityLogo: c.logoUrl || c.logo || '', communityType: c.type || 'public',
    silverThreshold: c.silverThreshold ?? 1000, goldThreshold: c.goldThreshold ?? 2500,
  });
  await adb.doc(`communityMembers/${cid}_${uid}`).set({ communityId: cid, userId: uid, role: 'member', joinedAt: m.joinedAt || new Date().toISOString() });
  await adb.doc(`communities/${cid}`).update({ memberCount: FV.increment(1) });
  await adb.doc(`users/${uid}`).set({ joinedCommunitiesCount: FV.increment(1) }, { merge: true });
  const kn = await adb.collection('notifications').where('userId', '==', uid).where('type', '==', 'moderation').get();
  for (const d of kn.docs) if (d.data().targetId === cid && d.data().data?.action === 'kick') await d.ref.delete();
  return true;
}

// ---------- UI helpers ----------
async function login(page, who) {
  await page.goto(BASE);
  await waitFor(page, async () => (await has(page, '[data-testid="login-screen"]')) || (await has(page, '[data-testid="onboarding"]')) || (await has(page, '[data-testid="header-dm"]')), 30000, 'app');
  if (await has(page, '[data-testid="onboarding"]')) {
    const skip = page.getByRole('button', { name: /skip|get started/i }).first();
    if (await skip.count()) await skip.click();
    await waitFor(page, async () => has(page, '[data-testid="login-screen"]'), 10000, 'login');
  }
  if (!(await has(page, '[data-testid="header-dm"]'))) {
    await page.fill('#login-identifier', `${who}@demo.bizmunity.test`);
    await page.fill('#login-password', lib.PASSWORD);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await waitFor(page, async () => has(page, '[data-testid="header-dm"]'), 30000, 'home');
  }
  await page.waitForTimeout(800);
  // dismiss any first-run prompt
  for (const label of [/not now/i, /later/i, /skip/i]) {
    const b = page.getByRole('button', { name: label }).first();
    if (await b.count()) await b.click().catch(() => {});
  }
}
async function openBrew(page) {
  if (await has(page, '[data-testid="community-screen"]')) return;
  await lib.tab(page, 'Explore');
  await page.getByText('Brew & Bean', { exact: false }).first().click();
  await waitFor(page, async () => has(page, '[data-testid="community-screen"]'), 15000, 'community screen');
  await page.waitForTimeout(900);
}
async function scrollToSection(page) {
  const s = tid(page, 'sub-communities-section');
  await waitFor(page, async () => (await s.count()) > 0, 15000, 'sub section');
  await s.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sub-communities-section"]');
    el?.scrollIntoView({ block: 'start' });
    let p = el?.parentElement;
    while (p && p.scrollHeight <= p.clientHeight) p = p.parentElement;
    if (p) p.scrollTop = Math.max(0, p.scrollTop - 230);
  });
  await page.waitForTimeout(500);
}
const navSub = (page, nav) => page.evaluate((n) => window.dispatchEvent(new CustomEvent('bz:sub-nav', { detail: n })), nav);
async function goSubPage(page, cid, subId, tab) {
  await navSub(page, { view: 'page', subId, parentId: cid, tab });
  await waitFor(page, async () => (await has(page, '[data-testid="sub-page"]')) || (await has(page, '[data-testid="sub-join-view"]')) || (await has(page, '[data-testid="sub-blocked"]')), 15000, 'sub page');
  await page.waitForTimeout(600);
}
const clickTab = async (page, name) => {
  await page.locator('[data-testid="sub-page"] [role="tab"]', { hasText: name }).first().click();
  await page.waitForTimeout(500);
};
async function openNotifications(page) {
  for (let i = 0; i < 5 && !(await has(page, '[data-testid="header-dm"]')); i++) {
    await page.getByRole('button', { name: 'Back' }).first().click().catch(() => {});
    await page.waitForTimeout(500);
  }
  await lib.tab(page, 'Feed');
  await page.locator('button[aria-label="Notifications"]').first().click();
  await waitFor(page, async () => has(page, '[data-testid="notifications-screen"]'), 10000, 'notifications');
}
async function backToCommunity(page) {
  for (let i = 0; i < 4 && !(await has(page, '[data-testid="community-screen"]')); i++) {
    await page.getByRole('button', { name: 'Back' }).first().click();
    await page.waitForTimeout(500);
  }
}

// ======================================================================
const cid = await brewId();
const U = { rohan: await uidOf('rohan'), priya: await uidOf('priya'), demo: await uidOf('demo'), kabir: await uidOf('kabir'), meera: await uidOf('meera') };
for (const k of ['priya', 'meera', 'demo']) if (await restoreMain(cid, U[k])) console.log(`restored ${k}'s Brew membership from an earlier run`);
await resetSubs(cid);
const priyaMain0 = (await adb.doc(`communities/${cid}/members/${U.priya}`).get()).data()?.status;
rec('setup: priya is an active member of Brew (seed)', priyaMain0 === 'active', priyaMain0);

const R = await newPage('rohan');
const P = await newPage('priya');
const K = await newPage('kabir');
const Dm = await newPage('demo');
const rp = R.page, pp = P.page, kp = K.page, dp = Dm.page;

try {
  await Promise.all([login(rp, 'rohan'), login(pp, 'priya'), login(kp, 'kabir'), login(dp, 'demo')]);

  // ---------------- empty state (owner) ----------------
  await openBrew(rp);
  await scrollToSection(rp);
  rec('owner sees "No sub-communities yet" with a Create CTA', (await has(rp, '[data-testid="sub-empty"]')) && (await has(rp, '[data-testid="sub-create-empty"]')));
  await shot(rp, 'sub_empty_state');
  // member (priya) sees the empty state without Create
  await openBrew(pp);
  await scrollToSection(pp);
  rec('member sees the empty state without Create', (await has(pp, '[data-testid="sub-empty"]')) && !(await has(pp, '[data-testid="sub-create-empty"]')));

  // ---------------- create public ----------------
  await tid(rp, 'sub-create-empty').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-create-screen"]'), 10000, 'create screen');
  await rp.fill('[data-testid="sub-name"]', 'Brew Lab Regulars');
  await rp.fill('[data-testid="sub-desc"]', 'For our everyday regulars: early offers, new beans first, and a friendly chat.');
  await rp.locator('[data-testid="sub-logo-pick"] input[type=file]').setInputFiles(LOGO);
  await rp.waitForTimeout(900);
  await tid(rp, 'sub-type-public').click();
  await shot(rp, 'sub_create_screen');
  await tid(rp, 'sub-create-submit').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-page"]'), 15000, 'public sub page');
  const pub = await subByName(cid, 'Brew Lab Regulars');
  rec('create public: doc + owner member + counter', !!pub && pub.type === 'public' && pub.memberCount === 1 && (await adb.doc(`communities/${cid}`).get()).data().subCommunityCount === 1 && (await adb.doc(`subCommunities/${pub.id}/subMembers/${U.rohan}`).get()).data()?.role === 'owner', `logo ${pub?.logoUrl ? Math.round(pub.logoUrl.length / 1024) + ' KB inline' : 'none'}`);

  // ---------------- create private + invite step ----------------
  await backToCommunity(rp);
  await scrollToSection(rp);
  await tid(rp, 'sub-create').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-create-screen"]'), 10000, 'create screen 2');
  await rp.fill('[data-testid="sub-name"]', 'Staff Room');
  await rp.fill('[data-testid="sub-desc"]', 'Shifts, stock and staff notices.');
  await tid(rp, 'sub-type-private').click();
  await tid(rp, 'sub-create-submit').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-invite-screen"]'), 15000, 'invite step');
  const priv = await subByName(cid, 'Staff Room');
  rec('create private: invite code + immediate "Invite members" step', !!priv && priv.type === 'private' && /^[A-Z0-9]{8}$/.test(priv.inviteCode || '') && (await adb.doc(`subInviteCodes/${priv.inviteCode}`).get()).exists);
  await rp.fill('[data-testid="sub-invite-search"]', 'priya');
  await waitFor(rp, async () => (await rp.locator('[data-testid="sub-invite-row"][data-username="priya.n"]').count()) > 0, 10000, 'priya row');
  await rp.locator('[data-testid="sub-invite-row"][data-username="priya.n"] [data-testid="sub-invite-btn"]').click();
  await waitFor(rp, async () => (await rp.locator('[data-testid="sub-invite-row"][data-username="priya.n"] [data-testid="sub-invite-btn"]').innerText()).includes('Invited'), 10000, 'invited');
  await shot(rp, 'sub_create_invite_step');
  const pm = (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.priya}`).get()).data();
  const invN = await adb.collection('notifications').where('userId', '==', U.priya).where('type', '==', 'sub_invite').get();
  rec('invite by username: member doc invited + sub_invite notification', pm?.status === 'invited' && invN.size === 1);
  // link + QR tabs
  await rp.locator('[role="tab"]', { hasText: 'QR code' }).click();
  await waitFor(rp, async () => (await rp.locator('[data-testid="sub-invite-qr"] img').count()) > 0, 10000, 'qr');
  await shot(rp, 'sub_invite_qr');
  await rp.locator('[role="tab"]', { hasText: 'Link' }).click();
  const linkText = await tid(rp, 'sub-invite-link').innerText();
  rec('invite link + QR shown', linkText.includes(`subinvite=${priv.inviteCode}`), linkText);
  await tid(rp, 'sub-invite-done').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-page"]'), 10000, 'private page');

  // ---------------- community page with the section (owner) ----------------
  await backToCommunity(rp);
  await scrollToSection(rp);
  const cardNames = await rp.locator('[data-testid="sub-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')));
  rec('owner sees both cards (public + private with lock)', cardNames.includes('Brew Lab Regulars') && cardNames.includes('Staff Room'), cardNames.join(', '));
  await shot(rp, 'sub_community_section');

  // ---------------- non-invited member: private is hidden ----------------
  await openBrew(dp);
  await scrollToSection(dp);
  await waitFor(dp, async () => (await dp.locator('[data-testid="sub-card"]').count()) > 0, 10000, 'demo cards');
  const demoCards = await dp.locator('[data-testid="sub-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')));
  rec('non-invited member: private sub not listed', demoCards.includes('Brew Lab Regulars') && !demoCards.includes('Staff Room'), demoCards.join(', '));
  await goSubPage(dp, cid, priv.id);
  rec('non-invited member: cannot open the private sub (blocked view)', await has(dp, '[data-testid="sub-blocked"]'));
  await dp.getByRole('button', { name: 'Back' }).first().click();

  // ---------------- non-member of the main community ----------------
  await openBrew(kp);
  await kp.waitForTimeout(1200);
  rec('non-member of Brew: no sub-community section on the community page', !(await has(kp, '[data-testid="sub-communities-section"]')));
  await goSubPage(kp, cid, pub.id);
  rec('non-member of Brew: public sub blocked', await has(kp, '[data-testid="sub-blocked"]'));
  await shot(kp, 'sub_nonmember_blocked');

  // ---------------- invite accepted from the notification ----------------
  await openNotifications(pp);
  await waitFor(pp, async () => has(pp, '[data-testid="sub-notif-accept"]'), 15000, 'invite actions');
  await shot(pp, 'sub_notification_accept_decline');
  await tid(pp, 'sub-notif-accept').first().click();
  await waitFor(pp, async () => has(pp, '[data-testid="sub-page"]'), 15000, 'opened after accept');
  const pm2 = (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.priya}`).get()).data();
  const privAfter = (await adb.doc(`subCommunities/${priv.id}`).get()).data();
  rec('accept from notification: active, member count 2, opens the sub', pm2?.status === 'active' && privAfter.memberCount === 2);

  // ---------------- one-tap join of the public sub ----------------
  await goSubPage(pp, cid, pub.id);
  await tid(pp, 'sub-join').click();
  await waitFor(pp, async () => has(pp, '[data-testid="sub-page"]'), 10000, 'joined public');
  rec('one-tap join of a public sub', (await adb.doc(`subCommunities/${pub.id}`).get()).data().memberCount === 2);

  // ---------------- chat: text, image, reply, delete own, admin delete + pin ----------------
  await goSubPage(rp, cid, pub.id, 'chat');
  await rp.fill('[data-testid="sub-chat-input"]', 'Welcome to the regulars club ☕ New Chikmagalur beans land on Friday!');
  await tid(rp, 'sub-chat-send').click();
  await waitFor(pp, async () => (await pp.locator('[data-testid="sub-message"]').count()) >= 1, 10000, 'priya receives');
  rec('chat: real-time delivery to the other member', true);
  await pp.fill('[data-testid="sub-chat-input"]', 'Yay! Saving me a bag 🙌');
  await tid(pp, 'sub-chat-send').click();
  await pp.locator('[data-testid="sub-chat-image"] input[type=file]').setInputFiles(IMG);
  await waitFor(pp, async () => (await pp.locator('[data-testid="sub-message"] img').count()) >= 1, 15000, 'image message');
  // reply to rohan's first message
  await pp.locator('[data-testid="sub-message"][data-mine="0"]').first().click();
  await pp.locator('[data-testid="sheet-action-reply"]').click();
  await waitFor(pp, async () => has(pp, '[data-testid="sub-reply-preview"]'), 5000, 'reply preview');
  await pp.fill('[data-testid="sub-chat-input"]', 'What time on Friday?');
  await tid(pp, 'sub-chat-send').click();
  await pp.waitForTimeout(800);
  const msgs = (await adb.collection(`subCommunities/${pub.id}/messages`).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  rec('chat: text + image + reply stored', msgs.some((m) => m.type === 'image' && m.imageUrl?.startsWith('data:image/jpeg') && m.imageUrl.length < 400000) && msgs.some((m) => m.replyTo?.senderName), `${msgs.length} msgs, image ${Math.round((msgs.find((m) => m.type === 'image')?.imageUrl?.length || 0) / 1024)} KB`);
  // delete own
  await pp.fill('[data-testid="sub-chat-input"]', 'oops typo, delete me');
  await tid(pp, 'sub-chat-send').click();
  await pp.waitForTimeout(700);
  await pp.locator('[data-testid="sub-message"][data-mine="1"]').last().click();
  await pp.locator('[data-testid="sheet-action-delete"]').click();
  await pp.locator('[data-testid="confirm-dialog"] button', { hasText: 'Delete' }).last().click();
  await pp.waitForTimeout(900);
  const msgs2 = (await adb.collection(`subCommunities/${pub.id}/messages`).get()).docs.map((d) => d.data());
  rec('chat: member deletes own message', !msgs2.some((m) => m.text === 'oops typo, delete me'));
  rec('chat: member has no "Delete for everyone" on others\' messages', await (async () => {
    await pp.locator('[data-testid="sub-message"][data-mine="0"]').first().click();
    const ok = (await pp.locator('[data-testid="sheet-action-delete"]').count()) === 0 && (await pp.locator('[data-testid="sheet-action-pin"]').count()) === 0;
    await pp.locator('[data-testid="sheet-cancel"]').click();
    return ok;
  })());
  // owner pins his message, deletes one of priya's
  await rp.waitForTimeout(500);
  await rp.locator('[data-testid="sub-message"][data-mine="1"]').first().click();
  await rp.locator('[data-testid="sheet-action-pin"]').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-pinned"]'), 8000, 'pinned');
  await rp.locator('[data-testid="sub-message"][data-mine="0"]', { hasText: 'Saving me a bag' }).first().click();
  await rp.locator('[data-testid="sheet-action-delete"]').click();
  await rp.locator('[data-testid="confirm-dialog"] button', { hasText: 'Delete' }).last().click();
  await rp.waitForTimeout(900);
  const msgs3 = (await adb.collection(`subCommunities/${pub.id}/messages`).get()).docs.map((d) => d.data());
  rec('chat: owner pins one and deletes any message', !msgs3.some((m) => m.text === 'Yay! Saving me a bag 🙌') && !!(await adb.doc(`subCommunities/${pub.id}`).get()).data().pinnedMessage);
  await waitFor(pp, async () => has(pp, '[data-testid="sub-pinned"]'), 8000, 'priya sees pin');
  await shot(pp, 'sub_chat');

  // ---------------- announcements ----------------
  await clickTab(pp, 'News');
  rec('announcements: member has no composer', (await has(pp, '[data-testid="sub-ann-readonly"]')) && !(await has(pp, '[data-testid="sub-ann-composer"]')));
  await clickTab(rp, 'News');
  await rp.fill('[data-testid="sub-ann-input"]', 'Friday 8 AM: Chikmagalur single-origin tasting for regulars. First cup on us! ☕');
  await tid(rp, 'sub-ann-post').click();
  await waitFor(pp, async () => (await pp.locator('[data-testid="sub-ann"]').count()) > 0, 10000, 'priya sees announcement');
  await pp.locator('[data-testid="sub-ann-react"]', { hasText: '🔥' }).first().click();
  await pp.waitForTimeout(900);
  const anns = (await adb.collection(`subCommunities/${pub.id}/announcements`).get()).docs.map((d) => d.data());
  const annN = await adb.collection('notifications').where('userId', '==', U.priya).where('type', '==', 'sub_announcement').get();
  rec('announcements: owner posts, member reacts, member notified', anns.length === 1 && anns[0].reactions?.[U.priya] === '🔥' && annN.size === 1);
  await shot(pp, 'sub_announcements');

  // ---------------- offers ----------------
  // an already-expired offer (written directly, the rules don't allow posting one)
  await adb.collection(`subCommunities/${pub.id}/offers`).add({ title: 'Expired Diwali deal', description: 'old', validTill: admin.firestore.Timestamp.fromMillis(Date.now() - 86400000), createdBy: U.rohan, createdAt: admin.firestore.Timestamp.now() });
  await clickTab(rp, 'Offers');
  await tid(rp, 'sub-offer-new').click();
  await waitFor(rp, async () => has(rp, '[data-testid="sub-offer-sheet"]'), 8000, 'offer sheet');
  await rp.fill('[data-testid="sub-offer-title"]', '20% off any pour-over');
  await rp.fill('[data-testid="sub-offer-desc"]', 'Regulars only, Mon–Thu before noon. Show this at the counter.');
  await rp.fill('[data-testid="sub-offer-code-input"]', 'REG20');
  await rp.locator('[data-testid="sub-offer-sheet"] input[type=file]').setInputFiles(IMG);
  await rp.waitForTimeout(900);
  await tid(rp, 'sub-offer-save').click();
  await rp.waitForTimeout(1200);
  await clickTab(pp, 'Offers');
  await waitFor(pp, async () => (await pp.locator('[data-testid="sub-offer"]').count()) > 0, 10000, 'priya offers');
  const offerCount = await pp.locator('[data-testid="sub-offer"]').count();
  const badge = await pp.locator('[data-testid="sub-offer-badge"]').first().innerText();
  rec('offers: owner posts; expired one hidden; "Expires in X days" badge', offerCount === 1 && /Expires in \d+ days/.test(badge) && !(await pp.getByText('Expired Diwali deal').count()), `${offerCount} shown, badge "${badge}"`);
  rec('offers: member cannot post (no button)', !(await has(pp, '[data-testid="sub-offer-new"]')));
  await shot(pp, 'sub_offers');

  // ---------------- members: promote, mute, remove (moderation flow) ----------------
  // demo joins the public sub with one tap
  await goSubPage(dp, cid, pub.id);
  await tid(dp, 'sub-join').click();
  await waitFor(dp, async () => has(dp, '[data-testid="sub-page"]'), 10000, 'demo joined');
  await clickTab(rp, 'Members');
  await waitFor(rp, async () => (await rp.locator('[data-testid="sub-member-row"]').count()) >= 3, 10000, '3 members');
  // promote priya
  await rp.locator('[data-testid="sub-member-row"][data-name="Priya Nair"] [data-testid="sub-member-menu"]').click();
  await rp.locator('[data-testid="sheet-action-promote"]').click();
  await rp.locator('[data-testid="confirm-dialog"] button', { hasText: 'Make manager' }).last().click();
  await waitFor(rp, async () => (await rp.locator('[data-testid="sub-member-row"][data-name="Priya Nair"] [data-testid="role-manager"]').count()) > 0, 8000, 'priya manager');
  rec('members: owner promotes a member to manager', (await adb.doc(`subCommunities/${pub.id}/subMembers/${U.priya}`).get()).data().role === 'manager');
  // mute demo for 7 days (warning -> reason -> duration -> confirm)
  await rp.locator('[data-testid="sub-member-row"][data-name="Aryan Tiwari"] [data-testid="sub-member-menu"]').click();
  await rp.locator('[data-testid="sheet-action-mute"]').click();
  await waitFor(rp, async () => has(rp, '[data-testid="moderation-flow"]'), 8000, 'mod flow');
  await shot(rp, 'sub_moderation_warning', 2500);
  await tid(rp, 'mod-ack').click();
  await rp.locator('[data-testid="mod-reason"]', { hasText: 'Spam' }).click();
  await tid(rp, 'mod-days-7').click();
  await tid(rp, 'mod-continue').click();
  await tid(rp, 'mod-submit').click();
  await rp.waitForTimeout(1200);
  const dm = (await adb.doc(`subCommunities/${pub.id}/subMembers/${U.demo}`).get()).data();
  rec('members: mute (7 days) via the moderation flow', !!dm?.chatMutedUntil && dm.chatMutedUntil.toMillis() > Date.now() + 6 * 86400000);
  await clickTab(dp, 'Chat');
  await waitFor(dp, async () => has(dp, '[data-testid="sub-chat-muted"]'), 8000, 'demo muted banner');
  rec('muted member sees the muted banner instead of the composer', !(await has(dp, '[data-testid="sub-chat-input"]')));
  await shot(rp, 'sub_members');
  // remove demo with "Other" reason
  await rp.locator('[data-testid="sub-member-row"][data-name="Aryan Tiwari"] [data-testid="sub-member-menu"]').click();
  await rp.locator('[data-testid="sheet-action-remove"]').click();
  await tid(rp, 'mod-ack').click();
  await rp.locator('[data-testid="mod-reason"]', { hasText: 'Other' }).click();
  await rp.fill('[data-testid="mod-other-text"]', 'Testing the remove flow');
  await tid(rp, 'mod-continue').click();
  await tid(rp, 'mod-submit').click();
  await rp.waitForTimeout(1200);
  const dm2 = (await adb.doc(`subCommunities/${pub.id}/subMembers/${U.demo}`).get()).data();
  const demoMain = (await adb.doc(`communities/${cid}/members/${U.demo}`).get()).data();
  rec('members: remove via the moderation flow (main membership untouched)', dm2?.status === 'removed' && dm2.removedReason === 'Testing the remove flow' && demoMain?.status === 'active');
  await waitFor(dp, async () => (await has(dp, '[data-testid="sub-join-view"]')) || (await has(dp, '[data-testid="sub-blocked"]')), 10000, 'demo kicked out');
  rec('removed member loses access immediately', true);

  // ---------------- settings: mute notifications, leave ----------------
  await goSubPage(pp, cid, priv.id, 'settings');
  await tid(pp, 'sub-mute-switch').click();
  await pp.waitForTimeout(800);
  rec('settings: mute notifications', (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.priya}`).get()).data().notificationsMuted === true);
  await goSubPage(rp, cid, priv.id, 'announcements');
  await rp.fill('[data-testid="sub-ann-input"]', 'Staff meeting Monday 9 AM.');
  await tid(rp, 'sub-ann-post').click();
  await rp.waitForTimeout(1500);
  const mutedN = await adb.collection('notifications').where('userId', '==', U.priya).where('type', '==', 'sub_announcement').get();
  rec('muted member gets no announcement notification', mutedN.size === 1, `${mutedN.size} (the earlier one from the public sub)`);
  // owner settings screenshot
  await goSubPage(rp, cid, pub.id, 'settings');
  await shot(rp, 'sub_settings');
  // priya leaves the public sub
  await goSubPage(pp, cid, pub.id, 'settings');
  await tid(pp, 'sub-leave').click();
  await pp.locator('[data-testid="confirm-dialog"] button', { hasText: 'Leave' }).last().click();
  await pp.waitForTimeout(1200);
  const left = (await adb.doc(`subCommunities/${pub.id}/subMembers/${U.priya}`).get()).data();
  const priyaMain = (await adb.doc(`communities/${cid}/members/${U.priya}`).get()).data();
  rec('leave: sub membership left, main membership still active', left?.status === 'left' && priyaMain?.status === 'active');

  // ---------------- request to join with the invite link (demo) ----------------
  await dp.goto(`${BASE}?subinvite=${priv.inviteCode}`);
  await waitFor(dp, async () => has(dp, '[data-testid="sub-code-request"]'), 30000, 'code screen');
  await tid(dp, 'sub-code-request').click();
  await waitFor(dp, async () => has(dp, '[data-testid="sub-code-requested"]'), 10000, 'requested');
  const rq = (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.demo}`).get()).data();
  rec('invite link: "Request to join" creates a request', rq?.status === 'requested');
  await openNotifications(rp);
  await waitFor(rp, async () => has(rp, '[data-testid="sub-notif-approve"]'), 15000, 'approve button');
  await shot(rp, 'sub_notification_join_request');
  await tid(rp, 'sub-notif-approve').first().click();
  await rp.waitForTimeout(1500);
  rec('owner approves the request from the notification', (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.demo}`).get()).data()?.status === 'active');

  // ---------------- nested in the communities list ----------------
  await pp.goto(BASE);
  await waitFor(pp, async () => has(pp, '[data-testid="header-dm"]'), 30000, 'priya home');
  await lib.tab(pp, 'Explore');
  await pp.getByRole('button', { name: 'See all' }).first().click();
  await waitFor(pp, async () => has(pp, '[data-testid="communities-screen"]'), 10000, 'communities list');
  await waitFor(pp, async () => (await pp.locator('[data-testid="nested-sub"]').count()) > 0, 10000, 'nested subs');
  rec('communities list: sub-communities nested under their parent', (await pp.locator('[data-testid="nested-sub"]', { hasText: 'Staff Room' }).count()) === 1);
  await shot(pp, 'sub_nested_list');

  // ---------------- main-community kick removes sub memberships ----------------
  // meera (a Brew member) is put into both subs directly, then kicked from Brew through the admin panel UI
  for (const sid of [pub.id, priv.id]) {
    await adb.doc(`subCommunities/${sid}/subMembers/${U.meera}`).set({ uid: U.meera, subId: sid, parentCommunityId: cid, role: 'member', status: 'active', name: 'Meera Iyer', username: 'meera.i', avatar: '', joinedAt: admin.firestore.Timestamp.now(), updatedAt: admin.firestore.Timestamp.now(), notificationsMuted: false });
    await adb.doc(`subCommunities/${sid}`).update({ memberCount: admin.firestore.FieldValue.increment(1) });
  }
  const cnt = async (sid) => (await adb.doc(`subCommunities/${sid}`).get()).data().memberCount;
  const before = { pub: await cnt(pub.id), priv: await cnt(priv.id) };
  await openNotifications(rp);
  await rp.getByRole('button', { name: 'Back' }).first().click().catch(() => {});
  await openBrew(rp);
  await rp.locator('button[aria-label="Community Settings"]').click();
  await rp.waitForTimeout(800);
  await rp.locator('[role="tab"], button', { hasText: /^Members$/ }).first().click();
  await waitFor(rp, async () => (await rp.locator('[data-testid="member-row"]').count()) > 0, 10000, 'member rows');
  await rp.locator('[data-testid="member-row"]', { hasText: 'Meera' }).locator('[data-testid="member-actions"]').click();
  await tid(rp, 'action-kick').click();
  await rp.waitForTimeout(700);
  await waitFor(rp, async () => has(rp, '[data-testid="kick-sheet"]'), 8000, 'kick sheet');
  const kickSheet = tid(rp, 'kick-sheet');
  const spam = kickSheet.getByText('Spam', { exact: false }).first();
  if (await spam.count()) await spam.click();
  await kickSheet.getByRole('button', { name: 'Kick member' }).last().click();
  let cascaded = false;
  for (let i = 0; i < 40 && !cascaded; i++) {
    await sleep(500);
    const a = (await adb.doc(`subCommunities/${pub.id}/subMembers/${U.meera}`).get()).data();
    const b = (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.meera}`).get()).data();
    cascaded = a?.status === 'removed' && b?.status === 'removed';
  }
  const mr = (await adb.doc(`subCommunities/${priv.id}/subMembers/${U.meera}`).get()).data();
  const after = { pub: await cnt(pub.id), priv: await cnt(priv.id) };
  const meeraMain = (await adb.doc(`communities/${cid}/members/${U.meera}`).get()).data()?.status;
  rec('main-community kick removes the user from all its sub-communities (counts -1)', cascaded && mr.removedVia === 'parent' && after.pub === before.pub - 1 && after.priv === before.priv - 1, `main ${meeraMain}; counts ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  await restoreMain(cid, U.meera);

  // ---------------- delete (owner, type the name) ----------------
  await goSubPage(rp, cid, pub.id, 'settings');
  const typeAndDelete = async (name) => {
    await tid(rp, 'sub-delete').click();
    await waitFor(rp, async () => has(rp, '[data-testid="input-dialog-field"]'), 8000, 'type name');
    await tid(rp, 'input-dialog-field').fill(name);
    await rp.locator('[data-testid="input-dialog"] [data-testid="confirm-ok"]').click();
  };
  await typeAndDelete('Brew Lab');
  await rp.waitForTimeout(1200);
  rec('delete: a wrong name deletes nothing', !!(await adb.doc(`subCommunities/${pub.id}`).get()).exists);
  if (await has(rp, '[data-testid="input-dialog"]')) await rp.locator('[data-testid="input-dialog"] [data-testid="confirm-cancel"]').click().catch(() => {});
  await rp.waitForTimeout(400);
  await typeAndDelete('Brew Lab Regulars');
  await waitFor(rp, async () => has(rp, '[data-testid="community-screen"]'), 20000, 'back on community');
  const gone = !(await adb.doc(`subCommunities/${pub.id}`).get()).exists;
  const leftovers = (await adb.collection(`subCommunities/${pub.id}/messages`).get()).size + (await adb.collection(`subCommunities/${pub.id}/subMembers`).get()).size;
  rec('delete: owner deletes with typed name; contents removed; counter 2 -> 1', gone && leftovers === 0 && (await adb.doc(`communities/${cid}`).get()).data().subCommunityCount === 1);
} catch (e) {
  rec('UNCAUGHT ' + (e?.message || e), false);
  for (const [n, pg] of [['rohan', rp], ['priya', pp], ['kabir', kp], ['demo', dp]]) await pg.screenshot({ path: `/tmp/sub_fail_${n}.png` }).catch(() => {});
}
for (const k of ['priya', 'meera', 'demo']) await restoreMain(cid, U[k]).catch(() => {});
await closeBrowser();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
const errs = consoleErrors.filter((e) => !/favicon|ERR_|Failed to load resource|WebChannelConnection|net::/.test(e));
if (errs.length) console.log('console errors:\n' + errs.slice(0, 15).join('\n'));
process.exit(failed.length ? 1 : 0);
