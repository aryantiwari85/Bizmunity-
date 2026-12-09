// v3.3.0 e2e: Create post with background uploads (emulators: auth + firestore + storage, project demo-bizmunity).
// Serve an emulator build (VITE_USE_EMULATORS=true) on PORT_ and run: node tests/e2e-ui/v330_create_post.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.FIRESTORE_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':9099';
const admin = require('firebase-admin');
if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-bizmunity' });
const db = admin.firestore();
const lib = await import('./lib.mjs');
const { newPage, waitFor, closeBrowser, consoleErrors } = lib;
const PORT = process.env.PORT_ || '4191';
const BASE = `http://127.0.0.1:${PORT}/`;
const SH = process.env.SHOTS_DIR || '/tmp/v330_shots';
fs.mkdirSync(SH, { recursive: true });
const PHOTOS = [1, 2, 3, 4, 5].map((i) => `${process.env.PHOTO_DIR || '/tmp/cp_photos'}/photo${i}.jpg`);
const results = [];
const rec = (name, ok, note = '') => {
  results.push({ name, ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : ''));
};
const snap = async (page, n) => page.screenshot({ path: `${SH}/${n}.png` });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Brew & Bean Café (public); looked up by handle so a fresh seed (new random ids) still works
const COMM = (await db.collection('communities').where('handle', '==', 'brewandbean').get()).docs[0]?.id || 'SrjT1FeFUih7tqL497WY';

async function open(page, who) {
  await page.goto(BASE);
  await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0 || (await page.locator('[data-testid="onboarding"]').count()) > 0 || (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'app');
  if (await page.locator('[data-testid="onboarding"]').count()) {
    const skip = page.getByRole('button', { name: /skip|get started/i }).first();
    if (await skip.count()) await skip.click();
    await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0, 10000, 'login');
  }
  if (!(await page.locator('[data-testid="header-dm"]').count())) {
    await page.fill('#login-identifier', `${who}@demo.bizmunity.test`);
    await page.fill('#login-password', lib.PASSWORD);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home');
  }
  await page.waitForTimeout(1200);
}
async function throttle(page, kbps) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', kbps
    ? { offline: false, latency: 150, downloadThroughput: (kbps * 4 * 1024) / 8, uploadThroughput: (kbps * 1024) / 8 }
    : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  return cdp;
}
async function compose(page, text, nPhotos, shotName) {
  // Explore -> Brew & Bean Café -> "Share an announcement in this circle" (how members open Create post)
  await lib.tab(page, 'Explore');
  await page.getByText('Brew & Bean', { exact: false }).first().click();
  await page.waitForTimeout(1200);
  await page.getByText('Share an announcement in this circle').first().click();
  await waitFor(page, async () => (await page.locator('[data-testid="publish-post"]').count()) > 0, 10000, 'create post');
  await page.selectOption('#post-community', COMM);
  await page.fill('textarea[aria-label="Post text"]', text);
  if (nPhotos) {
    await page.setInputFiles('[data-testid="image-input"]', PHOTOS.slice(0, nPhotos));
    await waitFor(page, async () => (await page.locator('[data-testid="picked-image"]').count()) === nPhotos, 10000, 'thumbs');
  }
  if (shotName) await snap(page, shotName);
}
async function publish(page) {
  const t0 = Date.now();
  await page.locator('[data-testid="publish-post"]').click();
  await waitFor(page, async () => (await page.locator('[data-testid="pending-post"]').count()) > 0 || (await page.locator('[data-testid="feed-screen"]').count()) > 0 && (await page.locator('[data-testid="publish-post"]').count()) === 0, 15000, 'back on feed');
  return Date.now() - t0;
}
const pendingId = (page) => page.locator('[data-testid="pending-post"]').first().getAttribute('data-post-id');
async function waitPublished(postId, ms = 180000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await db.doc(`posts/${postId}`).get();
    if (s.exists) return s.data();
    await sleep(500);
  }
  return null;
}
async function checkUrls(images) {
  const out = [];
  for (const im of images) {
    if (im.url.startsWith('data:')) {
      out.push({ ok: im.url.length > 1000, bytes: Math.round((im.url.length * 3) / 4), kind: 'inline' });
      continue;
    }
    const r = await fetch(im.url);
    const b = Buffer.from(await r.arrayBuffer());
    const t = im.thumbUrl ? await fetch(im.thumbUrl) : null;
    out.push({ ok: r.status === 200 && b.length > 0 && b[0] === 0xff && b[1] === 0xd8 && (!t || t.status === 200), status: r.status, bytes: b.length, kind: 'storage' });
  }
  return out;
}
const photoIndexOf = (im) => Number((/ph(\d)_/.exec(im.path || '') || [])[1]);

const author = await newPage('author');
const other = await newPage('other');
await open(author.page, 'demo');
await open(other.page, 'rohan');
await author.page.evaluate(() => localStorage.removeItem('bz.postPhotoMode'));

// ---------- 1. slow connection, 5 large photos, Firebase Storage ----------
{
  const page = author.page;
  const text = `v330 slow 5 photos ${Date.now()}`;
  await compose(page, text, 5, '01_create_post_thumbnails');
  const noOverlay = (await page.locator('[data-testid="multi-image-picker"]').innerText()).match(/\d+%|Uploading/) === null;
  rec('Create post shows only thumbnails (no 0% overlay / no "Uploading… overall")', noOverlay);
  rec('Publish is enabled before any upload', await page.locator('[data-testid="publish-post"]').isEnabled());
  const cdp = await throttle(page, 1500); // ~1.5 Mbit/s up, 6 Mbit/s down, 150 ms
  const seen = new Set();
  const sampler = setInterval(() => {
    page.locator('[data-testid="pending-photo"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-progress') + ':' + e.getAttribute('data-state'))).then((ps) => ps.forEach((p) => seen.add(p))).catch(() => {});
  }, 150);
  const ms = await publish(page);
  rec('Publish returns to the feed instantly', ms < 2500, `${ms} ms`);
  const id = await pendingId(page);
  await waitFor(page, async () => Number(await page.locator('[data-testid="pending-photo"]').first().getAttribute('data-progress')) > 0, 30000, 'progress');
  await page.waitForTimeout(1500);
  await snap(page, '02_feed_posting_progress_rings');
  const label1 = await page.locator('[data-testid="pending-label"]').first().innerText();
  rec('Feed shows the author\'s post with "Posting… x/5 photos"', /Posting… \d\/5 photos/.test(label1), label1);
  const pend = await db.doc(`pendingPosts/${id}`).get();
  const postNow = await db.doc(`posts/${id}`).get();
  rec('While uploading: pendingPosts status=uploading, no posts/ document exists', pend.exists && pend.data().status === 'uploading' && !postNow.exists);
  await other.page.reload();
  await other.page.waitForTimeout(3000);
  rec('Another user does not see the post while it uploads', !(await other.page.getByText(text).count()));
  // watch real progress move
  const t0 = Date.now();
  let midShot = false;
  while (Date.now() - t0 < 180000) {
    const ps = await page.locator('[data-testid="pending-photo"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-progress') + ':' + e.getAttribute('data-state')));
    ps.forEach((p) => seen.add(p));
    if (!midShot && ps.filter((p) => p.endsWith('done')).length >= 2) {
      await snap(page, '03_feed_posting_2of5');
      midShot = true;
    }
    if (!(await page.locator('[data-testid="pending-post"]').count())) break;
    if ((await page.locator('[data-testid="pending-post"]').first().getAttribute('data-status')) === 'published') {
      await snap(page, '04_feed_posted_state');
    }
    await page.waitForTimeout(400);
  }
  clearInterval(sampler);
  const intermediate = [...seen].filter((s) => /^(\d+):uploading$/.test(s) && !/^0:/.test(s)).length;
  rec('Real per-photo progress values were shown', intermediate >= 5, `${intermediate} distinct in-between values`);
  const data = await waitPublished(id, 10000);
  rec('Post published after all photos', !!data && data.status === 'published', data ? `${data.images?.length} images` : 'missing');
  const order = (data?.images || []).map(photoIndexOf);
  rec('Photo order kept, cover first', JSON.stringify(order) === '[0,1,2,3,4]', JSON.stringify(order));
  const urls = await checkUrls(data?.images || []);
  rec('Every Storage URL loads (200, JPEG bytes)', urls.length === 5 && urls.every((u) => u.ok), urls.map((u) => `${Math.round(u.bytes / 1024)}KB`).join(', '));
  rec('Photos compressed to max 1600 px', (data?.images || []).every((im) => Math.max(im.width, im.height) <= 1600), (data?.images || []).map((im) => `${im.width}x${im.height}`).join(' '));
  rec('pendingPosts record removed on publish', !(await db.doc(`pendingPosts/${id}`).get()).exists);
  await page.waitForTimeout(1500);
  rec('"Post published" toast / feed shows the real post', (await page.getByText(text).count()) > 0);
  await snap(page, '05_feed_published');
  await other.page.reload();
  await waitFor(other.page, async () => (await other.page.getByText(text).count()) > 0, 20000, 'other sees it').catch(() => {});
  rec('Another user sees it once published', (await other.page.getByText(text).count()) > 0);
  await snap(other.page, '06_other_user_sees_published');
  await throttle(page, 0);
  await cdp.detach().catch(() => {});
  results.push({ storageUrls: urls, sample: data?.images?.[0]?.url });
}

// ---------- 2. offline mid-upload, then online ----------
{
  const page = author.page;
  const text = `v330 offline ${Date.now()}`;
  await compose(page, text, 4);
  const cdp = await throttle(page, 400); // slow mobile data, so the drop lands mid-upload
  await publish(page);
  const id = await pendingId(page);
  await waitFor(page, async () => Number(await page.locator('[data-testid="pending-photo"]').first().getAttribute('data-progress')) > 5, 60000, 'progress');
  const before = await page.locator('[data-testid="pending-photo"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-state') + ' ' + e.getAttribute('data-progress') + '%').join(', '));
  await author.ctx.setOffline(true);
  await page.waitForTimeout(10000);
  await snap(page, '07_offline_waiting');
  const st = await page.locator('[data-testid="pending-post"]').first().getAttribute('data-status');
  rec('Offline mid-upload: post waits (not failed, not published)', st === 'uploading' && !(await db.doc(`posts/${id}`).get()).exists, `status ${st}; photos when the network dropped: ${before}`);
  await throttle(page, 1500);
  await author.ctx.setOffline(false);
  const data = await waitPublished(id, 180000);
  rec('Back online: upload resumes and the post publishes with all 4 photos', !!data && data.images?.length === 4 && JSON.stringify(data.images.map(photoIndexOf)) === '[0,1,2,3]');
  const urls = await checkUrls(data?.images || []);
  rec('Offline case: every URL loads', urls.length === 4 && urls.every((u) => u.ok));
  await throttle(page, 0);
  await cdp.detach().catch(() => {});
}

// ---------- 3. reload mid-upload (simulates the app being killed) ----------
{
  const page = author.page;
  const text = `v330 reload ${Date.now()}`;
  await compose(page, text, 5);
  let cdp = await throttle(page, 1000);
  await publish(page);
  const id = await pendingId(page);
  await waitFor(page, async () => (await page.locator('[data-testid="pending-photo"][data-state="done"]').count()) >= 1, 120000, 'one photo done');
  const doneBefore = await page.locator('[data-testid="pending-photo"][data-state="done"]').count();
  await page.reload(); // the app process is gone; only the persisted queue remains
  await cdp.detach().catch(() => {});
  cdp = await throttle(page, 1000);
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home after reload');
  await waitFor(page, async () => (await page.locator(`[data-testid="pending-post"][data-post-id="${id}"]`).count()) > 0, 15000, 'pending card restored').catch(() => {});
  await snap(page, '08_after_reload_resumed');
  rec('After reload the post is restored from the saved queue', (await page.locator(`[data-testid="pending-post"][data-post-id="${id}"]`).count()) > 0, `${doneBefore} photo(s) were done before the reload`);
  const data = await waitPublished(id, 180000);
  rec('After reload: upload resumes and publishes all 5 photos in order', !!data && JSON.stringify((data.images || []).map(photoIndexOf)) === '[0,1,2,3,4]');
  const urls = await checkUrls(data?.images || []);
  rec('Reload case: every URL loads', urls.length === 5 && urls.every((u) => u.ok));
  const dupes = await db.collection('posts').where('content', '==', text).get();
  rec('No duplicate post after the reload', dupes.size === 1, `${dupes.size} post(s)`);
  await throttle(page, 0);
  await cdp.detach().catch(() => {});
}

// ---------- 4. no Storage bucket (live today): auto mode falls back to Firestore photos ----------
{
  const page = author.page;
  await page.route('**/o?prefix=__bz_probe__*', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":404,"message":"Not Found."}}' }));
  await page.reload();
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home');
  await page.waitForTimeout(1000);
  const text = `v330 no-bucket fallback ${Date.now()}`;
  await compose(page, text, 4);
  await publish(page);
  const id = await pendingId(page);
  await page.waitForTimeout(800);
  await snap(page, '09_fallback_posting');
  const data = await waitPublished(id, 120000);
  const paths = (data?.images || []).map((im) => im.path || '');
  rec('No bucket: post publishes with photos stored in Firestore (postPhotos)', !!data && paths.length === 4 && paths.every((p) => p.startsWith('postPhotos/')), paths.join(' '));
  const size = Buffer.byteLength(JSON.stringify(data || {}));
  rec('Fallback post document stays under Firestore\'s 1 MB limit', size < 1_000_000, `${Math.round(size / 1024)} KB`);
  const photos = await Promise.all(paths.map((p) => db.doc(p).get()));
  rec('Each fallback photo document exists, 1600 px, under 1 MB', photos.every((s) => s.exists && s.data().data.length < 1_000_000 && s.data().size > 0 && Math.max(s.data().width, s.data().height) <= 1600), photos.map((s) => `${Math.round(s.data()?.data.length / 1024)}KB`).join(', '));
  rec('Fallback order kept, cover first', JSON.stringify((data?.images || []).map(photoIndexOf)) === '[0,1,2,3]');
  await other.page.reload();
  await waitFor(other.page, async () => (await other.page.getByText(text).count()) > 0, 20000, 'other sees fallback').catch(() => {});
  const imgOk = await other.page.evaluate((t) => {
    const card = [...document.querySelectorAll('[data-testid="post-card"]')].find((c) => c.textContent.includes(t));
    const img = card?.querySelector('img[src^="data:image"]');
    return !!img && img.naturalWidth > 0;
  }, text);
  rec('Another user sees the fallback photos after publish', imgOk);
  await snap(other.page, '10_other_sees_fallback_post');

  // forced "storage" mode with no bucket -> clear failure, then Delete
  await page.evaluate(() => localStorage.setItem('bz.postPhotoMode', 'storage'));
  await page.reload();
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home');
  await page.waitForTimeout(800);
  const t2 = `v330 storage-off ${Date.now()}`;
  await compose(page, t2, 2);
  await publish(page);
  const id2 = await pendingId(page);
  await waitFor(page, async () => (await page.locator(`[data-testid="pending-post"][data-post-id="${id2}"][data-status="failed"]`).count()) > 0, 30000, 'failed state').catch(() => {});
  await page.waitForTimeout(600);
  await snap(page, '11_storage_not_set_up_failed');
  const lbl = await page.locator(`[data-testid="pending-post"][data-post-id="${id2}"]`).innerText().catch(() => '');
  rec('Storage forced but missing: clear "Photo storage isn\'t set up yet" failure with Retry/Delete', /Upload failed – Tap to retry/.test(lbl) && /isn't set up yet/.test(lbl) && /Retry/.test(lbl) && /Delete/.test(lbl), lbl.replace(/\s+/g, ' ').slice(0, 160));
  rec('Failed post is not visible to anyone (no posts/ doc)', !(await db.doc(`posts/${id2}`).get()).exists);
  await page.locator(`[data-testid="pending-post"][data-post-id="${id2}"] [data-testid="pending-delete"]`).click();
  await page.waitForTimeout(1500);
  rec('Delete removes the failed post (card + pending record)', !(await page.locator(`[data-testid="pending-post"][data-post-id="${id2}"]`).count()) && !(await db.doc(`pendingPosts/${id2}`).get()).exists);
  await page.evaluate(() => localStorage.removeItem('bz.postPhotoMode'));
  await page.unroute('**/o?prefix=__bz_probe__*');
}

// ---------- 5. text-only + double tap ----------
{
  const page = author.page;
  await page.reload();
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home');
  await page.waitForTimeout(800);
  const text = `v330 text double tap ${Date.now()}`;
  await compose(page, text, 0);
  const btn = page.locator('[data-testid="publish-post"]');
  await btn.evaluate((b) => { b.click(); b.click(); b.click(); });
  await page.waitForTimeout(3000);
  const n = (await db.collection('posts').where('content', '==', text).get()).size;
  rec('Text-only post publishes immediately; triple tap makes exactly one post', n === 1, `${n} post(s)`);
}

await snap(author.page, '12_final_feed');
fs.writeFileSync(`${SH}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
const failed = results.filter((r) => r.ok === false);
console.log(`\n${results.filter((r) => r.ok === true).length} passed, ${failed.length} failed`);
await closeBrowser();
process.exit(failed.length ? 1 : 0);
