import { chromium } from 'playwright-core';
import fs from 'node:fs';
export const URL_ = process.env.E2E_URL || 'http://127.0.0.1:4173/';
export const SHOTS = process.env.SHOTS || new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
const EXE = '/home/user/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
export const consoleErrors = [];
let browser;
export async function launch() {
  browser = browser || (await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox'] }));
  return browser;
}
export async function newPage(name = 'p', opts = {}) {
  await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: opts.reducedMotion || 'no-preference', ...(opts.ctx || {}) });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${name}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => consoleErrors.push(`[${name}] PAGEERROR ${e.message}`));
  if (process.env.LOG_HTTP_ERRORS) page.on('response', (r) => { if (r.status() >= 400) console.log(`HTTP ${r.status()} ${r.request().method()} ${r.url().slice(0, 200)}`); });
  return { ctx, page };
}
export async function closeBrowser() { if (browser) await browser.close(); browser = null; }
export async function shot(page, name, wait = 450) { await page.waitForTimeout(wait); await page.screenshot({ path: `${SHOTS}/${name}.png` }); return `${SHOTS}/${name}.png`; }
export async function waitFor(page, fn, ms = 15000, label = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch {}
    await page.waitForTimeout(200);
  }
  throw new Error('timeout waiting for ' + label);
}
export const PASSWORD = 'Demo#2026pass';
export async function gotoLogin(page) {
  await page.goto(URL_);
  await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0 || (await page.locator('[data-testid="onboarding"]').count()) > 0, 20000, 'login');
  if (await page.locator('[data-testid="onboarding"]').count()) {
    // skip intro
    const skip = page.getByRole('button', { name: /skip|get started/i }).first();
    if (await skip.count()) await skip.click();
    await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0, 10000, 'login after onboarding');
  }
}
export async function login(page, who = 'demo') {
  await gotoLogin(page);
  await page.fill('#login-identifier', `${who}@demo.bizmunity.test`);
  await page.fill('#login-password', PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 20000, 'home');
  await page.waitForTimeout(800);
}
export async function tab(page, label) {
  await page.locator('nav[aria-label="Main"]').getByRole('tab', { name: label }).click();
  await page.waitForTimeout(500);
}
