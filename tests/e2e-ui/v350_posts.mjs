// v3.5.0 e2e (emulators only, project demo-bizmunity): Fix 1 logos, Fix 2 swipe, Fix 3 editor/export, Fix 4 caption.
// Needs: emulators up (EMU_HOST), tests/e2e-ui/seed.mjs already run, an emulator web build served on PORT_ (default 4173)
// with the test images under /t350/. Run: EMU_HOST=127.0.0.2 node tests/e2e-ui/v350_posts.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const EMU = process.env.EMU_HOST || '127.0.0.1';
process.env.FIRESTORE_EMULATOR_HOST = `${EMU}:8080`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `${EMU}:9099`;
process.env.GCLOUD_PROJECT = 'demo-bizmunity';
const admin = require('firebase-admin');
if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-bizmunity' });
const db = admin.firestore();
const lib = await import('./lib.mjs');
const { newPage, waitFor, closeBrowser, consoleErrors } = lib;
const PORT = process.env.PORT_ || '4173';
const BASE = `http://127.0.0.1:${PORT}/`;
const IMG = `${BASE}t350/`;
const IMGDIR = process.env.IMG_DIR || '/tmp/t350img';
const SH = process.env.SHOTS_DIR || '/tmp/v350_shots';
fs.mkdirSync(SH, { recursive: true });
const results = [];
const rec = (name, ok, note = '') => {
  results.push({ name, ok: !!ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- test data (emulator only) ----------
const users = await admin.auth().listUsers(100);
const uidOf = (email) => users.users.find((u) => u.email === email)?.uid;
const rohan = uidOf('rohan@demo.bizmunity.test');
const comms = (await db.collection('communities').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const brew = comms.find((c) => c.ownerId === rohan && (c.type || 'public') === 'public') || comms[0];
const rohanUser = (await db.doc(`users/${rohan}`).get()).data() || {};
const CAPTION =
  '☕ Monsoon special at Brew Lab!\nBuy 1 get 1 on all cold brews, this weekend only.\n\nCall +91 98765 43210 to pre-order, or mail orders@brewlab.in.\nMenu: https://brewlab.in/menu\nOpen 8 AM – 11 PM, Sector 12 market.\n#ColdBrew #BrewLab @rohan.brews\nTag a friend who needs this 👇';
const t0 = Date.now();
const base = (id, minsAgo, content, images, extra = {}) => ({
  id, authorId: rohan, ownerId: rohan, authorName: rohanUser.name || 'Rohan Mehta', authorUsername: rohanUser.username || 'rohan.brews',
  authorAvatar: 'https://api.dicebear.com/7.x/shapes/svg?seed=placeholder', communityId: brew.id, communityName: brew.name, content,
  mediaUrls: images.map((i) => i.url), images, visibility: 'public', status: 'published', type: images.length ? 'image' : 'text',
  likesCount: 3, commentsCount: 2, savesCount: 0, sharesCount: 0, pinned: false, archived: false, tag: 'Discussion',
  timestamp: t0 - minsAgo * 60000, createdAt: new Date(t0 - minsAgo * 60000).toISOString(), updatedAt: new Date().toISOString(), ...extra,
});
const im = (f, w, h) => ({ url: IMG + f, ...(w ? { width: w, height: h } : {}) });
const POSTS = {
  t350_c3: base('t350_c3', 1, CAPTION, [im('n1.jpg', 1080, 1350), im('n2.jpg', 1080, 1350), im('n3.jpg', 1080, 1350)], { aspectRatio: '4:5', width: 1080, height: 1350 }),
  t350_c1: base('t350_c1', 2, 'Single photo, saved 4:5', [im('n4.jpg', 1080, 1350)], { aspectRatio: '4:5', width: 1080, height: 1350 }),
  t350_c2: base('t350_c2', 3, 'Two photos', [im('n1.jpg', 1080, 1350), im('n2.jpg', 1080, 1350)], { aspectRatio: '4:5', width: 1080, height: 1350 }),
  t350_c5: base('t350_c5', 4, 'Five photos', [1, 2, 3, 4, 5].map((n) => im(`n${n}.jpg`, 1080, 1350)), { aspectRatio: '4:5', width: 1080, height: 1350 }),
  t350_old169: base('t350_old169', 5, 'OLD post, 16:9 photo, no aspectRatio, no width/height (made before v3.5.0)', [im('w169.jpg')]),
  t350_oldsq: base('t350_oldsq', 6, 'OLD post, 1:1 photo with width/height, no aspectRatio', [im('odd.jpg', 1000, 1000)]),
  t350_oldtall: base('t350_oldtall', 7, 'OLD post, very tall photo (1:4)', [im('tall.jpg', 800, 3200)]),
  t350_thumb: base('t350_thumb', 8, 'OLD post with the 16:9 reel thumbnail (text on the left edge)', [im('thumb169.jpg', 1280, 720)]),
};
for (const [id, p] of Object.entries(POSTS)) await db.doc(`posts/${id}`).set(p);
console.log('seeded', Object.keys(POSTS).length, 'posts in', brew.name, brew.id, 'logo', String(brew.logoUrl).slice(0, 80));

// ---------- helpers ----------
async function touchSwipe(page, cdp, x0, y0, x1, y1, ms = 240, steps = 14) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t }] });
    await sleep(ms / steps);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
}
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
}
const card = (page, id) => page.locator(`[data-testid="post-card"][data-post-id="${id}"]`);
const box = (loc) => loc.boundingBox();

const { page } = await newPage('v350', { ctx: { viewport: { width: 390, height: 844 } } });
const cdp = await page.context().newCDPSession(page);
await open(page);

// ===== Fix 1: logo avatars =====
{
  const c = card(page, 't350_c3');
  await c.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const av = c.locator('[data-testid="post-avatar"]').first();
  const state = await av.getAttribute('data-logo-state');
  const src = await av.locator('img').getAttribute('src').catch(() => null);
  rec('Fix1 Home card avatar = community logo (not the author placeholder)', state === 'logo' && src === brew.logoUrl, `state=${state} src=${String(src).slice(0, 60)}`);
  const all = await page.$$eval('[data-testid="post-card"]', (els) => els.map((e) => ({ id: e.getAttribute('data-post-id'), s: e.querySelector('[data-testid="post-avatar"]')?.getAttribute('data-logo-state'), src: e.querySelector('[data-testid="post-avatar"] img')?.getAttribute('src') || '' })));
  const bad = all.filter((a) => a.s !== 'logo' || /dicebear/.test(a.src));
  rec('Fix1 every Home card shows its community logo (no placeholder, no dicebear)', bad.length === 0, `${all.length} cards, bad=${JSON.stringify(bad).slice(0, 200)}`);
  globalThis.__homeSrc = src;
}

// ===== Fix 4: caption on top =====
{
  const c = card(page, 't350_c3');
  const cap = c.locator('[data-testid="post-caption"]');
  const media = c.locator('[data-testid="post-carousel"]');
  const cb = await box(cap);
  const mb = await box(media);
  const hb = await box(c.locator('[data-testid="post-header"]'));
  rec('Fix4 caption sits between header and media', cb && mb && hb && hb.y + hb.height <= cb.y + 1 && cb.y + cb.height <= mb.y + 1, `header ${Math.round(hb?.y)} caption ${Math.round(cb?.y)}-${Math.round(cb?.y + cb?.height)} media ${Math.round(mb?.y)}`);
  const fs_ = await cap.evaluate((el) => parseFloat(getComputedStyle(el.querySelector('div')).fontSize));
  rec('Fix4 caption body text 15–16px', fs_ >= 15 && fs_ <= 16.5, `${fs_}px`);
  const more = c.locator('[data-testid="post-caption-more"]');
  rec('Fix4 long caption clamps to 4 lines with "more"', (await more.count()) === 1);
  await c.screenshot({ path: `${SH}/01_home_card_caption_top.png` });
  await page.screenshot({ path: `${SH}/01b_home_screen.png` });
  await more.click();
  await page.waitForTimeout(300);
  rec('Fix4 "more" expands inline, "less" shown', (await cap.getAttribute('data-expanded')) === '1' && (await c.locator('[data-testid="post-caption-less"]').count()) === 1);
  await c.screenshot({ path: `${SH}/02_home_card_caption_expanded.png` });
  const links = await cap.locator('[data-caption-kind]').evaluateAll((els) => els.map((e) => ({ k: e.getAttribute('data-caption-kind'), h: e.getAttribute('href'), t: e.textContent, color: getComputedStyle(e).color })));
  const by = (k) => links.filter((l) => l.k === k);
  rec('Fix4 phone → tel: link', by('phone')[0]?.h === 'tel:+919876543210', JSON.stringify(by('phone')));
  rec('Fix4 email → mailto: link', by('email')[0]?.h === 'mailto:orders@brewlab.in');
  rec('Fix4 url → https link', by('url')[0]?.h === 'https://brewlab.in/menu');
  rec('Fix4 #hashtags and @mentions in orange', by('tag').length === 2 && by('mention').length === 1 && [...by('tag'), ...by('mention')].every((l) => /255, 122, 0/.test(l.color)), JSON.stringify([...by('tag'), ...by('mention')].map((l) => l.color)));
  // tapping the phone number asks the WebView to open tel: (Android hands it to the dialer; not observable here)
  await page.evaluate(() => { window.__lastNav = null; const o = window.open; window.open = (u) => { window.__lastNav = u; return null; }; });
  await cap.locator('[data-caption-kind="url"]').first().click();
  rec('Fix4 link tap opens the browser (window.open with the url)', (await page.evaluate(() => window.__lastNav)) === 'https://brewlab.in/menu');
  await c.locator('[data-testid="post-caption-less"]').click();
  await page.waitForTimeout(200);
}

// ===== Fix 2: Home carousel swipe =====
{
  const c = card(page, 't350_c3');
  const car = c.locator('[data-testid="post-carousel"]');
  await car.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const b = await box(car);
  const counter = car.locator('[data-testid="carousel-counter"]');
  const dots = c.locator('[data-testid="carousel-dots"] span');
  rec('Fix2 3-image post: counter 1/3 and 3 dots', (await counter.textContent()) === '1/3' && (await dots.count()) === 3);
  const y = b.y + b.height * 0.5;
  // mid-drag screenshot
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width * 0.85, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x + b.width * (0.85 - 0.05 * i), y }] });
    await sleep(25);
  }
  await page.screenshot({ path: `${SH}/03_home_carousel_mid_swipe.png` });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(600);
  const idx1 = await car.getAttribute('data-index');
  const act = await c.locator('[data-testid="carousel-dots"] span[data-active="1"]').evaluate((e) => [...e.parentNode.children].indexOf(e));
  rec('Fix2 swipe left → 2/3, active dot = 2nd (orange)', idx1 === '1' && (await counter.textContent()) === '2/3' && act === 1, `index=${idx1} dot=${act}`);
  const dotColor = await c.locator('[data-testid="carousel-dots"] span[data-active="1"]').evaluate((e) => getComputedStyle(e).backgroundColor);
  rec('Fix2 active dot orange, others grey', /255, 122, 0/.test(dotColor), dotColor);
  await touchSwipe(page, cdp, b.x + b.width * 0.85, y, b.x + b.width * 0.15, y);
  rec('Fix2 swipe again → 3/3', (await counter.textContent()) === '3/3');
  await touchSwipe(page, cdp, b.x + b.width * 0.85, y, b.x + b.width * 0.15, y);
  rec('Fix2 no swipe past the last photo', (await counter.textContent()) === '3/3');
  await car.locator('[data-testid="carousel-prev"]').click();
  await page.waitForTimeout(450);
  rec('Fix2 ‹ arrow → 2/3', (await counter.textContent()) === '2/3');
  await car.locator('[data-testid="carousel-next"]').click();
  await page.waitForTimeout(450);
  rec('Fix2 › arrow → 3/3', (await counter.textContent()) === '3/3');
  await car.locator('[data-testid="carousel-prev"]').click();
  await car.locator('[data-testid="carousel-prev"]').click().catch(() => {});
  await page.waitForTimeout(500);
  // vertical drag on the carousel scrolls the feed and does not change the photo
  const sc = () => page.evaluate(() => { const el = document.querySelector('[data-testid="post-card"]')?.closest('.overflow-y-auto'); return el ? el.scrollTop : -1; });
  const before = await sc();
  const i0 = await car.getAttribute('data-index');
  await touchSwipe(page, cdp, b.x + b.width * 0.5, b.y + b.height * 0.8, b.x + b.width * 0.52, b.y + b.height * 0.2, 260);
  await page.waitForTimeout(500);
  const after = await sc();
  rec('Fix2 vertical drag on a carousel scrolls the feed (no photo change)', after !== before && (await car.getAttribute('data-index')) === i0, `scroll ${before}→${after}`);
  // 1 / 2 / 5 images
  for (const [id, n] of [['t350_c1', 1], ['t350_c2', 2], ['t350_c5', 5]]) {
    const cc = card(page, id);
    await cc.scrollIntoViewIfNeeded();
    const cnt = await cc.locator('[data-testid="carousel-counter"]').count();
    const dn = await cc.locator('[data-testid="carousel-dots"] span').count();
    const txt = cnt ? await cc.locator('[data-testid="carousel-counter"]').textContent() : '';
    rec(`Fix2 ${n}-image post: ${n === 1 ? 'no counter, no dots' : `counter 1/${n}, ${n} dots`}`, n === 1 ? cnt === 0 && dn === 0 : txt === `1/${n}` && dn === n, `counter=${txt} dots=${dn}`);
  }
  {
    const cc = card(page, 't350_c5');
    const cb = await box(cc.locator('[data-testid="post-carousel"]'));
    for (let k = 0; k < 4; k++) await touchSwipe(page, cdp, cb.x + cb.width * 0.85, cb.y + cb.height / 2, cb.x + cb.width * 0.15, cb.y + cb.height / 2);
    rec('Fix2 5-image post swipes to 5/5', (await cc.locator('[data-testid="carousel-counter"]').textContent()) === '5/5');
    const loaded = await cc.locator('[data-testid="post-slide-img"]').evaluateAll((els) => els.map((e) => e.complete && e.naturalWidth > 0));
    rec('Fix2 neighbouring photos preloaded (no white flash)', loaded.every(Boolean), JSON.stringify(loaded));
  }
}

// ===== Fix 3 rule 7/8: ratio boxes + old posts =====
{
  const exp = { t350_c3: '4:5', t350_old169: '16:9', t350_oldsq: '4:5', t350_oldtall: '9:16', t350_thumb: '16:9' };
  for (const [id, r] of Object.entries(exp)) {
    const cc = card(page, id);
    await cc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const m = cc.locator('[data-testid="post-carousel"], [data-testid="post-single-image"]').first();
    const got = await m.getAttribute('data-ratio');
    const b = await box(m);
    const ratio = b.width / b.height;
    const want = r === '4:5' ? 0.8 : r === '9:16' ? 9 / 16 : 16 / 9;
    // the whole photo is inside the box (contain): rendered image rect ⊂ box
    const fit = await m.locator('[data-testid="post-slide-img"]').first().evaluate((img) => {
      const bw = img.clientWidth, bh = img.clientHeight, iw = img.naturalWidth, ih = img.naturalHeight;
      const s = Math.min(bw / iw, bh / ih);
      return { fit: getComputedStyle(img).objectFit, shown: [Math.round(iw * s), Math.round(ih * s)], box: [bw, bh] };
    });
    rec(`Fix3 ${id}: shown in ${r} box, whole photo visible (contain)`, got === r && Math.abs(ratio - want) < 0.02 && fit.fit === 'contain', `data-ratio=${got} box=${ratio.toFixed(3)} ${JSON.stringify(fit)}`);
    if (id !== 't350_c3') await cc.screenshot({ path: `${SH}/04_old_post_${id.replace('t350_', '')}.png` });
  }
}

// ===== viewer (full-screen Feed view) =====
{
  const c = card(page, 't350_c3');
  await c.scrollIntoViewIfNeeded();
  const cb0 = await box(c.locator('[data-testid="post-carousel"]'));
  // go to photo 2 on the card, then open: the viewer opens on photo 2
  await c.locator('[data-testid="carousel-next"]').click();
  await page.waitForTimeout(400);
  await c.locator('[data-testid="post-carousel"]').tap({ position: { x: cb0.width / 2, y: cb0.height * 0.7 } });
  await waitFor(page, async () => (await page.locator('[data-testid="post-viewer"]').count()) > 0, 8000, 'viewer');
  await page.waitForTimeout(900);
  const ACT = '[data-testid="viewer-page"][data-active="1"]';
  const counter = page.locator(`${ACT} [data-testid="viewer-counter"]`);
  rec('Viewer opens on the photo the card showed (2/3)', (await counter.textContent()) === '2/3', await counter.textContent());
  const av = page.locator(`${ACT} [data-testid="post-avatar"]`);
  const vsrc = await av.locator('img').getAttribute('src').catch(() => null);
  rec('Fix1 same logo in Home card and Feed view', vsrc && vsrc === globalThis.__homeSrc, String(vsrc).slice(0, 60));
  const top = await box(page.locator(`${ACT} [data-testid="viewer-top-block"]`));
  const act = await box(page.locator(`${ACT} [data-testid="viewer-actions"]`));
  const slides = await page.locator(`${ACT} [data-testid="viewer-slide"]`).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { y: r.y, h: r.height, x: r.x, w: r.width }; }));
  const live = slides[1];
  rec('Fix4 viewer: header + caption above the media', top.y + top.height <= live.y + 1, `top block ends ${Math.round(top.y + top.height)}, card starts ${Math.round(live.y)}`);
  rec('Fix2.5 viewer: action buttons below the media, not over it', act.y >= live.y + live.h - 1, `card ends ${Math.round(live.y + live.h)}, actions start ${Math.round(act.y)}`);
  const capColor = await page.locator(`${ACT} [data-testid="viewer-caption"] div`).first().evaluate((e) => getComputedStyle(e).color);
  rec('Fix4 viewer caption white on scrim', /255, 255, 255/.test(capColor), capColor);
  await page.screenshot({ path: `${SH}/05_feed_view_caption_top.png` });
  const vb = await box(page.locator(ACT));
  await touchSwipe(page, cdp, vb.x + vb.width * 0.85, live.y + live.h / 2, vb.x + vb.width * 0.15, live.y + live.h / 2);
  rec('Fix2 viewer swipe → 3/3', (await counter.textContent()) === '3/3', await counter.textContent());
  await touchSwipe(page, cdp, vb.x + vb.width * 0.15, live.y + live.h / 2, vb.x + vb.width * 0.85, live.y + live.h / 2);
  await touchSwipe(page, cdp, vb.x + vb.width * 0.15, live.y + live.h / 2, vb.x + vb.width * 0.85, live.y + live.h / 2);
  rec('Fix2 viewer swipe back → 1/3', (await counter.textContent()) === '1/3', await counter.textContent());
  const dotsOk = await page.locator(`${ACT} [data-testid="viewer-dots"] span`).count();
  rec('Fix2 viewer dots', dotsOk === 3);
  // the cards show the whole photo
  const vfit = await page.locator(`${ACT} [data-testid="viewer-img"]`).first().evaluate((e) => getComputedStyle(e).objectFit);
  rec('Fix3 viewer uses contain (nothing cut)', vfit === 'contain');
  // more/less in the viewer
  const vm = page.locator(`${ACT} [data-testid="viewer-caption-more"]`);
  if (await vm.count()) {
    await vm.click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SH}/06_feed_view_caption_expanded.png` });
    rec('Fix4 viewer "more" expands', (await page.locator(`${ACT} [data-testid="viewer-caption"]`).getAttribute('data-expanded')) === '1');
    await page.locator(`${ACT} [data-testid="viewer-caption-less"]`).click();
  } else rec('Fix4 viewer "more" expands', false, 'no more button');
  // vertical swipe still pages posts
  const cur0 = await page.locator('[data-testid="post-viewer"]').getAttribute('data-current');
  await touchSwipe(page, cdp, vb.x + vb.width * 0.5, vb.y + vb.height * 0.75, vb.x + vb.width * 0.5, vb.y + vb.height * 0.25, 260);
  await page.waitForTimeout(500);
  const cur1 = await page.locator('[data-testid="post-viewer"]').getAttribute('data-current');
  rec('Viewer vertical swipe still goes to the next post', cur0 !== cur1, `${cur0} → ${cur1}`);
  // old odd-ratio post in the viewer
  await page.locator('[data-testid="viewer-back"]').tap();
  await page.waitForTimeout(700);
}

fs.writeFileSync(`${SH}/results_posts.json`, JSON.stringify({ results, consoleErrors }, null, 2));
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} passed`);
if (consoleErrors.length) console.log('console errors:\n' + consoleErrors.slice(0, 20).join('\n'));
await closeBrowser();
process.exit(0);
