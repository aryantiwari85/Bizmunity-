import { newPage, login, shot, tab, closeBrowser, consoleErrors, gotoLogin } from './lib.mjs';
const which = process.argv.slice(2);
const { page } = await newPage('quick');
try {
  if (which.includes('login')) { await gotoLogin(page); await shot(page, 'q_login'); }
  await login(page);
  await shot(page, 'q_feed');
  if (which.includes('explore')) { await tab(page, 'Explore'); await shot(page, 'q_explore'); }
  if (which.includes('rewards')) { await tab(page, 'Rewards'); await shot(page, 'q_rewards', 1200); }
  if (which.includes('profile')) { await tab(page, 'Profile'); await shot(page, 'q_profile'); }
} catch (e) { console.log('ERR', e.message); await shot(page, 'q_error'); }
console.log(consoleErrors.slice(0, 10).join('\n'));
await closeBrowser();
