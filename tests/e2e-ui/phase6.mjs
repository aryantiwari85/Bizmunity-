
// Phase 6 checklist (a–g) for the v3.2 UI redesign, against the seeded EMULATORS only.
import { newPage, login, shot, tab, closeBrowser, consoleErrors, waitFor, URL_ } from './lib.mjs';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const QRCode = require('qrcode');
const OUT = process.env.SHOTS || new URL('./shots/p6/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const R = [];
const rec = (id, name, ok, note = '') => { R.push({ id, name, ok, note }); console.log(`${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${note ? ' — ' + note : ''}`); };
const snap = (page, n) => page.screenshot({ path: `${OUT}/${n}.png` });
const only = process.argv.slice(2);
const want = (k) => only.length === 0 || only.includes(k);
const MEDIA = '/home/user/tab/files/bizmunity_redesign/demo_media/';
const back = async (page) => { const b = page.getByRole('button', { name: 'Back' }).first(); await b.click(); await page.waitForTimeout(450); };

async function fsDocs(path) {
  const r = await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:8080/v1/projects/demo-bizmunity/databases/(default)/documents/${path}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } });
  return (await r.json()).documents || [];
}
const val = (f) => f && (f.stringValue ?? f.integerValue ?? f.booleanValue ?? f.doubleValue);

// c. horizontal overflow: any visible element sticking out past 390px that is not inside a horizontal scroller
async function overflowCheck(page) {
  return page.evaluate(() => {
    const W = window.innerWidth; const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= W + 1) continue;
      let p = el.parentElement, scroller = false;
      while (p) { const s = getComputedStyle(p); if (['auto', 'scroll', 'hidden', 'clip'].includes(s.overflowX) && p.getBoundingClientRect().right <= W + 1) { scroller = true; break; } p = p.parentElement; }
      if (!scroller) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(r.right)}`);
    }
    const docOverflow = document.documentElement.scrollWidth > W + 1;
    return { docOverflow, bad: bad.slice(0, 5) };
  });
}

// d. press feedback: pointer down on an element, read its transform mid-press
async function pressScale(page, loc) {
  const box = await loc.boundingBox(); if (!box) return null;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(140);
  const t = await loc.evaluate((el) => { const cs = getComputedStyle(el); return { scale: cs.scale, transform: cs.transform }; });
  await page.mouse.move(5, 5); await page.mouse.up(); await page.waitForTimeout(250);
  if (t.scale && t.scale !== 'none') return parseFloat(t.scale);
  const mm = /matrix\(([^,]+)/.exec(t.transform || ''); return mm ? parseFloat(mm[1]) : 1;
}

// e. frame sampler (rAF) — proxy for smoothness
async function startFrames(page) { await page.evaluate(() => { window.__f = []; let last = performance.now(); const tick = (t) => { window.__f.push(t - last); last = t; if (window.__fon) requestAnimationFrame(tick); }; window.__fon = true; requestAnimationFrame(tick); }); }
async function stopFrames(page) { return page.evaluate(() => { window.__fon = false; const f = window.__f.slice(2); const avg = f.reduce((a, b) => a + b, 0) / Math.max(1, f.length); return { frames: f.length, avgMs: +avg.toFixed(1), fps: +(1000 / avg).toFixed(1), over33: f.filter((x) => x > 33.4).length, over50: f.filter((x) => x > 50).length, worst: +Math.max(...f).toFixed(1) }; }); }

const { page, ctx } = await newPage('p6'); page.setDefaultTimeout(10000);
const reset = async () => { for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape').catch(() => {}); await page.evaluate(() => window.__bizmunityBack?.()).catch(() => {}); await page.waitForTimeout(250); } };
try {
  // ---------- b. logic ----------
  await login(page, 'demo');
  rec('b', 'login with email + password', true);

  if (want('b')) {
    // like
    try {
      const like = page.locator('[data-testid="like-post"]').first();
      const before = await like.getAttribute('aria-pressed');
      await like.click(); await page.waitForTimeout(900);
      const after = await like.getAttribute('aria-pressed');
      await like.click(); await page.waitForTimeout(900);
      rec('b', 'like / unlike a post (optimistic)', before !== after, `aria-pressed ${before}→${after}→back`);
    } catch (e) { rec('b', 'like / unlike a post', false, e.message.slice(0, 120)); await reset(); }
    // comment
    try {
      await page.getByRole('button', { name: 'Comments' }).first().click(); await page.waitForTimeout(700);
      const txt = 'UI test comment ' + Date.now().toString().slice(-5);
      await page.getByRole('textbox', { name: 'Comment' }).fill(txt);
      await page.getByRole('button', { name: 'Send comment' }).click();
      await waitFor(page, async () => (await page.getByText(txt).count()) > 0, 8000, 'comment');
      await snap(page, 'b_comment');
      rec('b', 'comment on a post', true);
      await page.mouse.click(195, 60); await page.waitForTimeout(600);
      if (await page.getByRole('textbox', { name: 'Comment' }).count()) { await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(500); }
    } catch (e) { rec('b', 'comment on a post', false, e.message.slice(0, 120)); await reset(); await snap(page, 'b_comment_fail'); }
    // post viewer swipe
    try {
      await tab(page, 'Feed');
      const cards = page.locator('[data-testid="post-card"]');
      let opened = false;
      for (let i = 0; i < 6 && !opened; i++) {
        const c = cards.nth(i);
        if ((await c.locator('[data-testid="multi-image-icon"]').count()) === 0 && (await c.locator('img').count()) < 2) continue;
        await c.locator('img').last().click({ position: { x: 60, y: 60 }, force: true }).catch(() => {});
        await page.waitForTimeout(900);
        opened = (await page.locator('[data-testid="post-viewer"]').count()) > 0;
      }
      if (opened) {
        const c1 = await page.locator('[data-testid="viewer-counter"]').innerText().catch(() => '');
        await page.keyboard.press('ArrowRight'); await page.waitForTimeout(600);
        let c2 = await page.locator('[data-testid="viewer-counter"]').innerText().catch(() => '');
        if (c1 === c2) { const nx = page.getByRole('button', { name: /next/i }).first(); if (await nx.count()) { await nx.click(); await page.waitForTimeout(600); c2 = await page.locator('[data-testid="viewer-counter"]').innerText().catch(() => ''); } }
        await snap(page, 'b_viewer');
        rec('b', 'post viewer opens and moves to the next photo', c1 !== c2 || !c1, `counter ${c1} → ${c2}`);
        // v3.4.0: the full-screen viewer closes with its back arrow (same as Android back)
        await page.locator('[data-testid="viewer-back"]').click(); await page.waitForTimeout(500);
      } else rec('b', 'post viewer opens', false, 'no viewer opened');
    } catch (e) { rec('b', 'post viewer', false, e.message.slice(0, 120)); await reset(); }
    // join + follow (Explore)
    await reset();
    if (await page.locator('[data-testid="community-screen"]').count()) await back(page);
    try {
      if (!(await page.locator('[data-testid="community-screen"]').count())) { await tab(page, 'Explore'); await page.getByText('Crumb Bakery', { exact: false }).first().click(); await page.waitForTimeout(1200); }
      const jb = page.locator('[data-testid="join-button"]');
      const l0 = (await jb.innerText()).trim();
      await jb.click(); await page.waitForTimeout(700);
      const leave = page.getByRole('button', { name: /^Leave$/ }); if (await leave.count()) { await leave.first().click(); }
      await waitFor(page, async () => (await jb.innerText()).trim() !== l0, 10000, 'join state change');
      const l1 = (await jb.innerText()).trim();
      await jb.click(); await waitFor(page, async () => (await jb.innerText()).trim() === l0, 10000, 'join back');
      await snap(page, 'b_join');
      rec('b', 'leave and re-join a community (Join pill, confirm dialog)', true, `${l0} → ${l1} → ${l0}`);
      await back(page);
    } catch (e) { rec('b', 'join community', false, e.message.slice(0, 120)); await snap(page, 'b_join_fail'); await reset(); }
    try {
      await tab(page, 'Explore'); await page.waitForTimeout(600);
      const fb = page.locator('[data-testid="explore-screen"]').getByRole('button', { name: /^(Follow|Following)$/ }).first();
      const t0 = (await fb.innerText()).trim(); await fb.click(); await page.waitForTimeout(1500);
      const t1 = (await page.getByRole('button', { name: /^(Follow|Following|Requested)$/ }).first().innerText()).trim();
      rec('b', 'follow a creator', t0 !== t1, `${t0} → ${t1}`);
      if (t1 !== t0) { await page.getByRole('button', { name: /^(Following|Requested)$/ }).first().click(); await page.waitForTimeout(1200); }
    } catch (e) { rec('b', 'follow a creator', false, e.message.slice(0, 120)); await reset(); }
    // DM
    try {
      await tab(page, 'Feed');
      await page.locator('[data-testid="header-dm"]').click(); await page.waitForTimeout(1200);
      await snap(page, 'b_inbox');
      await page.getByText('Rohan', { exact: false }).first().click(); await page.waitForTimeout(1200);
      const txt = 'UI test DM ' + Date.now().toString().slice(-5);
      const box = page.locator('textarea, input[type="text"]').last();
      await box.fill(txt);
      await page.getByRole('button', { name: /send/i }).last().click();
      await waitFor(page, async () => (await page.getByText(txt).count()) > 0, 8000, 'dm');
      await snap(page, 'b_chat');
      rec('b', 'send a DM', true);
      await back(page);
      // requests
      const reqTab = page.getByRole('tab', { name: /Requests/ });
      await reqTab.click(); await page.waitForTimeout(800); await snap(page, 'b_requests');
      const acc = page.getByRole('button', { name: /^Accept/ }).first();
      if (await acc.count()) { await acc.click(); await page.waitForTimeout(2000); await snap(page, 'b_requests_after'); rec('b', 'accept a message request', true); }
      else rec('b', 'accept a message request', false, 'no Accept button');
      await back(page);
    } catch (e) { rec('b', 'DMs / requests', false, e.message.slice(0, 140)); await reset(); await snap(page, 'b_dm_fail'); }
    // create post with photos
    await reset();
    try {
      await tab(page, 'Explore'); await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(1200);
      await page.getByText('Share an announcement in this circle').first().click(); await page.waitForTimeout(1000);
      const files = ['post1.jpg', 'post2.jpg', 'post3.jpg'].map((f) => MEDIA + f).filter((f) => fs.existsSync(f));
      const any = fs.readdirSync(MEDIA).filter((f) => /\.(jpe?g|png)$/i.test(f)).slice(0, 3).map((f) => MEDIA + f);
      await page.locator('input[type="file"]').first().setInputFiles(files.length ? files : any);
      await page.waitForTimeout(2500);
      const n = await page.locator('[data-testid="picked-image"]').count();
      const txt = 'UI test post ' + Date.now().toString().slice(-5);
      await page.getByRole('textbox', { name: 'Post text' }).fill(txt);
      await snap(page, 'b_create_post');
      await waitFor(page, async () => !(await page.locator('[data-testid="publish-post"]').isDisabled()), 20000, 'uploads');
      await page.locator('[data-testid="publish-post"]').click();
      await waitFor(page, async () => (await page.getByText(txt).count()) > 0, 20000, 'post visible after publishing');
      await snap(page, 'b_post_in_feed');
      rec('b', `create a post with ${n} photos`, n >= 2);
    } catch (e) { rec('b', 'create a post with photos', false, e.message.slice(0, 140)); await reset(); await snap(page, 'b_post_fail'); }
    // QR check-in via image upload (html5-qrcode decodes the file)
    try {
      const comms = await fsDocs('communities');
      const bb = comms.find((d) => /Brew/.test(val(d.fields.name)));
      const cid = bb.name.split('/').pop();
      const code = val(bb.fields.checkInSettings?.mapValue?.fields?.checkInCode) || val(bb.fields.checkInCode);
      const payload = JSON.stringify({ type: 'checkin', communityId: cid, checkInCode: code });
      await QRCode.toFile('/tmp/p6_checkin.png', payload, { width: 600, margin: 4 });
      await page.getByRole('button', { name: 'Scan QR code' }).click(); await page.waitForTimeout(1200);
      await snap(page, 'b_scanner');
      const up = page.getByRole('button', { name: /upload/i }).first(); if (await up.count()) { await up.click(); await page.waitForTimeout(500); }
      const fi = page.locator('input[type="file"]').first();
      if (await fi.count()) {
        await fi.setInputFiles('/tmp/p6_checkin.png'); await page.waitForTimeout(4000);
      } else {
        await page.getByRole('button', { name: /manual|code/i }).first().click();
        await page.locator('input, textarea').last().fill(payload);
        await page.getByRole('button', { name: /check|submit|go|verify/i }).last().click(); await page.waitForTimeout(4000);
      }
      await snap(page, 'b_checkin_result');
      const body = await page.locator('body').innerText();
      const ok = /check(ed)?[- ]?in|points|streak|already/i.test(body);
      rec('b', 'QR check-in (QR image upload, decoded by html5-qrcode)', ok, ok ? '' : 'no check-in result text found');
      for (let i = 0; i < 3; i++) { await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(400); }
    } catch (e) { rec('b', 'QR check-in', false, e.message.slice(0, 140)); await reset(); await snap(page, 'b_checkin_fail'); }
    // rewards
    try {
      await tab(page, 'Rewards'); await page.waitForTimeout(1500);
      const ok = (await page.locator('[data-testid="community-points-list"]').count()) > 0;
      await snap(page, 'b_rewards');
      rec('b', 'rewards and medals screen loads with per-community points', ok);
    } catch (e) { rec('b', 'rewards', false, e.message.slice(0, 120)); await reset(); }
  }

  // ---------- c / d on every main screen ----------
  if (want('c') || want('d')) {
    const screens = [
      ['Feed', async () => { await tab(page, 'Feed'); }],
      ['Explore', async () => { await tab(page, 'Explore'); }],
      ['Rewards', async () => { await tab(page, 'Rewards'); }],
      ['Profile', async () => { await tab(page, 'Profile'); }],
      ['Messages', async () => { await tab(page, 'Feed'); await page.locator('[data-testid="header-dm"]').click(); }],
      ['Chat', async () => { await page.getByText('Rohan', { exact: false }).first().click(); }],
      ['Community', async () => { await back(page); await back(page); await tab(page, 'Explore'); await page.getByText('Brew & Bean', { exact: false }).first().click(); }],
      ['Settings', async () => { await back(page); await tab(page, 'Profile'); await page.getByRole('button', { name: 'Settings', exact: true }).first().click(); }],
      ['Edit profile', async () => { await back(page); await page.getByRole('button', { name: 'Edit Profile' }).first().click(); }],
      ['Notifications', async () => { await back(page); await tab(page, 'Feed'); const n = page.getByRole('button', { name: /notification/i }).first(); if (await n.count()) await n.click(); }],
    ];
    const bad = [];
    for (const [name, go] of screens) {
      try { await go(); await page.waitForTimeout(1100); const o = await overflowCheck(page); if (o.docOverflow || o.bad.length) bad.push(`${name}: ${o.bad.join('; ')}`); }
      catch (e) { bad.push(`${name}: could not open (${e.message.slice(0, 60)})`); }
    }
    rec('c', 'no horizontal overflow on 10 main screens at 390px', bad.length === 0, bad.join(' | '));
    // nav overlap: last feed card bottom reachable above the nav
    try {
      await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(400);
      await tab(page, 'Feed');
      const r = await page.evaluate(() => { const sc = document.querySelector('[data-testid="feed-screen"] .overflow-y-auto') || document.querySelector('.overflow-y-auto'); sc.scrollTop = sc.scrollHeight; const cards = document.querySelectorAll('[data-testid="post-card"]'); const last = cards[cards.length - 1]; const nav = document.querySelector('nav[aria-label="Main"]'); return { cardBottom: last?.getBoundingClientRect().bottom, navTop: nav?.getBoundingClientRect().top }; });
      await page.waitForTimeout(300);
      rec('c', 'last feed card scrolls fully above the floating nav', r.cardBottom <= r.navTop + 1, JSON.stringify(r));
    } catch (e) { rec('c', 'nav overlap', false, e.message.slice(0, 100)); }

    // d. press feedback on representative elements
    const targets = [
      ['primary button (Join in Explore)', async () => { await tab(page, 'Explore'); return page.locator('button[aria-pressed]').first(); }],
      ['chip (Explore filter)', async () => page.locator('[data-testid="explore-screen"] [role="tablist"] button').first()],
      ['nav tab', async () => page.locator('nav[aria-label="Main"] [role="tab"]').nth(1)],
      ['icon button (feed header DM)', async () => { await tab(page, 'Feed'); return page.locator('[data-testid="header-dm"]'); }],
      ['list row (community row)', async () => { await tab(page, 'Explore'); return page.locator('.press-soft').first(); }],
    ];
    const scales = [];
    for (const [name, get] of targets) {
      try { const loc = await get(); const s = await pressScale(page, loc); scales.push(`${name}: ${s?.toFixed(3)}`); }
      catch (e) { scales.push(`${name}: err ${e.message.slice(0, 40)}`); }
    }
    const allPressed = scales.every((s) => { const v = parseFloat(s.split(': ')[1]); return v < 0.995; });
    rec('d', 'press-scale feedback on buttons, chips, tabs, icon buttons, rows', allPressed, scales.join(' | '));
  }

  // ---------- e. 4x CPU throttle frame sampling ----------
  if (want('e')) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const runs = {};
    await tab(page, 'Feed'); await page.waitForTimeout(800);
    await startFrames(page);
    for (const t of ['Explore', 'Rewards', 'Profile', 'Feed']) { await page.locator('nav[aria-label="Main"]').getByRole('tab', { name: t }).click(); await page.waitForTimeout(450); }
    runs['tab switches (nav pill slide + crossfade)'] = await stopFrames(page);
    await startFrames(page);
    await page.mouse.move(195, 500); for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 220); await page.waitForTimeout(60); }
    runs['feed scroll'] = await stopFrames(page);
    await page.evaluate(() => { const sc = document.querySelector('.overflow-y-auto'); if (sc) sc.scrollTop = 0; });
    await page.waitForTimeout(400);
    await startFrames(page);
    await page.getByRole('button', { name: 'Comments' }).first().click(); await page.waitForTimeout(700);
    await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(600);
    runs['comments sheet open/close'] = await stopFrames(page);
    await startFrames(page);
    await page.locator('[data-testid="header-dm"]').click(); await page.waitForTimeout(700);
    await back(page); await page.waitForTimeout(500);
    runs['screen push/pop (Messages)'] = await stopFrames(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const worst = Object.values(runs).reduce((a, r) => Math.min(a, r.fps), 99);
    rec('e', 'frame pacing under 4x CPU throttle (Chromium proxy, NOT a real phone)', worst >= 45, JSON.stringify(runs));
    fs.writeFileSync(OUT + '/perf.json', JSON.stringify(runs, null, 2));
  }

  // ---------- g. back navigation ----------
  if (want('g')) {
    const steps = [];
    const where = async () => page.evaluate(() => {
      const t = (s) => !!document.querySelector(s);
      if (t('[data-testid="post-viewer"]')) return 'viewer';
      if (t('[data-testid="comments-title"]')) return 'comments';
      if (t('[data-testid="feed-screen"]')) return 'feed';
      if (t('[data-testid="explore-screen"]')) return 'explore';
      if (t('[data-testid="community-screen"]')) return 'community';
      if (t('[data-testid="profile-screen"]')) return 'profile';
      return document.querySelector('h1')?.textContent?.trim() || '?';
    });
    await tab(page, 'Explore');
    await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(800);
    steps.push(['open community', await where()]);
    await page.locator('[data-testid="open-members"]').click(); await page.waitForTimeout(700);
    await page.evaluate(() => window.__bizmunityBack()); await page.waitForTimeout(700);
    steps.push(['back closes members sheet? (sheet is local state; app back goes to main)', await where()]);
    if ((await where()) === 'community') { await page.evaluate(() => window.__bizmunityBack()); await page.waitForTimeout(700); }
    steps.push(['android back from community', await where()]);
    await page.evaluate(() => window.__bizmunityBack()); await page.waitForTimeout(700);
    steps.push(['android back on Explore tab → Feed', await where()]);
    await page.getByRole('button', { name: 'Comments' }).first().click(); await page.waitForTimeout(700);
    steps.push(['open comments', await where()]);
    await page.evaluate(() => window.__bizmunityBack()); await page.waitForTimeout(700);
    steps.push(['android back closes comments', await where()]);
    await page.locator('[data-testid="header-dm"]').click(); await page.waitForTimeout(800);
    await page.getByText('Rohan', { exact: false }).first().click(); await page.waitForTimeout(800);
    await page.evaluate(() => window.__bizmunityBack()); await page.waitForTimeout(700);
    const afterChat = await page.getByRole('tab', { name: /Primary/ }).count();
    steps.push(['android back from chat → inbox', afterChat ? 'inbox' : await where()]);
    await page.evaluate(() => window.__bizmunityBack()); await page.waitForTimeout(700);
    steps.push(['android back from inbox → feed', await where()]);
    const ok = steps.find((s) => s[0] === 'open community')[1] === 'community' && steps.find((s) => s[0].startsWith('android back on Explore'))[1] === 'feed' && steps.find((s) => s[0] === 'android back closes comments')[1] === 'feed' && steps.find((s) => s[0].includes('chat →'))[1] === 'inbox' && steps.find((s) => s[0].includes('inbox →'))[1] === 'feed';
    rec('g', 'Android back (same handler the native backButton listener calls) + on-screen back', ok, steps.map((s) => `${s[0]}: ${s[1]}`).join(' | '));
  }
} catch (e) { console.log('FATAL', e.stack); await snap(page, 'fatal'); }

// ---------- f. reduced motion ----------
if (want('f')) {
  const { page: rp } = await newPage('p6-rm', { reducedMotion: 'reduce' });
  try {
    await login(rp, 'demo');
    await rp.locator('[data-testid="header-dm"]').click();
    const samples = [];
    for (let i = 0; i < 6; i++) { await rp.waitForTimeout(35); samples.push(await rp.evaluate(() => { const els = [...document.querySelectorAll('div.absolute.inset-0.flex.flex-col')]; return els.map((e) => getComputedStyle(e).transform).join(','); })); }
    const moved = samples.some((s) => /matrix\(1, 0, 0, 1, [1-9]/.test(s) || /matrix\(1, 0, 0, 1, -[1-9]/.test(s));
    await rp.waitForTimeout(600);
    await rp.getByRole('button', { name: 'Back' }).first().click(); await rp.waitForTimeout(600);
    await rp.getByRole('button', { name: 'Comments' }).first().click();
    const sheetT = []; for (let i = 0; i < 5; i++) { await rp.waitForTimeout(40); sheetT.push(await rp.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return d ? getComputedStyle(d).transform : 'none'; })); }
    const sheetMoved = sheetT.some((s) => /matrix\(1, 0, 0, 1, 0, [1-9]/.test(s));
    rec('f', 'prefers-reduced-motion: screen push and bottom sheet use fades, no slide', !moved && !sheetMoved, `screen transforms: ${[...new Set(samples)].slice(0, 3).join(' / ')} | sheet: ${[...new Set(sheetT)].join(' / ')}`);
  } catch (e) { rec('f', 'reduced motion', false, e.message.slice(0, 120)); }
}

// ---------- b. typing: every text field keeps focus and every character while typing slowly ----------
if (want('type')) {
  const { page: tp } = await newPage('p6-type'); tp.setDefaultTimeout(10000);
  const res = [];
  const typeCheck = async (label, loc, text) => { await loc.click(); await loc.fill(''); await loc.type(text, { delay: 55 }); await tp.waitForTimeout(250); const v = await loc.inputValue(); res.push(`${label}: ${v === text ? 'ok' : 'GOT ' + JSON.stringify(v)}`); return v === text; };
  let ok = true;
  try {
    await tp.goto(URL_); await tp.waitForSelector('[data-testid="login-screen"]', { timeout: 20000 });
    ok = (await typeCheck('login identifier', tp.locator('#login-identifier'), 'x')) && ok;
    ok = (await typeCheck('login identifier (full)', tp.locator('#login-identifier'), 'demo@demo.bizmunity.test')) && ok;
    ok = (await typeCheck('login password', tp.locator('#login-password'), 'Demo#2026pass')) && ok;
    await tp.getByRole('button', { name: 'Create new account' }).click(); await tp.waitForTimeout(800);
    ok = (await typeCheck('sign-up email', tp.locator('#ca-email'), 'a.b@demo.bizmunity.test')) && ok;
    await tp.getByRole('button', { name: 'Next', exact: true }).click(); await tp.waitForTimeout(900);
    await tp.fill('#ca-dob', '1998-04-12'); await tp.getByRole('radio', { name: 'Female', exact: true }).click();
    await tp.getByRole('button', { name: 'Next', exact: true }).click(); await tp.waitForTimeout(900);
    ok = (await typeCheck('sign-up username (live check + error on 1-2 chars)', tp.locator('#ca-username'), 'meera_new')) && ok;
    ok = (await typeCheck('sign-up password (strength bar)', tp.locator('#ca-password'), 'Bizmunity#2026')) && ok;
    await tp.goto(URL_); await login(tp, 'demo');
    await tab(tp, 'Explore'); ok = (await typeCheck('explore search', tp.locator('[data-testid="explore-screen"] input').first(), 'brew bean')) && ok;
    await tab(tp, 'Feed'); await tp.getByRole('button', { name: 'Comments' }).first().click(); await tp.waitForTimeout(700);
    ok = (await typeCheck('comment field', tp.getByRole('textbox', { name: 'Comment' }), 'Lovely place')) && ok;
    await tp.keyboard.press('Escape'); await tp.evaluate(() => window.__bizmunityBack?.()); await tp.waitForTimeout(500);
    await tp.locator('[data-testid="header-dm"]').click(); await tp.waitForTimeout(1000);
    await tp.locator('[data-testid="chat-row"]').filter({ hasText: 'Rohan' }).first().click(); await tp.waitForTimeout(1200);
    ok = (await typeCheck('chat composer', tp.locator('textarea, input[type="text"]').last(), 'See you at 6')) && ok;
    rec('b', 'typing slowly keeps focus and every character (login, sign-up, search, comment, chat)', ok, res.join(' | '));
  } catch (e) { rec('b', 'typing check', false, (res.join(' | ') + ' ' + e.message).slice(0, 600)); await tp.screenshot({ path: `${OUT}/b_type_fail.png` }); }
}

// ---------- b. moderation (as the community owner) ----------
if (want('mod')) {
  const { page: op } = await newPage('p6-owner'); op.setDefaultTimeout(10000);
  try {
    await login(op, 'rohan');
    await tab(op, 'Explore'); await op.getByText('Brew & Bean', { exact: false }).first().click(); await op.waitForTimeout(1200);
    await op.getByRole('button', { name: 'Community Settings' }).first().click(); await op.waitForTimeout(800);
    await op.getByRole('tab', { name: 'Members', exact: true }).click(); await op.waitForTimeout(1500);
    const logs0 = await op.locator('[data-testid="log-row"]').count();
    const row = op.locator('[data-testid="member-row"]').filter({ has: op.locator('[data-testid="member-actions"]') }).last();
    const who = (await row.innerText()).split('\n')[0];
    await row.locator('[data-testid="member-actions"]').click(); await op.waitForTimeout(600);
    await op.locator('[data-testid="action-suspend"]').click(); await op.waitForTimeout(700);
    await op.locator('[data-testid="mod-ack"]').click(); await op.waitForTimeout(400);
    await op.locator('[data-testid="mod-reason"]').nth(1).click(); await op.locator('[data-testid="mod-continue"]').click(); await op.waitForTimeout(500);
    await op.locator('[data-testid="mod-submit"]').click();
    await waitFor(op, async () => (await op.locator('[data-testid="moderation-flow"]').count()) === 0, 15000, 'flow closes');
    await op.waitForTimeout(2500);
    const logs1 = await op.locator('[data-testid="log-row"]').count();
    await op.screenshot({ path: `${OUT}/b_moderation_after.png` });
    rec('b', 'moderation: owner suspends a member through the new flow', logs1 > logs0, `member "${who}", moderation log rows ${logs0} → ${logs1}`);
  } catch (e) { rec('b', 'moderation flow', false, e.message.slice(0, 140)); await op.screenshot({ path: `${OUT}/b_moderation_fail.png` }); }
}

console.log('\nconsole errors:', consoleErrors.slice(0, 15).join('\n'));
fs.writeFileSync(OUT + '/results.json', JSON.stringify({ results: R, consoleErrors: consoleErrors.slice(0, 40) }, null, 2));
await closeBrowser();
