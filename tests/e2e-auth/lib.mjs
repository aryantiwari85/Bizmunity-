
import { chromium } from 'playwright-core';
import fs from 'node:fs';
export const URL_ = process.env.E2E_URL || 'http://127.0.0.1:4173/';
export const PROJECT = 'demo-bizmunity';
export const SHOTS = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
const EXE = '/home/user/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
export const consoleErrors = [];
let browser;
export async function newPage(name) {
  browser = browser || (await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--password-store=basic', '--disable-features=PasswordLeakDetection,PasswordCheck'] }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${name}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => consoleErrors.push(`[${name}] PAGEERROR ${e.message}`));
  return { ctx, page };
}
export async function closeBrowser() { if (browser) await browser.close(); browser = null; }
export async function shot(page, name) { await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/${name}.png` }); }
export async function bodyText(page) { return (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | '); }
export async function wipe() {
  await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}
export async function oobCodes() {
  const r = await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:9099/emulator/v1/projects/${PROJECT}/oobCodes`);
  return (await r.json()).oobCodes || [];
}
export async function waitFor(page, fn, ms = 15000, label = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch {}
    await page.waitForTimeout(250);
  }
  throw new Error('timeout waiting for ' + label + ' :: ' + (await bodyText(page)).slice(0, 600));
}
export const isHome = async (page) => (await page.locator('[data-testid="header-dm"]').count()) > 0;
export const isLogin = async (page) => (await page.locator('[data-testid="login-screen"]').count()) > 0;
export const step = async (page) => page.locator('[data-testid="create-account"]').getAttribute('data-step').catch(() => null);
export async function gotoApp(page) {
  await page.goto(URL_);
  await waitFor(page, async () => (await isLogin(page)) || (await isHome(page)) || (await page.locator('[data-testid="create-account"]').count()) > 0, 20000, 'app ready');
}
/** Drives the auth emulator's fake Google sign-in popup (web build = signInWithPopup). */
export async function googlePopup(page, clickSel, { email, name, existing = false }) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator(clickSel).first().click()]);
  await popup.waitForLoadState('domcontentloaded');
  await popup.waitForTimeout(800);
  if (existing && (await popup.getByText(email).count())) {
    await popup.getByText(email).first().click();
  } else {
    await popup.getByText(/add new account/i).first().click();
    await popup.waitForTimeout(400);
    await popup.locator('#email-input').fill(email);
    await popup.locator('#display-name-input').fill(name).catch(() => {});
    await popup.getByText(/sign in with google\.com/i).first().click();
  }
  await popup.waitForEvent('close', { timeout: 15000 }).catch(() => {});
}
export async function logout(page) {
  // sign out via the SDK instance is not exposed; clear storage + reload instead
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    for (const d of dbs) indexedDB.deleteDatabase(d.name);
    localStorage.clear(); sessionStorage.clear();
  });
}
