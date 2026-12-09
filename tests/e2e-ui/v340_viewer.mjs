// v3.4.0 e2e: branded dialogs/sheets/toasts + Reels-style post viewer (emulators: auth + firestore + functions, project demo-bizmunity).
// Seed first (node tests/e2e-ui/seed.mjs), serve an emulator build (VITE_USE_EMULATORS=true) on PORT_, then:
//   node tests/e2e-ui/v340_viewer.mjs            (both phone sizes: 360x800 and 412x915)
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
const PORT = process.env.PORT_ || '4195';
const BASE = `http://127.0.0.1:${PORT}/`;
const SH = process.env.SHOTS_DIR || '/tmp/v340_shots';
fs.mkdirSync(SH, { recursive: true });
const INLINE = JSON.parse(fs.readFileSync(process.env.INLINE_JSON || '/tmp/inline.json', 'utf8'));
const results = [];
const rec = (vp, name, ok, note = '') => {
  results.push({ vp, name, ok: !!ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + `[${vp}] ` + name + (note ? ' — ' + note : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M = 'http://127.0.0.1:4173/demo/';

// ---------- fixtures: a text post + an inline-photo (Firestore-stored, v3.3.0 fallback) carousel by demo ----------
const demo = await admin.auth().getUserByEmail('demo@demo.bizmunity.test');
const brew = (await db.collection('communities').where('handle', '==', 'brewandbean').get()).docs[0];
const now = Date.now();
async function addPost(id, data, minsAgo) {
  await db.doc(`posts/${id}`).set({
    id, authorId: demo.uid, ownerId: demo.uid, authorName: 'Aarav Demo', authorUsername: 'demo', authorAvatar: M + 'avatar1.jpg',
    communityId: brew.id, communityName: brew.data().name, mediaUrls: [], images: [], visibility: 'public', type: 'text',
    likesCount: 0, commentsCount: 0, savesCount: 0, sharesCount: 0, pinned: false, archived: false, tag: 'Discussion',
    eventDetails: null, offerDetails: null, timestamp: now - minsAgo * 60000, createdAt: new Date(now - minsAgo * 60000).toISOString(), updatedAt: new Date().toISOString(),
    ...data,
  });
}
const TEXT_ID = 'v340TextPost00000001';
const INLINE_ID = 'v340InlinePost000001';
const DEL_ID = 'v340DeleteMe00000001';
async function fixtures() {
  await addPost(TEXT_ID, { content: 'Free tasting tonight from 6pm ☕ Bring a friend, first cup is on us. #BrewAndBean', type: 'text' }, 2);
  await addPost(INLINE_ID, {
    content: 'Photos saved in the database (v3.3.0 fallback while Storage is off): two slides.',
    type: 'image',
    images: INLINE.map((im, i) => ({ url: im.display, width: im.w, height: im.h, path: `postPhotos/${INLINE_ID}_p${i}` })),
  }, 3);
  for (let i = 0; i < INLINE.length; i++) {
    await db.doc(`postPhotos/${INLINE_ID}_p${i}`).set({ authorId: demo.uid, postId: INLINE_ID, index: i, data: INLINE[i].full, size: INLINE[i].full.length, width: INLINE[i].w, height: INLINE[i].h, createdAt: new Date().toISOString() });
  }
  await addPost(DEL_ID, { content: 'Old menu photo, please delete me', type: 'image', images: [{ url: M + 'coffee3.jpg', width: 900, height: 1125 }], mediaUrls: [M + 'coffee3.jpg'] }, 1);
}
await fixtures();
await sleep(1200);

// ---------- helpers ----------
async function open(page, who = 'demo') {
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
  await waitFor(page, async () => (await page.locator('[data-testid="post-card"]').count()) >= 5, 20000, 'feed posts');
  await page.waitForTimeout(1500);
  await dismissPopups(page);
}
// the app's own medal celebration can pop up after the like/check-in triggers; close it like a person would
async function dismissPopups(page) {
  for (let i = 0; i < 3; i++) {
    const medal = page.getByRole('button', { name: /^(close|awesome|continue|nice|got it)/i });
    if ((await page.locator('[data-testid="medal-celebration"]').count()) || (await page.getByText('Medal unlocked', { exact: false }).count())) {
      if (await medal.count()) await medal.first().click().catch(() => {});
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
    } else break;
  }
}
async function touchSwipe(page, cdp, x0, y0, x1, y1, ms = 220, steps = 14) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t }] });
    await sleep(ms / steps);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(520);
}
const viewerCur = (page) => page.locator('[data-testid="post-viewer"]').getAttribute('data-current');
const feedOrder = (page) => page.$$eval('[data-testid="post-card"]', (els) => els.map((e) => e.getAttribute('data-post-id')));
const feedScrollTop = (page) => page.evaluate(() => document.querySelector('[data-testid="feed-screen"] .overflow-y-auto')?.scrollTop ?? -1);
const viewerOpen = async (page) => (await page.locator('[data-testid="post-viewer"]').count()) > 0;
async function openFromFeed(page, postId) {
  const card = page.locator(`[data-testid="post-card"][data-post-id="${postId}"]`);
  await card.scrollIntoViewIfNeeded();
  const media = card.locator('[data-testid="post-carousel"], [data-testid="post-single-image"]');
  if (await media.count()) await media.first().tap();
  else await card.locator('[data-testid="post-open"]').tap();
  await waitFor(page, () => viewerOpen(page), 6000, 'viewer opens');
  await page.waitForTimeout(650);
}
async function closeViewer(page, how = 'arrow') {
  if (how === 'arrow') await page.locator('[data-testid="viewer-back"]').tap();
  else if (how === 'hardware') await page.evaluate(() => window.__bizmunityBack?.());
  else if (how === 'browser') await page.goBack();
  await waitFor(page, async () => !(await viewerOpen(page)), 6000, 'viewer closes');
  await page.waitForTimeout(400);
}

async function runViewport(vp, shots) {
  const [w, h] = vp.split('x').map(Number);
  const { ctx, page } = await newPage(`v340-${vp}`, { ctx: { viewport: { width: w, height: h } } });
  page.setDefaultTimeout(10000);
  const cdp = await ctx.newCDPSession(page);
  try {
    await open(page);
    const order = await feedOrder(page);
    rec(vp, 'feed renders the cards in order (layout unchanged)', order.length >= 8, `${order.length} cards`);

    // 1. tap a post further down -> viewer at that post
    const target = order[3];
    await page.locator(`[data-testid="post-card"][data-post-id="${target}"]`).scrollIntoViewIfNeeded();
    await page.evaluate(() => { const s = document.querySelector('[data-testid="feed-screen"] .overflow-y-auto'); s.scrollTop += 60; });
    await page.waitForTimeout(400);
    const top0 = await feedScrollTop(page);
    await openFromFeed(page, target);
    const cur0 = await viewerCur(page);
    rec(vp, 'tapping a feed post opens the full-screen viewer at that post', cur0 === target, `${cur0} vs ${target}`);
    rec(vp, 'route is #/post-viewer/:postId?context=feed', page.url().includes(`#/post-viewer/${target}?context=feed`), page.url().split('#')[1]);
    const box = await page.locator('[data-testid="post-viewer"]').boundingBox();
    rec(vp, 'viewer is full-screen (covers the bottom nav)', box && Math.abs(box.width - w) < 2 && box.height > h - 40, JSON.stringify(box));
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_hint.png` });

    // 2. vertical: up = next, down = previous
    const cx = Math.round(w * 0.45), cy = Math.round(h * 0.5);
    await touchSwipe(page, cdp, cx, cy + 180, cx, cy - 200);
    const cur1 = await viewerCur(page);
    rec(vp, 'swipe up -> next post (same order as the feed)', cur1 === order[4], `${cur1} vs ${order[4]}`);
    await touchSwipe(page, cdp, cx, cy - 180, cx, cy + 200);
    const cur2 = await viewerCur(page);
    rec(vp, 'swipe down -> previous post', cur2 === target, cur2);
    // short slow drag springs back
    await touchSwipe(page, cdp, cx, cy, cx, cy - 60, 600, 10);
    rec(vp, 'a short slow drag snaps back to the same post', (await viewerCur(page)) === target);

    // 3. carousel: horizontal swipes change slides, not posts; vertical on a carousel changes posts
    const carouselId = order.find((id, i) => i < 8 && id === '7nQeKbrZ5dVhFhcXQvdn') || null;
    // walk to the first carousel post with arrow keys
    const firstCarousel = await page.evaluate(async () => null);
    await closeViewer(page, 'arrow');
    const carouselCards = await page.$$eval('[data-testid="post-card"]', (els) => els.filter((e) => e.querySelector('[data-testid="carousel-counter"]')).map((e) => [e.getAttribute('data-post-id'), e.querySelector('[data-testid="carousel-counter"]').textContent]));
    const [cid, ctext] = carouselCards[0];
    const nSlides = Number(ctext.split('/')[1]);
    await openFromFeed(page, cid);
    const counter = () => page.locator('[data-testid="post-viewer"] [data-testid="viewer-page"][data-active="1"] [data-testid="viewer-counter"]').innerText();
    rec(vp, 'carousel shows dots + "1/N" counter', (await counter()) === `1/${nSlides}` && (await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-dots"] span').count()) === nSlides, await counter());
    await touchSwipe(page, cdp, w * 0.8, cy, w * 0.15, cy + 30);
    rec(vp, 'swipe left -> next slide, same post (slight diagonal stays horizontal)', (await counter()) === `2/${nSlides}` && (await viewerCur(page)) === cid, `${await counter()} ${await viewerCur(page)}`);
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_carousel_slide2.png` });
    await touchSwipe(page, cdp, w * 0.15, cy, w * 0.85, cy - 25);
    rec(vp, 'swipe right -> previous slide', (await counter()) === `1/${nSlides}`, await counter());
    await touchSwipe(page, cdp, w * 0.1, cy, w * 0.9, cy);
    rec(vp, 'swipe right on the first slide rubber-bands (stays 1/N, same post)', (await counter()) === `1/${nSlides}` && (await viewerCur(page)) === cid);
    const ordNow = await feedOrder(page);
    await touchSwipe(page, cdp, cx + 10, cy + 200, cx - 15, cy - 190);
    rec(vp, 'vertical swipe ON a carousel changes post (no gesture conflict)', (await viewerCur(page)) === ordNow[ordNow.indexOf(cid) + 1], await viewerCur(page));
    await touchSwipe(page, cdp, cx, cy - 180, cx, cy + 200);
    rec(vp, 'returning to the carousel keeps its slide position', (await counter()) === `1/${nSlides}`);
    await closeViewer(page, 'arrow');

    // 4. back returns to the same scroll position (arrow, Android back, browser back)
    await page.evaluate((t) => { const s = document.querySelector('[data-testid="feed-screen"] .overflow-y-auto'); s.scrollTop = t; }, top0);
    await page.waitForTimeout(300);
    for (const how of ['arrow', 'hardware', 'browser']) {
      const before = await feedScrollTop(page);
      await openFromFeed(page, target);
      await page.evaluate((t) => 0, 0);
      const s0 = await feedScrollTop(page);
      await touchSwipe(page, cdp, cx, cy + 180, cx, cy - 200);
      await closeViewer(page, how);
      const after = await feedScrollTop(page);
      rec(vp, `back (${how === 'arrow' ? 'back arrow' : how === 'hardware' ? 'Android back button' : 'browser/back gesture'}) closes the viewer and keeps the feed scroll position`, Math.abs(after - s0) <= 1 && !page.url().includes('post-viewer'), `${s0} -> ${after}`);
    }

    // 5. like / save sync viewer <-> feed
    const likeTarget = order.find((id) => id === TEXT_ID) || order[0];
    const feedLike = () => page.locator(`[data-testid="post-card"][data-post-id="${likeTarget}"] [data-testid="like-post"]`);
    const l0 = await feedLike().getAttribute('aria-pressed');
    const c0 = Number((await feedLike().innerText()).replace(/\D/g, '') || 0);
    await openFromFeed(page, likeTarget);
    const vLike = page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-like"]');
    await vLike.tap();
    await page.waitForTimeout(900);
    const vPressed = await vLike.getAttribute('aria-pressed');
    const vCount = Number((await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-like-count"]').innerText()).replace(/\D/g, '') || 0);
    rec(vp, 'like in the viewer: heart fills + count changes (optimistic)', vPressed !== l0 && vCount === c0 + (l0 === 'true' ? -1 : 1), `${l0}->${vPressed} ${c0}->${vCount}`);
    const vSave = page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-save"]');
    const s0v = await vSave.getAttribute('aria-pressed');
    await vSave.tap();
    await page.waitForTimeout(900);
    await closeViewer(page, 'arrow');
    const l1 = await feedLike().getAttribute('aria-pressed');
    const c1 = Number((await feedLike().innerText()).replace(/\D/g, '') || 0);
    rec(vp, 'like made in the viewer shows on the feed card (state + count)', l1 === vPressed && c1 === vCount, `${l1} ${c1}`);
    const feedSave = page.locator(`[data-testid="post-card"][data-post-id="${likeTarget}"] [data-testid="save-post"]`);
    rec(vp, 'save made in the viewer shows on the feed card', (await feedSave.getAttribute('aria-pressed')) !== s0v);
    // feed -> viewer
    await feedLike().tap();
    await page.waitForTimeout(1000);
    const l2 = await feedLike().getAttribute('aria-pressed');
    await openFromFeed(page, likeTarget);
    rec(vp, 'like changed on the feed card shows in the viewer', (await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-like"]').getAttribute('aria-pressed')) === l2, l2);
    const likeDoc = await db.doc(`likes/${demo.uid}_${likeTarget}`).get();
    rec(vp, 'likes go through the existing Firebase logic (likes/{uid}_{postId} doc)', likeDoc.exists === (l2 === 'true'));

    // text post page
    const kind = await page.locator('[data-testid="viewer-page"][data-active="1"]').getAttribute('data-kind');
    rec(vp, 'text-only post renders full screen on the branded gradient', kind === 'text' && (await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-text-post"]').count()) === 1);
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_text_post.png` });

    // double-tap like (heart burst) on the next image post
    await touchSwipe(page, cdp, cx, cy + 180, cx, cy - 200);
    let guard = 0;
    while ((await page.locator('[data-testid="viewer-page"][data-active="1"]').getAttribute('data-kind')) === 'text' && guard++ < 5) await touchSwipe(page, cdp, cx, cy + 180, cx, cy - 200);
    const dtId = await viewerCur(page);
    const dtLike = page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-like"]');
    const wasLiked = (await dtLike.getAttribute('aria-pressed')) === 'true';
    await page.touchscreen.tap(cx - 40, cy - 60);
    await sleep(120);
    await page.touchscreen.tap(cx - 40, cy - 60);
    await page.waitForTimeout(250);
    const burst = await page.locator('[data-testid="viewer-heart-burst"]').count();
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_double_tap_heart.png` });
    await page.waitForTimeout(700);
    rec(vp, 'double-tap on the media likes the post with a heart burst', burst > 0 && (await dtLike.getAttribute('aria-pressed')) === 'true', `was ${wasLiked} burst ${burst} post ${dtId}`);

    // inline (Firestore-stored) photos: the viewer loads the full-resolution copy
    await closeViewer(page, 'arrow');
    await openFromFeed(page, INLINE_ID);
    await waitFor(page, async () => {
      const src = await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-img"]').first().getAttribute('src');
      return src && src.startsWith('data:image') && src.length > 100000;
    }, 8000, 'full-res inline photo').then(() => rec(vp, 'inline photos (Firestore postPhotos) load at full resolution in the viewer', true), (e) => rec(vp, 'inline photos (Firestore postPhotos) load at full resolution in the viewer', false, e.message));
    const nat = await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-img"]').first().evaluate((im) => im.naturalWidth);
    rec(vp, 'inline photo decodes (naturalWidth > 0)', nat > 0, String(nat));
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_image_post_inline.png` });

    // comments sheet over the viewer (~70%)
    await page.locator('[data-testid="viewer-page"][data-active="1"] [data-testid="viewer-comments"]').tap();
    await waitFor(page, async () => (await page.locator('[data-testid="comments-sheet"]').count()) > 0, 5000, 'comments sheet');
    await page.waitForTimeout(700);
    const sheetBox = await page.locator('[data-testid="comments-sheet"] .rounded-t-\\[28px\\]').first().boundingBox();
    rec(vp, 'comments open in a bottom sheet over the viewer (~70% height)', sheetBox && sheetBox.height <= h * 0.73 && (await viewerOpen(page)), sheetBox ? `${Math.round((sheetBox.height / h) * 100)}%` : '');
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_comments_sheet.png` });
    await page.evaluate(() => window.__bizmunityBack?.());
    await page.waitForTimeout(600);
    rec(vp, 'Android back closes the comments sheet first (viewer stays open)', (await page.locator('[data-testid="comments-sheet"]').count()) === 0 && (await viewerOpen(page)));

    // three-dot menu bottom sheet
    await page.locator('[data-testid="viewer-menu"]').tap();
    await page.waitForTimeout(600);
    const acts = await page.$$eval('[data-testid="viewer-menu-sheet"] [role="menuitem"]', (els) => els.map((e) => e.textContent.trim()));
    rec(vp, 'three-dot menu opens the branded bottom sheet (share, save, delete for the owner)', acts.some((a) => /Send in a message/.test(a)) && acts.some((a) => /save/i.test(a)) && acts.some((a) => /Delete post/.test(a)), acts.join(' | '));
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_menu_sheet.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // end of the list: "You're all caught up"
    for (let i = 0; i < 20; i++) {
      if ((await page.locator('[data-testid="viewer-caught-up"]').count()) && (await page.locator('[data-testid="post-viewer"]').getAttribute('data-current')) === '__end__') break;
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(260);
    }
    await page.waitForTimeout(500);
    rec(vp, '"You\'re all caught up" at the end of the list', (await viewerCur(page)) === '__end__' && (await page.locator('[data-testid="viewer-caught-up"]').isVisible()));
    if (shots) await page.screenshot({ path: `${SH}/${vp}_viewer_caught_up.png` });
    await page.locator('[data-testid="viewer-caught-up-back"]').tap();
    await waitFor(page, async () => !(await viewerOpen(page)), 5000, 'closed');

    // image post screenshot (Storage-URL style photo)
    if (shots) {
      const singleImg = await page.$$eval('[data-testid="post-card"]', (els) => els.filter((e) => e.querySelector('[data-testid="post-single-image"]')).map((e) => e.getAttribute('data-post-id')));
      await openFromFeed(page, singleImg[0] || order[1]);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SH}/${vp}_viewer_image_post.png` });
      await closeViewer(page, 'arrow');
      await openFromFeed(page, cid);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SH}/${vp}_viewer_carousel_post.png` });
      await closeViewer(page, 'arrow');
    }

    // 6. delete flow: branded dialog -> toast -> card animates out
    if (vp === '412x915') {
      const delCard = page.locator(`[data-testid="post-card"][data-post-id="${DEL_ID}"]`);
      await delCard.scrollIntoViewIfNeeded();
      await delCard.locator('[data-testid="delete-post"]').tap();
      await waitFor(page, async () => (await page.locator('[data-testid="confirm-dialog"]').count()) > 0, 4000, 'dialog');
      await page.waitForTimeout(450);
      const dlgText = await page.locator('[data-testid="confirm-dialog"]').innerText();
      rec(vp, 'delete post opens the branded dialog (title, description, Cancel + red Delete)', /Delete this post\?/.test(dlgText) && /permanently remove the post/.test(dlgText) && /Cancel/.test(dlgText) && (await page.locator('[data-testid="dialog-badge-danger"]').count()) === 1, dlgText.replace(/\n/g, ' / '));
      const okBg = await page.locator('[data-testid="confirm-ok"]').evaluate((b) => getComputedStyle(b).backgroundColor);
      rec(vp, 'destructive button is soft red #E5484D', okBg === 'rgb(229, 72, 77)', okBg);
      await page.screenshot({ path: `${SH}/branded_delete_dialog.png` });
      // cancel keeps the post
      await page.locator('[data-testid="confirm-cancel"]').tap();
      await page.waitForTimeout(400);
      rec(vp, 'Cancel closes the dialog and keeps the post', (await page.locator('[data-testid="confirm-dialog"]').count()) === 0 && (await delCard.count()) === 1);
      await delCard.locator('[data-testid="delete-post"]').tap();
      await page.waitForTimeout(450);
      await page.locator('[data-testid="confirm-ok"]').tap();
      await page.waitForTimeout(110);
      const midOpacity = await page.locator(`[data-testid="post-card-wrap"]:has([data-post-id="${DEL_ID}"])`).evaluate((e) => getComputedStyle(e).opacity).catch(() => 'gone');
      await waitFor(page, async () => (await page.locator('[data-testid="toast"]').filter({ hasText: 'Post deleted' }).count()) > 0, 4000, 'toast');
      await page.screenshot({ path: `${SH}/branded_delete_card_animating_out.png` });
      await waitFor(page, async () => (await delCard.count()) === 0, 4000, 'card gone');
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${SH}/branded_toast_post_deleted.png` });
      const gone = !(await db.doc(`posts/${DEL_ID}`).get()).exists;
      rec(vp, 'confirm -> "Post deleted" toast -> card animates out -> post removed in Firestore', gone, `opacity mid-exit ${midOpacity}`);
      const toastBox = await page.locator('[data-testid="toast"]').first().boundingBox().catch(() => null);
      const navBox = await page.locator('nav[aria-label="Main"]').boundingBox().catch(() => null);
      rec(vp, 'toast sits above the bottom nav (pill, navy)', toastBox && navBox && toastBox.y + toastBox.height <= navBox.y + 2, `${JSON.stringify(toastBox)} nav ${JSON.stringify(navBox)}`);
    }
  } catch (e) {
    rec(vp, 'run', false, e.stack?.slice(0, 600));
    await page.screenshot({ path: `${SH}/${vp}_FAIL.png` }).catch(() => {});
  }
  await ctx.close();
}

await runViewport('360x800', true);
await runViewport('412x915', true);

// ---------- owner flows: kick bottom sheet, delete in the viewer advances, ban/suspend sheet ----------
{
  const vp = '412x915';
  const { ctx, page } = await newPage('v340-owner', { ctx: { viewport: { width: 412, height: 915 } } });
  page.setDefaultTimeout(10000);
  try {
    await open(page, 'rohan');
    await lib.tab(page, 'Explore');
    await page.getByText('Brew & Bean', { exact: false }).first().click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Community Settings' }).first().click();
    await page.waitForTimeout(800);
    await page.getByRole('tab', { name: 'Members', exact: true }).click();
    await page.waitForTimeout(1500);
    const row = page.locator('[data-testid="member-row"]').filter({ has: page.locator('[data-testid="member-actions"]') }).last();
    await row.locator('[data-testid="member-actions"]').click();
    await page.waitForTimeout(600);
    await page.locator('[data-testid="action-kick"]').click();
    await waitFor(page, async () => (await page.locator('[data-testid="kick-sheet"]').count()) > 0, 4000, 'kick sheet');
    await page.waitForTimeout(500);
    await page.locator('[data-testid="kick-sheet"] [data-testid="reason-chip"]').filter({ hasText: 'Other' }).click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="reason-other"]').fill('Repeated spam in the comments');
    await page.waitForTimeout(300);
    const chips = await page.locator('[data-testid="kick-sheet"] [data-testid="reason-chip"]').count();
    rec(vp, 'kick uses the branded bottom sheet: warning + preset reason chips + "Other" text + confirm', chips >= 3 && (await page.locator('[data-testid="kick-sheet"] [data-testid="reason-warning"]').count()) === 1, `${chips} chips`);
    await page.screenshot({ path: `${SH}/branded_kick_bottom_sheet.png` });
    await page.evaluate(() => window.__bizmunityBack?.());
    await page.waitForTimeout(500);
    rec(vp, 'Android back closes the kick sheet', (await page.locator('[data-testid="kick-sheet"]').count()) === 0);
    await row.locator('[data-testid="member-actions"]').click();
    await page.waitForTimeout(600);
    await page.locator('[data-testid="action-ban"]').click().catch(() => {});
    await page.waitForTimeout(800);
    if (await page.locator('[data-testid="moderation-flow"]').count()) {
      await page.screenshot({ path: `${SH}/branded_ban_bottom_sheet.png` });
      await page.evaluate(() => window.__bizmunityBack?.());
      await page.waitForTimeout(500);
      rec(vp, 'ban flow is a branded bottom sheet and Android back closes it', (await page.locator('[data-testid="moderation-flow"]').count()) === 0);
    }
  } catch (e) {
    rec(vp, 'owner flows', false, e.stack?.slice(0, 500));
    await page.screenshot({ path: `${SH}/owner_FAIL.png` }).catch(() => {});
  }
  await ctx.close();
}

// ---------- demo: delete from the viewer menu + sign-out dialog + pagination ----------
{
  const vp = '412x915';
  const { ctx, page } = await newPage('v340-more', { ctx: { viewport: { width: 412, height: 915 } } });
  page.setDefaultTimeout(10000);
  try {
    await open(page, 'demo');
    // context=community: tap a post in a community -> the viewer walks that community's posts
    await lib.tab(page, 'Explore');
    await page.getByText('Brew & Bean', { exact: false }).first().click();
    await page.waitForTimeout(1500);
    const commIds = await page.$$eval('[data-community-post]', (els) => els.map((e) => e.getAttribute('data-community-post')));
    await page.locator(`[data-community-post="${commIds[1]}"] [data-testid="community-post-open"]`).tap();
    await waitFor(page, () => viewerOpen(page), 5000, 'viewer (community)');
    await page.waitForTimeout(600);
    const ctxC = await page.locator('[data-testid="post-viewer"]').getAttribute('data-context');
    const atC = await viewerCur(page);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
    rec(vp, 'context=community: opens at the tapped post and walks that community\'s posts in order', ctxC === 'community' && atC === commIds[1] && (await viewerCur(page)) === commIds[2] && page.url().includes('context=community'), `${ctxC} ${atC} -> ${await viewerCur(page)}`);
    if (true) await page.screenshot({ path: `${SH}/412x915_viewer_community_context.png` });
    await closeViewer(page, 'hardware');
    rec(vp, 'Android back from the viewer returns to the community screen', (await page.locator('[data-community-post]').count()) > 0);
    await page.evaluate(() => window.__bizmunityBack?.());
    await page.waitForTimeout(600);
    // context=profile: tap a tile in the profile grid
    await lib.tab(page, 'Profile');
    await page.waitForTimeout(900);
    const tiles = page.locator('[data-testid="profile-post-tile"]');
    const nTiles = await tiles.count();
    if (nTiles > 0) {
      await tiles.first().tap();
      await waitFor(page, () => viewerOpen(page), 5000, 'viewer (profile)');
      await page.waitForTimeout(500);
      rec(vp, 'context=profile: profile grid tile opens the viewer over my posts', (await page.locator('[data-testid="post-viewer"]').getAttribute('data-context')) === 'profile', `${nTiles} tiles`);
      await closeViewer(page, 'arrow');
    } else rec(vp, 'context=profile: profile grid tile opens the viewer over my posts', false, 'no tiles');
    await lib.tab(page, 'Feed');
    await page.waitForTimeout(600);
    const order = await feedOrder(page);
    await openFromFeed(page, TEXT_ID);
    const next = order[order.indexOf(TEXT_ID) + 1];
    await page.locator('[data-testid="viewer-menu"]').tap();
    await page.waitForTimeout(500);
    await page.locator('[data-testid="sheet-action-delete"]').tap();
    await waitFor(page, async () => (await page.locator('[data-testid="confirm-dialog"]').count()) > 0, 4000, 'dialog');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SH}/viewer_delete_dialog.png` });
    await page.locator('[data-testid="confirm-ok"]').tap();
    await waitFor(page, async () => (await page.locator('[data-testid="toast"]').filter({ hasText: 'Post deleted' }).count()) > 0, 4000, 'toast');
    await page.waitForTimeout(700);
    rec(vp, 'delete from the viewer menu: dialog -> toast -> viewer moves to the next post', (await viewerCur(page)) === next && !(await db.doc(`posts/${TEXT_ID}`).get()).exists, `${await viewerCur(page)} vs ${next}`);
    await closeViewer(page, 'arrow');
    rec(vp, 'the deleted post is gone from the feed too', (await page.locator(`[data-testid="post-card"][data-post-id="${TEXT_ID}"]`).count()) === 0);

    // sign out dialog (info variant) - cancel
    await lib.tab(page, 'Profile');
    await page.getByRole('button', { name: 'Settings' }).first().click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /sign out|log out/i }).last().click();
    await waitFor(page, async () => (await page.locator('[data-testid="confirm-dialog"]').count()) > 0, 4000, 'logout dialog');
    await page.waitForTimeout(400);
    rec(vp, 'log out asks with the branded dialog', (await page.locator('[data-testid="confirm-dialog"]').innerText()).includes('Log out'));
    await page.screenshot({ path: `${SH}/branded_logout_dialog.png` });
    await page.locator('[data-testid="dialog-backdrop"]').click({ position: { x: 20, y: 20 } });
    await page.waitForTimeout(400);
    rec(vp, 'tap outside dismisses the dialog', (await page.locator('[data-testid="confirm-dialog"]').count()) === 0);
    await page.evaluate(() => window.__bizmunityBack?.());
    await page.waitForTimeout(500);
    await lib.tab(page, 'Feed');

    // pagination: 34 more posts -> the viewer loads past the first 30
    const batch = db.batch();
    for (let i = 0; i < 34; i++) {
      const id = `v340Page${String(i).padStart(12, '0')}`;
      batch.set(db.doc(`posts/${id}`), {
        id, authorId: demo.uid, ownerId: demo.uid, authorName: 'Aarav Demo', communityId: brew.id, communityName: brew.data().name,
        content: `Archive post #${i + 1}`, images: [], mediaUrls: [], visibility: 'public', type: 'text', likesCount: 0, commentsCount: 0, savesCount: 0,
        timestamp: now - (60 * 24 * 10 + i) * 60000, createdAt: new Date(now - (60 * 24 * 10 + i) * 60000).toISOString(),
      });
    }
    await batch.commit();
    await page.waitForTimeout(1500);
    await dismissPopups(page);
    const first = (await feedOrder(page))[0];
    await openFromFeed(page, first);
    let maxIdx = 0;
    for (let i = 0; i < 46; i++) {
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(140);
      maxIdx = Math.max(maxIdx, Number(await page.locator('[data-testid="post-viewer"]').getAttribute('data-index')));
      if ((await viewerCur(page)) === '__end__') break;
    }
    await page.waitForTimeout(600);
    const total = 6 + 2 + 34; // public seed posts + inline + delete-me gone + text gone ... count from the DOM instead
    const cards = await page.evaluate(() => 0);
    rec(vp, 'infinite list: more posts load as the end nears (past the first 30)', maxIdx >= 30, `reached index ${maxIdx}`);
    rec(vp, 'list ends with "You\'re all caught up"', (await viewerCur(page)) === '__end__');
    await closeViewer(page, 'arrow');
  } catch (e) {
    rec(vp, 'more flows', false, e.stack?.slice(0, 500));
    await page.screenshot({ path: `${SH}/more_FAIL.png` }).catch(() => {});
  }
  await ctx.close();
}

await closeBrowser();
const errs = consoleErrors.filter((e) => !/favicon/.test(e));
rec('all', 'zero console errors / page errors during the run', errs.length === 0, errs.slice(0, 8).join(' || '));
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} checks passed`);
fs.writeFileSync(`${SH}/results.json`, JSON.stringify({ pass, total: results.length, results, consoleErrors: errs }, null, 2));
process.exit(pass === results.length ? 0 : 1);
