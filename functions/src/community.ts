import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { randomBytes } from 'crypto';
import {
  db, FieldValue, Timestamp, REGION, requireAuth, str, nowIso, communityRef, memberRef, membershipRef, userRef,
  assertId, effectiveStatus, isAdminOf, roleOf, membershipMirror, notify, userBasics, applyPoints, newMemberDoc,
} from './common';
import { DEFAULT_ENGAGEMENT, makeInviteCode, normalizeCode, canModerate, MOD_REASONS, SUSPEND_DAYS, ModAction } from './logic';
import { Transaction } from 'firebase-admin/firestore';

const opts = { region: REGION };
const APP_URL = process.env.PUBLIC_APP_URL || 'https://bizmunity.web.app';

/**
 * Makes `uid` an active member inside a transaction. All reads (community `c`, existing member `m`)
 * must have been done by the caller. Returns whether this is the person's first-ever join.
 */
function activateMember(tx: Transaction, cid: string, c: any, uid: string, m: any, basics: { name: string; username: string; avatar: string }, via: string) {
  const firstJoin = !m;
  const member = m
    ? { ...m, status: 'active', role: m.role === 'owner' ? 'owner' : 'member', suspendedUntil: null, name: basics.name, username: basics.username, avatar: basics.avatar, rejoinedAt: nowIso(), joinedVia: via }
    : { ...newMemberDoc(cid, uid, 'member', basics), joinedVia: via };
  tx.set(memberRef(cid, uid), member, { merge: true });
  tx.set(membershipRef(uid, cid), membershipMirror(cid, c, member));
  tx.set(db.doc(`communityMembers/${cid}_${uid}`), { communityId: cid, userId: uid, role: member.role, joinedAt: member.joinedAt || nowIso() });
  tx.update(communityRef(cid), { memberCount: FieldValue.increment(1), updatedAt: nowIso() });
  tx.set(userRef(uid), { joinedCommunitiesCount: FieldValue.increment(1) }, { merge: true });
  const joinPts = c?.engagementPoints?.join ?? DEFAULT_ENGAGEMENT.join;
  if (firstJoin && joinPts > 0) {
    applyPoints(tx, cid, uid, c, member, joinPts, { type: 'join', description: `Joined ${c?.name || 'the community'}` });
  }
  return { firstJoin, member };
}

function deactivateMember(tx: Transaction, cid: string, c: any, uid: string, m: any, status: 'left' | 'kicked' | 'banned', extra: Record<string, any> = {}) {
  const wasActive = ['active', 'suspended'].includes(m?.status);
  tx.set(memberRef(cid, uid), { status, role: 'member', suspendedUntil: null, updatedAt: nowIso(), ...extra }, { merge: true });
  tx.delete(membershipRef(uid, cid));
  tx.delete(db.doc(`communityMembers/${cid}_${uid}`));
  const cu: Record<string, any> = { updatedAt: nowIso() };
  if (wasActive) cu.memberCount = FieldValue.increment(-1);
  if ((c?.managerIds || []).includes(uid)) cu.managerIds = FieldValue.arrayRemove(uid);
  tx.update(communityRef(cid), cu);
  if (wasActive) tx.set(userRef(uid), { joinedCommunitiesCount: FieldValue.increment(-1) }, { merge: true });
}

async function getAdminCommunity(cid: string, uid: string, ownerOnly = false) {
  const snap = await communityRef(cid).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Community not found.');
  const c = snap.data()!;
  if (ownerOnly ? c.ownerId !== uid : !isAdminOf(c, uid)) throw new HttpsError('permission-denied', ownerOnly ? 'Only the owner can do this.' : 'Only community admins can do this.');
  return c;
}

// ---------------- Join / leave ----------------

export const joinCommunity = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const basics = await userBasics(uid);
  return db.runTransaction(async (tx) => {
    const [cs, ms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid))]);
    if (!cs.exists) throw new HttpsError('not-found', 'Community not found.');
    const c = cs.data()!;
    const m = ms.exists ? ms.data() : null;
    const st = effectiveStatus(m);
    if (st === 'banned') throw new HttpsError('permission-denied', 'You were banned from this community and cannot rejoin.');
    if (st === 'active' || st === 'suspended') return { joined: true, already: true };
    if ((c.type || 'public') === 'private') throw new HttpsError('failed-precondition', 'This community is invite-only. Ask an admin for an invite link or code.');
    activateMember(tx, cid, c, uid, m, basics, 'public_join');
    return { joined: true };
  }).then(async (r) => {
    if (!r.already) {
      const c = (await communityRef(cid).get()).data();
      if (c?.ownerId && c.ownerId !== uid) await notify(c.ownerId, { type: 'community_update', title: 'New Community Member', message: `${basics.name} joined ${c.name}!`, targetId: cid, actorId: uid, actorName: basics.name });
    }
    return r;
  });
});

export const leaveCommunity = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  return db.runTransaction(async (tx) => {
    const [cs, ms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid))]);
    if (!cs.exists) throw new HttpsError('not-found', 'Community not found.');
    const c = cs.data()!;
    if (c.ownerId === uid) throw new HttpsError('failed-precondition', 'The owner cannot leave their own community.');
    const m = ms.data();
    if (!m || !['active', 'suspended'].includes(m.status)) return { left: true };
    deactivateMember(tx, cid, c, uid, m, 'left'); // points are kept for a later rejoin
    return { left: true };
  });
});

// ---------------- Join requests (private + requireApproval) ----------------

export const requestToJoin = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const basics = await userBasics(uid);
  const res = await db.runTransaction(async (tx) => {
    const reqRef = db.doc(`communities/${cid}/joinRequests/${uid}`);
    const [cs, ms, rs] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid)), tx.get(reqRef)]);
    if (!cs.exists) throw new HttpsError('not-found', 'Community not found.');
    const c = cs.data()!;
    const st = effectiveStatus(ms.data());
    if (st === 'banned') throw new HttpsError('permission-denied', 'You were banned from this community.');
    if (st === 'active' || st === 'suspended') return { status: 'member', c };
    if ((c.type || 'public') !== 'private') throw new HttpsError('failed-precondition', 'This community is public — just tap Join.');
    if (!c.requireApproval) throw new HttpsError('failed-precondition', 'This community only accepts members by invite.');
    if (rs.exists && rs.data()!.status === 'pending') return { status: 'pending', c };
    tx.set(reqRef, { uid, name: basics.name, username: basics.username, avatar: basics.avatar, status: 'pending', createdAt: FieldValue.serverTimestamp() });
    return { status: 'pending', c, isNew: true };
  });
  if ((res as any).isNew) {
    const c = res.c;
    for (const admin of [c.ownerId, ...(c.managerIds || [])]) {
      await notify(admin, { type: 'join_request', title: 'Join request', message: `${basics.name} asked to join ${c.name}.`, targetId: cid, actorId: uid, actorName: basics.name });
    }
  }
  return { status: res.status };
});

export const cancelJoinRequest = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  await db.doc(`communities/${cid}/joinRequests/${uid}`).delete();
  return { ok: true };
});

export const respondJoinRequest = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const target = assertId(req.data?.uid, 'user');
  const approve = req.data?.approve === true;
  const c0 = await getAdminCommunity(cid, uid);
  const basics = await userBasics(target);
  await db.runTransaction(async (tx) => {
    const reqRef = db.doc(`communities/${cid}/joinRequests/${target}`);
    const [cs, ms, rs] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, target)), tx.get(reqRef)]);
    if (!rs.exists || rs.data()!.status !== 'pending') throw new HttpsError('failed-precondition', 'This request is no longer pending.');
    const m = ms.data();
    if (effectiveStatus(m) === 'banned') throw new HttpsError('failed-precondition', 'This person is banned.');
    tx.update(reqRef, { status: approve ? 'approved' : 'declined', respondedBy: uid, respondedAt: FieldValue.serverTimestamp() });
    if (approve && !['active', 'suspended'].includes(m?.status)) activateMember(tx, cid, cs.data(), target, m || null, basics, 'join_request');
  });
  await notify(target, {
    type: 'community_update',
    title: approve ? 'Request approved' : 'Request declined',
    message: approve ? `You're now a member of ${c0.name}.` : `Your request to join ${c0.name} was declined.`,
    targetId: cid,
  });
  return { ok: true };
});

// ---------------- Invites ----------------

async function uniqueCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = makeInviteCode(randomBytes);
    const dup = await db.collection('communityInvites').where('code', '==', code).limit(1).get();
    if (dup.empty) return code;
  }
  throw new HttpsError('internal', 'Could not generate a unique code. Try again.');
}

function inviteLink(code: string) {
  return `${APP_URL.replace(/\/$/, '')}/?invite=${code}`;
}

export const createInvite = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const c = await getAdminCommunity(cid, uid);
  const hours = req.data?.expiresInHours;
  const maxUses = req.data?.maxUses;
  if (hours != null && (!Number.isInteger(hours) || hours < 1 || hours > 24 * 365)) throw new HttpsError('invalid-argument', 'Expiry must be between 1 hour and 1 year.');
  if (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000)) throw new HttpsError('invalid-argument', 'Max uses must be between 1 and 10,000.');
  if (req.data?.revokeExisting === true) {
    const act = await db.collection('communityInvites').where('communityId', '==', cid).where('revoked', '==', false).get();
    const b = db.batch();
    act.docs.filter((d) => !d.data().invitedUid).forEach((d) => b.update(d.ref, { revoked: true, revokedAt: FieldValue.serverTimestamp() }));
    await b.commit();
  }
  const code = await uniqueCode();
  const ref = db.collection('communityInvites').doc();
  const invite = {
    communityId: cid,
    communityName: c.name || '',
    code,
    createdBy: uid,
    expiresAt: hours ? Timestamp.fromMillis(Date.now() + hours * 3600000) : null,
    maxUses: maxUses ?? null,
    usesCount: 0,
    revoked: false,
    invitedUid: null,
    createdAt: FieldValue.serverTimestamp(),
  };
  await ref.set(invite);
  return { id: ref.id, code, link: inviteLink(code), expiresAt: invite.expiresAt ? invite.expiresAt.toMillis() : null, maxUses: invite.maxUses };
});

export const revokeInvite = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const id = assertId(req.data?.inviteId, 'invite');
  const ref = db.doc(`communityInvites/${id}`);
  const s = await ref.get();
  if (!s.exists) throw new HttpsError('not-found', 'Invite not found.');
  await getAdminCommunity(s.data()!.communityId, uid);
  await ref.update({ revoked: true, revokedAt: FieldValue.serverTimestamp(), revokedBy: uid });
  return { ok: true };
});

const MAX_FAILED_CODES_PER_HOUR = 10;

async function checkRate(uid: string) {
  const ref = db.doc(`rateLimits/${uid}`);
  const s = await ref.get();
  const d = s.data();
  if (d && d.windowStart && Date.now() - d.windowStart < 3600000 && (d.failures || 0) >= MAX_FAILED_CODES_PER_HOUR) {
    throw new HttpsError('resource-exhausted', 'Too many wrong codes. Please try again in an hour.');
  }
}
async function recordFailure(uid: string) {
  const ref = db.doc(`rateLimits/${uid}`);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const d = s.data();
    if (!d || !d.windowStart || Date.now() - d.windowStart >= 3600000) tx.set(ref, { windowStart: Date.now(), failures: 1 });
    else tx.update(ref, { failures: FieldValue.increment(1) });
  });
}

/** Validates an invite code on the server and joins the community. Codes are never readable by non-admins. */
export const redeemInvite = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const code = normalizeCode(req.data?.code);
  if (code.length < 6) throw new HttpsError('invalid-argument', 'Enter the full invite code.');
  await checkRate(uid);
  const found = await db.collection('communityInvites').where('code', '==', code).limit(1).get();
  if (found.empty) {
    await recordFailure(uid);
    throw new HttpsError('not-found', 'That invite code is not valid.');
  }
  const invRef = found.docs[0].ref;
  const basics = await userBasics(uid);
  try {
    return await db.runTransaction(async (tx) => {
      const is = await tx.get(invRef);
      const inv = is.data()!;
      const cid = inv.communityId;
      const [cs, ms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid))]);
      if (!cs.exists) throw new HttpsError('not-found', 'This community no longer exists.');
      const c = cs.data()!;
      if (inv.revoked) throw new HttpsError('failed-precondition', 'This invite was revoked.');
      if (inv.expiresAt && inv.expiresAt.toMillis() <= Date.now()) throw new HttpsError('deadline-exceeded', 'This invite has expired.');
      if (inv.maxUses != null && (inv.usesCount || 0) >= inv.maxUses) throw new HttpsError('resource-exhausted', 'This invite has reached its maximum uses.');
      if (inv.invitedUid && inv.invitedUid !== uid) throw new HttpsError('permission-denied', 'This invite was sent to someone else.');
      const m = ms.data();
      const st = effectiveStatus(m);
      if (st === 'banned') throw new HttpsError('permission-denied', 'You were banned from this community and cannot rejoin.');
      if (st === 'active' || st === 'suspended') return { communityId: cid, communityName: c.name, already: true };
      activateMember(tx, cid, c, uid, m || null, basics, 'invite');
      tx.update(invRef, { usesCount: FieldValue.increment(1), lastUsedAt: FieldValue.serverTimestamp() });
      tx.set(invRef.collection('uses').doc(uid), { uid, at: FieldValue.serverTimestamp() });
      return { communityId: cid, communityName: c.name };
    });
  } catch (e: any) {
    if (e instanceof HttpsError && ['failed-precondition', 'deadline-exceeded', 'resource-exhausted'].includes(e.code)) {
      // valid code but unusable: not counted as guessing
    }
    throw e;
  }
});

/** Admin invites a specific user: single-use invite + notification + a chat message from the admin. */
export const inviteUser = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const target = assertId(req.data?.uid, 'user');
  if (target === uid) throw new HttpsError('invalid-argument', 'You are already in this community.');
  const c = await getAdminCommunity(cid, uid);
  const [ms, blocked] = await Promise.all([memberRef(cid, target).get(), db.doc(`users/${target}/blocked/${uid}`).get()]);
  if (blocked.exists) throw new HttpsError('permission-denied', 'You cannot invite this person.');
  const st = effectiveStatus(ms.data());
  if (st === 'banned') throw new HttpsError('failed-precondition', 'This person is banned from the community.');
  if (st === 'active' || st === 'suspended') throw new HttpsError('already-exists', 'Already a member.');
  const code = await uniqueCode();
  const invRef = db.collection('communityInvites').doc();
  await invRef.set({
    communityId: cid, communityName: c.name || '', code, createdBy: uid,
    expiresAt: Timestamp.fromMillis(Date.now() + 7 * 86400000), maxUses: 1, usesCount: 0, revoked: false, invitedUid: target,
    createdAt: FieldValue.serverTimestamp(),
  });
  const me = await userBasics(uid);
  const them = await userBasics(target);
  await notify(target, { type: 'community_invite', title: 'Community invite', message: `${me.name} invited you to join ${c.name}.`, targetId: cid, actorId: uid, actorName: me.name, data: { code, communityId: cid } });

  // Chat message from the admin (creates the direct chat if needed; same request logic as the app)
  const chatId = uid < target ? `dm_${uid}_${target}` : `dm_${target}_${uid}`;
  const chatRef = db.doc(`chats/${chatId}`);
  const chatSnap = await chatRef.get();
  if (!chatSnap.exists) {
    const [a, b] = await Promise.all([db.doc(`followers/${uid}_${target}`).get(), db.doc(`followers/${target}_${uid}`).get()]);
    const ok = (s: FirebaseFirestore.DocumentSnapshot) => s.exists && (s.data()!.status || 'accepted') === 'accepted';
    const isRequest = !(ok(a) || ok(b));
    await chatRef.set({
      type: 'direct', participants: [uid, target].sort(),
      participantInfo: { [uid]: { name: me.name, username: me.username, avatar: me.avatar, isBusiness: true }, [target]: { name: them.name, username: them.username, avatar: them.avatar, isBusiness: them.data.accountType === 'business' } },
      lastMessage: null, lastMessageAt: FieldValue.serverTimestamp(), unreadCount: { [uid]: 0, [target]: 0 },
      isRequest, requestStatus: isRequest ? 'pending' : 'none', requestFrom: isRequest ? uid : null, mutedBy: [], createdBy: uid, createdAt: FieldValue.serverTimestamp(),
    });
  }
  const text = `You're invited to join ${c.name} on Bizmunity. Code: ${code}`;
  const msgRef = chatRef.collection('messages').doc();
  const b = db.batch();
  b.set(msgRef, {
    senderId: uid, type: 'invite', text, invite: { communityId: cid, code },
    sharedCommunity: { id: cid, name: c.name || '', handle: c.handle || '', logoUrl: c.logoUrl && String(c.logoUrl).length < 2048 ? c.logoUrl : '', type: c.type || 'public' },
    createdAt: FieldValue.serverTimestamp(), seenBy: [uid], reactions: {}, deletedFor: [], isUnsent: false,
  });
  b.update(chatRef, {
    lastMessage: { text: '✉️ Community invite', senderId: uid, type: 'invite', createdAt: FieldValue.serverTimestamp() },
    lastMessageAt: FieldValue.serverTimestamp(),
    [`unreadCount.${target}`]: FieldValue.increment(1),
  });
  await b.commit();
  return { code, link: inviteLink(code) };
});

// ---------------- Roles ----------------

export const setManager = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const target = assertId(req.data?.uid, 'user');
  const make = req.data?.make === true;
  const basics = await userBasics(uid);
  await db.runTransaction(async (tx) => {
    const [cs, ms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, target))]);
    if (!cs.exists) throw new HttpsError('not-found', 'Community not found.');
    const c = cs.data()!;
    if (c.ownerId !== uid) throw new HttpsError('permission-denied', 'Only the owner can appoint or remove managers.');
    if (target === c.ownerId) throw new HttpsError('invalid-argument', 'The owner is already in charge.');
    const m = ms.data();
    if (!m || effectiveStatus(m) !== 'active') throw new HttpsError('failed-precondition', 'Only active members can be managers.');
    const role = make ? 'manager' : 'member';
    tx.update(memberRef(cid, target), { role, updatedAt: nowIso() });
    tx.set(membershipRef(target, cid), membershipMirror(cid, c, { ...m, role }), { merge: true });
    tx.update(communityRef(cid), { managerIds: make ? FieldValue.arrayUnion(target) : FieldValue.arrayRemove(target), updatedAt: nowIso() });
    tx.set(db.collection(`communities/${cid}/moderationLog`).doc(), {
      actorId: uid, actorName: basics.name, targetId: target, targetName: m.name || '', action: make ? 'make_manager' : 'remove_manager', reason: '', duration: null, createdAt: FieldValue.serverTimestamp(),
    });
    await notify(target, { type: 'community_update', title: make ? 'You are now a manager' : 'Manager role removed', message: make ? `You can now help moderate ${c.name}.` : `You are no longer a manager of ${c.name}.`, targetId: cid }, tx);
  });
  return { ok: true };
});

// ---------------- Moderation ----------------

export const moderateMember = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const cid = assertId(req.data?.communityId, 'community');
  const target = assertId(req.data?.uid, 'user');
  const action = req.data?.action as ModAction;
  if (!['kick', 'suspend', 'ban', 'unsuspend'].includes(action)) throw new HttpsError('invalid-argument', 'Unknown action.');
  if (target === uid) throw new HttpsError('invalid-argument', 'You cannot moderate yourself.');
  const preset = str(req.data?.reasonPreset, 80);
  const custom = str(req.data?.reasonText, 300);
  let reason = '';
  if (action === 'suspend' || action === 'ban') {
    if (!MOD_REASONS.includes(preset)) throw new HttpsError('invalid-argument', 'Choose a reason.');
    if (preset === 'Other' && custom.length < 3) throw new HttpsError('invalid-argument', 'Write the reason (at least 3 characters).');
    reason = preset === 'Other' ? custom : preset;
    if (req.data?.acknowledgedWarning !== true) throw new HttpsError('failed-precondition', 'The warning must be confirmed first.');
  } else {
    reason = custom || preset || '';
  }
  const days = action === 'suspend' ? Number(req.data?.durationDays) : null;
  if (action === 'suspend' && !SUSPEND_DAYS.includes(days as number)) throw new HttpsError('invalid-argument', 'Choose 1, 7 or 30 days.');
  const actor = await userBasics(uid);

  const result = await db.runTransaction(async (tx) => {
    const [cs, ams, tms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid)), tx.get(memberRef(cid, target))]);
    if (!cs.exists) throw new HttpsError('not-found', 'Community not found.');
    const c = cs.data()!;
    const actorRole = roleOf(c, ams.data(), uid);
    if (actorRole !== 'owner' && effectiveStatus(ams.data()) !== 'active') throw new HttpsError('permission-denied', 'You are not an active moderator here.');
    const t = tms.data();
    if (!t) throw new HttpsError('not-found', 'This person is not a member.');
    const targetRole = roleOf(c, t, target);
    if (!canModerate(actorRole, targetRole, action)) {
      throw new HttpsError('permission-denied', action === 'ban' && actorRole === 'manager' ? 'Only the owner can ban members.' : 'You do not have permission for this action.');
    }
    const st = effectiveStatus(t);
    let until: FirebaseFirestore.Timestamp | null = null;
    if (action === 'kick') {
      if (!['active', 'suspended'].includes(st || '')) throw new HttpsError('failed-precondition', 'Not a current member.');
      deactivateMember(tx, cid, c, target, t, 'kicked', { kickedAt: nowIso(), kickedBy: uid });
    } else if (action === 'suspend') {
      if (!['active', 'suspended'].includes(st || '')) throw new HttpsError('failed-precondition', 'Not a current member.');
      until = Timestamp.fromMillis(Date.now() + (days as number) * 86400000);
      tx.update(memberRef(cid, target), { status: 'suspended', suspendedUntil: until, suspendedBy: uid, suspendReason: reason, updatedAt: nowIso() });
      tx.set(membershipRef(target, cid), { status: 'suspended', suspendedUntil: until }, { merge: true });
    } else if (action === 'unsuspend') {
      if (t.status !== 'suspended') throw new HttpsError('failed-precondition', 'This member is not suspended.');
      tx.update(memberRef(cid, target), { status: 'active', suspendedUntil: null, updatedAt: nowIso() });
      tx.set(membershipRef(target, cid), { status: 'active', suspendedUntil: null }, { merge: true });
    } else if (action === 'ban') {
      // Permanent: removed, can't rejoin, points and medal in THIS community are removed.
      deactivateMember(tx, cid, c, target, t, 'banned', { points: 0, medal: null, bannedAt: nowIso(), bannedBy: uid, banReason: reason, pointsBeforeBan: t.points || 0, medalBeforeBan: t.medal || null });
      tx.set(memberRef(cid, target).collection('history').doc(), { type: 'ban_reset', points: -(t.points || 0), balance: 0, description: 'Points removed: banned from the community', createdAt: FieldValue.serverTimestamp() });
      tx.set(db.doc(`communities/${cid}/bans/${target}`), { uid: target, by: uid, reason, at: FieldValue.serverTimestamp() });
      tx.delete(db.doc(`communities/${cid}/joinRequests/${target}`));
    }
    tx.set(db.collection(`communities/${cid}/moderationLog`).doc(), {
      actorId: uid, actorName: actor.name, actorRole, targetId: target, targetName: t.name || '', action, reason, duration: days, until: until || null, createdAt: FieldValue.serverTimestamp(),
    });
    const endText = until ? ` until ${until.toDate().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
    const titles: Record<string, string> = { kick: 'Removed from community', suspend: 'Membership suspended', ban: 'Banned from community', unsuspend: 'Suspension lifted' };
    const msgs: Record<string, string> = {
      kick: `You were removed from ${c.name}.${reason ? ' Reason: ' + reason : ''} ${(c.type || 'public') === 'private' ? 'You will need a new invite to rejoin.' : 'You can rejoin later.'}`,
      suspend: `You are suspended in ${c.name}${endText}. Reason: ${reason}. You can't post or comment there until then; your points and medal are kept.`,
      ban: `You were permanently banned from ${c.name}. Reason: ${reason}. Your points and medal there were removed.`,
      unsuspend: `Your suspension in ${c.name} was lifted early.`,
    };
    await notify(target, { type: 'moderation', title: titles[action], message: msgs[action].trim(), targetId: cid, actorId: uid, actorName: c.name, data: { action, reason, until: until ? until.toMillis() : null, communityId: cid } }, tx);
    return { until: until ? until.toMillis() : null };
  });
  return { ok: true, ...result };
});

async function assertModeratorOf(cid: string, uid: string) {
  const [cs, ms] = await Promise.all([communityRef(cid).get(), memberRef(cid, uid).get()]);
  const c = cs.data();
  const role = roleOf(c, ms.data(), uid);
  if (role === 'owner') return { c, role };
  if (role === 'manager' && effectiveStatus(ms.data()) === 'active') return { c, role };
  throw new HttpsError('permission-denied', 'Only the owner or a manager can delete this.');
}

export const moderatorDeletePost = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const postId = assertId(req.data?.postId, 'post');
  const ps = await db.doc(`posts/${postId}`).get();
  if (!ps.exists) return { ok: true };
  const p = ps.data()!;
  if (!p.communityId) throw new HttpsError('permission-denied', 'Not a community post.');
  await assertModeratorOf(p.communityId, uid);
  const actor = await userBasics(uid);
  await ps.ref.delete();
  await db.doc(`communityPosts/${postId}`).delete().catch(() => {});
  await db.collection(`communities/${p.communityId}/moderationLog`).add({
    actorId: uid, actorName: actor.name, targetId: p.authorId || '', targetName: p.authorName || '', action: 'delete_post', reason: str(req.data?.reason, 300), duration: null, postId, createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

export const moderatorDeleteComment = onCall(opts, async (req) => {
  const uid = requireAuth(req);
  const commentId = assertId(req.data?.commentId, 'comment');
  const cs = await db.doc(`comments/${commentId}`).get();
  if (!cs.exists) return { ok: true };
  const cm = cs.data()!;
  let cid = cm.communityId;
  if (!cid && cm.postId) cid = (await db.doc(`posts/${cm.postId}`).get()).data()?.communityId;
  if (!cid) throw new HttpsError('permission-denied', 'Not a community comment.');
  await assertModeratorOf(cid, uid);
  const actor = await userBasics(uid);
  await cs.ref.delete();
  await db.collection(`communities/${cid}/moderationLog`).add({
    actorId: uid, actorName: actor.name, targetId: cm.authorId || '', targetName: cm.authorName || '', action: 'delete_comment', reason: str(req.data?.reason, 300), duration: null, commentId, createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});
