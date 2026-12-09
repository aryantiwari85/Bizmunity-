/**
 * v3 community membership, invites, roles and moderation. Everything that changes membership,
 * roles or points goes through Cloud Functions (see functions/src/community.ts).
 */
import { httpsCallable } from 'firebase/functions';
import { collection, doc, onSnapshot, query, where, orderBy, limit, getDocs, Unsubscribe } from 'firebase/firestore';
import { db, functions } from './config';
import { removeFromAllSubCommunities } from './subCommunityService';
import { CommunityMember, CommunityInvite, JoinRequest, ModerationLogEntry, PointsHistoryEntry, Community, Membership } from '../types/bizmunity';

function call<T = any>(name: string) {
  const fn = httpsCallable(functions, name);
  return async (data: Record<string, any>): Promise<T> => {
    try {
      const res = await fn(data);
      return res.data as T;
    } catch (e: any) {
      // Callable errors carry the server's human message
      const err = new Error(e?.message || 'Something went wrong.');
      (err as any).code = e?.code;
      throw err;
    }
  };
}

export const joinCommunityCall = call<{ joined: boolean; already?: boolean }>('joinCommunity');
export const leaveCommunityCall = call('leaveCommunity');
export const requestToJoin = call<{ status: string }>('requestToJoin');
export const cancelJoinRequest = call('cancelJoinRequest');
export const respondJoinRequest = call('respondJoinRequest');
export const createInvite = call<{ id: string; code: string; link: string; expiresAt: number | null; maxUses: number | null }>('createInvite');
export const revokeInvite = call('revokeInvite');
export const redeemInvite = call<{ communityId: string; communityName: string; already?: boolean }>('redeemInvite');
export const inviteUser = call<{ code: string; link: string }>('inviteUser');
export const setManager = call('setManager');
const moderateMemberCall = call<{ ok: boolean; until: number | null }>('moderateMember');
/**
 * v3.5.0 connection rule: a kick or ban from the main community also removes the person from all
 * of its sub-communities (done right here by the acting owner/manager, so every kick/ban path in
 * the app gets it; the onSubParentMemberRemoved function trigger is the server-side backstop).
 */
export const moderateMember = async (data: Record<string, any>) => {
  const res = await moderateMemberCall(data);
  if (data?.action === 'kick' || data?.action === 'ban') {
    const reason = String(data.reasonText || data.reasonPreset || '');
    await removeFromAllSubCommunities(String(data.communityId), String(data.uid), reason).catch((e) => console.warn('sub-community cascade', e));
  }
  return res;
};
export const moderatorDeletePost = call('moderatorDeletePost');
export const moderatorDeleteComment = call('moderatorDeleteComment');
export const checkInCall = call<any>('checkIn');
export const redeemRewardCall = call<any>('redeemReward');

export const isPrivateCommunity = (c?: Partial<Community> | null) => (c?.type || 'public') === 'private';

export function memberEffectiveStatus(m?: Partial<CommunityMember> | null): string | null {
  if (!m) return null;
  if (m.status === 'suspended' && m.suspendedUntil) {
    const until = typeof m.suspendedUntil.toMillis === 'function' ? m.suspendedUntil.toMillis() : Number(m.suspendedUntil);
    if (until && until <= Date.now()) return 'active';
  }
  return m.status || 'active';
}

export function isCurrentMember(m?: Partial<CommunityMember> | null) {
  const s = memberEffectiveStatus(m);
  return s === 'active' || s === 'suspended';
}

export function subscribeMyMember(cid: string, uid: string, cb: (m: CommunityMember | null) => void): Unsubscribe {
  if (!cid || !uid) {
    cb(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'communities', cid, 'members', uid),
    (s) => cb(s.exists() ? ({ ...(s.data() as any), uid: s.id } as CommunityMember) : null),
    () => cb(null)
  );
}

export function subscribeMembers(cid: string, cb: (list: CommunityMember[]) => void, onErr?: (e: any) => void): Unsubscribe {
  const q = query(collection(db, 'communities', cid, 'members'), where('status', 'in', ['active', 'suspended']), limit(300));
  return onSnapshot(
    q,
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as any), uid: d.id } as CommunityMember))),
    (e) => {
      onErr?.(e);
      cb([]);
    }
  );
}

export function subscribeInvites(cid: string, cb: (list: CommunityInvite[]) => void): Unsubscribe {
  const q = query(collection(db, 'communityInvites'), where('communityId', '==', cid), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as CommunityInvite))),
    () => cb([])
  );
}

export function subscribeJoinRequests(cid: string, cb: (list: JoinRequest[]) => void): Unsubscribe {
  const q = query(collection(db, 'communities', cid, 'joinRequests'), where('status', '==', 'pending'), limit(100));
  return onSnapshot(
    q,
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as JoinRequest))),
    () => cb([])
  );
}

export function subscribeMyJoinRequest(cid: string, uid: string, cb: (status: string | null) => void): Unsubscribe {
  if (!uid) {
    cb(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'communities', cid, 'joinRequests', uid),
    (s) => cb(s.exists() ? (s.data() as any).status : null),
    () => cb(null)
  );
}

export function subscribeModerationLog(cid: string, cb: (list: ModerationLogEntry[]) => void): Unsubscribe {
  const q = query(collection(db, 'communities', cid, 'moderationLog'), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as ModerationLogEntry))),
    () => cb([])
  );
}

export function subscribeMyMemberships(uid: string, cb: (list: Membership[]) => void): Unsubscribe {
  if (!uid) {
    cb([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'users', uid, 'memberships'),
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as any), communityId: d.id } as Membership))),
    (e) => {
      console.warn('memberships', e);
      cb([]);
    }
  );
}

export async function getPointsHistory(cid: string, uid: string): Promise<PointsHistoryEntry[]> {
  const q = query(collection(db, 'communities', cid, 'members', uid, 'history'), orderBy('createdAt', 'desc'), limit(60));
  const s = await getDocs(q);
  return s.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as PointsHistoryEntry));
}

export async function getCheckInDates(cid: string, uid: string): Promise<string[]> {
  const q = query(collection(db, 'check_ins'), where('userId', '==', uid), where('communityId', '==', cid), limit(400));
  const s = await getDocs(q);
  return s.docs.map((d) => (d.data() as any).dateStr).filter(Boolean);
}

export function inviteLinkFor(code: string) {
  const base = (import.meta.env.VITE_PUBLIC_APP_URL as string) || 'https://bizmunity.web.app';
  return `${base.replace(/\/$/, '')}/?invite=${code}`;
}
