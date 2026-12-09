
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const EXE = '/home/user/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const OUT = '/home/user/tab/files/bizmunity_redesign/work/rec/';
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = 'Demo#2026pass';
const URL_ = 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox'] });

async function screencast(ctx, page, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => {
    const n = String(frames.length).padStart(5, '0');
    fs.writeFileSync(`${dir}/${n}.jpg`, Buffer.from(f.data, 'base64'));
    frames.push({ file: `${n}.jpg`, t: f.metadata.timestamp });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch {}
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: 780, maxHeight: 1688, everyNthFrame: 1 });
  return async () => { try { await cdp.send('Page.stopScreencast'); } catch {} fs.writeFileSync(`${dir}/frames.json`, JSON.stringify(frames)); };
}
const marks = {};
async function mk(ctxStart, name) { marks[name] = (Date.now() - ctxStart) / 1000; }
async function drag(page, x1, y1, x2, y2, steps = 14, ms = 220) {
  await page.mouse.move(x1, y1); await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps); await page.waitForTimeout(ms / steps); }
  await page.mouse.up();
}
// ---- part A: logged in ----
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, });
  const t0 = Date.now();
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  await page.goto(URL_);
  await page.waitForSelector('[data-testid="login-screen"]', { timeout: 20000 });
  await page.fill('#login-identifier', 'demo@demo.bizmunity.test'); await page.fill('#login-password', PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForSelector('[data-testid="header-dm"]', { timeout: 20000 }); await page.waitForTimeout(2200);
  const stopA = await screencast(ctx, page, OUT + 'a');
  await page.waitForTimeout(300);
  await mk(t0, 'start');
  const nav = page.locator('nav[aria-label="Main"]');
  for (const t of ['Explore', 'Rewards', 'Profile', 'Feed']) { await nav.getByRole('tab', { name: t }).click(); await page.waitForTimeout(t === 'Rewards' ? 1300 : 800); }
  await mk(t0, 'nav_done');
  // like pop
  const like = page.locator('[data-testid="like-post"]').first();
  await like.click(); await page.waitForTimeout(900); await like.click(); await page.waitForTimeout(500);
  // double tap big heart on a photo
  const card = page.locator('[data-testid="post-card"]').first();
  const img = card.locator('img').last(); const bb = await img.boundingBox();
  if (bb) { await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.waitForTimeout(90); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.waitForTimeout(1300); }
  await mk(t0, 'like_done');
  // viewer
  const cards = page.locator('[data-testid="post-card"]');
  for (let i = 0; i < 6; i++) { const c = cards.nth(i); if ((await c.locator('[data-testid="multi-image-icon"]').count())) { await c.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await c.locator('img').last().click({ position: { x: 60, y: 60 }, force: true }); break; } }
  await page.waitForTimeout(1100);
  await drag(page, 320, 380, 70, 380); await page.waitForTimeout(800);
  await drag(page, 320, 380, 70, 380); await page.waitForTimeout(800);
  await drag(page, 70, 380, 330, 380); await page.waitForTimeout(800);
  await mk(t0, 'viewer_done');
  // comments sheet from viewer, drag to dismiss
  await page.locator('[data-testid="post-viewer"]').getByRole('button', { name: 'Comments' }).first().click(); await page.waitForTimeout(1300);
  const h = await page.locator('[role="dialog"] .cursor-grab').last().boundingBox();
  if (h) { await drag(page, h.x + h.width / 2, h.y + 8, h.x + h.width / 2, h.y + 560, 10, 180); } else { await page.keyboard.press('Escape'); }
  await page.waitForTimeout(800);
  if (await page.locator('[role="dialog"] .cursor-grab').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
  await page.getByRole('button', { name: 'Close' }).first().click(); await page.waitForTimeout(700);
  await mk(t0, 'sheet_done');
  // community page
  await nav.getByRole('tab', { name: 'Explore' }).click(); await page.waitForTimeout(800);
  await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(2200);
  await page.getByRole('tab', { name: 'Offers', exact: true }).click(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Back' }).first().click(); await page.waitForTimeout(800);
  await mk(t0, 'community_done');
  // messages + chat
  await nav.getByRole('tab', { name: 'Feed' }).click(); await page.waitForTimeout(600);
  await page.locator('[data-testid="header-dm"]').click(); await page.waitForTimeout(1300);
  await page.getByRole('tab', { name: /Requests/ }).click(); await page.waitForTimeout(900);
  await page.getByRole('tab', { name: /Primary/ }).click(); await page.waitForTimeout(600);
  await page.locator('[data-testid="chat-row"]').filter({ hasText: 'Rohan' }).first().click(); await page.waitForTimeout(1500);
  const box = page.locator('textarea, input[type="text"]').last(); await box.click(); await box.type('See you at 6!', { delay: 45 });
  await page.getByRole('button', { name: /send/i }).last().click(); await page.waitForTimeout(1300);
  await mk(t0, 'end');
  await stopA();
  await ctx.close();
  fs.writeFileSync(OUT + 'marks_a.json', JSON.stringify(marks));
}
// ---- part B: sign-up steps ----
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, });
  const t0 = Date.now(); const m2 = {};
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  await page.goto(URL_); await page.waitForSelector('[data-testid="login-screen"]', { timeout: 20000 }); await page.waitForTimeout(800);
  const stopB = await screencast(ctx, page, OUT + 'b');
  await page.waitForTimeout(300);
  m2.start = (Date.now() - t0) / 1000;
  await page.getByRole('button', { name: 'Create new account' }).click(); await page.waitForTimeout(900);
  await page.locator('#ca-email').type('meera.new@demo.bizmunity.test', { delay: 20 }); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(900);
  await page.fill('#ca-dob', '1998-04-12'); await page.waitForTimeout(300);
  await page.getByRole('radio', { name: 'Female', exact: true }).click(); await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(900);
  await page.locator('#ca-username').type('bizmunity2', { delay: 40 }); await page.waitForTimeout(1600);
  await page.fill('#ca-username', ''); await page.locator('#ca-username').type('meera_new', { delay: 40 }); await page.waitForTimeout(1400);
  await page.locator('#ca-password').type('Bizmunity#2026', { delay: 25 }); await page.waitForTimeout(500);
  await page.locator('#ca-confirm').type('Bizmunity#2026', { delay: 15 }); await page.waitForTimeout(900);
  m2.end = (Date.now() - t0) / 1000;
  await stopB();
  await ctx.close();
  fs.writeFileSync(OUT + 'marks_b.json', JSON.stringify(m2));
}
await browser.close();
console.log(JSON.stringify(marks));
