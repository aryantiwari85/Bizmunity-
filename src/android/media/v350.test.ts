import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closestRatio, postBoxOf, fillsExactly } from './postRatio';
import { tokenizeCaption } from '../ds/Linkified';
import { photoRect, clampPan, clampTextCenter } from '../editor/editorModel';

test('closestRatio picks the nearest of 4:5 / 9:16 / 16:9', () => {
  assert.equal(closestRatio(1), '4:5');
  assert.equal(closestRatio(3 / 4), '4:5');
  assert.equal(closestRatio(16 / 9), '16:9');
  assert.equal(closestRatio(1 / 4), '9:16');
  assert.equal(closestRatio(2.4), '16:9');
  assert.ok(fillsExactly(1080 / 1350, '4:5'));
});

test('postBoxOf: saved ratio wins; old posts detect from the first photo', () => {
  assert.deepEqual(postBoxOf({ aspectRatio: '9:16' }).ratio, '9:16');
  assert.equal(postBoxOf({ aspectRatio: '9:16' }).saved, true);
  assert.equal(postBoxOf({ images: [{ width: 1600, height: 900 }] }).ratio, '16:9');
  assert.equal(postBoxOf({ images: [{ width: 800, height: 3200 }] }).ratio, '9:16');
  assert.equal(postBoxOf({ images: [{}] }).ratio, '4:5');
  assert.equal(postBoxOf({}, 1.7).ratio, '16:9');
  assert.equal(postBoxOf({ aspectRatio: '1:1' as any, images: [{ width: 1000, height: 1000 }] }).ratio, '4:5');
});

test('caption tokens: phones, links, emails, tags, mentions; dates are not phones', () => {
  const t = tokenizeCaption('Call +91 98765 43210 or 0542-2345678, mail a@b.in, www.x.com, #Tag @user.name on 2026-11-01 ₹1,999');
  const k = t.filter((x) => x.kind !== 'text').map((x) => [x.kind, x.href || x.text]);
  assert.deepEqual(k, [
    ['phone', 'tel:+919876543210'],
    ['phone', 'tel:05422345678'],
    ['email', 'mailto:a@b.in'],
    ['url', 'https://www.x.com'],
    ['tag', '#Tag'],
    ['mention', '@user.name'],
  ]);
  assert.equal(t.map((x) => x.text).join(''), 'Call +91 98765 43210 or 0542-2345678, mail a@b.in, www.x.com, #Tag @user.name on 2026-11-01 ₹1,999');
});

test('editor geometry: Fit shows the whole photo, Fill always covers, text stays in the safe area', () => {
  const fit = photoRect({ w: 800, h: 3200, mode: 'fit', zoom: 1, panX: 0, panY: 0 }, 1080, 1350);
  assert.ok(fit.x >= 0 && fit.y >= -0.001 && fit.x + fit.w <= 1080.001 && fit.y + fit.h <= 1350.001);
  const fill = photoRect({ w: 1920, h: 1080, mode: 'fill', zoom: 1.5, panX: 5, panY: -5 }, 1080, 1350);
  assert.ok(fill.x <= 0 && fill.y <= 0 && fill.x + fill.w >= 1080 && fill.y + fill.h >= 1350);
  const p = clampPan({ w: 1000, h: 1000, zoom: 1, panX: 1, panY: 1 }, 1080, 1350);
  assert.ok(Math.abs(p.panX) < 0.2 && p.panY === 0);
  const c = clampTextCenter(0.99, 0.01, 0.3, 0.1);
  assert.ok(c.x <= 1 - 0.04 - 0.15 + 1e-9 && c.y >= 0.04 + 0.05 - 1e-9);
});
