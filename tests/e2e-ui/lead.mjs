
import { newPage, login, shot, tab, closeBrowser, consoleErrors, waitFor } from './lib.mjs';
const which = process.argv.slice(2);
const who = process.env.WHO || 'demo';
const { page } = await newPage('lead');
const P = process.env.PFX || 'l_';
const has = (k) => which.includes(k);
async function back() { const b = page.getByRole('button', { name: 'Back' }).first(); if (await b.count()) { await b.click(); await page.waitForTimeout(500); } }
try {
  if (has('splash')) { await page.goto('http://127.0.0.1:4173/'); await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.SHOTS || new URL('./shots/', import.meta.url).pathname}/${P}splash.png` }); }
  await login(page, who);
  if (has('medal')) {
    const n = await page.evaluate(() => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('bizmunity_medal_') && localStorage.getItem(k) !== 'bronze') { localStorage.setItem(k, 'bronze'); n++; } } return n; });
    console.log('medal keys reset', n);
    await page.reload(); await page.waitForTimeout(4500); await shot(page, P+'medal', 1200);
    await page.mouse.click(20, 400); await page.waitForTimeout(500);
  }
  if (has('feed')) await shot(page, P+'feed');
  if (has('explore')) { await tab(page, 'Explore'); await shot(page, P+'explore', 900); }
  if (has('community')) {
    await tab(page, 'Explore');
    await page.getByText(process.env.COMM || 'Brew & Bean', { exact: false }).first().click();
    await shot(page, P+'community', 1200);
    await page.locator('div.overflow-y-auto').first().evaluate((el) => el.scrollBy(0, 560));
    await shot(page, P+'community2', 700);
    for (const t of ['Offers','About']) { const tt = page.getByRole('tab', { name: t, exact: true }); if (await tt.count()) { await tt.first().click(); await shot(page, P+'community_'+t, 600);} }
    const qr = page.getByRole('button', { name: 'Community QR Codes' }); if (await qr.count()) { await qr.first().click(); await shot(page, P+'community_qr', 900); await page.keyboard.press('Escape'); await page.mouse.click(195, 60); await page.waitForTimeout(500); }
    const st = page.getByRole('button', { name: 'Community Settings' }); if (await st.count()) { await st.first().click(); await shot(page, P+'community_settings', 900); await back(); }
    await back();
  }
  if (has('sheets')) {
    await tab(page, 'Explore');
    await page.getByText('Brew & Bean', { exact: false }).first().click(); await page.waitForTimeout(900);
    await page.locator('[data-testid="open-members"]').click(); await shot(page, P+'members', 900);
    await page.mouse.click(195, 80); await page.waitForTimeout(600);
    await page.locator('[data-testid="share-community"]').click(); await shot(page, P+'share', 900);
    await page.mouse.click(195, 80); await page.waitForTimeout(600);
    await back();
    await tab(page, 'Explore');
    await page.getByText('Founders Circle', { exact: false }).first().click(); await shot(page, P+'private', 1000);
    const ic = page.locator('[data-testid="enter-invite-code"]'); if (await ic.count()) { await ic.click(); await shot(page, P+'invitecode', 900); }
  }
  if (has('rewards')) { await tab(page, 'Rewards'); await shot(page, P+'rewards', 1500); await page.locator('div.overflow-y-auto').first().evaluate((el) => el.scrollBy(0, 700)); await shot(page, P+'rewards2', 700);}
  if (has('profile')) { await tab(page, 'Profile'); await shot(page, P+'profile', 1200); await page.locator('div.overflow-y-auto').first().evaluate((el) => el.scrollBy(0, 500)); await shot(page, P+'profile2', 700); }
  if (has('settings')) { await tab(page, 'Profile'); await page.getByRole('button', { name: 'Settings', exact: true }).first().click(); await shot(page, P+'settings', 900); await back(); }
  if (has('edit')) { await tab(page, 'Profile'); await page.getByRole('button', { name: 'Edit Profile' }).first().click(); await shot(page, P+'editprofile', 900); await back(); }
  if (has('qr')) { await tab(page, 'Profile'); await page.getByRole('button', { name: 'My QR code' }).first().click(); await shot(page, P+'myqr', 1000); await page.keyboard.press('Escape'); }
} catch (e) { console.log('ERR', e.message); await shot(page, P+'error'); }
console.log(consoleErrors.slice(0, 10).join('\n'));
await closeBrowser();
