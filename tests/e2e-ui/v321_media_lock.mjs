
// v3.2.1 e2e: text to anyone (public + private), photos locked until the request is accepted.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.FIRESTORE_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':9099';
const admin = require('firebase-admin');
if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-bizmunity' });
const db = admin.firestore();
import { newPage, login, shot, waitFor, closeBrowser, consoleErrors } from './lib.mjs';
const PORT = process.env.PORT_ || '4190';
const lib = await import('./lib.mjs');
const SH = process.env.SHOTS_DIR || '/home/user/tab/files/bizmunity_redesign/helper_shots/v321';
fs.mkdirSync(SH, { recursive: true });
const IMG = process.env.IMG || '/home/user/tab/files/bizmunity_redesign/demo_media/avatar5.jpg';
const results = [];
const rec = (name, ok, note = '') => { results.push({ name, ok, note }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : '')); };
const snap = async (page, n) => { await page.waitForTimeout(500); await page.screenshot({ path: `${SH}/${n}.png` }); };

async function uidOf(email) { return (await admin.auth().getUserByEmail(email)).uid; }
const demo = await uidOf('demo@demo.bizmunity.test');
async function resetChat(other) {
  const id = demo < other ? `dm_${demo}_${other}` : `dm_${other}_${demo}`;
  const ms = await db.collection(`chats/${id}/messages`).get();
  for (const d of ms.docs) await d.ref.delete();
  await db.doc(`chats/${id}`).delete();
  return id;
}
async function goto(page, who) {
  // lib.login uses URL_ (4173); go to our port instead
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0 || (await page.locator('[data-testid="onboarding"]').count()) > 0 || (await page.locator('[data-testid="header-dm"]').count()) > 0, 20000, 'app');
  if (await page.locator('[data-testid="onboarding"]').count()) {
    const skip = page.getByRole('button', { name: /skip|get started/i }).first();
    if (await skip.count()) await skip.click();
  }
  if (!(await page.locator('[data-testid="header-dm"]').count())) {
    await page.fill('#login-identifier', `${who}@demo.bizmunity.test`);
    await page.fill('#login-password', lib.PASSWORD);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 20000, 'home');
  }
  await page.waitForTimeout(800);
}
async function home(page) {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 20000, 'home');
  await page.waitForTimeout(600);
}
async function openNewChat(page, query) {
  await home(page);
  await page.locator('[data-testid="header-dm"]').click();
  await page.waitForTimeout(700);
  await page.locator('[data-testid="new-message"]').first().click();
  await page.waitForTimeout(500);
  await page.fill('[data-testid="new-message-search"]', query);
  await page.waitForTimeout(1500);
  await page.locator('[data-testid="pick-user"]').first().click();
  await waitFor(page, async () => (await page.locator('[data-testid="chat-input"]').count()) > 0, 15000, 'chat composer');
  await page.waitForTimeout(1000);
}
async function imageCount(page) { return page.locator('img[src^="data:image"], img[src*="/chats%2F"], img[src*="chats/"]').count(); }
async function sendText(page, t) {
  await page.fill('[data-testid="chat-input"]', t);
  await page.keyboard.press('Enter');
  await waitFor(page, async () => (await page.getByText(t, { exact: true }).count()) > 0, 10000, 'text bubble ' + t);
  await page.waitForTimeout(1200);
  return (await page.getByText("You can't message this account").count()) === 0;
}

const targets = [
  { who: 'ananya', label: 'public account (not followed)', q: 'ananya' },
  { who: 'neha', label: 'PRIVATE account (follow request still pending)', q: 'neha' },
];
for (const t of targets) { t.uid = await uidOf(`${t.who}@demo.bizmunity.test`); t.chatId = await resetChat(t.uid); }

const A = await newPage('demo');
await goto(A.page, 'demo');
for (const t of targets) {
  try {
    await openNewChat(A.page, t.q);
    const chat = (await db.doc(`chats/${t.chatId}`).get()).data();
    rec(`[${t.who}] chat created as a pending request`, chat?.requestStatus === 'pending' && chat?.isRequest === true, JSON.stringify({ rs: chat?.requestStatus }));
    const ok1 = await sendText(A.page, `Hi ${t.who}, text 1 from Aryan`);
    const ok2 = await sendText(A.page, `Second text to ${t.who}`);
    const msgs = await db.collection(`chats/${t.chatId}/messages`).get();
    rec(`[${t.who}] text to ${t.label} works (2 messages)`, ok1 && ok2 && msgs.size === 2, `server has ${msgs.size} msgs`);
    const locked = await A.page.locator('[data-testid="chat-attach"]').getAttribute('data-locked');
    const note = await A.page.locator('[data-testid="media-locked-note"]').count();
    rec(`[${t.who}] photo button locked + note shown`, locked === 'true' && note === 1);
    await A.page.locator('[data-testid="chat-attach"]').click({ force: true }); // aria-disabled: Playwright treats it as disabled; a finger can still tap it
    await A.page.waitForTimeout(600);
    await snap(A.page, `${t.who}_1_pending_locked`);
    // bypass the button: feed the hidden file input directly; the app must still refuse
    await A.page.setInputFiles('[data-testid="chat-image-input"]', IMG);
    await A.page.waitForTimeout(2500);
    const msgs2 = await db.collection(`chats/${t.chatId}/messages`).get();
    rec(`[${t.who}] photo while pending is NOT sent`, msgs2.size === 2 && !msgs2.docs.some((d) => d.data().type === 'image'), `server has ${msgs2.size} msgs`);
    await A.page.goBack().catch(() => {});
    await A.page.goto(`http://127.0.0.1:${PORT}/`); await waitFor(A.page, async () => (await A.page.locator('[data-testid="header-dm"]').count()) > 0, 20000, 'home');
  } catch (e) { rec(`[${t.who}] sender flow`, false, e.message.slice(0, 200)); await snap(A.page, `${t.who}_fail_sender`); }
}

// recipients accept
for (const t of targets) {
  const B = await newPage(t.who);
  try {
    await goto(B.page, t.who);
    await B.page.locator('[data-testid="header-dm"]').click();
    await B.page.waitForTimeout(900);
    await B.page.getByRole('tab', { name: /Requests/ }).click();
    await B.page.waitForTimeout(900);
    await snap(B.page, `${t.who}_2_requests_list`);
    await B.page.locator('[data-testid="chat-row"]').filter({ hasText: 'Aryan' }).first().click();
    await waitFor(B.page, async () => (await B.page.locator('[data-testid="accept-request"]').count()) > 0, 10000, 'accept button');
    await snap(B.page, `${t.who}_3_request_open`);
    await B.page.locator('[data-testid="accept-request"]').click();
    await waitFor(B.page, async () => (await db.doc(`chats/${t.chatId}`).get()).data()?.requestStatus === 'accepted', 10000, 'accepted');
    rec(`[${t.who}] recipient accepts the request`, true);
    await B.page.waitForTimeout(1200);
    const lockedB = await B.page.locator('[data-testid="chat-attach"]').getAttribute('data-locked');
    rec(`[${t.who}] recipient photo button unlocked after accept`, lockedB === 'false');
    await B.page.setInputFiles('[data-testid="chat-image-input"]', IMG);
    await waitFor(B.page, async () => (await db.collection(`chats/${t.chatId}/messages`).where('type', '==', 'image').get()).size >= 1, 20000, 'recipient image');
    rec(`[${t.who}] recipient can send a photo after accept`, true);
  } catch (e) { rec(`[${t.who}] recipient flow`, false, e.message.slice(0, 200)); await snap(B.page, `${t.who}_fail_recipient`); }
  await B.ctx.close();
}

// sender now sends a photo
for (const t of targets) {
  try {
    await home(A.page);
    await A.page.locator('[data-testid="header-dm"]').click();
    await A.page.waitForTimeout(900);
    await A.page.locator('[data-testid="chat-row"]').filter({ hasText: t.who === 'ananya' ? 'Ananya' : 'Neha' }).first().click();
    await waitFor(A.page, async () => (await A.page.locator('[data-testid="chat-attach"]').getAttribute('data-locked')) === 'false', 10000, 'unlocked');
    const note = await A.page.locator('[data-testid="media-locked-note"]').count();
    rec(`[${t.who}] sender photo button unlocked, note gone`, note === 0);
    await A.page.setInputFiles('[data-testid="chat-image-input"]', IMG);
    await waitFor(A.page, async () => (await db.collection(`chats/${t.chatId}/messages`).where('senderId', '==', demo).where('type', '==', 'image').get()).size >= 1, 20000, 'sender image');
    await A.page.waitForTimeout(2500);
    await snap(A.page, `${t.who}_4_after_accept_photo`);
    rec(`[${t.who}] sender photo works after accept`, true);
    await A.page.goto(`http://127.0.0.1:${PORT}/`); await waitFor(A.page, async () => (await A.page.locator('[data-testid="header-dm"]').count()) > 0, 20000, 'home');
  } catch (e) { rec(`[${t.who}] sender after accept`, false, e.message.slice(0, 200)); await snap(A.page, `${t.who}_fail_after`); }
}
await closeBrowser();
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
fs.writeFileSync(`${SH}/results.json`, JSON.stringify({ results, consoleErrors: consoleErrors.slice(0, 30) }, null, 1));
process.exit(0);
