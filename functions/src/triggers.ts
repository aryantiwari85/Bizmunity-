import { onDocumentCreated, onDocumentDeleted, onDocumentWritten, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import {
  db, FieldValue, REGION, nowIso, communityRef, memberRef, membershipRef, userRef, effectiveStatus,
  membershipMirror, notify, userBasics, applyPoints, newMemberDoc,
} from './common';
import { DEFAULT_ENGAGEMENT } from './logic';

const opts = { region: REGION };

// ---------------- Counters that the app can no longer write ----------------

async function bumpPost(postId: string, field: string, by: number) {
  const ref = db.doc(`posts/${postId}`);
  try {
    const mirror = db.doc(`communityPosts/${postId}`);
    await db.runTransaction(async (tx) => {
      const [s, ms] = await Promise.all([tx.get(ref), tx.get(mirror)]);
      if (!s.exists) return;
      const next = Math.max(0, (s.data()![field] || 0) + by);
      tx.update(ref, { [field]: next });
      if (ms.exists) tx.update(mirror, { [field]: next });
    });
  } catch (e) {
    logger.warn('bumpPost failed', postId, field, e);
  }
}

export const onLikeCreated = onDocumentCreated({ ...opts, document: 'likes/{likeId}' }, async (ev) => {
  const d = ev.data?.data();
  if (d?.targetType === 'post' && d.targetId) await bumpPost(d.targetId, 'likesCount', 1);
  if (d?.targetType === 'comment' && d.targetId) await db.doc(`comments/${d.targetId}`).update({ likesCount: FieldValue.increment(1) }).catch(() => undefined);
});
export const onLikeDeleted = onDocumentDeleted({ ...opts, document: 'likes/{likeId}' }, async (ev) => {
  const d = ev.data?.data();
  if (d?.targetType === 'post' && d.targetId) await bumpPost(d.targetId, 'likesCount', -1);
  if (d?.targetType === 'comment' && d.targetId) await db.doc(`comments/${d.targetId}`).update({ likesCount: FieldValue.increment(-1) }).catch(() => undefined);
});
export const onSaveCreated = onDocumentCreated({ ...opts, document: 'savedPosts/{id}' }, async (ev) => {
  const d = ev.data?.data();
  if (d?.postId) await bumpPost(d.postId, 'savesCount', 1);
});
export const onSaveDeleted = onDocumentDeleted({ ...opts, document: 'savedPosts/{id}' }, async (ev) => {
  const d = ev.data?.data();
  if (d?.postId) await bumpPost(d.postId, 'savesCount', -1);
});

/** Engagement points in the post's community (owner-configurable; defaults match the old app: post 20, comment 5). */
async function awardEngagement(cid: string | undefined, uid: string, kind: 'post' | 'comment', label: string) {
  if (!cid) return;
  await db.runTransaction(async (tx) => {
    const [cs, ms] = await Promise.all([tx.get(communityRef(cid)), tx.get(memberRef(cid, uid))]);
    const c = cs.data();
    const m = ms.data();
    if (!c || !m || effectiveStatus(m) !== 'active') return; // only members earn
    const pts = c.engagementPoints?.[kind] ?? DEFAULT_ENGAGEMENT[kind];
    if (!pts || pts <= 0) return;
    applyPoints(tx, cid, uid, c, m, pts, { type: kind, description: label });
  });
}

export const onCommentCreated = onDocumentCreated({ ...opts, document: 'comments/{id}' }, async (ev) => {
  const d = ev.data?.data();
  if (!d?.postId) return;
  await bumpPost(d.postId, 'commentsCount', 1);
  let cid = d.communityId;
  if (!cid) cid = (await db.doc(`posts/${d.postId}`).get()).data()?.communityId;
  if (d.authorId) await awardEngagement(cid, d.authorId, 'comment', 'Commented on a post');
});
export const onCommentDeleted = onDocumentDeleted({ ...opts, document: 'comments/{id}' }, async (ev) => {
  const d = ev.data?.data();
  if (d?.postId) await bumpPost(d.postId, 'commentsCount', -1);
});

export const onPostCreated = onDocumentCreated({ ...opts, document: 'posts/{postId}' }, async (ev) => {
  const p = ev.data?.data();
  if (!p) return;
  if (p.communityId) {
    await communityRef(p.communityId).update({ postsCount: FieldValue.increment(1) }).catch(() => {});
    await db.doc(`communityAnalytics/${p.communityId}`).set({ totalPosts: FieldValue.increment(1) }, { merge: true });
  }
  if (p.authorId) await awardEngagement(p.communityId, p.authorId, 'post', 'Shared a post');
});

/** Deleting a post deletes all of its images from Storage. */
export const onPostDeleted = onDocumentDeleted({ ...opts, document: 'posts/{postId}' }, async (ev) => {
  const p = ev.data?.data();
  const postId = ev.params.postId;
  if (!p) return;
  if (p.communityId) {
    await communityRef(p.communityId).update({ postsCount: FieldValue.increment(-1) }).catch(() => {});
    await db.doc(`communityAnalytics/${p.communityId}`).set({ totalPosts: FieldValue.increment(-1) }, { merge: true }).catch(() => {});
  }
  await db.doc(`communityPosts/${postId}`).delete().catch(() => {});
  const bucket = getStorage().bucket();
  const paths = new Set<string>();
  (Array.isArray(p.images) ? p.images : []).forEach((im: any) => {
    if (im?.path) paths.add(im.path);
    if (im?.thumbPath) paths.add(im.thumbPath);
  });
  if (p.authorId) {
    try {
      await bucket.deleteFiles({ prefix: `posts/${p.authorId}/${postId}/` });
    } catch (e) {
      logger.debug('prefix delete skipped', e);
    }
  }
  await Promise.all([...paths].map((path) => bucket.file(path).delete().catch(() => {})));
});

// ---------------- Follows ----------------

/** Keeps follower/following counts, the legacy `following` mirror and follow notifications in sync. */
export const onFollowWritten = onDocumentWritten({ ...opts, document: 'followers/{followId}' }, async (ev) => {
  const before = ev.data?.before.exists ? ev.data.before.data()! : null;
  const after = ev.data?.after.exists ? ev.data.after.data()! : null;
  const id = ev.params.followId;
  const acc = (d: any) => !!d && (d.status || 'accepted') === 'accepted';
  const wasAcc = acc(before);
  const isAcc = acc(after);
  const d = after || before;
  if (!d) return;
  const follower = d.followerId;
  const target = d.targetId;
  if (wasAcc !== isAcc) {
    const delta = isAcc ? 1 : -1;
    const b = db.batch();
    b.set(userRef(follower), { followingCount: FieldValue.increment(delta) }, { merge: true });
    b.set(userRef(target), { followersCount: FieldValue.increment(delta) }, { merge: true });
    if (isAcc) b.set(db.doc(`following/${id}`), { id, userId: follower, targetId: target, targetType: 'user', createdAt: nowIso() });
    else b.delete(db.doc(`following/${id}`));
    await b.commit();
  }
  const f = await userBasics(follower);
  if (!before && after && after.status === 'pending') {
    await notify(target, { type: 'follow_request', title: 'Follow request', message: `${f.name} wants to follow you.`, targetId: follower, actorId: follower, actorName: f.name });
  } else if (!before && isAcc) {
    await notify(target, { type: 'follow', title: 'New Follower', message: `${f.name} started following your profile.`, targetId: follower, actorId: follower, actorName: f.name });
  } else if (before && before.status === 'pending' && isAcc) {
    const t = await userBasics(target);
    await notify(follower, { type: 'follow_accepted', title: 'Request accepted', message: `${t.name} accepted your follow request.`, targetId: target, actorId: target, actorName: t.name });
  }
});

/** Blocking removes follow edges in both directions. */
export const onBlockCreated = onDocumentCreated({ ...opts, document: 'users/{uid}/blocked/{otherId}' }, async (ev) => {
  const { uid, otherId } = ev.params;
  await Promise.all([db.doc(`followers/${uid}_${otherId}`).delete(), db.doc(`followers/${otherId}_${uid}`).delete()]);
});

// ---------------- Privacy changes ----------------

async function updatePostsVisibility(field: 'authorId' | 'communityId', value: string, from: string[], to: (p: any) => string) {
  const snap = await db.collection('posts').where(field, '==', value).get();
  let batch = db.batch();
  let n = 0;
  for (const d of snap.docs) {
    const cur = d.data().visibility || 'public';
    if (!from.includes(cur)) continue;
    const next = to(d.data());
    if (next === cur) continue;
    batch.update(d.ref, { visibility: next });
    if (++n % 200 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  await batch.commit();
  return n;
}

export const onUserUpdated = onDocumentUpdated({ ...opts, document: 'users/{uid}' }, async (ev) => {
  const before = ev.data?.before.data() || {};
  const after = ev.data?.after.data() || {};
  const uid = ev.params.uid;
  const wasPrivate = !!before.isPrivate;
  const isPrivate = !!after.isPrivate;
  if (wasPrivate === isPrivate) return;
  if (!isPrivate) {
    // Private -> public: approve every pending follow request, posts become public.
    const pending = await db.collection('followers').where('targetId', '==', uid).where('status', '==', 'pending').get();
    const b = db.batch();
    pending.docs.forEach((d) => b.update(d.ref, { status: 'accepted', acceptedAt: nowIso(), autoApproved: true }));
    await b.commit();
    await updatePostsVisibility('authorId', uid, ['followers'], () => 'public');
  } else {
    // Public -> private: existing followers stay; posts outside private communities become followers-only.
    await updatePostsVisibility('authorId', uid, ['public'], () => 'followers');
  }
});

// ---------------- Communities ----------------

/** Owner becomes the first member (role owner); the owner's account becomes a business account (always public). */
export const onCommunityCreated = onDocumentCreated({ ...opts, document: 'communities/{cid}' }, async (ev) => {
  const cid = ev.params.cid;
  const c = ev.data?.data();
  if (!c?.ownerId) return;
  const basics = await userBasics(c.ownerId);
  await db.runTransaction(async (tx) => {
    const ms = await tx.get(memberRef(cid, c.ownerId));
    if (ms.exists) return;
    const m = newMemberDoc(cid, c.ownerId, 'owner', basics);
    tx.set(memberRef(cid, c.ownerId), m);
    tx.set(membershipRef(c.ownerId, cid), membershipMirror(cid, c, m));
    tx.set(db.doc(`communityMembers/${cid}_${c.ownerId}`), { communityId: cid, userId: c.ownerId, role: 'owner', joinedAt: nowIso() });
    tx.set(communityRef(cid), { type: c.type || 'public', managerIds: [], memberCount: 1 }, { merge: true });
    tx.set(userRef(c.ownerId), { accountType: 'business', isPrivate: false, createdCommunitiesCount: FieldValue.increment(1), joinedCommunitiesCount: FieldValue.increment(1) }, { merge: true });
  });
});

/** Type change: private -> public makes its posts public (or followers-only for private authors); public -> private locks them. */
export const onCommunityUpdated = onDocumentUpdated({ ...opts, document: 'communities/{cid}' }, async (ev) => {
  const before = ev.data?.before.data() || {};
  const after = ev.data?.after.data() || {};
  const cid = ev.params.cid;
  const tb = before.type || 'public';
  const ta = after.type || 'public';
  const thresholdsChanged = before.silverThreshold !== after.silverThreshold || before.goldThreshold !== after.goldThreshold;
  const metaChanged = before.name !== after.name || before.logoUrl !== after.logoUrl || before.handle !== after.handle || tb !== ta;
  if (tb !== ta) {
    if (ta === 'private') await updatePostsVisibility('communityId', cid, ['public', 'followers'], () => 'community');
    else {
      const privateAuthors = new Map<string, boolean>();
      const snap = await db.collection('posts').where('communityId', '==', cid).get();
      for (const d of snap.docs) {
        const a = d.data().authorId;
        if (a && !privateAuthors.has(a)) privateAuthors.set(a, !!(await userRef(a).get()).data()?.isPrivate);
      }
      await updatePostsVisibility('communityId', cid, ['community'], (p) => (privateAuthors.get(p.authorId) ? 'followers' : 'public'));
    }
  }
  // v3.5.0 Fix 1: a new logo updates the logo copy on every post of the community (old posts too)
  if (before.logoUrl !== after.logoUrl) {
    const logo = typeof after.logoUrl === 'string' && /^https?:\/\//.test(after.logoUrl) && after.logoUrl.length < 2048 ? after.logoUrl : null;
    const snap = await db.collection('posts').where('communityId', '==', cid).get();
    let pb = db.batch();
    let pn = 0;
    for (const d of snap.docs) {
      pb.update(d.ref, { communityLogoUrl: logo ?? FieldValue.delete() });
      if (++pn % 400 === 0) {
        await pb.commit();
        pb = db.batch();
      }
    }
    await pb.commit();
  }
  if (thresholdsChanged || metaChanged) {
    // Refresh the Rewards-screen mirrors. Medals already earned are NOT recalculated downwards.
    const mem = await db.collection(`communities/${cid}/members`).where('status', 'in', ['active', 'suspended']).get();
    let b = db.batch();
    let n = 0;
    for (const d of mem.docs) {
      b.set(membershipRef(d.id, cid), membershipMirror(cid, after, d.data()), { merge: true });
      if (++n % 400 === 0) {
        await b.commit();
        b = db.batch();
      }
    }
    await b.commit();
  }
});

// ---------------- Chat push (FCM) ----------------

export const onChatMessageCreated = onDocumentCreated({ ...opts, document: 'chats/{chatId}/messages/{msgId}' }, async (ev) => {
  const msg = ev.data?.data();
  if (!msg) return;
  const chat = (await db.doc(`chats/${ev.params.chatId}`).get()).data();
  if (!chat) return;
  const recipients: string[] = (chat.participants || []).filter((p: string) => p !== msg.senderId);
  const sender = chat.participantInfo?.[msg.senderId]?.name || 'New message';
  const body = msg.type === 'image' ? '📷 Photo' : msg.type === 'post' ? '📝 Shared a post' : msg.type === 'community' ? '👥 Shared a community' : msg.type === 'invite' ? '✉️ Community invite' : String(msg.text || '').slice(0, 140);
  for (const r of recipients) {
    if ((chat.mutedBy || []).includes(r)) continue; // respect mute
    const blocked = await db.doc(`users/${r}/blocked/${msg.senderId}`).get();
    if (blocked.exists) continue;
    const tokSnap = await db.collection(`users/${r}/fcmTokens`).get();
    const tokens = tokSnap.docs.map((d) => d.id);
    if (!tokens.length) continue;
    const isReq = chat.isRequest && chat.requestStatus === 'pending';
    try {
      const res = await getMessaging().sendEachForMulticast({
        tokens,
        notification: { title: isReq ? `${sender} wants to send you a message` : sender, body },
        data: { type: 'message', chatId: ev.params.chatId },
        android: { priority: 'high', notification: { channelId: 'messages', tag: ev.params.chatId } },
        webpush: { fcmOptions: { link: `/?chat=${ev.params.chatId}` } },
      });
      const bad = res.responses
        .map((x, i) => (!x.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(x.error?.code || '') ? tokens[i] : null))
        .filter(Boolean) as string[];
      await Promise.all(bad.map((t) => db.doc(`users/${r}/fcmTokens/${t}`).delete()));
    } catch (e) {
      logger.warn('FCM send failed', e);
    }
  }
});
