import { onCall, HttpsError } from 'firebase-functions/v2/https';
import {
  db, FieldValue, REGION, requireAuth, nowIso, todayUtc, communityRef, memberRef, userRef, assertId,
  effectiveStatus, applyPoints, userBasics, membershipRef, membershipMirror, newMemberDoc,
} from './common';
import { computeStreak, scanPoints, DEFAULT_ENGAGEMENT } from './logic';

const opts = { region: REGION };

/**
 * QR check-in, computed on the server. Points, streaks and medals are only ever written here
 * (and in the other server functions), never by the app.
 */
export const checkIn = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const code = typeof req.data?.checkInCode === 'string' ? req.data.checkInCode : '';
  const basics = await userBasics(uid);
  const today = todayUtc();
  const dayRef = db.doc(`check_ins/${cid}_${uid}_${today}`);

  return db.runTransaction(async (tx) => {
    const [cs, ms, ds, us] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid)), tx.get(dayRef), tx.get(userRef(uid))]);
    if (!cs.exists) return { success: false, message: 'Community not found or has been removed.' };
    const c = cs.data()!;
    const settings = c.checkInSettings || {};
    if (settings.enabled === false) return { success: false, message: `${c.name} does not currently have Daily Check-In enabled.` };
    if (settings.checkInCode && settings.checkInCode !== code) return { success: false, message: 'This Check-In QR is outdated or invalid. Please scan the current QR from the business.' };

    let m: any = ms.exists ? ms.data() : null;
    const st = effectiveStatus(m);
    if (st === 'banned') return { success: false, message: `You are banned from ${c.name}.` };
    if (st === 'suspended') {
      const until = m.suspendedUntil?.toDate?.().toLocaleDateString('en-IN') || '';
      return { success: false, message: `Your membership in ${c.name} is suspended${until ? ' until ' + until : ''}. Your points are safe.` };
    }
    if (ds.exists) {
      const ex = ds.data()!;
      return { success: false, alreadyCheckedIn: true, streak: ex.streak || 1, communityName: c.name, communityId: cid, message: `You've already checked in at ${c.name} today! Come back tomorrow to continue your streak.` };
    }

    // Scanning a public community's check-in QR joins it (as before, when anyone could check in).
    let joinedNow = false;
    if (st !== 'active') {
      if ((c.type || 'public') === 'private') return { success: false, message: `${c.name} is invite-only. Join with an invite first, then scan again.` };
      const firstJoin = !m;
      m = m
        ? { ...m, status: 'active', role: m.role === 'owner' ? 'owner' : 'member', suspendedUntil: null, rejoinedAt: nowIso() }
        : { ...newMemberDoc(cid, uid, 'member', basics), joinedVia: 'checkin' };
      tx.set(memberRef(cid, uid), m, { merge: true });
      tx.set(db.doc(`communityMembers/${cid}_${uid}`), { communityId: cid, userId: uid, role: m.role, joinedAt: m.joinedAt || nowIso() });
      tx.update(communityRef(cid), { memberCount: FieldValue.increment(1) });
      tx.set(userRef(uid), { joinedCommunitiesCount: FieldValue.increment(1) }, { merge: true });
      joinedNow = true;
      const joinPts = c.engagementPoints?.join ?? DEFAULT_ENGAGEMENT.join;
      if (firstJoin && joinPts > 0) {
        const r = applyPoints(tx, cid, uid, c, m, joinPts, { type: 'join', description: `Joined ${c.name}` });
        m = { ...m, points: r.points, medal: r.medal };
      }
    }

    // Legacy per-community streak fields on the user doc are honoured once (migration fallback).
    const ud = us.data() || {};
    const lastDate = m.lastScanDate || ud[`lastCheckIn_${cid}`] || undefined;
    const curStreak = m.currentStreak || ud[`streak_${cid}`] || 0;
    const streak = computeStreak(settings.streakType, lastDate, curStreak, today, !!settings.streakProtection);
    const pts = scanPoints(settings.pointsPerCheckIn ?? 10, settings.milestones, streak);
    const longest = Math.max(m.longestStreak || 0, streak.newStreak);

    const record = {
      id: dayRef.id, userId: uid, communityId: cid, communityName: c.name, streak: streak.newStreak,
      pointsEarned: pts.total, milestoneReward: pts.milestoneReward || null, dateStr: today, timestamp: nowIso(), streakType: settings.streakType || 'daily',
    };
    tx.set(dayRef, record);
    tx.set(db.doc(`communityCheckins/${dayRef.id}`), record);
    tx.set(db.doc(`communityAnalytics/${cid}`), { communityId: cid, totalCheckins: FieldValue.increment(1), totalPointsAwarded: FieldValue.increment(pts.total), updatedAt: nowIso() }, { merge: true });
    const histRef = db.collection('reward_history').doc();
    tx.set(histRef, {
      id: histRef.id, userId: uid, businessId: cid, communityId: cid, businessName: c.name, points: pts.total, type: 'earned',
      description: pts.milestoneReward ? `Checked in at ${c.name} (Day ${streak.newStreak} streak! Milestone: ${pts.milestoneReward})` : `Check-in at ${c.name} (streak ${streak.newStreak})`,
      date: new Date().toLocaleDateString('en-IN'), time: new Date().toLocaleTimeString('en-IN'), createdAt: nowIso(),
    });

    const scanUpdate = {
      currentStreak: streak.newStreak, longestStreak: longest, lastScanAt: FieldValue.serverTimestamp(), lastScanDate: today,
      totalVisits: (m.totalVisits || 0) + 1, status: 'active',
    };
    const r1 = applyPoints(tx, cid, uid, c, { ...m, ...scanUpdate, lastScanAt: null }, pts.base, { type: 'scan', description: `QR check-in at ${c.name}` }, scanUpdate);
    let r = r1;
    if (pts.bonus > 0) {
      r = applyPoints(tx, cid, uid, c, { ...m, ...scanUpdate, lastScanAt: null, points: r1.points, medal: r1.medal, medalHistory: m.medalHistory }, pts.bonus, { type: 'streak_bonus', description: `Streak bonus: day ${streak.newStreak}${pts.milestoneReward ? ' — ' + pts.milestoneReward : ''}` }, scanUpdate);
    }
    // the mirror: lastScanAt as a server timestamp
    tx.set(membershipRef(uid, cid), { lastScanAt: FieldValue.serverTimestamp() }, { merge: true });

    return {
      success: true, streak: streak.newStreak, longestStreak: longest, pointsEarned: pts.total, bonusPoints: pts.bonus,
      milestoneReward: pts.milestoneReward || null, communityName: c.name, communityId: cid, points: r.points, medal: r.medal,
      newMedal: r1.upgradedTo || r.upgradedTo || null, joinedNow,
    };
  });
});

/**
 * Spend points on a reward. A community's points can only be spent on that community's rewards;
 * rewards with no community are paid from the legacy (pre-v3) points balance.
 */
export const redeemReward = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const rewardId = assertId(req.data?.rewardId, 'reward');
  return db.runTransaction(async (tx) => {
    let rs = await tx.get(db.doc(`rewards/${rewardId}`));
    if (!rs.exists) rs = await tx.get(db.doc(`communityRewards/${rewardId}`));
    if (!rs.exists) throw new HttpsError('not-found', 'Reward not found.');
    const reward = rs.data()!;
    if (reward.active === false) throw new HttpsError('failed-precondition', 'This reward is no longer available.');
    const cost = Math.floor(Number(reward.pointsCost));
    if (!Number.isFinite(cost) || cost <= 0) throw new HttpsError('failed-precondition', 'This reward has no valid price.');
    const histRef = db.collection('rewardHistory').doc();
    const item: Record<string, any> = {
      id: histRef.id, userId: uid, rewardId, rewardTitle: reward.title || 'Reward', pointsSpent: cost, redeemedAt: nowIso(), status: 'active',
      communityId: reward.communityId || null, communityName: reward.communityName || null,
    };
    if (reward.communityId) {
      const cid = reward.communityId;
      const [cs, ms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid))]);
      const c = cs.data();
      const m = ms.data();
      const st = effectiveStatus(m);
      if (!c || !m || !['active', 'suspended'].includes(st || '')) throw new HttpsError('permission-denied', `Only members of ${reward.communityName || 'this community'} can redeem its rewards.`);
      if ((m.points || 0) < cost) throw new HttpsError('failed-precondition', `Not enough points in ${c.name}. You have ${m.points || 0}, this needs ${cost}.`);
      const r = applyPoints(tx, cid, uid, c, m, -cost, { type: 'redeem', description: `Redeemed: ${reward.title || 'reward'}` });
      tx.set(histRef, { ...item, balanceAfter: r.points });
      tx.set(db.doc(`communityAnalytics/${cid}`), { totalRedemptions: FieldValue.increment(1) }, { merge: true });
      return item;
    }
    const us = await tx.get(userRef(uid));
    const legacy = us.data()?.loyaltyPoints || 0;
    if (legacy < cost) throw new HttpsError('failed-precondition', `Not enough points. You have ${legacy}, this needs ${cost}.`);
    tx.update(userRef(uid), { loyaltyPoints: FieldValue.increment(-cost), updatedAt: nowIso() });
    tx.set(histRef, { ...item, paidFrom: 'legacy' });
    return item;
  });
});
