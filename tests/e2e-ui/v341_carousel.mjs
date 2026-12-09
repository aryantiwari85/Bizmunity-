// v3.4.1 e2e: cover-flow carousel inside the full-screen post viewer (emulators, project demo-bizmunity).
// Serve an emulator build (VITE_USE_EMULATORS=true) on PORT_, then: node tests/e2e-ui/v341_carousel.mjs  (360x800 + 412x915)
// RECORD_DIR=/path also records the 412x915 carousel swiping as screencast frames.
import fs from 'node:fs';
const lib = await import('./lib.mjs');
const { newPage, waitFor, closeBrowser, consoleErrors } = lib;
const PORT = process.env.PORT_ || '4195';
const BASE = `http://127.0.0.1:${PORT}/`;
const SH = process.env.SHOTS_DIR || '/tmp/v341_shots';
fs.mkdirSync(SH, { recursive: true });
const results = [];
const rec = (vp, name, ok, note = '') => {
  results.push({ vp, name, ok: !!ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + `[${vp}] ` + name + (note ? ' — ' + note : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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


const ACT = '[data-testid="viewer-page"][data-active="1"]';
async function touchHold(cdp, x0, y0, x1, y1, ms = 300, steps = 14) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t }] });
    await sleep(ms / steps);
  }
}
async function tapAt(cdp, x, y) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const state = (page) =>
  page.evaluate((ACT) => {
    const pg = document.querySelector(ACT);
    const vw = window.innerWidth;
    const slides = [...pg.querySelectorAll('[data-testid="viewer-slide"]')].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { l: r.left, r: r.right, w: r.width, h: r.height, t: el.style.transform, o: Number(cs.opacity), radius: cs.borderTopLeftRadius, wpx: el.offsetWidth };
    });
    const dots = [...pg.querySelectorAll('[data-testid="viewer-dots"] span')].map((d) => getComputedStyle(d).backgroundColor);
    const active = dots.findIndex((c) => c.includes('255, 122, 0'));
    const cnt = pg.querySelector('[data-testid="viewer-counter"]')?.textContent;
    const prev = !!pg.querySelector('[data-testid="viewer-arrow-prev"]');
    const next = !!pg.querySelector('[data-testid="viewer-arrow-next"]');
    const dotsTop = pg.querySelector('[data-testid="viewer-dots"]')?.getBoundingClientRect().top;
    return { vw, slides, active, cnt, prev, next, dotsTop, kind: pg.getAttribute('data-kind'), cf: !!pg.querySelector('[data-carousel="coverflow"]') };
  }, ACT);
const centred = (st) => st.slides.findIndex((s) => Math.abs((s.l + s.r) / 2 - st.vw / 2) < 3);

async function runViewport(vp, recordDir) {
  const [w, h] = vp.split('x').map(Number);
  const { ctx, page } = await newPage(`v341-${vp}`, { ctx: { viewport: { width: w, height: h }, hasTouch: true, isMobile: true } });
  page.setDefaultTimeout(10000);
  const cdp = await ctx.newCDPSession(page);
  try {
    await open(page);
    const cards = await page.$$eval('[data-testid="post-card"]', (els) => els.filter((e) => e.querySelector('[data-testid="carousel-counter"]')).map((e) => [e.getAttribute('data-post-id'), e.querySelector('[data-testid="carousel-counter"]').textContent]));
    const [cid, ctext] = cards.sort((a, b) => Number(b[1].split('/')[1]) - Number(a[1].split('/')[1]))[0];
    const N = Number(ctext.split('/')[1]);
    await openFromFeed(page, cid);
    let st = await state(page);
    rec(vp, `carousel post (${N} slides) opens in cover-flow mode, 1/${N}`, st.cf && st.kind === 'carousel' && st.cnt === `1/${N}`, st.cnt);
    const c0 = st.slides[0];
    rec(vp, 'active card is 84% of the width, 28px radius, centred, flat', Math.abs(c0.wpx - Math.round(w * 0.84)) <= 1 && c0.radius === '28px' && centred(st) === 0 && c0.t === 'none' && c0.o === 1, `${c0.wpx}px ${c0.radius} ${c0.t}`);
    const n1 = st.slides[1];
    rec(vp, 'right neighbour peeks at the edge (tilted -25deg, 90%, opacity 0.55); no left neighbour on slide 1', n1.l < w && n1.l > w - w * 0.09 && /rotateY\(-25deg\) scale\(0\.9\)/.test(n1.t) && Math.abs(n1.o - 0.55) < 0.01, `peek ${(w - n1.l).toFixed(1)}px ${n1.t}`);
    rec(vp, 'arrows: only › on the first slide; orange active dot #1 below the card', !st.prev && st.next && st.active === 0 && st.dotsTop > c0.h, `${st.prev}/${st.next} dot ${st.active}`);
    if (!recordDir) await page.screenshot({ path: `${SH}/${vp}_carousel_settled_slide1.png` });

    // mid-drag: 40% of the card to the left, held
    const cy = Math.round(c0.h / 2 + (await page.locator(`${ACT} [data-testid="viewer-slide"]`).first().boundingBox()).y);
    const cardW = c0.wpx;
    await touchHold(cdp, w * 0.75, cy, w * 0.75 - cardW * 0.4, cy + 6, 320);
    await page.waitForTimeout(80);
    const mid = await state(page);
    if (!recordDir) await page.screenshot({ path: `${SH}/${vp}_carousel_mid_drag.png` });
    rec(vp, 'mid-drag: both cards tilt in 3D, shrink and fade (live, every frame)', /rotateY\(\d/.test(mid.slides[0].t) && /rotateY\(-\d/.test(mid.slides[1].t) && mid.slides[0].o < 1 && mid.slides[1].o < 1, `${mid.slides[0].t} | ${mid.slides[1].t}`);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(600);
    st = await state(page);
    rec(vp, 'release past 35% commits to slide 2: centred, counter 2/N, dot 2, both arrows', centred(st) === 1 && st.cnt === `2/${N}` && st.active === 1 && st.prev && st.next === N > 2, `${st.cnt} dot ${st.active} centred ${centred(st)}`);
    if (!recordDir) await page.screenshot({ path: `${SH}/${vp}_carousel_settled_slide2.png` });
    rec(vp, 'left neighbour peeks too when in the middle', st.slides[0].r > 0 && st.slides[0].r < w * 0.09 && /rotateY\(25deg\)/.test(st.slides[0].t), `${st.slides[0].r.toFixed(1)}px`);

    // slow short drag (25%) springs back
    await touchHold(cdp, w * 0.7, cy, w * 0.7 - cardW * 0.25, cy, 900, 20);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(600);
    st = await state(page);
    rec(vp, 'a slow drag under 35% springs back to the same slide', st.cnt === `2/${N}` && centred(st) === 1, st.cnt);
    // slow drag past 35% commits
    await touchHold(cdp, w * 0.2, cy, w * 0.2 + cardW * 0.4, cy, 900, 20);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(600);
    st = await state(page);
    rec(vp, 'a slow drag past 35% commits (back to slide 1)', st.cnt === `1/${N}` && centred(st) === 0, st.cnt);
    // a long fast fling moves ONE slide only (snap-stop: always)
    await touchHold(cdp, w * 0.95, cy, w * 0.02, cy, 90, 6);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(600);
    st = await state(page);
    rec(vp, 'a long fast fling moves exactly one slide (never skips)', st.cnt === `2/${N}` && centred(st) === 1, st.cnt);

    // arrows stay in sync with dots + counter
    let okArrows = true;
    let notes = [];
    for (let k = 2; k < N; k++) {
      await page.locator(`${ACT} [data-testid="viewer-arrow-next"]`).tap();
      await waitFor(page, async () => (await state(page)).cnt === `${k + 1}/${N}`, 3000, 'next slide').catch(() => {});
      await page.waitForTimeout(450);
      st = await state(page);
      okArrows &&= st.cnt === `${k + 1}/${N}` && st.active === k && centred(st) === k;
      notes.push(st.cnt);
    }
    rec(vp, 'last slide: only ‹ shows; › hidden', st.prev && !st.next, `${st.prev}/${st.next}`);
    for (let k = N - 2; k >= 0; k--) {
      await page.locator(`${ACT} [data-testid="viewer-arrow-prev"]`).tap();
      await waitFor(page, async () => (await state(page)).cnt === `${k + 1}/${N}`, 3000, 'previous slide').catch(() => {});
      await page.waitForTimeout(450);
      st = await state(page);
      okArrows &&= st.cnt === `${k + 1}/${N}` && st.active === k && centred(st) === k;
      notes.push(st.cnt);
    }
    rec(vp, 'tapping › / ‹ animates slide by slide; counter, orange dot and centred card stay in sync', okArrows && !st.prev && st.next, notes.join(' '));
    // mid-animation after an arrow tap the cards are tilted (same 3D motion)
    await page.locator(`${ACT} [data-testid="viewer-arrow-next"]`).tap();
    await page.waitForTimeout(110);
    const anim = await state(page);
    rec(vp, 'arrow tap uses the same 3D motion (tilted mid-animation)', /rotateY/.test(anim.slides[0].t) && /rotateY/.test(anim.slides[1].t), anim.slides[1].t);
    await page.waitForTimeout(500);

    // vertical swipe on the card changes post; coming back keeps the slide (restored without animation)
    const before = await viewerCur(page);
    await touchSwipe(page, cdp, w / 2 + 8, cy + 120, w / 2 - 10, cy - 220);
    const after = await viewerCur(page);
    rec(vp, 'vertical swipe ON the carousel card changes post (axis lock kept)', after && after !== before, `${before} -> ${after}`);
    await touchSwipe(page, cdp, w / 2, cy - 200, w / 2, cy + 220);
    st = await state(page);
    rec(vp, 'swiping back: same post, slide 2 restored centred', (await viewerCur(page)) === before && st.cnt === `2/${N}` && centred(st) === 1, st.cnt);

    // double-tap like on the card
    const like = page.locator(`${ACT} [data-testid="viewer-like"]`);
    const wasLiked = (await like.getAttribute('aria-pressed')) === 'true';
    if (wasLiked) { await like.tap(); await page.waitForTimeout(900); }
    await tapAt(cdp, w / 2, cy);
    await sleep(120);
    await tapAt(cdp, w / 2, cy);
    await page.waitForTimeout(250);
    const burst = await page.locator('[data-testid="viewer-heart-burst"]').count();
    await page.waitForTimeout(700);
    rec(vp, 'double-tap on a card likes the post (heart burst)', burst > 0 && (await like.getAttribute('aria-pressed')) === 'true', `burst ${burst}`);
    if (!wasLiked) { await like.tap(); await page.waitForTimeout(900); }

    // single-image + text posts are unchanged (no arrows/dots)
    const kinds = await page.$$eval('[data-testid="viewer-page"]', (els) => els.map((e) => [e.getAttribute('data-kind'), !!e.querySelector('[data-testid^="viewer-arrow"]'), !!e.querySelector('[data-testid="viewer-dots"]'), !!e.querySelector('[data-carousel]')]));
    rec(vp, 'single-image / text pages around it: no arrows, no dots, no cover-flow', kinds.filter((k) => k[0] !== 'carousel').every((k) => !k[1] && !k[2] && !k[3]), JSON.stringify(kinds));

    // reduced motion: plain slide, no rotate/scale
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(300);
    await touchHold(cdp, w * 0.75, cy, w * 0.75 - cardW * 0.3, cy, 300);
    await page.waitForTimeout(80);
    const rm = await state(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(600);
    rec(vp, 'prefers-reduced-motion: cards slide flat (no rotate / scale / fade)', rm.slides.every((s) => s.t === 'none' && s.o === 1) && centred(rm) === -1, rm.slides.map((s) => s.t).join(','));
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    if (recordDir) {
      // a short clip of the carousel swiping
      await page.locator('[data-testid="viewer-back"]').tap();
      await page.waitForTimeout(700);
      fs.mkdirSync(recordDir, { recursive: true });
      const frames = [];
      cdp.on('Page.screencastFrame', async (f) => {
        const n = String(frames.length).padStart(5, '0');
        fs.writeFileSync(`${recordDir}/${n}.jpg`, Buffer.from(f.data, 'base64'));
        frames.push({ file: `${n}.jpg`, t: f.metadata.timestamp });
        try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch {}
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: w * 2, maxHeight: h * 2, everyNthFrame: 1 });
      await page.waitForTimeout(600);
      await openFromFeed(page, cid);
      await page.waitForTimeout(700);
      const slow = async (x0, x1, ms) => { await touchHold(cdp, x0, cy, x1, cy, ms, Math.round(ms / 16)); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(900); };
      for (let k = 0; k < N - 1; k++) await slow(w * 0.85, w * 0.15, 650);
      for (let k = 0; k < N - 1; k++) { await page.locator(`${ACT} [data-testid="viewer-arrow-prev"]`).tap(); await page.waitForTimeout(800); }
      await slow(w * 0.8, w * 0.6, 700); // short drag springs back
      await page.locator(`${ACT} [data-testid="viewer-arrow-next"]`).tap();
      await page.waitForTimeout(900);
      await touchSwipe(page, cdp, w / 2, cy + 160, w / 2, cy - 240, 320, 20); // vertical: next post
      await page.waitForTimeout(900);
      await touchSwipe(page, cdp, w / 2, cy - 200, w / 2, cy + 240, 320, 20); // back to the carousel, slide kept
      await page.waitForTimeout(1200);
      await cdp.send('Page.stopScreencast');
      fs.writeFileSync(`${recordDir}/frames.json`, JSON.stringify(frames));
    }
  } catch (e) {
    rec(vp, 'run completed without an exception', false, String(e && e.stack || e).slice(0, 400));
  } finally {
    await ctx.close();
  }
}

const REC = process.env.RECORD_DIR;
if (REC) await runViewport('412x915', REC);
else {
  await runViewport('360x800');
  await runViewport('412x915');
}
const errs = consoleErrors.filter((e) => !/favicon/i.test(e.text || e));
rec('all', 'zero console errors / page errors during the run', errs.length === 0, errs.slice(0, 3).map((e) => JSON.stringify(e)).join(' | '));
await closeBrowser();
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} checks passed`);
fs.writeFileSync(`${SH}/v341_results.json`, JSON.stringify(results, null, 2));
process.exit(pass === results.length ? 0 : 1);
