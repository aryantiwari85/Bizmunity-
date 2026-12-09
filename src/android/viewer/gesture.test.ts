import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockAxis, settleDirection, velocityOf, isDoubleTap, rubberBand, AXIS_LOCK_PX, COVERFLOW, coverflowLayout, coverflowOffset, coverflowStyle, easeOutCubic } from './gesture';

test('axis stays unlocked under ~8 px, then locks to the dominant direction', () => {
  assert.equal(AXIS_LOCK_PX, 8);
  assert.equal(lockAxis(3, 4), null);
  assert.equal(lockAxis(7, -7), null);
  assert.equal(lockAxis(20, 4), 'x');
  assert.equal(lockAxis(-30, 10), 'x');
  assert.equal(lockAxis(2, -15), 'y');
  // a 45° drag pages between posts (vertical bias), so it never fights the carousel
  assert.equal(lockAxis(12, 12), 'y');
});

test('settle: distance past 20% of the page or a flick changes page; edges hold', () => {
  assert.equal(settleDirection(-200, 0, 800, true, true), 1); // up 25% -> next
  assert.equal(settleDirection(200, 0, 800, true, true), -1); // down -> previous
  assert.equal(settleDirection(-100, 0.1, 800, true, true), 0); // small, slow -> snap back
  assert.equal(settleDirection(-40, -0.9, 800, true, true), 1); // short fast flick -> next
  assert.equal(settleDirection(-5, -2, 800, true, true), 0); // jitter is not a flick
  assert.equal(settleDirection(-300, 0, 800, true, false), 0); // last page: stay
  assert.equal(settleDirection(300, 0, 800, false, true), 0); // first page: stay
  // a flick decides by its own direction even if the finger drifted back a little
  assert.equal(settleDirection(-30, 0.8, 800, true, true), -1);
});

test('velocity uses the last ~100 ms of samples', () => {
  const s = [
    { t: 0, v: 0 },
    { t: 50, v: -10 },
    { t: 400, v: -20 },
    { t: 450, v: -70 },
    { t: 500, v: -120 },
  ];
  assert.equal(velocityOf(s), -1);
  assert.equal(velocityOf([{ t: 0, v: 0 }]), 0);
});

test('double tap: two taps within 300 ms and 40 px', () => {
  assert.equal(isDoubleTap(null, { t: 0, x: 0, y: 0 }), false);
  assert.equal(isDoubleTap({ t: 0, x: 100, y: 100 }, { t: 200, x: 110, y: 105 }), true);
  assert.equal(isDoubleTap({ t: 0, x: 100, y: 100 }, { t: 400, x: 100, y: 100 }), false);
  assert.equal(isDoubleTap({ t: 0, x: 100, y: 100 }, { t: 100, x: 200, y: 100 }), false);
});

test('rubber band only resists past the edge and never exceeds half a page', () => {
  assert.equal(rubberBand(120, false, 800), 120);
  const r = rubberBand(600, true, 800);
  assert.ok(r > 0 && r < 400, String(r));
  assert.ok(rubberBand(-600, true, 800) < 0);
});

test('v3.4.1 cover-flow: 84% cards, 12px gap, d clamped to [-1, 1]', () => {
  const L = coverflowLayout(360);
  assert.equal(L.cardW, 302);
  assert.equal(L.pitch, 314);
  assert.equal(L.side, 29);
  assert.equal(coverflowOffset(2, 2, L.pitch, L.cardW), 0);
  assert.equal(coverflowOffset(3, 2, L.pitch, L.cardW), 1); // neighbour sits past 1 card width -> clamped
  assert.equal(coverflowOffset(0, 2, L.pitch, L.cardW), -1);
  assert.ok(Math.abs(coverflowOffset(1, 0.5, L.pitch, L.cardW) - 0.5199) < 0.001);
});

test('v3.4.1 cover-flow: centre card flat; neighbours tilt 25deg, scale 0.90, opacity 0.55; reduced motion = plain slide', () => {
  assert.deepEqual(coverflowStyle(0, 302), { transform: 'none', opacity: 1 });
  const r = coverflowStyle(1, 302);
  assert.match(r.transform, /perspective\(1000px\) rotateY\(-25deg\) scale\(0\.9\)/);
  assert.equal(r.opacity, 0.55);
  const l = coverflowStyle(-1, 302);
  assert.match(l.transform, /rotateY\(25deg\)/);
  // the inner edge is kept in place (the right neighbour shifts left, the left one right) so it still peeks
  assert.ok(Number(/translate3d\((-?[\d.]+)px/.exec(r.transform)![1]) < 0);
  assert.ok(Number(/translate3d\((-?[\d.]+)px/.exec(l.transform)![1]) > 0);
  const h = coverflowStyle(0.5, 302);
  assert.match(h.transform, /rotateY\(-12\.5deg\) scale\(0\.95\)/);
  assert.equal(h.opacity, 0.775);
  assert.deepEqual(coverflowStyle(0.7, 302, true), { transform: 'none', opacity: 1 });
});

test('v3.4.1 cover-flow: a slow drag past 35% of the card commits, less springs back; one slide per swipe', () => {
  assert.equal(COVERFLOW.commit, 0.35);
  assert.equal(settleDirection(-110, 0.05, 302, true, true, COVERFLOW.commit), 1); // 36%
  assert.equal(settleDirection(-95, 0.05, 302, true, true, COVERFLOW.commit), 0); // 31% -> back
  assert.equal(settleDirection(120, 0, 302, true, true, COVERFLOW.commit), -1);
  assert.equal(settleDirection(-30, -0.9, 302, true, true, COVERFLOW.commit), 1); // fast flick
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.8);
});
