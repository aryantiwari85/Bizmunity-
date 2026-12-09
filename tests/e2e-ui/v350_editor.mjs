// v3.5.0 e2e: Post Editor (ratios, Fit/Fill, text layers, strip) + flattened export + publish (emulators only).
// EMU_HOST=127.0.0.2 node tests/e2e-ui/v350_editor.mjs   (web build on PORT_, default 4173; images in IMG_DIR)
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const EMU = process.env.EMU_HOST || '127.0.0.1';
process.env.FIRESTORE_EMULATOR_HOST = `${EMU}:8080`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `${EMU}:9099`;
process.env.GCLOUD_PROJECT = 'demo-bizmunity';
const admin = require('firebase-admin');
if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-bizmunity' });
const db = admin.firestore();
const lib = await import('./lib.mjs');
const { newPage, waitFor, closeBrowser, consoleErrors } = lib;
const PORT = process.env.PORT_ || '4173';
const BASE = `http://127.0.0.1:${PORT}/`;
const IMG = process.env.IMG_DIR || '/tmp/t350img';
const SH = process.env.SHOTS_DIR || '/tmp/v350_shots';
fs.mkdirSync(SH, { recursive: true });
const results = [];
const rec = (name, ok, note = '') => {
  results.push({ name, ok: !!ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page } = await newPage('editor', { ctx: { viewport: { width: 390, height: 844 } } });
await page.goto(BASE);
await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0 || (await page.locator('[data-testid="onboarding"]').count()) > 0, 30000, 'app');
if (await page.locator('[data-testid="onboarding"]').count()) {
  await page.getByRole('button', { name: /skip|get started/i }).first().click();
  await waitFor(page, async () => (await page.locator('[data-testid="login-screen"]').count()) > 0, 10000, 'login');
}
await page.fill('#login-identifier', 'rohan@demo.bizmunity.test');
await page.fill('#login-password', lib.PASSWORD);
await page.getByRole('button', { name: 'Log in', exact: true }).click();
await waitFor(page, async () => (await page.locator('[data-testid="header-dm"]').count()) > 0, 30000, 'home');
await page.waitForTimeout(1200);
await page.evaluate(() => localStorage.setItem('bz.postPhotoMode', 'inline')); // like the live project (no Storage bucket)
await lib.tab(page, 'Explore');
await page.getByText('Brew & Bean', { exact: false }).first().click();
await page.waitForTimeout(1200);
await page.getByText('Share an announcement in this circle').first().click();
await waitFor(page, async () => (await page.locator('[data-testid="caption-input"]').count()) > 0, 10000, 'create post').catch(async (e) => {
  await page.screenshot({ path: `${SH}/err_create.png` });
  throw e;
});
await page.waitForTimeout(500);
const capBox = await page.locator('[data-testid="caption-input"]').boundingBox();
const addBox = await page.locator('[data-testid="add-photos"]').boundingBox();
rec('Fix4 New Post: caption text area above the photos', capBox.y < addBox.y);
rec('Fix4 placeholder + counter', (await page.locator('[data-testid="caption-input"]').getAttribute('placeholder')) === 'Write something for your community...' && (await page.locator('[data-testid="caption-counter"]').textContent()).trim() === '0 / 2200');
await page.locator('[data-testid="caption-input"]').fill('x'.repeat(2300));
rec('Fix4 caption capped at 2200', (await page.locator('[data-testid="caption-counter"]').textContent()).trim() === '2200 / 2200');
await page.locator('[data-testid="caption-input"]').fill('New cold brew menu is live! ☕\nCall 98765 43210 or visit https://brewlab.in\n#BrewLab');

// ---- pick 4 photos → editor opens ----
await page.locator('[data-testid="photo-input"]').setInputFiles(['sq', 'p34', 'l169', 'tall'].map((f) => `${IMG}/${f}.jpg`));
await waitFor(page, async () => (await page.locator('[data-testid="post-editor"]').count()) > 0, 15000, 'editor');
await page.waitForTimeout(600);
rec('Fix3 editor opens right after picking photos (Back · Edit · Next)', (await page.locator('[data-testid="editor-back"]').count()) && (await page.getByText('Edit', { exact: true }).count()) && (await page.locator('[data-testid="editor-next"]').count()));
rec('Fix3 default ratio 4:5, chip orange', (await page.locator('[data-testid="post-editor"]').getAttribute('data-ratio')) === '4:5' && /255, 122, 0/.test(await page.locator('[data-testid="ratio-4x5"]').evaluate((e) => getComputedStyle(e).backgroundColor)));
rec('Fix3 4 thumbnails in the strip', (await page.locator('[data-testid="editor-thumb"]').count()) === 4);

// ---- Fit never cuts: every photo × every ratio ----
const names = ['1:1', '3:4', '16:9', 'very tall 1:4'];
for (const r of ['4x5', '9x16', '16x9']) {
  await page.locator(`[data-testid="ratio-${r}"]`).click();
  await page.waitForTimeout(250);
  const fb = await page.locator('[data-testid="editor-frame"]').boundingBox();
  const want = r === '4x5' ? 0.8 : r === '9x16' ? 9 / 16 : 16 / 9;
  rec(`Fix3 preview frame is exactly ${r.replace('x', ':')}`, Math.abs(fb.width / fb.height - want) < 0.01, `${fb.width.toFixed(1)}x${fb.height.toFixed(1)}`);
  for (let i = 0; i < 4; i++) {
    await page.locator('[data-testid="editor-thumb"]').nth(i).click();
    await page.waitForTimeout(150);
    const pb = await page.locator('[data-testid="editor-photo"]').boundingBox();
    const inside = pb.x >= fb.x - 1 && pb.y >= fb.y - 1 && pb.x + pb.width <= fb.x + fb.width + 1 && pb.y + pb.height <= fb.y + fb.height + 1;
    const touches = Math.abs(pb.width - fb.width) < 1.5 || Math.abs(pb.height - fb.height) < 1.5;
    rec(`Fix3 Fit ${r.replace('x', ':')} · ${names[i]}: whole photo inside the frame`, inside && touches, `photo ${pb.width.toFixed(0)}x${pb.height.toFixed(0)} frame ${fb.width.toFixed(0)}x${fb.height.toFixed(0)}`);
    if (i === 3) await page.screenshot({ path: `${SH}/10_editor_fit_tall_${r}.png` });
  }
}
await page.locator('[data-testid="ratio-4x5"]').click();

// ---- photo 1: white background + a text layer ----
await page.locator('[data-testid="editor-thumb"]').nth(0).click();
await page.locator('[data-testid="bg-FFFFFF"]').click();
await page.locator('[data-testid="editor-add-text"]').click();
await waitFor(page, async () => (await page.locator('[data-testid="text-tool"]').count()) > 0, 4000, 'text tool');
await page.locator('[data-testid="text-input"]').fill('SALE 50% OFF');
await page.locator('[data-testid="color-FF7A00"]').click();
await page.locator('[data-testid="font-serif"]').click();
await page.locator('[data-testid="text-size"]').fill('0.1');
await page.waitForTimeout(500);
await page.screenshot({ path: `${SH}/11_editor_text_tool.png` });
await page.locator('[data-testid="text-done"]').click();
await page.waitForTimeout(300);
rec('Fix3 text layer added', (await page.locator('[data-testid="editor-text-layer"]').count()) === 1);
// drag it far to the right and down: it must stay inside the safe area
{
  const lb = await page.locator('[data-testid="editor-text-layer"]').boundingBox();
  const fb = await page.locator('[data-testid="editor-frame"]').boundingBox();
  await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(lb.x + lb.width / 2 + k * 40, lb.y + lb.height / 2 + k * 40);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const nb = await page.locator('[data-testid="editor-text-layer"]').boundingBox();
  const inset = fb.width * 0.04;
  rec('Fix3 text dragged to the corner stays inside the safe area', nb.x + nb.width <= fb.x + fb.width - inset + 2 && nb.y + nb.height <= fb.y + fb.height - fb.height * 0.04 + 2 && nb.x > lb.x, `text ${nb.x.toFixed(0)}..${(nb.x + nb.width).toFixed(0)} frame ..${(fb.x + fb.width).toFixed(0)}`);
  // second layer, then delete it
  await page.locator('[data-testid="editor-add-text"]').click();
  await page.locator('[data-testid="text-input"]').fill('Delete me');
  await page.locator('[data-testid="text-done"]').click();
  await page.waitForTimeout(200);
  rec('Fix3 multiple text layers per photo', (await page.locator('[data-testid="editor-text-layer"]').count()) === 2);
  await page.locator('[data-testid="editor-delete-text"]').click();
  rec('Fix3 delete a text layer', (await page.locator('[data-testid="editor-text-layer"]').count()) === 1);
  // move the remaining one back to the middle-left area
  const b2 = await page.locator('[data-testid="editor-text-layer"]').boundingBox();
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await page.mouse.down();
  await page.mouse.move(fb.x + fb.width * 0.5, fb.y + fb.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  // rotate a little with the slider (two-finger rotate is the gesture on the phone)
  await page.locator('[data-testid="editor-text-layer"]').click(); // already selected → tap opens the text tool
  await waitFor(page, async () => (await page.locator('[data-testid="text-tool"]').count()) > 0, 4000, 'text tool reopen (tap a selected layer)');
  await page.locator('[data-testid="text-rotate"]').fill('-8');
  await page.locator('[data-testid="text-pill"]').click();
  await page.locator('[data-testid="text-done"]').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SH}/12_editor_with_text.png` });
}
// ---- photo 2: Fill + zoom + drag ----
await page.locator('[data-testid="editor-thumb"]').nth(1).click();
await page.locator('[data-testid="mode-fill"]').click();
await page.locator('[data-testid="fill-zoom"]').fill('1.6');
{
  const fb = await page.locator('[data-testid="editor-frame"]').boundingBox();
  const p0 = await page.locator('[data-testid="editor-photo"]').boundingBox();
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await page.mouse.move(fb.x + fb.width / 2 + 60, fb.y + fb.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  const p1 = await page.locator('[data-testid="editor-photo"]').boundingBox();
  const covers = p1.x <= fb.x + 1 && p1.y <= fb.y + 1 && p1.x + p1.width >= fb.x + fb.width - 1 && p1.y + p1.height >= fb.y + fb.height - 1;
  rec('Fix3 Fill: zoom + drag moves the crop and the photo still covers the frame', p1.x !== p0.x && covers, `dx=${(p1.x - p0.x).toFixed(0)}`);
  await page.screenshot({ path: `${SH}/13_editor_fill.png` });
}
// ---- strip: remove + long-press reorder ----
await page.locator('[data-testid="editor-thumb-remove"]').nth(3).click();
rec('Fix3 remove a photo from the strip', (await page.locator('[data-testid="editor-thumb"]').count()) === 3);
{
  const srcs0 = await page.locator('[data-testid="editor-thumb"] img').evaluateAll((e) => e.map((x) => x.src));
  const t2 = await page.locator('[data-testid="editor-thumb"]').nth(2).boundingBox();
  const t0 = await page.locator('[data-testid="editor-thumb"]').nth(0).boundingBox();
  await page.mouse.move(t2.x + t2.width / 2, t2.y + t2.height / 2);
  await page.mouse.down();
  await sleep(500);
  await page.mouse.move(t0.x + 10, t0.y + t0.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const srcs1 = await page.locator('[data-testid="editor-thumb"] img').evaluateAll((e) => e.map((x) => x.src));
  rec('Fix3 long-press drag reorders the strip', srcs1[0] === srcs0[2] && srcs1.length === 3, '');
  // put it back in the original order for the export checks
  const a = await page.locator('[data-testid="editor-thumb"]').nth(0).boundingBox();
  const c = await page.locator('[data-testid="editor-thumb"]').nth(2).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await sleep(500);
  await page.mouse.move(c.x + c.width - 6, c.y + c.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const srcs2 = await page.locator('[data-testid="editor-thumb"] img').evaluateAll((e) => e.map((x) => x.src));
  rec('Fix3 reorder back', JSON.stringify(srcs2) === JSON.stringify(srcs0));
}

// ---- export at every ratio ----
async function exportAndCheck(r, W, H) {
  if (await page.locator('[data-testid="edit-photos"]').count()) {
    await page.locator('[data-testid="edit-photos"]').click();
    await waitFor(page, async () => (await page.locator('[data-testid="post-editor"]').count()) > 0, 5000, 'editor reopen');
  }
  await page.locator(`[data-testid="ratio-${r}"]`).click();
  await page.waitForTimeout(250);
  await page.locator('[data-testid="editor-next"]').click();
  const sawProgress = await waitFor(page, async () => (await page.locator('[data-testid="editor-exporting"]').count()) > 0 || (await page.locator('[data-testid="edited-photo"]').count()) > 0, 5000, 'progress').catch(() => false);
  await waitFor(page, async () => (await page.locator('[data-testid="post-editor"]').count()) === 0, 30000, 'export done');
  await page.waitForTimeout(400);
  const dims = await page.locator('[data-testid="edited-photo"]').evaluateAll((els) => Promise.all(els.map(async (e) => { await e.decode().catch(() => {}); return [e.naturalWidth, e.naturalHeight, e.src]; })));
  rec(`Fix3 export ${r.replace('x', ':')} = ${W}x${H} for all 3 photos`, dims.length === 3 && dims.every((d) => d[0] === W && d[1] === H), JSON.stringify(dims.map((d) => d.slice(0, 2))));
  // text layer flattened into photo 1: orange pixels around the frame centre; and the whole 1:1 photo (red frame) is visible
  const px = await page.evaluate(async ({ src, W, H }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, W, H).data;
    let orange = 0;
    for (let y = Math.floor(H * 0.3); y < H * 0.7; y += 2)
      for (let x = Math.floor(W * 0.1); x < W * 0.9; x += 2) {
        const i = (y * W + x) * 4;
        if (d[i] > 200 && d[i + 1] > 80 && d[i + 1] < 160 && d[i + 2] < 80) orange++;
      }
    // red frame of the 1:1 photo, Fit on white: photo side = min(W,H); its left and right edges must be red
    const side = Math.min(W, H);
    const x0 = Math.round((W - side) / 2), y0 = Math.round((H - side) / 2);
    const at = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const red = (p) => p[0] > 180 && p[1] < 90 && p[2] < 90;
    const yy = y0 + Math.round(side * 0.2);
    const xx = x0 + Math.round(side * 0.2);
    const edges = { left: red(at(x0 + 3, yy)), right: red(at(x0 + side - 4, yy)), top: red(at(xx, y0 + 3)), bottom: red(at(xx, y0 + side - 4)) };
    const outside = W > H ? at(Math.max(0, x0 - 20), yy) : at(xx, Math.max(0, y0 - 20));
    return { orange, edges, outside };
  }, { src: dims[0][2], W, H });
  rec(`Fix3 export ${r.replace('x', ':')}: text layer is in the flattened image`, px.orange > 500, `orange px=${px.orange}`);
  rec(`Fix3 export ${r.replace('x', ':')}: 1:1 photo in Fit is whole (all 4 red edges present), white fill around`, Object.values(px.edges).every(Boolean) && px.outside.every((v) => v > 240), JSON.stringify(px));
  return dims;
}
await exportAndCheck('16x9', 1920, 1080);
await exportAndCheck('9x16', 1080, 1920);
await exportAndCheck('4x5', 1080, 1350);
await page.screenshot({ path: `${SH}/14_create_post_after_editor.png` });

// ---- publish → the post is saved with aspectRatio / width / height and shows in its 4:5 box ----
await page.locator('[data-testid="publish-post"]').click();
let postId = null;
await waitFor(page, async () => {
  const s = await db.collection('posts').where('authorId', '==', (await admin.auth().getUserByEmail('rohan@demo.bizmunity.test')).uid).orderBy('createdAt', 'desc').limit(1).get();
  const d = s.docs[0];
  if (d && d.data().content?.startsWith('New cold brew')) { postId = d.id; return true; }
  return false;
}, 60000, 'published post');
const doc = (await db.doc(`posts/${postId}`).get()).data();
rec('Fix3 post saved with aspectRatio 4:5, width 1080, height 1350, 3 images', doc.aspectRatio === '4:5' && doc.width === 1080 && doc.height === 1350 && doc.images?.length === 3, JSON.stringify({ ar: doc.aspectRatio, w: doc.width, h: doc.height, n: doc.images?.length, imgs: doc.images?.map((i) => [i.width, i.height]) }));
const full = await db.collection('postPhotos').where('postId', '==', postId).get();
rec('Fix3 full-size photos stored at 1080x1350 (inline mode, like live)', full.size === 3 && full.docs.every((d) => d.data().width === 1080 && d.data().height === 1350), JSON.stringify(full.docs.map((d) => [d.data().width, d.data().height, d.data().size])));
await waitFor(page, async () => (await page.locator(`[data-testid="post-card"][data-post-id="${postId}"]`).count()) > 0, 20000, 'card in feed');
const cardEl = page.locator(`[data-testid="post-card"][data-post-id="${postId}"]`);
await cardEl.scrollIntoViewIfNeeded();
await page.waitForTimeout(1200);
rec('Fix3 new post shows in its 4:5 box on Home', (await cardEl.locator('[data-testid="post-carousel"]').getAttribute('data-ratio')) === '4:5');
await cardEl.screenshot({ path: `${SH}/15_published_post_card.png` });

fs.writeFileSync(`${SH}/results_editor.json`, JSON.stringify({ results, consoleErrors }, null, 2));
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} passed`);
if (consoleErrors.length) console.log('console errors:\n' + consoleErrors.slice(0, 20).join('\n'));
await closeBrowser();
process.exit(0);
