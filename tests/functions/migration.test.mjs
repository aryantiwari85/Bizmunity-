/** Migration script test: dry-run writes nothing; --apply migrates legacy data without losing points. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

process.env.FIRESTORE_EMULATOR_HOST = (process.env.EMU_HOST || '127.0.0.1') + ':8080';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
const PROJECT = 'demo-migrate';
const app = admin.initializeApp({ projectId: PROJECT }, 'migrate');
const db = app.firestore();
const script = new URL('../../functions/scripts/migrate-v3.mjs', import.meta.url).pathname;
const run = (...a) => execFileSync('node', [script, '--project', PROJECT, ...a], { env: { ...process.env }, encoding: 'utf8' });

test('migration: dry run is the default and writes nothing; --apply migrates without losing points', async () => {
  await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  // legacy shapes (as written by the pre-v3 app)
  await db.doc('users/u1').set({ uid: 'u1', name: 'Asha', loyaltyPoints: 205, streakDays: 2, streak_c1: 2, lastCheckIn_c1: '2026-10-20' });
  await db.doc('users/u2').set({ uid: 'u2', name: 'Ravi', loyaltyPoints: 110, streakDays: 1, createdCommunitiesCount: 1 });
  await db.doc('communities/c1').set({ id: 'c1', name: 'Cafe', ownerId: 'u2' });
  await db.doc('communityMembers/c1_u1').set({ communityId: 'c1', userId: 'u1', role: 'member' });
  await db.doc('communityMembers/gone_u1').set({ communityId: 'gone', userId: 'u1', role: 'member' });
  await db.doc('check_ins/c1_u1_a').set({ userId: 'u1', communityId: 'c1', pointsEarned: 60, dateStr: '2026-10-19' });
  await db.doc('check_ins/c1_u1_b').set({ userId: 'u1', communityId: 'c1', pointsEarned: 40, dateStr: '2026-10-20' });
  await db.doc('posts/p1').set({ authorId: 'u1', content: 'old', mediaUrls: ['https://x/a.jpg', 'https://x/v.mp4'] });
  await db.doc('posts/p2').set({ authorId: 'u1', content: 'text only' });
  await db.doc('followers/u1_u2').set({ followerId: 'u1', targetId: 'u2', targetType: 'user' });

  const dry = run();
  assert.match(dry, /DRY RUN/);
  assert.equal((await db.doc('communities/c1/members/u1').get()).exists, false);
  assert.equal((await db.doc('users/u1').get()).data().legacyPoints, undefined);

  const out = run('--apply');
  assert.match(out, /APPLY/);
  const u1 = (await db.doc('users/u1').get()).data();
  assert.equal(u1.loyaltyPoints, 205, 'original total untouched');
  assert.equal(u1.legacyPoints, 105, '205 total - 100 attributable check-in points');
  assert.equal(u1.isPrivate, false);
  assert.equal(u1.accountType, 'personal');
  const m = (await db.doc('communities/c1/members/u1').get()).data();
  assert.equal(m.points, 100);
  assert.equal(m.currentStreak, 2);
  assert.equal(m.medal, 'bronze');
  assert.equal(m.totalVisits, 2);
  assert.ok((await db.doc('users/u1/memberships/c1').get()).exists);
  assert.equal((await db.doc('communities/gone/members/u1').get()).exists, false);
  const owner = (await db.doc('communities/c1/members/u2').get()).data();
  assert.equal(owner.role, 'owner');
  const u2 = (await db.doc('users/u2').get()).data();
  assert.equal(u2.accountType, 'business');
  assert.equal(u2.legacyPoints, 110);
  const c1 = (await db.doc('communities/c1').get()).data();
  assert.equal(c1.type, 'public');
  assert.equal(c1.silverThreshold, 10000);
  assert.equal(c1.goldThreshold, 25000);
  const p1 = (await db.doc('posts/p1').get()).data();
  assert.equal(p1.visibility, 'public');
  assert.deepEqual(p1.images, [{ url: 'https://x/a.jpg' }]);
  assert.equal((await db.doc('posts/p2').get()).data().images, undefined);
  assert.equal((await db.doc('followers/u1_u2').get()).data().status, 'accepted');
  // idempotent: second apply changes nothing important
  const again = run('--apply');
  assert.match(again, /"membersCreated": 0/);
  assert.equal((await db.doc('users/u1').get()).data().legacyPoints, 105);
  await app.delete();
});
