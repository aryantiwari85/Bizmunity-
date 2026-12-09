/**
 * v3 follows (with private-account requests), blocking and privacy settings.
 *   followers/{followerId_targetId}  { followerId, targetId, status: 'pending' | 'accepted' }  (missing status = accepted)
 *   users/{uid}/blocked/{otherUid}
 * Counts, the legacy `following` mirror and notifications are maintained by Cloud Functions.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import { db, auth } from './config';
import { UserProfile, FollowEdge } from '../types/bizmunity';

export type FollowState = 'none' | 'requested' | 'following';

export const isBusinessAccount = (p?: Partial<UserProfile> | null) =>
  !!p && (p.accountType === 'business' || (p.createdCommunitiesCount || 0) > 0);

/** A private (non-business) account whose content `viewer` may not see. */
export function isLockedFor(profile: Partial<UserProfile> | null | undefined, viewerUid: string | undefined, state: FollowState) {
  if (!profile) return false;
  if (!profile.isPrivate || isBusinessAccount(profile)) return false;
  if (viewerUid && (profile.uid === viewerUid || profile.id === viewerUid)) return false;
  return state !== 'following';
}

export function subscribeFollowState(me: string, target: string, cb: (s: FollowState) => void): Unsubscribe {
  if (!me || !target || me === target) {
    cb('none');
    return () => {};
  }
  // A query, not a doc listener: the rules can't read a follow edge that doesn't exist yet, so a doc
  // listener on a missing edge is refused once and never fires again (button stayed on "Follow").
  return onSnapshot(
    query(collection(db, 'followers'), where('followerId', '==', me), where('targetId', '==', target), limit(1)),
    (snap) => {
      const d = snap.docs[0];
      if (!d) return cb('none');
      cb((d.data().status || 'accepted') === 'accepted' ? 'following' : 'requested');
    },
    () => cb('none')
  );
}

/** Follow: instant for public/business accounts, a request for private ones. */
export async function followUser(target: UserProfile): Promise<FollowState> {
  const me = auth.currentUser?.uid;
  const targetUid = target.uid || target.id;
  if (!me) throw new Error('Please sign in to follow.');
  if (me === targetUid) throw new Error("You can't follow yourself.");
  const fresh = await getDoc(doc(db, 'users', targetUid));
  const data = (fresh.exists() ? fresh.data() : target) as UserProfile;
  const needsApproval = !!data.isPrivate && !isBusinessAccount(data);
  const id = `${me}_${targetUid}`;
  await setDoc(doc(db, 'followers', id), {
    id,
    followerId: me,
    targetId: targetUid,
    targetType: 'user',
    status: needsApproval ? 'pending' : 'accepted',
    createdAt: new Date().toISOString(),
  });
  return needsApproval ? 'requested' : 'following';
}

/** Unfollow, or cancel my pending request. */
export async function unfollowUser(targetUid: string) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await deleteDoc(doc(db, 'followers', `${me}_${targetUid}`));
}

export async function acceptFollowRequest(followerUid: string) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await updateDoc(doc(db, 'followers', `${followerUid}_${me}`), { status: 'accepted', acceptedAt: new Date().toISOString() });
}

/** Decline a request, or remove an existing follower. */
export async function removeFollower(followerUid: string) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await deleteDoc(doc(db, 'followers', `${followerUid}_${me}`));
}

export function subscribeFollowRequests(me: string, cb: (list: FollowEdge[]) => void): Unsubscribe {
  if (!me) {
    cb([]);
    return () => {};
  }
  const q = query(collection(db, 'followers'), where('targetId', '==', me), where('status', '==', 'pending'), limit(100));
  return onSnapshot(
    q,
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as FollowEdge))),
    (e) => {
      console.warn('follow requests', e);
      cb([]);
    }
  );
}

/** Followers or following list (accepted only). The rules refuse it for a private account you don't follow. */
export async function getConnections(uid: string, kind: 'followers' | 'following'): Promise<FollowEdge[]> {
  const field = kind === 'followers' ? 'targetId' : 'followerId';
  const q = query(collection(db, 'followers'), where(field, '==', uid), where('status', '==', 'accepted'), limit(200));
  const legacyQ = query(collection(db, 'followers'), where(field, '==', uid), limit(200));
  try {
    const [a, b] = await Promise.all([getDocs(q), getDocs(legacyQ).catch(() => null)]);
    const map = new Map<string, FollowEdge>();
    a.docs.forEach((d) => map.set(d.id, { id: d.id, ...(d.data() as any) }));
    // older follow docs have no status field (= accepted)
    b?.docs.forEach((d) => {
      const data = d.data() as any;
      if (!data.status) map.set(d.id, { id: d.id, ...data, status: 'accepted' });
    });
    return [...map.values()];
  } catch (e: any) {
    if (e?.code === 'permission-denied') throw new Error('PRIVATE');
    throw e;
  }
}

export async function getProfilesByIds(ids: string[]): Promise<UserProfile[]> {
  const out = await Promise.all(
    ids.slice(0, 100).map(async (id) => {
      try {
        const s = await getDoc(doc(db, 'users', id));
        return s.exists() ? ({ id: s.id, uid: s.id, ...(s.data() as any) } as UserProfile) : null;
      } catch {
        return null; // blocked or missing
      }
    })
  );
  return out.filter(Boolean) as UserProfile[];
}

// ---------------- Blocking ----------------

export async function blockUser(otherUid: string) {
  const me = auth.currentUser?.uid;
  if (!me || me === otherUid) return;
  await setDoc(doc(db, 'users', me, 'blocked', otherUid), { uid: otherUid, createdAt: serverTimestamp() });
}

export async function unblockUser(otherUid: string) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await deleteDoc(doc(db, 'users', me, 'blocked', otherUid));
}

export function subscribeBlocked(me: string, cb: (ids: Set<string>) => void): Unsubscribe {
  if (!me) {
    cb(new Set());
    return () => {};
  }
  return onSnapshot(
    collection(db, 'users', me, 'blocked'),
    (s) => cb(new Set(s.docs.map((d) => d.id))),
    () => cb(new Set())
  );
}

// ---------------- Privacy ----------------

export async function setAccountPrivate(isPrivate: boolean) {
  const me = auth.currentUser?.uid;
  if (!me) throw new Error('Please sign in.');
  await updateDoc(doc(db, 'users', me), { isPrivate, updatedAt: new Date().toISOString() });
}

/** Presence for "online / last seen". Written at most once a minute while the app is open. */
let lastPresence = 0;
export async function touchPresence(force = false) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  const now = Date.now();
  if (!force && now - lastPresence < 60000) return;
  lastPresence = now;
  await updateDoc(doc(db, 'users', me), { lastSeenAt: serverTimestamp() }).catch(() => {});
}

export function presenceLabel(lastSeen: any, showActivity = true): { online: boolean; label: string } {
  if (!showActivity || !lastSeen) return { online: false, label: '' };
  const ms = typeof lastSeen?.toMillis === 'function' ? lastSeen.toMillis() : typeof lastSeen === 'string' ? Date.parse(lastSeen) : lastSeen?.seconds ? lastSeen.seconds * 1000 : 0;
  if (!ms) return { online: false, label: '' };
  const diff = Date.now() - ms;
  if (diff < 150000) return { online: true, label: 'Active now' };
  const min = Math.round(diff / 60000);
  if (min < 60) return { online: false, label: `Active ${min}m ago` };
  const h = Math.round(min / 60);
  if (h < 24) return { online: false, label: `Active ${h}h ago` };
  return { online: false, label: `Active ${Math.round(h / 24)}d ago` };
}
