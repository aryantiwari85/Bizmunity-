import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp, Transaction, DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { nextMedal, thresholdsOf, medalRank, MedalLevel } from './logic';

if (!getApps().length) initializeApp();
export const db = getFirestore();
export { FieldValue, Timestamp };

export const REGION = 'asia-south1';

export function requireAuth(req: CallableRequest<any>): string {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Please sign in first.');
  return req.auth.uid;
}

export function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export const nowIso = () => new Date().toISOString();
export const todayUtc = () => new Date().toISOString().split('T')[0];

export const communityRef = (cid: string) => db.doc(`communities/${cid}`);
export const memberRef = (cid: string, uid: string) => db.doc(`communities/${cid}/members/${uid}`);
export const membershipRef = (uid: string, cid: string) => db.doc(`users/${uid}/memberships/${cid}`);
export const userRef = (uid: string) => db.doc(`users/${uid}`);

export function assertId(id: unknown, what = 'id'): string {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_\-.]{1,128}$/.test(id)) throw new HttpsError('invalid-argument', `Invalid ${what}.`);
  return id;
}

/** A suspension whose end time has passed counts as active again. */
export function effectiveStatus(m: any): string | null {
  if (!m) return null;
  if (m.status === 'suspended' && m.suspendedUntil && m.suspendedUntil.toMillis && m.suspendedUntil.toMillis() <= Date.now()) return 'active';
  return m.status || 'active';
}

export function isAdminOf(community: any, uid: string): boolean {
  return community?.ownerId === uid || (Array.isArray(community?.managerIds) && community.managerIds.includes(uid));
}

export function roleOf(community: any, member: any, uid: string): 'owner' | 'manager' | 'member' | undefined {
  if (community?.ownerId === uid) return 'owner';
  if (!member) return undefined;
  if (member.role === 'manager' || (community?.managerIds || []).includes(uid)) return 'manager';
  return 'member';
}

/** The copy of a member doc kept under users/{uid}/memberships/{cid} for the Rewards screen. */
export function membershipMirror(cid: string, community: any, member: any) {
  const { silver, gold } = thresholdsOf(community);
  return {
    ...member,
    communityId: cid,
    communityName: community?.name || 'Community',
    communityHandle: community?.handle || '',
    communityLogo: community?.logoUrl || '',
    communityType: community?.type || 'public',
    silverThreshold: silver,
    goldThreshold: gold,
  };
}

export async function notify(userId: string, n: { type: string; title: string; message: string; targetId?: string; actorId?: string; actorName?: string; data?: Record<string, any> }, tx?: Transaction) {
  const ref = db.collection('notifications').doc();
  const doc = {
    userId,
    actorId: n.actorId || 'system',
    actorName: n.actorName || 'Bizmunity',
    actorUsername: '',
    actorAvatar: '',
    type: n.type,
    title: n.title,
    message: n.message,
    targetId: n.targetId || '',
    data: n.data || {},
    read: false,
    createdAt: nowIso(),
  };
  if (tx) tx.set(ref, doc);
  else await ref.set(doc);
}

export async function userBasics(uid: string) {
  const s = await userRef(uid).get();
  const d = s.data() || {};
  return { name: d.name || 'Bizmunity Member', username: d.username || '', avatar: d.avatar && String(d.avatar).length < 2048 ? d.avatar : '', isPrivate: !!d.isPrivate, data: d };
}

/**
 * Adds/subtracts points for one member inside a transaction, upgrades the medal (never downgrades),
 * mirrors the result and writes a points-history entry. All reads must already be done by the caller:
 * pass the current community and member data.
 */
export function applyPoints(
  tx: Transaction,
  cid: string,
  uid: string,
  community: any,
  member: any,
  delta: number,
  entry: { type: string; description: string },
  extra: Record<string, any> = {}
): { points: number; medal: MedalLevel | null; upgradedTo: MedalLevel | null } {
  const { silver, gold } = thresholdsOf(community);
  const before = Math.max(0, member?.points || 0);
  const points = Math.max(0, before + delta);
  const oldMedal: MedalLevel | null = member?.medal || null;
  const medal = nextMedal(oldMedal, points, silver, gold);
  const upgraded = medalRank(medal) > medalRank(oldMedal) ? medal : null;
  const update: Record<string, any> = { ...extra, points, medal, updatedAt: nowIso() };
  const history = Array.isArray(member?.medalHistory) ? [...member.medalHistory] : [];
  if (upgraded) {
    history.push({ medal: upgraded, at: nowIso(), points });
    update.medalHistory = history;
  }
  const merged = { ...member, ...update, medalHistory: history };
  tx.set(memberRef(cid, uid), update, { merge: true });
  if (['active', 'suspended'].includes(merged.status)) tx.set(membershipRef(uid, cid), membershipMirror(cid, community, merged), { merge: true });
  tx.set(memberRef(cid, uid).collection('history').doc(), {
    type: entry.type,
    points: delta,
    balance: points,
    description: entry.description.slice(0, 300),
    createdAt: FieldValue.serverTimestamp(),
  });
  if (upgraded) {
    const label = upgraded[0].toUpperCase() + upgraded.slice(1);
    const nref = db.collection('notifications').doc();
    tx.set(nref, {
      userId: uid,
      actorId: cid,
      actorName: community?.name || 'Bizmunity',
      actorUsername: '',
      actorAvatar: community?.logoUrl && String(community.logoUrl).length < 2048 ? community.logoUrl : '',
      type: 'medal',
      title: `🏅 ${label} medal unlocked!`,
      message: `You reached ${label} in ${community?.name || 'a community'} with ${points.toLocaleString('en-IN')} points.`,
      targetId: cid,
      data: { medal: upgraded, communityId: cid },
      read: false,
      createdAt: nowIso(),
    });
  }
  return { points, medal, upgradedTo: upgraded };
}

export function newMemberDoc(cid: string, uid: string, role: 'owner' | 'manager' | 'member', basics: { name: string; username: string; avatar: string }) {
  return {
    uid,
    communityId: cid,
    role,
    status: 'active',
    suspendedUntil: null,
    points: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastScanAt: null,
    lastScanDate: null,
    medal: null,
    medalHistory: [],
    totalVisits: 0,
    name: basics.name,
    username: basics.username,
    avatar: basics.avatar,
    joinedAt: nowIso(),
  };
}

export type Ref = DocumentReference;
