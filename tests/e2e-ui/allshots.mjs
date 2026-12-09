
import { newPage, login, closeBrowser, consoleErrors, waitFor, tab } from './lib.mjs';
import fs from 'node:fs';
const OUT = process.env.OUT; fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, n, wait = 500) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${OUT}/${n}.png` }); };
const step = async (page, name, fn) => { try { await fn(); } catch (e) { console.log('ERR', name, e.message.slice(0, 120)); await shot(page, 'err_' + name, 0).catch(() => {}); for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape').catch(() => {}); await page.evaluate(() => window.__bizmunityBack?.()).catch(() => {}); await page.waitForTimeout(300); } } };
const back = async (page) => { const b = page.getByRole('button', { name: 'Back' }).first(); if (await b.count()) { await b.click(); await page.waitForTimeout(500); } };
const scrollMain = (page, y) => page.evaluate((y) => { const els = [...document.querySelectorAll('.overflow-y-auto')].filter((e) => e.offsetParent && e.scrollHeight > e.clientHeight); const el = els[els.length - 1]; if (el) el.scrollBy(0, y); }, y);
const which = process.argv.slice(2); const has = (k) => which.length === 0 || which.includes(k);

// ---- logged-out: splash, login, sign-up steps ----
if (has('auth')) {
  const { page } = await newPage('auth');
  await page.goto('http://127.0.0.1:4173/'); await shot(page, '01_splash', 450);
  await step(page, 'login', async () => {
    await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0, 15000, 'login');
    await shot(page, '02_login', 1000);
    await page.getByRole('button', { name: 'Create new account' }).click(); await shot(page, '03_signup_step1', 900);
    await page.fill('#ca-email', 'newuser_' + Date.now().toString().slice(-6) + '@demo.bizmunity.test');
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(700);
    await page.fill('#ca-dob', '1998-04-12'); await page.getByRole('radio', { name: 'Female', exact: true }).click();
    await shot(page, '04_signup_step2', 600);
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(1300);
    await page.fill('#ca-username', 'bizmunity2'); await page.fill('#ca-password', 'Bizmunity#2026'); await page.fill('#ca-confirm', 'Bizmunity#2026');
    await page.waitForTimeout(2200); await shot(page, '05_signup_step3_taken', 300);
    await page.fill('#ca-username', 'priya_new'); await page.waitForTimeout(2200); await shot(page, '06_signup_step3_ok', 300);
  });
  await page.context().close();
}

const { page } = await newPage('all'); page.setDefaultTimeout(8000);
await login(page, process.env.WHO || 'demo');
if (has('main')) {
  await shot(page, '10_feed', 1200);
  await step(page, 'viewer', async () => {
    const cards = page.locator('[data-testid="post-card"]');
    for (let i = 0; i < 6; i++) { const c = cards.nth(i); if ((await c.locator('[data-testid="multi-image-icon"]').count()) || (await c.locator('img').count()) > 1) { await c.locator('img').last().click({ position: { x: 60, y: 60 }, force: true }); break; } }
    await waitFor(page, async () => (await page.locator('[data-testid="post-viewer"]').count()) > 0, 5000, 'viewer');
    await shot(page, '11_post_viewer', 900);
    await page.locator('[data-testid="post-viewer"]').getByRole('button', { name: 'Comments' }).first().click(); await shot(page, '12_comments', 1000);
    await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(400); await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(500);
  });
  await step(page, 'explore', async () => { await tab(page, 'Explore'); await shot(page, '13_explore', 1200); });
  await step(page, 'communities', async () => { const all = page.getByRole('button', { name: /see all/i }).first(); if (await all.count()) { await all.click(); await shot(page, '14_communities', 1000); } });
  await step(page, 'community', async () => {
    await tab(page, 'Explore'); await page.getByText('Brew & Bean', { exact: false }).first().click(); await shot(page, '15_community', 1400);
    await scrollMain(page, 520); await shot(page, '16_community_posts', 700);
    await page.getByRole('button', { name: 'Community QR Codes' }).first().click(); await shot(page, '17_community_qr', 1000);
    await page.keyboard.press('Escape'); await page.waitForTimeout(600);
    await back(page);
  });
  await step(page, 'rewards', async () => { await tab(page, 'Rewards'); await shot(page, '18_rewards', 1600); await scrollMain(page, 520); await shot(page, '19_rewards_catalog', 700); });
  await step(page, 'commrewards', async () => { await scrollMain(page, -2000); await page.locator('[data-testid="community-points-card"]').first().click(); await shot(page, '20_community_rewards', 1500); await back(page); });
  await step(page, 'profile', async () => { await tab(page, 'Profile'); await shot(page, '21_profile', 1300); });
  await step(page, 'myqr', async () => { await page.getByRole('button', { name: 'My QR code' }).first().click(); await shot(page, '22_my_qr', 1200); await page.keyboard.press('Escape'); await page.waitForTimeout(400); const c = page.getByRole('button', { name: 'Close' }); if (await c.count()) await c.first().click().catch(() => {}); await page.waitForTimeout(400); });
  await step(page, 'settings', async () => { await page.getByRole('button', { name: 'Settings', exact: true }).first().click(); await shot(page, '23_settings', 900); await back(page); });
  await step(page, 'edit', async () => { await page.getByRole('button', { name: 'Edit Profile' }).first().click(); await shot(page, '24_edit_profile', 900); await back(page); });
  await step(page, 'followers', async () => { await page.locator('[data-testid="profile-followers"]').click(); await shot(page, '25_followers', 1000); await back(page); });
}
if (has('msg')) {
  await step(page, 'inbox', async () => {
    await tab(page, 'Feed'); await page.locator('[data-testid="header-dm"]').click(); await shot(page, '30_messages', 1300);
    await page.getByRole('tab', { name: /Requests/ }).click(); await shot(page, '31_requests', 900);
    await page.getByRole('tab', { name: /Primary/ }).click(); await page.waitForTimeout(400);
    await page.locator('[data-testid="chat-row"]').filter({ hasText: 'Rohan' }).first().click(); await shot(page, '32_chat', 1600);
    await back(page);
    const nm = page.getByRole('button', { name: /new message/i }).first(); if (await nm.count()) { await nm.click(); await shot(page, '33_new_message', 1000); await back(page); }
    await back(page);
  });
  await step(page, 'notifs', async () => { const n = page.getByRole('button', { name: /notification/i }).first(); if (await n.count()) { await n.click(); await shot(page, '34_notifications', 1000); await back(page); } });
}
if (has('create')) {
  await step(page, 'createpost', async () => { await tab(page, 'Feed'); await page.locator('[data-testid="story-new-post"]').click(); await page.waitForTimeout(800); const cnc = page.getByText('Create new community'); if (await cnc.count()) { await shot(page, '40_my_communities_sheet', 300); await page.evaluate(() => window.__bizmunityBack?.()); await page.waitForTimeout(400); } });
  await step(page, 'createpost2', async () => {
    await tab(page, 'Explore'); await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(1200);
    await page.getByText('Share an announcement in this circle').first().click(); await page.waitForTimeout(800);
    await page.locator('input[type="file"]').first().setInputFiles(['/home/user/tab/files/bizmunity_redesign/demo_media/' + fs.readdirSync('/home/user/tab/files/bizmunity_redesign/demo_media').filter((f) => /cafe|post|latte|food/i.test(f))[0]].filter(Boolean));
    await page.getByRole('textbox', { name: 'Post text' }).fill('Fresh batch of cold brew is here ☕ #coffee');
    await shot(page, '41_create_post', 2500); await back(page); await back(page);
  });
  await step(page, 'scanner', async () => { await page.getByRole('button', { name: 'Scan QR code' }).click(); await shot(page, '42_scanner', 1500); await page.getByRole('tab', { name: /Code/ }).click(); await shot(page, '43_scanner_code', 600); await page.getByRole('button', { name: 'Close' }).first().click(); await page.waitForTimeout(400); });
}
if (has('owner')) {
  await step(page, 'ownerpost', async () => {
    await tab(page, 'Explore'); await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(1200);
    await page.getByText('Share an announcement in this circle').first().click(); await page.waitForTimeout(900);
    const imgs = ['coffee1.jpg', 'cafe2.jpg', 'croissant1.jpg'].map((f) => '/home/user/tab/files/bizmunity_redesign/demo_media/' + f);
    await page.locator('input[type="file"]').first().setInputFiles(imgs);
    await page.getByRole('textbox', { name: 'Post text' }).fill('Fresh batch of cold brew is here #coffee');
    await shot(page, '41_create_post', 3000); await back(page);
  });
  await step(page, 'admin', async () => {
    if (!(await page.locator('[data-testid="community-screen"]').count())) { await tab(page, 'Explore'); await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(1200); }
    await page.getByRole('button', { name: 'Community Settings' }).first().click(); await page.waitForTimeout(800);
    await shot(page, '44_community_settings', 700);
    await page.getByRole('tab', { name: 'Members', exact: true }).click(); await shot(page, '45_admin_panel', 1500);
    const acts = page.locator('[data-testid="member-actions"]');
    await acts.first().click(); await shot(page, '46_member_actions', 700);
    await page.locator('[data-testid="action-suspend"]').click(); await shot(page, '47_moderation_warning', 900);
    await page.locator('[data-testid="mod-ack"]').click(); await page.locator('[data-testid="mod-reason"]').nth(1).click(); await page.locator('[data-testid="mod-continue"]').click(); await shot(page, '48_moderation_confirm', 800);
  });
}
console.log(consoleErrors.slice(0, 10).join('\n'));
await closeBrowser();
