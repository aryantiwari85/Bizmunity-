
import fs from 'node:fs';
import { newPage, closeBrowser, gotoApp, shot, bodyText, wipe, oobCodes, waitFor, isHome, isLogin, step, googlePopup, consoleErrors } from './lib.mjs';
import { getDocA, setDocA, lookup, signUpPassword, signUpGoogle } from './admin.mjs';

const results = [];
const check = (id, name, ok, detail = '') => { results.push({ id, name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name} ${detail}`); };
const PW = 'Bizmunity#2026';
const iso = (d) => d.toISOString().slice(0, 10);
const yearsAgo = (n, extraDays = 0) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); d.setDate(d.getDate() + extraDays); return iso(d); };

async function errText(page, sel) { return (await page.locator(sel).first().innerText().catch(() => '')).trim(); }

async function openCreate(page) {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Create new account' }).click();
  await waitFor(page, async () => (await step(page)) === '1', 8000, 'step 1');
}
async function fillStep2(page, dob, gender) {
  await waitFor(page, async () => (await step(page)) === '2', 15000, 'step 2');
  await page.fill('#ca-dob', dob);
  await page.getByRole('radio', { name: gender, exact: true }).click();
}
async function fillStep3(page, username, pw = PW, { password = true } = {}) {
  await waitFor(page, async () => (await step(page)) === '3', 15000, 'step 3');
  if (!(await page.locator('#ca-username').getAttribute('readonly').then((x) => x !== null))) await page.fill('#ca-username', username);
  if (password) {
    await page.fill('#ca-password', pw);
    await page.fill('#ca-confirm', pw);
  }
  await waitFor(page, async () => /Username available|This is your username|already taken|Use only|cannot/.test(await errText(page, '[data-testid="username-status"]')), 8000, 'availability');
  return errText(page, '[data-testid="username-status"]');
}
async function createEmail(page, email, username, dob = '1998-04-12', gender = 'Female') {
  await openCreate(page);
  await page.fill('#ca-email', email);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await fillStep2(page, dob, gender);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const st = await fillStep3(page, username);
  await page.getByRole('button', { name: 'Create account' }).click();
  return st;
}
async function loginUI(page, id, pw) {
  await gotoApp(page);
  await page.fill('#login-identifier', id);
  await page.fill('#login-password', pw);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await waitFor(page, async () => (await isHome(page)) || (await page.locator('[data-testid="login-error"]').count()) > 0 || (await page.locator('[data-testid="create-account"]').count()) > 0 || (await page.locator('[data-testid="completion-prompt"]').count()) > 0, 15000, 'login outcome');
  if (await page.locator('[data-testid="login-error"]').count()) return { error: await errText(page, '[data-testid="login-error"]') };
  if (await page.locator('[data-testid="create-account"]').count()) return { onboarding: await step(page) };
  return { home: true, prompt: (await page.locator('[data-testid="completion-prompt"]').count()) > 0 };
}
async function fresh(name) { const s = await newPage(name); return s; }

try {
  await wipe();

  // ---------- a. New user via Google -> DOB, gender, username, password -> home
  {
    const { ctx, page } = await fresh('a');
    await openCreate(page);
    await shot(page, 'a1_step1');
    await googlePopup(page, 'text=Continue with Google', { email: 'priya.google@gmail.test', name: 'Priya Google' });
    await fillStep2(page, '1999-08-21', 'Female');
    await shot(page, 'a2_step2');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const st = await fillStep3(page, 'Priya.Google');
    await shot(page, 'a3_step3');
    await page.getByRole('button', { name: 'Create account' }).click();
    await waitFor(page, () => isHome(page), 20000, 'home after google signup');
    await shot(page, 'a4_home');
    const un = await getDocA('usernames/priya.google');
    const prof = un && (await getDocA(`users/${un.uid}`));
    const priv = un && (await getDocA(`users/${un.uid}/private/account`));
    const acct = un && (await lookup(un.uid));
    check('a', 'Google sign-up -> DOB/gender -> username+password -> home', st === 'Username available' && un?.email === 'priya.google@gmail.test' && prof?.onboardingComplete === true && prof?.username === 'priya.google' && priv?.dob === '1999-08-21' && priv?.gender === 'Female' && acct?.providers.includes('google.com') && acct?.providers.includes('password'),
      `usernames=${JSON.stringify(un && { uid: un.uid.slice(0, 6), email: un.email })} providers=${acct?.providers} onboardingComplete=${prof?.onboardingComplete}`);
    await ctx.close();
  }

  // ---------- b. New user via email
  {
    const { ctx, page } = await fresh('b');
    const st = await createEmail(page, 'rahul.email@biz.test', 'rahul_email', '2001-01-15', 'Male');
    await waitFor(page, () => isHome(page), 20000, 'home after email signup');
    const un = await getDocA('usernames/rahul_email');
    const prof = un && (await getDocA(`users/${un.uid}`));
    const priv = un && (await getDocA(`users/${un.uid}/private/account`));
    const acct = un && (await lookup(un.uid));
    check('b', 'Email sign-up -> DOB/gender -> username+password -> home', st === 'Username available' && un?.email === 'rahul.email@biz.test' && prof?.onboardingComplete === true && priv?.gender === 'Male' && acct?.providers.join() === 'password',
      `providers=${acct?.providers} profile.dob present=${'dob' in (prof || {})} (DOB kept in private doc)`);
    await ctx.close();
  }

  // ---------- c. login with username / email / Google
  {
    const s1 = await fresh('c1'); const r1 = await loginUI(s1.page, 'Rahul_Email', PW); await shot(s1.page, 'c1_username_login'); await s1.ctx.close();
    const s2 = await fresh('c2'); const r2 = await loginUI(s2.page, 'rahul.email@biz.test', PW); await s2.ctx.close();
    const s3 = await fresh('c3'); await gotoApp(s3.page);
    await googlePopup(s3.page, 'text=Continue with Google', { email: 'priya.google@gmail.test', name: 'Priya Google', existing: true });
    await waitFor(s3.page, () => isHome(s3.page), 20000, 'home after google login'); const r3 = { home: await isHome(s3.page) };
    await s3.ctx.close();
    check('c', 'Login: username+password (mixed case typed), email+password, Google', r1.home && r2.home && r3.home, `username=${JSON.stringify(r1)} email=${JSON.stringify(r2)} google=${JSON.stringify(r3)}`);
  }

  // ---------- d. Google-created account logs in with username + password (and email + password)
  {
    const s = await fresh('d'); const r = await loginUI(s.page, 'priya.google', PW); await s.ctx.close();
    const s2 = await fresh('d2'); const r2 = await loginUI(s2.page, 'priya.google@gmail.test', PW); await s2.ctx.close();
    check('d', 'Google-created account logs in with username+password / email+password', r.home && r2.home, `${JSON.stringify(r)} ${JSON.stringify(r2)}`);
  }

  // ---------- e. duplicate username rejected, incl. different casing; + a real race
  {
    const { ctx, page } = await fresh('e');
    await openCreate(page);
    await page.fill('#ca-email', 'dup@biz.test');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await fillStep2(page, '1995-03-03', 'Other');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const st1 = await fillStep3(page, 'RAHUL_EMAIL');
    const shownValue = await page.inputValue('#ca-username');
    const bad = await page.locator('[data-testid="username-bad"]').count();
    const disabled = await page.getByRole('button', { name: 'Create account' }).isDisabled();
    await shot(page, 'e1_duplicate');
    const st2 = await fillStep3(page, 'priya.google');
    // format rules
    const fmt = {};
    for (const u of ['_abc', 'abc.', 'ab', 'a'.repeat(21), 'ab-c', 'ok.name_1']) { await page.fill('#ca-username', u); await page.waitForTimeout(50); fmt[u] = await waitFor(page, async () => !/Checking/.test(await errText(page, '[data-testid="username-status"]')), 5000).then(() => errText(page, '[data-testid="username-status"]')); }
    await ctx.close();
    // race: two people create the same new username at the same moment
    const A = await fresh('eA'), B = await fresh('eB');
    for (const [p, em] of [[A.page, 'race.a@biz.test'], [B.page, 'race.b@biz.test']]) {
      await openCreate(p); await p.fill('#ca-email', em); await p.getByRole('button', { name: 'Next', exact: true }).click();
      await fillStep2(p, '1990-01-01', 'Male'); await p.getByRole('button', { name: 'Next', exact: true }).click();
      await fillStep3(p, 'same.name');
    }
    await Promise.all([A.page.getByRole('button', { name: 'Create account' }).click(), B.page.getByRole('button', { name: 'Create account' }).click()]);
    const outcome = async (p) => { await waitFor(p, async () => (await isHome(p)) || (await p.locator('[data-testid="create-error"]').count()) > 0, 20000, 'race outcome'); return (await isHome(p)) ? 'home' : await errText(p, '[data-testid="create-error"]'); };
    const [oa, ob] = await Promise.all([outcome(A.page), outcome(B.page)]);
    const loser = oa === 'home' ? B.page : A.page; await shot(loser, 'e2_race_loser');
    const owner = await getDocA('usernames/same.name');
    const loserEmail = oa === 'home' ? 'race.b@biz.test' : 'race.a@biz.test';
    // the loser's half-created auth user must have been deleted (no half-created account)
    const s = await fresh('e3'); const rl = await loginUI(s.page, loserEmail, PW); await s.ctx.close();
    await A.ctx.close(); await B.ctx.close();
    const oneWon = [oa, ob].filter((x) => x === 'home').length === 1 && [oa, ob].some((x) => /already taken/i.test(x));
    check('e', 'Duplicate username rejected (incl. casing); simultaneous race -> exactly one wins; loser leaves no account',
      st1 === 'Username already taken' && shownValue === 'rahul_email' && bad === 1 && disabled && st2 === 'Username already taken' && oneWon && owner?.email && rl.error,
      `typed RAHUL_EMAIL -> "${shownValue}" "${st1}"; race: A=${oa} | B=${ob}; owner=${owner?.email}; loser login -> ${JSON.stringify(rl)}; format=${JSON.stringify(fmt)}`);
  }

  // ---------- f. under-13 blocked
  {
    const { ctx, page } = await fresh('f');
    await openCreate(page);
    await page.fill('#ca-email', 'kid@biz.test');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await fillStep2(page, yearsAgo(13, 1), 'Male'); // turns 13 tomorrow
    const msg = await errText(page, '[data-testid="dob-error"]');
    const dis = await page.getByRole('button', { name: 'Next', exact: true }).isDisabled();
    await shot(page, 'f1_under13');
    await page.fill('#ca-dob', yearsAgo(13)); // 13 today
    await page.waitForTimeout(200);
    const ok13 = (await page.locator('[data-testid="dob-error"]').count()) === 0 && !(await page.getByRole('button', { name: 'Next', exact: true }).isDisabled());
    // gender required
    await ctx.close();
    check('f', 'Under-13 DOB blocked (13th birthday tomorrow); exactly 13 today allowed', msg === 'You must be at least 13 to use Bizmunity' && dis && ok13, `msg="${msg}" nextDisabled=${dis} ok13=${ok13}`);
  }

  // ---------- g. wrong password / unknown username / invalid email
  {
    const s = await fresh('g');
    const r1 = await loginUI(s.page, 'rahul_email', 'wrong-password-1'); await shot(s.page, 'g1_wrong_password');
    const r2 = await loginUI(s.page, 'nobody_here', PW); await shot(s.page, 'g2_unknown_username');
    const r3 = await loginUI(s.page, 'rahul.email@biz.test', 'wrong-password-1');
    const r4 = await loginUI(s.page, 'bad@email', PW);
    await s.ctx.close();
    check('g', 'Wrong password / unknown username / bad email show the right inline errors',
      r1.error === 'Incorrect password' && r2.error === 'No account found with this username' && /Incorrect (email or )?password/.test(r3.error || '') && r4.error === 'Invalid email',
      `username+wrong pw="${r1.error}" | unknown="${r2.error}" | email+wrong pw="${r3.error}" | "bad@email"="${r4.error}"`);
  }

  // ---------- h. closing mid-onboarding resumes onboarding
  {
    const { ctx, page } = await fresh('h');
    await openCreate(page);
    await googlePopup(page, 'text=Continue with Google', { email: 'neha.half@gmail.test', name: 'Neha Half' });
    await waitFor(page, async () => (await step(page)) === '2', 15000, 'step2');
    // close the app at step 2, reopen
    await page.close();
    let p2 = await ctx.newPage(); await gotoApp(p2);
    await waitFor(p2, async () => (await step(p2)) === '2', 15000, 'resume at step 2');
    const resumed2 = await step(p2);
    await shot(p2, 'h1_resume_step2');
    await p2.fill('#ca-dob', '2000-10-10'); await p2.getByRole('radio', { name: 'Female', exact: true }).click();
    await p2.getByRole('button', { name: 'Next', exact: true }).click();
    await waitFor(p2, async () => (await step(p2)) === '3', 15000, 'step3');
    await p2.close();
    let p3 = await ctx.newPage(); await gotoApp(p3);
    await waitFor(p3, async () => (await step(p3)) === '3', 15000, 'resume at step 3');
    const resumed3 = await step(p3);
    await shot(p3, 'h2_resume_step3');
    const homeBefore = await isHome(p3);
    // finish
    await fillStep3(p3, 'neha.half');
    await p3.getByRole('button', { name: 'Create account' }).click();
    await waitFor(p3, () => isHome(p3), 20000, 'home after resume');
    const un = await getDocA('usernames/neha.half'); const priv = un && (await getDocA(`users/${un.uid}/private/account`));
    await ctx.close();
    // signing in again through the LOGIN screen with a half-made Google account also resumes
    const g = await fresh('h3'); await gotoApp(g.page);
    await googlePopup(g.page, 'text=Continue with Google', { email: 'second.half@gmail.test', name: 'Second Half' });
    await waitFor(g.page, async () => (await step(g.page)) === '2', 15000, 'login->resume');
    await g.page.close(); const gp = await g.ctx.newPage(); await gotoApp(gp);
    const viaLogin = await step(gp); const notHome = !(await isHome(gp));
    await g.ctx.close();
    check('h', 'Closing mid-onboarding and reopening resumes at step 2 / step 3 (never home)', resumed2 === '2' && resumed3 === '3' && !homeBefore && priv?.dob === '2000-10-10' && viaLogin === '2' && notHome,
      `reopen after Google -> step ${resumed2}; reopen after step 2 -> step ${resumed3}; finished ok=${!!un}; via login screen -> step ${viaLogin}`);
  }

  // ---------- i. forgot password email sent (username and email)
  {
    const before = (await oobCodes()).filter((c) => c.requestType === 'PASSWORD_RESET').length;
    const { ctx, page } = await fresh('i');
    await gotoApp(page);
    await page.fill('#login-identifier', 'rahul_email');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await waitFor(page, async () => (await page.locator('[data-testid="login-info"],[data-testid="login-error"]').count()) > 0, 10000, 'reset msg');
    const m1 = await errText(page, '[data-testid="login-info"]');
    await shot(page, 'i1_reset_username');
    await page.fill('#login-identifier', 'priya.google@gmail.test');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.waitForTimeout(1500);
    const m2 = await errText(page, '[data-testid="login-info"]');
    await page.fill('#login-identifier', 'nobody_here');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.waitForTimeout(1500);
    const m3 = await errText(page, '[data-testid="login-error"]');
    await ctx.close();
    const codes = (await oobCodes()).filter((c) => c.requestType === 'PASSWORD_RESET');
    const emails = codes.slice(before).map((c) => c.email);
    check('i', 'Forgot password sends the reset email (username -> its email; email directly)', emails.includes('rahul.email@biz.test') && emails.includes('priya.google@gmail.test') && /r\*\*\*l@biz\.test/.test(m1) && m3 === 'No account found with this username',
      `emulator PASSWORD_RESET emails=${JSON.stringify(emails)} | msg1="${m1}" | msg2="${m2}" | unknown="${m3}"`);
  }

  // ---------- j. existing (pre-3.1) accounts
  {
    // seed exactly the live shape: users doc with username, no dob/gender/onboardingComplete; usernames doc {uid, createdAt}
    const uidP = await signUpPassword('old.owner@biz.test', 'OldPass123');
    await setDocA(`users/${uidP}`, { id: uidP, uid: uidP, username: 'oldowner', name: 'Old Owner', email: 'old.owner@biz.test', loyaltyPoints: 205, streakDays: 2, followersCount: 1, followingCount: 1, createdAt: '2026-10-20T10:00:00.000Z', updatedAt: '2026-10-20T10:00:00.000Z' });
    await setDocA(`usernames/oldowner`, { uid: uidP, createdAt: '2026-10-20T10:00:00.000Z' });
    const uidG = await signUpGoogle('old.google@gmail.test', 'Old Google');
    await setDocA(`users/${uidG}`, { id: uidG, uid: uidG, username: 'oldgoogle', name: 'Old Google', email: 'old.google@gmail.test', loyaltyPoints: 110, createdAt: '2026-10-21T10:00:00.000Z', updatedAt: '2026-10-21T10:00:00.000Z' });
    await setDocA(`usernames/oldgoogle`, { uid: uidG, createdAt: '2026-10-21T10:00:00.000Z' });

    // j1: old email account logs in with email -> home + one-time prompt
    const s = await fresh('j1');
    const r1 = await loginUI(s.page, 'old.owner@biz.test', 'OldPass123');
    await waitFor(s.page, async () => (await s.page.locator('[data-testid="completion-prompt"]').count()) > 0, 8000, 'prompt');
    await shot(s.page, 'j1_old_account_prompt');
    // username login not possible yet for this old username (no email stored) -> clear message
    const t = await fresh('j1b'); const rU = await loginUI(t.page, 'oldowner', 'OldPass123'); await t.ctx.close();
    // complete: step 2 -> step 3 (username kept, no password needed: already has one) -> Save
    await s.page.getByRole('button', { name: 'Complete now' }).click();
    await fillStep2(s.page, '1985-06-01', 'Male');
    await s.page.getByRole('button', { name: 'Next', exact: true }).click();
    const st = await fillStep3(s.page, 'oldowner', PW, { password: false });
    const hasPwFields = await s.page.locator('#ca-password').count();
    await shot(s.page, 'j2_old_account_step3');
    await s.page.getByRole('button', { name: 'Save' }).click();
    await waitFor(s.page, () => isHome(s.page), 15000, 'home after completing old account');
    await s.ctx.close();
    const unP = await getDocA('usernames/oldowner'); const profP = await getDocA(`users/${uidP}`);
    const t2 = await fresh('j1c'); const rU2 = await loginUI(t2.page, 'oldowner', 'OldPass123'); const promptAgain = rU2.prompt; await t2.ctx.close();

    // j2: old Google-only account: Google login -> home + prompt; "Not now" -> never again
    const g = await fresh('j2'); await gotoApp(g.page);
    await googlePopup(g.page, 'text=Continue with Google', { email: 'old.google@gmail.test', name: 'Old Google', existing: true });
    await waitFor(g.page, () => isHome(g.page), 15000, 'old google home');
    await waitFor(g.page, async () => (await g.page.locator('[data-testid="completion-prompt"]').count()) > 0, 8000, 'prompt g');
    await g.page.getByRole('button', { name: 'Not now' }).click();
    await g.page.waitForTimeout(800);
    await g.page.reload(); await gotoApp(g.page); await g.page.waitForTimeout(2500);
    const promptAfterNotNow = await g.page.locator('[data-testid="completion-prompt"]').count();
    const homeAfter = await isHome(g.page);
    await g.ctx.close();
    const profG = await getDocA(`users/${uidG}`);
    check('j', 'Existing old accounts still log in (email+password and Google) and land on home; prompted once to finish',
      r1.home && r1.prompt !== undefined && /can’t be used to log in yet/.test(rU.error || '') && st === 'This is your username' && hasPwFields === 0 && unP?.email === 'old.owner@biz.test' && profP?.onboardingComplete === true && profP?.loyaltyPoints === 205 && rU2.home && !promptAgain && homeAfter && promptAfterNotNow === 0 && profG?.accountPromptDismissed === true,
      `email login -> ${JSON.stringify(r1)}; username before finishing -> "${rU.error}"; finish: step3="${st}" pwFields=${hasPwFields}; usernames email backfilled=${unP?.email}; points kept=${profP?.loyaltyPoints}; username login after -> ${JSON.stringify(rU2)}; google old -> home=${homeAfter}, prompt after Not now=${promptAfterNotNow}`);
  }

  // ---------- extra: offline message
  {
    const { ctx, page } = await fresh('x');
    await gotoApp(page);
    await ctx.setOffline(true);
    await page.fill('#login-identifier', 'rahul_email'); await page.fill('#login-password', PW);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await waitFor(page, async () => (await page.locator('[data-testid="login-error"]').count()) > 0, 20000, 'offline err');
    const m = await errText(page, '[data-testid="login-error"]');
    await shot(page, 'x1_offline');
    await ctx.close();
    check('x1', 'Offline login shows a friendly message', /offline|internet/i.test(m), `"${m}"`);
  }
  // ---------- extra: Google link rollback (username taken after the password was linked) leaves no password behind
  {
    const { ctx, page } = await fresh('k');
    await openCreate(page);
    await googlePopup(page, 'text=Continue with Google', { email: 'rollback@gmail.test', name: 'Roll Back' });
    await fillStep2(page, '1996-09-09', 'Other');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const st = await fillStep3(page, 'grab.me');
    // someone else takes it after the availability check said "available"
    await setDocA('usernames/grab.me', { uid: 'someone-else', email: 'else@biz.test' });
    await page.getByRole('button', { name: 'Create account' }).click();
    await waitFor(page, async () => (await page.locator('[data-testid="create-error"]').count()) > 0, 15000, 'rollback err');
    const m = await errText(page, '[data-testid="create-error"]');
    await shot(page, 'k1_rollback');
    const uid = (await page.evaluate(async () => { const req = indexedDB.open('firebaseLocalStorageDb'); return await new Promise((res) => { req.onsuccess = () => { const tx = req.result.transaction('firebaseLocalStorage', 'readonly'); const g = tx.objectStore('firebaseLocalStorage').getAll(); g.onsuccess = () => res((g.result.find((x) => x.value && x.value.uid) || {}).value?.uid); }; req.onerror = () => res(null); }); }));
    const acct = uid && (await lookup(uid));
    const prof = uid && (await getDocA(`users/${uid}`));
    // then picks another name and succeeds
    await fillStep3(page, 'grab.me2');
    await page.getByRole('button', { name: 'Create account' }).click();
    await waitFor(page, () => isHome(page), 20000, 'home after retry');
    const acct2 = await lookup(uid);
    await ctx.close();
    check('k', 'Google path: if reserving the username fails after linking, the password link is undone (no half-created account); retry works',
      st === 'Username available' && /already taken/i.test(m) && acct && !acct.providers.includes('password') && !prof && acct2.providers.includes('password'),
      `error="${m}" providers after failure=${acct?.providers} profile written=${!!prof}; after retry providers=${acct2?.providers}`);
  }
} catch (e) {
  console.error('E2E CRASH', e.stack || e);
  results.push({ id: 'crash', ok: false, detail: String(e.message || e).slice(0, 1500) });
} finally {
  await closeBrowser();
  fs.writeFileSync(new URL('./result_auth.json', import.meta.url), JSON.stringify({ results, consoleErrors: consoleErrors.slice(0, 80) }, null, 2));
}
