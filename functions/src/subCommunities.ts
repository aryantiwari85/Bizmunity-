/**
 * v3.5.0 sub-communities: server-side BACKSTOP triggers. The app already does all of this itself
 * under firestore.rules (so it works without Cloud Functions); these only matter once functions are
 * deployed (Blaze plan):
 *   - onSubNotificationWritten   push (FCM) for sub-community notifications (invite, join request,
 *                                announcement, offer, chat) — respects the member's mute
 *   - onSubParentMemberWritten   kick / ban from the main community -> removed from all its subs
 *   - onSubParentCommunityDeleted main community deleted -> its sub-communities deleted
 *   - onSubCommunityDeleted      a deleted sub-community's chat / announcements / offers / members
 *                                and invite code are cleaned up
 */
import { onDocumentWritten, onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { db, FieldValue, REGION } from './common';

const opts = { region: REGION };
const SUB_TYPES = ['sub_invite', 'sub_join_request', 'sub_announcement', 'sub_offer', 'sub_message', 'sub_update'];

export const onSubNotificationWritten = onDocumentWritten({ ...opts, document: 'notifications/{id}' }, async (ev) => {
  const after = ev.data?.after?.data();
  if (!after || !SUB_TYPES.includes(after.type) || after.read) return;
  const before = ev.data?.before?.data();
  // a collapsed chat ping that only changed "read" etc. is not a new message
  if (before && before.createdAt === after.createdAt) return;
  const subId = after.data?.subId;
  const uid = after.userId;
  if (!subId || !uid) return;
  if (['sub_announcement', 'sub_offer', 'sub_message'].includes(after.type)) {
    const m = (await db.doc(`subCommunities/${subId}/subMembers/${uid}`).get()).data();
    if (!m || m.status !== 'active' || m.notificationsMuted) return;
  }
  const tokSnap = await db.collection(`users/${uid}/fcmTokens`).get();
  const tokens = tokSnap.docs.map((d) => d.id);
  if (!tokens.length) return;
  try {
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: String(after.title || 'Bizmunity').slice(0, 120), body: String(after.message || '').slice(0, 200) },
      data: { type: String(after.type), subId: String(subId), parentCommunityId: String(after.data?.parentCommunityId || '') },
      android: { priority: 'high', notification: { channelId: 'default', tag: after.type === 'sub_message' ? `sub_${subId}` : undefined } },
    });
    const dead = res.responses
      .map((x, i) => (!x.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(x.error?.code || '') ? tokens[i] : null))
      .filter(Boolean) as string[];
    await Promise.all(dead.map((t) => db.doc(`users/${uid}/fcmTokens/${t}`).delete().catch(() => {})));
  } catch (e) {
    logger.warn('sub push failed', subId, uid, e);
  }
});

/** Removed from all sub-communities of a main community (marks them removed, fixes the counters). */
export async function removeFromSubs(cid: string, uid: string, reason: string) {
  const snap = await db.collectionGroup('subMembers').where('uid', '==', uid).where('parentCommunityId', '==', cid).get();
  for (const d of snap.docs) {
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(d.ref);
      const m = cur.data();
      if (!m || !['active', 'invited', 'requested'].includes(m.status)) return;
      tx.update(d.ref, { status: 'removed', removedVia: 'parent', removedReason: reason.slice(0, 300), removedBy: 'system', updatedAt: FieldValue.serverTimestamp() });
      if (m.status === 'active') tx.update(db.doc(`subCommunities/${m.subId}`), { memberCount: FieldValue.increment(-1), memberCountBy: uid });
    });
  }
  return snap.size;
}

export const onSubParentMemberWritten = onDocumentWritten({ ...opts, document: 'communities/{cid}/members/{uid}' }, async (ev) => {
  const before = ev.data?.before?.data();
  const after = ev.data?.after?.data();
  const wasIn = before && ['active', 'suspended'].includes(before.status);
  const isIn = after && ['active', 'suspended'].includes(after.status);
  if (!wasIn || isIn) return;
  // a member leaving the main community on their own also leaves its sub-communities;
  // leaving a sub-community never touches the main membership (nothing to do in that direction)
  const n = await removeFromSubs(ev.params.cid, ev.params.uid, after?.status === 'banned' ? 'Banned from the community' : 'No longer a member of the community');
  if (n) logger.info('sub cascade', ev.params.cid, ev.params.uid, n);
});

export const onSubParentCommunityDeleted = onDocumentDeleted({ ...opts, document: 'communities/{cid}' }, async (ev) => {
  const subs = await db.collection('subCommunities').where('parentCommunityId', '==', ev.params.cid).get();
  for (const s of subs.docs) {
    const code = s.data()?.inviteCode;
    await db.recursiveDelete(s.ref);
    if (code) await db.doc(`subInviteCodes/${code}`).delete().catch(() => {});
  }
});

export const onSubCommunityDeleted = onDocumentDeleted({ ...opts, document: 'subCommunities/{subId}' }, async (ev) => {
  const ref = db.doc(`subCommunities/${ev.params.subId}`);
  for (const c of ['messages', 'announcements', 'offers', 'subMembers']) {
    await db.recursiveDelete(ref.collection(c));
  }
  const code = ev.data?.data()?.inviteCode;
  if (code) await db.doc(`subInviteCodes/${code}`).delete().catch(() => {});
});
