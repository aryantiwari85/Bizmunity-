#!/usr/bin/env node
/**
 * Bizmunity v3 data migration.  DRY-RUN BY DEFAULT — nothing is written unless you pass --apply.
 *
 *   cd functions
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json node scripts/migrate-v3.mjs            # dry run (report only)
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json node scripts/migrate-v3.mjs --apply    # write
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/migrate-v3.mjs --project demo-bizmunity         # against the emulator
 *
 * What it does (idempotent, never deletes data):
 *  1. users: isPrivate=false when missing; accountType='business' for anyone who owns a community;
 *     points: check-in points that can be attributed to a community (check_ins.pointsEarned) move to that
 *     community's member doc; everything else is kept as legacyPoints (loyaltyPoints is NOT changed or removed).
 *  2. communities: type='public', isHidden=false, requireApproval=false, managerIds=[], silver/gold 10000/25000,
 *     vipPerks=[], engagementPoints {post:20, comment:5, join:15} when missing.
 *  3. members: every old communityMembers/{cid_uid} doc (+ owners) gets communities/{cid}/members/{uid}
 *     and users/{uid}/memberships/{cid}; old streak_{cid}/lastCheckIn_{cid} user fields become the member streak.
 *  4. posts: visibility='public' when missing; images[] built from mediaUrls/imageUrl (videos skipped) when missing.
 *  5. followers: status='accepted' when missing (+ the following/{id} mirror).
 */
import admin from 'firebase-admin';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const projIdx = args.indexOf('--project');
const projectId = projIdx >= 0 ? args[projIdx + 1] : process.env.GCLOUD_PROJECT || undefined;

admin.initializeApp(projectId ? { projectId } : undefined);
const db = admin.firestore();
const { FieldValue } = admin.firestore;

const DEFAULT_SILVER = 10000;
const DEFAULT_GOLD = 25000;
const VIDEO_RE = /\.(mp4|webm|mov|m3u8)(\?|$)|youtube\.com|youtu\.be|vimeo\.com/i;
const now = new Date().toISOString();

const report = { users: 0, usersChanged: 0, legacyPointsTotal: 0, attributedPoints: 0, communities: 0, communitiesChanged: 0, membersCreated: 0, membersSkippedNoCommunity: 0, posts: 0, postsChanged: 0, follows: 0, followsChanged: 0, writes: 0 };
const log = [];

let batch = db.batch();
let pending = 0;
async function write(ref, data, note) {
  report.writes++;
  log.push(`${APPLY ? 'WRITE' : 'would write'} ${ref.path} ${note ? '— ' + note : ''}`);
  if (!APPLY) return;
  batch.set(ref, data, { merge: true });
  if (++pending >= 400) {
    await batch.commit();
    batch = db.batch();
    pending = 0;
  }
}

function medalFor(points, silver, gold) {
  if (points >= gold) return 'gold';
  if (points >= silver) return 'silver';
  if (points >= 1) return 'bronze';
  return null;
}

async function main() {
  console.log(`Bizmunity v3 migration — ${APPLY ? 'APPLY (writing!)' : 'DRY RUN (no writes)'}${projectId ? ' — project ' + projectId : ''}`);
  const [usersSnap, commSnap, cmSnap, checkSnap, postsSnap, followSnap] = await Promise.all([
    db.collection('users').get(),
    db.collection('communities').get(),
    db.collection('communityMembers').get(),
    db.collection('check_ins').get(),
    db.collection('posts').get(),
    db.collection('followers').get(),
  ]);
  const communities = new Map(commSnap.docs.map((d) => [d.id, d.data()]));
  const users = new Map(usersSnap.docs.map((d) => [d.id, d.data()]));

  // attributable points: sum of check-in points per (user, community)
  const attributed = new Map(); // `${uid}|${cid}` -> { points, visits, lastDate }
  for (const d of checkSnap.docs) {
    const c = d.data();
    if (!c.userId || !c.communityId) continue;
    const k = `${c.userId}|${c.communityId}`;
    const cur = attributed.get(k) || { points: 0, visits: 0, lastDate: '' };
    cur.points += Number(c.pointsEarned) || 0;
    cur.visits += 1;
    if ((c.dateStr || '') > cur.lastDate) cur.lastDate = c.dateStr || '';
    attributed.set(k, cur);
  }

  // 2. communities
  for (const [cid, c] of communities) {
    report.communities++;
    const patch = {};
    if (!c.type) patch.type = 'public';
    if (c.isHidden === undefined) patch.isHidden = false;
    if (c.requireApproval === undefined) patch.requireApproval = false;
    if (!Array.isArray(c.managerIds)) patch.managerIds = [];
    if (!Number.isInteger(c.silverThreshold)) patch.silverThreshold = DEFAULT_SILVER;
    if (!Number.isInteger(c.goldThreshold)) patch.goldThreshold = DEFAULT_GOLD;
    if (!Array.isArray(c.vipPerks)) patch.vipPerks = [];
    if (!c.engagementPoints) patch.engagementPoints = { post: 20, comment: 5, join: 15 };
    if (Object.keys(patch).length) {
      report.communitiesChanged++;
      await write(db.doc(`communities/${cid}`), patch, Object.keys(patch).join(','));
    }
  }

  // 3. members (old flat docs + owners)
  const memberPairs = new Map(); // `${uid}|${cid}` -> role
  for (const d of cmSnap.docs) {
    const m = d.data();
    if (m.userId && m.communityId) memberPairs.set(`${m.userId}|${m.communityId}`, m.role === 'owner' ? 'owner' : 'member');
  }
  for (const [cid, c] of communities) if (c.ownerId) memberPairs.set(`${c.ownerId}|${cid}`, 'owner');
  for (const k of attributed.keys()) if (!memberPairs.has(k)) memberPairs.set(k, 'member');

  const existingMembers = new Set();
  for (const k of memberPairs.keys()) {
    const [uid, cid] = k.split('|');
    if (!communities.has(cid)) continue;
    const s = await db.doc(`communities/${cid}/members/${uid}`).get();
    if (s.exists) existingMembers.add(k);
  }

  const attributedPerUser = new Map();
  for (const [k, role] of memberPairs) {
    const [uid, cid] = k.split('|');
    const c = communities.get(cid);
    if (!c) {
      report.membersSkippedNoCommunity++;
      log.push(`skip member ${k}: community document does not exist`);
      continue;
    }
    if (existingMembers.has(k)) continue;
    const u = users.get(uid) || {};
    const a = attributed.get(k) || { points: 0, visits: 0, lastDate: '' };
    const silver = Number.isInteger(c.silverThreshold) ? c.silverThreshold : DEFAULT_SILVER;
    const gold = Number.isInteger(c.goldThreshold) ? c.goldThreshold : DEFAULT_GOLD;
    const streak = Number(u[`streak_${cid}`]) || 0;
    const medal = medalFor(a.points, silver, gold);
    const member = {
      uid,
      communityId: cid,
      role,
      status: 'active',
      suspendedUntil: null,
      points: a.points,
      currentStreak: streak,
      longestStreak: streak,
      lastScanAt: null,
      lastScanDate: u[`lastCheckIn_${cid}`] || a.lastDate || null,
      medal,
      medalHistory: medal ? [{ medal, at: now, points: a.points }] : [],
      totalVisits: a.visits,
      name: u.name || '',
      username: u.username || '',
      avatar: u.avatar && String(u.avatar).length < 2048 ? u.avatar : '',
      joinedAt: now,
      migratedAt: now,
    };
    report.membersCreated++;
    report.attributedPoints += a.points;
    attributedPerUser.set(uid, (attributedPerUser.get(uid) || 0) + a.points);
    await write(db.doc(`communities/${cid}/members/${uid}`), member, `role=${role} points=${a.points} streak=${streak}`);
    await write(db.doc(`users/${uid}/memberships/${cid}`), {
      ...member,
      communityName: c.name || 'Community',
      communityHandle: c.handle || '',
      communityLogo: c.logoUrl && String(c.logoUrl).length < 2048 ? c.logoUrl : '',
      communityType: c.type || 'public',
      silverThreshold: silver,
      goldThreshold: gold,
    });
    if (a.points > 0) {
      await write(db.collection(`communities/${cid}/members/${uid}/history`).doc('migration'), {
        type: 'migration',
        points: a.points,
        balance: a.points,
        description: 'Points from check-ins before per-community rewards',
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  }

  // 1. users
  for (const [uid, u] of users) {
    report.users++;
    const patch = {};
    if (u.isPrivate === undefined) patch.isPrivate = false;
    const owns = [...communities.values()].some((c) => c.ownerId === uid);
    if (!u.accountType) patch.accountType = owns || (u.createdCommunitiesCount || 0) > 0 ? 'business' : 'personal';
    if (u.legacyPoints === undefined) {
      const legacy = Math.max(0, (Number(u.loyaltyPoints) || 0) - (attributedPerUser.get(uid) || 0));
      patch.legacyPoints = legacy;
      patch.legacyPointsMigratedAt = now;
      report.legacyPointsTotal += legacy;
    }
    if (Object.keys(patch).length) {
      report.usersChanged++;
      await write(db.doc(`users/${uid}`), patch, JSON.stringify(patch));
    }
  }

  // 4. posts
  for (const d of postsSnap.docs) {
    report.posts++;
    const p = d.data();
    const patch = {};
    if (!p.visibility) patch.visibility = 'public';
    if (!Array.isArray(p.images)) {
      const urls = Array.isArray(p.mediaUrls) ? p.mediaUrls.filter((x) => typeof x === 'string' && x && !VIDEO_RE.test(x)) : p.imageUrl ? [p.imageUrl] : [];
      if (urls.length) patch.images = urls.slice(0, 5).map((url) => ({ url }));
    }
    if (Object.keys(patch).length) {
      report.postsChanged++;
      await write(d.ref, patch, Object.keys(patch).join(','));
    }
  }

  // 5. follows
  for (const d of followSnap.docs) {
    report.follows++;
    const f = d.data();
    if (!f.status) {
      report.followsChanged++;
      await write(d.ref, { status: 'accepted' }, 'status=accepted');
      if (f.followerId && f.targetId) {
        await write(db.doc(`following/${f.followerId}_${f.targetId}`), { userId: f.followerId, targetId: f.targetId, createdAt: f.createdAt || now }, 'mirror');
      }
    }
  }

  if (APPLY && pending) await batch.commit();
  console.log(log.join('\n'));
  console.log('\nSummary:', JSON.stringify(report, null, 2));
  if (!APPLY) console.log('\nDRY RUN — nothing was written. Re-run with --apply to write these changes.');
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
