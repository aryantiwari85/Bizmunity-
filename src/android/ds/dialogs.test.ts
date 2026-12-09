import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmDialog, promptDialog, subscribeDialogs, settleDialog, pendingDialogCount, type DialogRequest } from './dialogStore';
import { pushBack, popBack, backStackDepth } from './backStack';
import { resolveToggle } from './toggleLogic';
import { parseDateValue, formatDateValue, displayDateValue } from './dateValue';

test('useConfirm()/confirmDialog resolves true on the primary action and false on cancel, one at a time', async () => {
  let q: DialogRequest[] = [];
  const un = subscribeDialogs((x) => (q = x));
  const a = confirmDialog({ title: 'Delete this post?', variant: 'danger' });
  const b = confirmDialog({ title: 'Second' });
  assert.equal(pendingDialogCount(), 2);
  assert.equal(q[0].kind, 'confirm');
  assert.equal((q[0] as any).opts.title, 'Delete this post?');
  settleDialog(q[0].id, true);
  assert.equal(await a, true);
  assert.equal((q[0] as any).opts.title, 'Second');
  settleDialog(q[0].id, false);
  assert.equal(await b, false);
  assert.equal(pendingDialogCount(), 0);
  un();
});

test('InputDialog/promptDialog resolves the text, or null when cancelled', async () => {
  let q: DialogRequest[] = [];
  const un = subscribeDialogs((x) => (q = x));
  const p = promptDialog({ title: 'Why are you reporting this account?' });
  settleDialog(q[0].id, 'Spam account');
  assert.equal(await p, 'Spam account');
  const p2 = promptDialog({ title: 'x' });
  settleDialog(q[0].id, null);
  assert.equal(await p2, null);
  un();
});

test('back stack: Android back closes the top-most overlay first', () => {
  const closed: string[] = [];
  const offA = pushBack(() => closed.push('viewer'));
  const offB = pushBack(() => closed.push('comments'));
  assert.equal(backStackDepth(), 2);
  assert.equal(popBack(), true);
  assert.deepEqual(closed, ['comments']);
  offB();
  assert.equal(popBack(), true);
  assert.deepEqual(closed, ['comments', 'viewer']);
  offA();
  assert.equal(popBack(), false);
});

test('shared like/save toggle: optimistic value while saving, count keeps +1 until the server counter moves', () => {
  const now = 10_000;
  assert.deepEqual(resolveToggle(undefined, false, 4, now), { on: false, count: 4 });
  const pending = { on: true, origOn: false, baseCount: 4, pending: true, settledAt: 0 };
  assert.deepEqual(resolveToggle(pending, false, 4, now), { on: true, count: 5 });
  // saved; listener agrees; counter not updated yet -> still 5
  const settled = { ...pending, pending: false, settledAt: now - 100 };
  assert.deepEqual(resolveToggle(settled, true, 4, now), { on: true, count: 5 });
  // Cloud Function bumped the counter -> server count wins
  assert.deepEqual(resolveToggle(settled, true, 5, now), { on: true, count: 5 });
  // unlike in the other view (server false) -> count back to 4
  assert.deepEqual(resolveToggle({ ...settled, on: false }, false, 4, now), { on: false, count: 4 });
  // server never agreed within 3 s -> server value wins
  assert.deepEqual(resolveToggle(settled, false, 4, now + 5000).on, false);
});

test('date field values use the native input formats', () => {
  const p = parseDateValue('1998-04-12', new Date());
  assert.deepEqual([p.y, p.mo, p.d], [1998, 4, 12]);
  assert.equal(formatDateValue(p, 'date'), '1998-04-12');
  assert.equal(formatDateValue({ y: 2026, mo: 2, d: 31, h: 18, mi: 30 }, 'datetime'), '2026-02-28T18:30'); // clamps the day
  assert.equal(displayDateValue('2026-10-31T18:05', 'datetime'), '31 Oct 2026, 6:05 PM');
  assert.equal(displayDateValue('1998-04-12', 'date'), '12 Apr 1998');
  assert.equal(displayDateValue('', 'date'), '');
});
