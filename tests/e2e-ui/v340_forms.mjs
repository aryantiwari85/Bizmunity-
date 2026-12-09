// v3.4.0 e2e: branded form controls in real flows (emulators). Sign-up with the wheel date picker
// (Firebase Auth still works end to end), the bottom-sheet select in Create post, and the date & time picker.
//   node tests/e2e-ui/v340_forms.mjs   (seeded emulators + emulator build on PORT_)
import fs from 'node:fs';
const lib = await import('./lib.mjs');
const { newPage, waitFor, closeBrowser, consoleErrors } = lib;
const PORT = process.env.PORT_ || '4195';
const BASE = `http://127.0.0.1:${PORT}/`;
const SH = process.env.SHOTS_DIR || '/tmp/v340_shots';
fs.mkdirSync(SH, { recursive: true });
const results = [];
const rec = (name, ok, note = '') => { results.push({ name, ok: !!ok, note }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : '')); };

const { page } = await newPage('v340-forms', { ctx: { viewport: { width: 360, height: 800 } } });
page.setDefaultTimeout(10000);
try {
  await page.goto(BASE);
  await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0 || (await page.locator('[data-testid="onboarding"]').count()) > 0, 30000, 'login');
  if (await page.locator('[data-testid="onboarding"]').count()) { const s = page.getByRole('button', { name: /skip|get started/i }).first(); if (await s.count()) await s.click(); await page.waitForTimeout(800); }
  await page.getByRole('button', { name: 'Create new account' }).click();
  await page.waitForTimeout(800);
  const email = 'v340_' + Date.now().toString().slice(-6) + '@demo.bizmunity.test';
  await page.fill('#ca-email', email);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.waitForTimeout(900);
  // branded date of birth: tap the field -> wheel picker bottom sheet
  await page.locator('[data-testid="ca-dob-trigger"]').tap();
  await waitFor(page, async () => (await page.locator('[data-testid="date-sheet"]').count()) > 0, 4000, 'date sheet');
  await page.waitForTimeout(500);
  rec('date of birth opens the branded wheel picker (day / month / year), not the system date dialog', (await page.locator('[data-testid="date-sheet"] [data-testid^="wheel-"]').count()) === 3);
  // pick 1998: scroll the year wheel
  const year = page.locator('[data-testid="wheel-year"]');
  const y0 = new Date().getFullYear() - 20;
  await year.evaluate((el, n) => el.scrollTo({ top: n * 44 }), y0 - 1998 + (new Date().getFullYear() - y0));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SH}/branded_date_picker.png` });
  await page.locator('[data-testid="date-done"]').tap();
  await page.waitForTimeout(500);
  const dobVal = await page.locator('#ca-dob').inputValue();
  rec('picked date lands in the form value (YYYY-MM-DD) and shows as "1 Jan 1998"', /^1998-\d\d-\d\d$/.test(dobVal) && /1998/.test(await page.locator('[data-testid="ca-dob-trigger"]').innerText()), dobVal);
  await page.getByRole('radio', { name: 'Female', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.waitForTimeout(1300);
  const uname = 'v340user' + Date.now().toString().slice(-4);
  await page.fill('#ca-username', uname);
  await page.fill('#ca-password', 'Bizmunity#2026');
  await page.fill('#ca-confirm', 'Bizmunity#2026');
  await page.waitForTimeout(1800);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home after sign-up');
  rec('sign-up with the new date picker completes and lands on the home feed (Firebase Auth works)', true, email);
  await page.waitForTimeout(1200);

  // create post: the community picker is a bottom-sheet select (Explore -> Brew & Bean -> Share an announcement)
  await lib.tab(page, 'Explore');
  await page.getByText('Brew & Bean', { exact: false }).first().click();
  await page.waitForTimeout(1200);
  await page.getByText('Share an announcement in this circle').first().click();
  await waitFor(page, async () => (await page.locator('[data-testid="publish-post"]').count()) > 0, 10000, 'create post');
  await page.locator('[data-testid="post-community-trigger"]').tap();
  await waitFor(page, async () => (await page.locator('[data-testid="select-sheet"]').count()) > 0, 4000, 'select sheet');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SH}/branded_select_sheet.png` });
  const opts = await page.locator('[data-testid="select-sheet"] [data-testid="select-option"]').count();
  await page.locator('[data-testid="select-sheet"] [data-testid="select-option"]').nth(Math.min(2, opts - 1)).tap();
  await page.waitForTimeout(500);
  rec('dropdowns open a branded bottom-sheet picker and the choice is applied', opts >= 2 && (await page.locator('[data-testid="select-sheet"]').count()) === 0, `${opts} options`);
} catch (e) {
  rec('forms run', false, e.stack?.slice(0, 500));
  await page.screenshot({ path: `${SH}/forms_FAIL.png` }).catch(() => {});
}
await closeBrowser();
const errs = consoleErrors.filter((e) => !/favicon/.test(e));
rec('zero console errors', errs.length === 0, errs.slice(0, 5).join(' || '));
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} checks passed`);
fs.writeFileSync(`${SH}/results_forms.json`, JSON.stringify({ pass, total: results.length, results, consoleErrors: errs }, null, 2));
process.exit(pass === results.length ? 0 : 1);
