/**
 * v3.5.0 sub-communities. Everything here is a plain client write (batched where several docs
 * must change together) checked by the "v3.5.0 sub-communities" section of firestore.rules, so the
 * feature works on the live project without Cloud Functions. Images are stored inline as
 * compressed JPEG data URLs (no Storage bucket needed); each doc stays far below 1 MB.
 */
import {
  collection, collectionGroup, doc, getDoc, getDocs, onSnapshot, query, where, orderBy, limit, limitToLast,
  serverTimestamp, writeBatch, setDoc, updateDoc, deleteDoc, Timestamp, Unsubscribe, deleteField,
} from 'firebase/firestore';
import { db, auth } from './config';
import { compressImage } from '../utils/imageCompressor';
import type { Community } from '../types/bizmunity';
import type {
  SubCommunity, SubMember, SubMessage, SubAnnouncement, SubOffer, SubInviteCode, SubType, SubRole, SubNotificationType,
} from '../types/subCommunity';

/** How many sub-communities one main community may have (also enforced in firestore.rules). */
export const MAX_SUB_COMMUNITIES = 10;
export const SUB_NAME_MAX = 60;
export const SUB_DESC_MAX = 500;
export const SUB_MSG_MAX = 2000;

const subRef = (id: string) => doc(db, 'subCommunities', id);
const memRef = (subId: string, uid: string) => doc(db, 'subCommunities', subId, 'subMembers', uid);
const commRef = (cid: string) => doc(db, 'communities', cid);
const codeRef = (code: string) => doc(db, 'subInviteCodes', code);

export interface Me {
  uid: string;
  name: string;
  username: string;
  avatar?: string;
}

/** Profile fields copied onto member docs / messages; big inline avatars are left out. */
export function meFrom(user: { uid: string; displayName?: string | null; photoURL?: string | null } | null, profile?: { name?: string; username?: string; avatar?: string } | null): Me | null {
  if (!user) return null;
  const avatar = profile?.avatar || user.photoURL || '';
  return {
    uid: user.uid,
    name: (profile?.name || user.displayName || 'Member').slice(0, 80),
    username: (profile?.username || '').slice(0, 40),
    avatar: avatar.length <= 2000 ? avatar : '',
  };
}

export const tsMillis = (v: any): number =>
  !v ? 0 : typeof v === 'number' ? v : typeof v.toMillis === 'function' ? v.toMillis() : typeof v.seconds === 'number' ? v.seconds * 1000 : new Date(v).getTime() || 0;

export function canCreateSub(c: Pick<Community, 'ownerId' | 'managerIds'> & { subCommunityCreatorIds?: string[] }, uid?: string | null) {
  if (!uid) return false;
  if (c.ownerId === uid) return true;
  return (c.managerIds || []).includes(uid) && (c.subCommunityCreatorIds || []).includes(uid);
}

export const isSubAdminRole = (m?: SubMember | null) => !!m && m.status === 'active' && (m.role === 'owner' || m.role === 'manager');
export const isChatMuted = (m?: SubMember | null) => !!m?.chatMutedUntil && tsMillis(m.chatMutedUntil) > Date.now();
export const subLogo = (s: Pick<SubCommunity, 'logoUrl'>, parent?: { logoUrl?: string } | null) => s.logoUrl || parent?.logoUrl || '';

export function newInviteCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = new Uint32Array(8);
  crypto.getRandomValues(r);
  return Array.from(r, (n) => A[n % A.length]).join('');
}

export function subInviteLink(code: string) {
  const base = (import.meta.env.VITE_PUBLIC_APP_URL as string) || 'https://bizmunity.web.app';
  return `${base.replace(/\/$/, '')}/?subinvite=${code}`;
}

/** Compress a picked image to an inline JPEG data URL that fits comfortably in a Firestore doc. */
export async function imageToDataUrl(file: File | string, maxSide = 1080, budget = 280_000): Promise<string> {
  let side = maxSide;
  let q = 0.8;
  let url = await compressImage(file, side, side, q);
  for (let i = 0; i < 6 && url.length > budget; i++) {
    side = Math.round(side * 0.8);
    q = Math.max(0.5, q - 0.06);
    url = await compressImage(file, side, side, q);
  }
  if (url.length > budget) throw new Error('That image is too large. Try a smaller one.');
  return url;
}

/* ------------------------------------------------------------------ reads */

/**
 * onSnapshot that re-subscribes (twice, 1.2 s apart) after a permission error: right after joining,
 * the local membership write shows up before the server has it, and a listener opened in that gap
 * is refused once.
 */
function resilientSnapshot<T>(q: any, map: (s: any) => T, cb: (v: T) => void, onErr?: (e: any) => void): Unsubscribe {
  let un: Unsubscribe = () => {};
  let tries = 0;
  let stopped = false;
  let timer: any;
  const start = () => {
    un = onSnapshot(
      q,
      (s: any) => cb(map(s)),
      (e: any) => {
        if (!stopped && e?.code === 'permission-denied' && tries < 2) {
          tries++;
          timer = setTimeout(start, 1200);
        } else onErr?.(e);
      },
    );
  };
  start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    un();
  };
}


const toSub = (s: any): SubCommunity => ({ id: s.id, ...(s.data() as any) });
const toMem = (s: any): SubMember => ({ ...(s.data() as any), uid: s.id });

/**
 * Sub-communities of one main community that this user may see: every public one (main members),
 * plus private ones they belong to / are invited to. The main community owner sees all.
 */
export function subscribeSubCommunities(
  parent: Pick<Community, 'id' | 'ownerId'>,
  uid: string | null | undefined,
  cb: (list: SubCommunity[]) => void,
  onErr?: (e: any) => void,
): Unsubscribe {
  if (!uid) {
    cb([]);
    return () => {};
  }
  if (parent.ownerId === uid) {
    return onSnapshot(
      query(collection(db, 'subCommunities'), where('parentCommunityId', '==', parent.id), limit(50)),
      (s) => cb(sortSubs(s.docs.map(toSub).filter((x) => !x.deleting))),
      (e) => {
        onErr?.(e);
      },
    );
  }
  let pub: SubCommunity[] = [];
  let priv: Record<string, SubCommunity> = {};
  let privIds: string[] = [];
  const subs: Record<string, Unsubscribe> = {};
  const emit = () => {
    const map = new Map<string, SubCommunity>();
    pub.forEach((p) => map.set(p.id, p));
    privIds.forEach((id) => priv[id] && map.set(id, priv[id]));
    cb(sortSubs([...map.values()].filter((x) => !x.deleting)));
  };
  const u1 = onSnapshot(
    query(collection(db, 'subCommunities'), where('parentCommunityId', '==', parent.id), where('type', '==', 'public'), limit(50)),
    (s) => {
      pub = s.docs.map(toSub);
      emit();
    },
    (e) => onErr?.(e),
  );
  const u2 = onSnapshot(
    query(collectionGroup(db, 'subMembers'), where('uid', '==', uid), where('parentCommunityId', '==', parent.id)),
    (s) => {
      const keep = s.docs.map((d) => d.data() as SubMember).filter((m) => ['active', 'invited', 'requested'].includes(m.status)).map((m) => m.subId);
      privIds = keep;
      Object.keys(subs).forEach((id) => {
        if (!keep.includes(id)) {
          subs[id]();
          delete subs[id];
          delete priv[id];
        }
      });
      keep.forEach((id) => {
        if (subs[id]) return;
        subs[id] = onSnapshot(
          subRef(id),
          (d) => {
            if (d.exists()) priv[id] = toSub(d);
            else delete priv[id];
            emit();
          },
          () => {
            delete priv[id];
            emit();
          },
        );
      });
      emit();
    },
    (e) => onErr?.(e),
  );
  return () => {
    u1();
    u2();
    Object.values(subs).forEach((f) => f());
  };
}

const sortSubs = (l: SubCommunity[]) => l.sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));

/** All my sub-community memberships (any status), across every main community. */
export function subscribeMySubMemberships(uid: string | null | undefined, cb: (list: SubMember[]) => void): Unsubscribe {
  if (!uid) {
    cb([]);
    return () => {};
  }
  return onSnapshot(
    query(collectionGroup(db, 'subMembers'), where('uid', '==', uid)),
    (s) => cb(s.docs.map((d) => d.data() as SubMember)),
    () => cb([]),
  );
}

export function subscribeSub(subId: string, cb: (s: SubCommunity | null) => void, onErr?: (e: any) => void): Unsubscribe {
  return onSnapshot(
    subRef(subId),
    (d) => cb(d.exists() ? toSub(d) : null),
    (e) => (onErr ? onErr(e) : cb(null)),
  );
}

export function subscribeMySubMember(subId: string, uid: string | null | undefined, cb: (m: SubMember | null) => void): Unsubscribe {
  if (!uid) {
    cb(null);
    return () => {};
  }
  // only server-confirmed states, so screens never open listeners the server would still refuse
  return onSnapshot(
    memRef(subId, uid),
    { includeMetadataChanges: true },
    (d) => {
      if (d.metadata.hasPendingWrites) return;
      cb(d.exists() ? toMem(d) : null);
    },
    () => cb(null),
  );
}

export function subscribeSubMembers(subId: string, cb: (l: SubMember[]) => void, onErr?: (e: any) => void): Unsubscribe {
  return resilientSnapshot(
    query(collection(db, 'subCommunities', subId, 'subMembers'), where('status', 'in', ['active', 'invited', 'requested']), limit(500)),
    (s) => s.docs.map(toMem),
    cb,
    onErr,
  );
}

export async function getSubOnce(subId: string): Promise<SubCommunity | null> {
  const d = await getDoc(subRef(subId));
  return d.exists() ? toSub(d) : null;
}

export async function lookupInviteCode(code: string): Promise<(SubInviteCode & { code: string }) | null> {
  const c = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(c)) return null;
  const d = await getDoc(codeRef(c));
  return d.exists() ? { ...(d.data() as SubInviteCode), code: c } : null;
}

/* ------------------------------------------------------------------ create / edit / delete */

export async function createSubCommunity(
  parent: Community,
  me: Me,
  input: { name: string; description: string; logoUrl?: string | null; type: SubType },
): Promise<SubCommunity> {
  const name = input.name.trim().slice(0, SUB_NAME_MAX);
  if (name.length < 2) throw new Error('Give it a name (2 characters or more).');
  const fresh = await getDoc(commRef(parent.id));
  if (!fresh.exists()) throw new Error('The main community no longer exists.');
  const pc = fresh.data() as any;
  if (!canCreateSub(pc, me.uid)) throw new Error('Only the community owner (or a manager they allowed) can create sub-communities.');
  const count = Number(pc.subCommunityCount || 0);
  if (count >= MAX_SUB_COMMUNITIES) throw new Error(`A community can have up to ${MAX_SUB_COMMUNITIES} sub-communities.`);
  const ref = doc(collection(db, 'subCommunities'));
  const code = input.type === 'private' ? newInviteCode() : null;
  const sub: Omit<SubCommunity, 'id'> = {
    parentCommunityId: parent.id,
    parentName: (pc.name || parent.name || '').slice(0, 80),
    name,
    description: input.description.trim().slice(0, SUB_DESC_MAX),
    logoUrl: input.logoUrl || null,
    type: input.type,
    createdBy: me.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    memberCount: 1,
    memberCountBy: me.uid,
    pinnedMessage: null,
    inviteCode: code,
  };
  const b = writeBatch(db);
  b.set(ref, sub);
  b.set(memRef(ref.id, me.uid), memberDoc(ref.id, parent.id, me, 'owner', 'active'));
  b.update(commRef(parent.id), { subCommunityCount: count + 1, lastSubCommunityId: ref.id });
  if (code) b.set(codeRef(code), codeDoc(ref.id, parent.id, name, me.uid));
  await b.commit();
  return { id: ref.id, ...(sub as any), createdAt: Timestamp.now() };
}

function memberDoc(subId: string, parentId: string, me: Me, role: SubRole, status: SubMember['status'], extra: Partial<SubMember> = {}): SubMember {
  return {
    uid: me.uid,
    subId,
    parentCommunityId: parentId,
    role,
    status,
    joinedAt: status === 'active' ? serverTimestamp() : null,
    invitedBy: null,
    notificationsMuted: false,
    chatMutedUntil: null,
    name: me.name,
    username: me.username,
    avatar: me.avatar || '',
    updatedAt: serverTimestamp(),
    ...extra,
  };
}

const codeDoc = (subId: string, parentId: string, subName: string, uid: string): SubInviteCode => ({
  subId,
  parentCommunityId: parentId,
  subName,
  ownerId: uid,
  createdBy: uid,
  createdAt: serverTimestamp(),
});

export async function updateSubDetails(sub: SubCommunity, patch: { name?: string; description?: string; logoUrl?: string | null }) {
  const data: Record<string, any> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) {
    const n = patch.name.trim().slice(0, SUB_NAME_MAX);
    if (n.length < 2) throw new Error('The name needs 2 characters or more.');
    data.name = n;
  }
  if (patch.description !== undefined) data.description = patch.description.trim().slice(0, SUB_DESC_MAX);
  if (patch.logoUrl !== undefined) data.logoUrl = patch.logoUrl || null;
  await updateDoc(subRef(sub.id), data);
}

/** Owner only. Going private creates an invite code; going public keeps members as they are. */
export async function setSubType(sub: SubCommunity, type: SubType, me: Me) {
  if (sub.type === type) return;
  const b = writeBatch(db);
  if (type === 'private' && !sub.inviteCode) {
    const code = newInviteCode();
    b.update(subRef(sub.id), { type, inviteCode: code, updatedAt: serverTimestamp() });
    b.set(codeRef(code), codeDoc(sub.id, sub.parentCommunityId, sub.name, me.uid));
  } else {
    b.update(subRef(sub.id), { type, updatedAt: serverTimestamp() });
  }
  await b.commit();
}

export async function regenerateInviteCode(sub: SubCommunity, me: Me): Promise<string> {
  const code = newInviteCode();
  const b = writeBatch(db);
  b.update(subRef(sub.id), { inviteCode: code, updatedAt: serverTimestamp() });
  b.set(codeRef(code), codeDoc(sub.id, sub.parentCommunityId, sub.name, me.uid));
  if (sub.inviteCode) b.delete(codeRef(sub.inviteCode));
  await b.commit();
  return code;
}

async function deleteAllIn(path: string[]) {
  for (;;) {
    const s = await getDocs(query(collection(db, path[0], ...path.slice(1)), limit(400)));
    if (s.empty) return;
    const b = writeBatch(db);
    s.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

/**
 * Owner only (sub owner or main-community owner). Marks it deleting, removes chat, announcements,
 * offers and members, then the sub-community itself with the parent's counter in one batch.
 */
export async function deleteSubCommunity(sub: SubCommunity, myUid: string) {
  await updateDoc(subRef(sub.id), { deleting: true, updatedAt: serverTimestamp() });
  for (const c of ['messages', 'announcements', 'offers']) await deleteAllIn(['subCommunities', sub.id, c]);
  // members except mine (mine goes in the last batch so my rights hold until the end)
  for (;;) {
    const s = await getDocs(query(collection(db, 'subCommunities', sub.id, 'subMembers'), limit(400)));
    const others = s.docs.filter((d) => d.id !== myUid);
    if (!others.length) break;
    const b = writeBatch(db);
    others.forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  const pc = await getDoc(commRef(sub.parentCommunityId));
  const count = Number((pc.data() as any)?.subCommunityCount || 0);
  const b = writeBatch(db);
  b.delete(memRef(sub.id, myUid));
  if (sub.inviteCode) b.delete(codeRef(sub.inviteCode));
  b.delete(subRef(sub.id));
  if (pc.exists()) b.update(commRef(sub.parentCommunityId), { subCommunityCount: Math.max(0, count - 1), lastSubCommunityId: sub.id });
  await b.commit();
}

/** Main community deletion: delete every sub-community first (main owner only). */
export async function deleteAllSubCommunitiesOf(parentId: string, ownerUid: string): Promise<number> {
  const s = await getDocs(query(collection(db, 'subCommunities'), where('parentCommunityId', '==', parentId), limit(50)));
  for (const d of s.docs) await deleteSubCommunity(toSub(d), ownerUid);
  return s.size;
}

/** Owner toggles which managers may create sub-communities. */
export async function setSubCreatorPermission(parentId: string, uid: string, allowed: boolean, current: string[]) {
  const next = allowed ? Array.from(new Set([...current, uid])) : current.filter((x) => x !== uid);
  await updateDoc(commRef(parentId), { subCommunityCreatorIds: next, updatedAt: new Date().toISOString() });
}

/* ------------------------------------------------------------------ membership */

async function bumpCount(b: ReturnType<typeof writeBatch>, subId: string, delta: 1 | -1, uid: string) {
  const s = await getDoc(subRef(subId));
  const n = Number((s.data() as any)?.memberCount || 0);
  b.update(subRef(subId), { memberCount: Math.max(0, n + delta), memberCountBy: uid });
}

/** One-tap join of a public sub-community (or rejoin after leaving). */
export async function joinPublicSub(sub: SubCommunity, me: Me, existing?: SubMember | null) {
  const b = writeBatch(db);
  if (existing) {
    b.update(memRef(sub.id, me.uid), {
      status: 'active', role: 'member', joinedAt: serverTimestamp(), updatedAt: serverTimestamp(),
      name: me.name, username: me.username, avatar: me.avatar || '',
    });
  } else {
    b.set(memRef(sub.id, me.uid), memberDoc(sub.id, sub.parentCommunityId, me, 'member', 'active'));
  }
  await bumpCount(b, sub.id, 1, me.uid);
  await b.commit();
}

export async function leaveSub(sub: SubCommunity, uid: string) {
  const b = writeBatch(db);
  b.update(memRef(sub.id, uid), { status: 'left', role: 'member', updatedAt: serverTimestamp() });
  await bumpCount(b, sub.id, -1, uid);
  await b.commit();
}

export async function setMyNotificationsMuted(subId: string, uid: string, muted: boolean) {
  await updateDoc(memRef(subId, uid), { notificationsMuted: muted, updatedAt: serverTimestamp() });
}

/** Invite a member of the main community (status invited + a notification with Accept / Decline). */
export async function inviteToSub(sub: SubCommunity, me: Me, target: Me, existing?: SubMember | null) {
  if (existing && ['active', 'invited'].includes(existing.status)) return existing.status;
  const b = writeBatch(db);
  if (existing) {
    b.update(memRef(sub.id, target.uid), {
      status: 'invited', role: 'member', invitedBy: me.uid, updatedAt: serverTimestamp(),
    });
  } else {
    b.set(memRef(sub.id, target.uid), memberDoc(sub.id, sub.parentCommunityId, target, 'member', 'invited', { invitedBy: me.uid }));
  }
  b.set(doc(collection(db, 'notifications')), notifDoc(target.uid, me, 'sub_invite', sub, `Invitation to ${sub.name}`, `${me.name} invited you to join ${sub.name}${sub.parentName ? ` in ${sub.parentName}` : ''}.`));
  await b.commit();
  return 'invited';
}

export async function acceptSubInvite(subId: string, me: Me) {
  const b = writeBatch(db);
  b.update(memRef(subId, me.uid), { status: 'active', joinedAt: serverTimestamp(), updatedAt: serverTimestamp(), name: me.name, username: me.username, avatar: me.avatar || '' });
  await bumpCount(b, subId, 1, me.uid);
  await b.commit();
}

export async function declineSubInvite(subId: string, uid: string) {
  await deleteDoc(memRef(subId, uid));
}

/** Private sub-community via invite link / QR: ask to join; the owner approves or rejects. */
export async function requestToJoinByCode(code: SubInviteCode & { code: string }, me: Me) {
  await setDoc(memRef(code.subId, me.uid), memberDoc(code.subId, code.parentCommunityId, me, 'member', 'requested', { viaCode: code.code }));
  const parent = await getDoc(commRef(code.parentCommunityId));
  const ownerIds = Array.from(new Set([code.ownerId, (parent.data() as any)?.ownerId].filter((x) => x && x !== me.uid)));
  const fake = { id: code.subId, name: code.subName, parentCommunityId: code.parentCommunityId } as SubCommunity;
  await Promise.all(
    ownerIds.map((uid) =>
      setDoc(doc(collection(db, 'notifications')), notifDoc(uid, me, 'sub_join_request', fake, 'Request to join', `${me.name} asked to join ${code.subName}.`, { requesterId: me.uid })).catch((e) =>
        console.warn('join request notify', e),
      ),
    ),
  );
}

export async function cancelMyRequest(subId: string, uid: string) {
  await deleteDoc(memRef(subId, uid));
}

export async function approveJoinRequest(sub: SubCommunity, me: Me, uid: string) {
  const b = writeBatch(db);
  b.update(memRef(sub.id, uid), { status: 'active', joinedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await bumpCount(b, sub.id, 1, uid);
  await b.commit();
  await setDoc(doc(collection(db, 'notifications')), notifDoc(uid, me, 'sub_update', sub, 'Request approved', `You're now a member of ${sub.name}.`)).catch(() => {});
}

export async function rejectJoinRequest(subId: string, uid: string) {
  await deleteDoc(memRef(subId, uid));
}

export async function cancelInvite(subId: string, uid: string) {
  await deleteDoc(memRef(subId, uid));
}

/* ------------------------------------------------------------------ moderation */

export async function removeSubMember(sub: SubCommunity, me: Me, m: SubMember, reason: string) {
  const b = writeBatch(db);
  b.update(memRef(sub.id, m.uid), { status: 'removed', role: 'member', removedVia: 'sub', removedReason: reason.slice(0, 300), removedBy: me.uid, updatedAt: serverTimestamp() });
  await bumpCount(b, sub.id, -1, m.uid);
  await b.commit();
}

/** days = null lifts the mute. */
export async function muteSubMember(subId: string, m: SubMember, days: number | null) {
  await updateDoc(memRef(subId, m.uid), {
    chatMutedUntil: days ? Timestamp.fromMillis(Date.now() + days * 86400000) : null,
    updatedAt: serverTimestamp(),
  });
}

export async function setSubRole(subId: string, m: SubMember, role: 'manager' | 'member') {
  await updateDoc(memRef(subId, m.uid), { role, updatedAt: serverTimestamp() });
}

/**
 * Connection rule: a user kicked or banned from the main community leaves all its sub-communities.
 * Run by the main community's owner/manager right after the moderation call succeeds (the Cloud
 * Function trigger onSubParentMemberRemoved does the same server-side when functions are deployed).
 */
export async function removeFromAllSubCommunities(parentId: string, uid: string, reason = ''): Promise<number> {
  const s = await getDocs(query(collectionGroup(db, 'subMembers'), where('uid', '==', uid), where('parentCommunityId', '==', parentId)));
  let n = 0;
  for (const d of s.docs) {
    const m = d.data() as SubMember;
    if (!['active', 'invited', 'requested'].includes(m.status)) continue;
    const b = writeBatch(db);
    b.update(d.ref, { status: 'removed', removedVia: 'parent', removedReason: reason.slice(0, 300), removedBy: auth.currentUser?.uid || '', updatedAt: serverTimestamp() });
    if (m.status === 'active') await bumpCount(b, m.subId, -1, uid);
    await b.commit();
    n++;
  }
  return n;
}

/* ------------------------------------------------------------------ chat */

export function subscribeSubMessages(subId: string, cb: (l: SubMessage[]) => void, onErr?: (e: any) => void, max = 150): Unsubscribe {
  return resilientSnapshot(
    query(collection(db, 'subCommunities', subId, 'messages'), orderBy('createdAt', 'asc'), limitToLast(max)),
    (s) => s.docs.map((d: any) => ({ id: d.id, ...(d.data({ serverTimestamps: 'estimate' }) as any) })),
    cb,
    onErr,
  );
}

const lastChatPing: Record<string, number> = {};

export async function sendSubMessage(sub: SubCommunity, me: Me, input: { text?: string; imageUrl?: string; replyTo?: SubMessage | null }) {
  const text = (input.text || '').trim().slice(0, SUB_MSG_MAX);
  if (!text && !input.imageUrl) return;
  const data: Record<string, any> = {
    senderId: me.uid,
    senderName: me.name,
    type: input.imageUrl ? 'image' : 'text',
    text,
    createdAt: serverTimestamp(),
  };
  if (me.avatar) data.senderAvatar = me.avatar;
  if (input.imageUrl) data.imageUrl = input.imageUrl;
  if (input.replyTo) data.replyTo = { id: input.replyTo.id, text: (input.replyTo.text || (input.replyTo.imageUrl ? 'Photo' : '')).slice(0, 140), senderName: input.replyTo.senderName };
  await setDoc(doc(collection(db, 'subCommunities', sub.id, 'messages')), data);
  // collapsed chat notification: one doc per sub per recipient, refreshed at most every 60 s per sender
  const now = Date.now();
  if (now - (lastChatPing[sub.id] || 0) > 60_000) {
    lastChatPing[sub.id] = now;
    void notifyMembers(sub, me, 'sub_message', `New messages in ${sub.name}`, `${me.name}: ${text || 'sent a photo'}`.slice(0, 200)).catch((e) => console.warn('chat notify', e));
  }
}

export async function deleteSubMessage(subId: string, msgId: string) {
  await deleteDoc(doc(db, 'subCommunities', subId, 'messages', msgId));
}

export async function pinSubMessage(subId: string, m: SubMessage | null) {
  await updateDoc(subRef(subId), {
    pinnedMessage: m ? { id: m.id, text: (m.text || (m.imageUrl ? 'Photo' : '')).slice(0, 200), senderName: m.senderName } : null,
    updatedAt: serverTimestamp(),
  });
}

/* ------------------------------------------------------------------ announcements & offers */

export function subscribeAnnouncements(subId: string, cb: (l: SubAnnouncement[]) => void, onErr?: (e: any) => void): Unsubscribe {
  return resilientSnapshot(
    query(collection(db, 'subCommunities', subId, 'announcements'), orderBy('createdAt', 'desc'), limit(50)),
    (s) => s.docs.map((d: any) => ({ id: d.id, reactions: {}, ...(d.data({ serverTimestamps: 'estimate' }) as any) })),
    cb,
    onErr,
  );
}

export async function postAnnouncement(sub: SubCommunity, me: Me, text: string, imageUrl?: string) {
  const t = text.trim().slice(0, SUB_MSG_MAX);
  if (!t) throw new Error('Write something first.');
  const data: Record<string, any> = { authorId: me.uid, authorName: me.name, text: t, reactions: {}, createdAt: serverTimestamp() };
  if (imageUrl) data.imageUrl = imageUrl;
  await setDoc(doc(collection(db, 'subCommunities', sub.id, 'announcements')), data);
  void notifyMembers(sub, me, 'sub_announcement', `Announcement in ${sub.name}`, t.slice(0, 200)).catch((e) => console.warn('announcement notify', e));
}

export async function reactToAnnouncement(subId: string, a: SubAnnouncement, uid: string, emoji: string | null) {
  await updateDoc(doc(db, 'subCommunities', subId, 'announcements', a.id), { [`reactions.${uid}`]: emoji ? emoji : deleteField() });
}

export async function deleteAnnouncement(subId: string, id: string) {
  await deleteDoc(doc(db, 'subCommunities', subId, 'announcements', id));
}

/** Offers that haven't expired yet (expired ones are hidden automatically). */
export function subscribeOffers(subId: string, cb: (l: SubOffer[]) => void, onErr?: (e: any) => void): Unsubscribe {
  return resilientSnapshot(
    query(collection(db, 'subCommunities', subId, 'offers'), where('validTill', '>', Timestamp.now()), orderBy('validTill', 'asc'), limit(50)),
    (s) => s.docs.map((d: any) => ({ id: d.id, ...(d.data({ serverTimestamps: 'estimate' }) as any) })).filter((o: any) => tsMillis(o.validTill) > Date.now()),
    cb,
    onErr,
  );
}

export async function postOffer(sub: SubCommunity, me: Me, o: { title: string; description: string; imageUrl?: string; validTill: Date; code?: string }) {
  const title = o.title.trim().slice(0, 80);
  if (title.length < 2) throw new Error('Give the offer a title.');
  if (!(o.validTill instanceof Date) || o.validTill.getTime() <= Date.now()) throw new Error('Pick a valid-till date in the future.');
  const data: Record<string, any> = {
    title,
    description: o.description.trim().slice(0, 1000),
    validTill: Timestamp.fromDate(o.validTill),
    createdBy: me.uid,
    createdAt: serverTimestamp(),
  };
  if (o.imageUrl) data.imageUrl = o.imageUrl;
  if (o.code?.trim()) data.code = o.code.trim().toUpperCase().slice(0, 30);
  await setDoc(doc(collection(db, 'subCommunities', sub.id, 'offers')), data);
  void notifyMembers(sub, me, 'sub_offer', `New offer in ${sub.name}`, title).catch((e) => console.warn('offer notify', e));
}

export async function deleteOffer(subId: string, id: string) {
  await deleteDoc(doc(db, 'subCommunities', subId, 'offers', id));
}

/** "Expires in 3 days" / "Expires today" / "Expires tomorrow" */
export function expiresLabel(validTill: any, now = Date.now()): string {
  const ms = tsMillis(validTill) - now;
  if (ms <= 0) return 'Expired';
  const end = new Date(tsMillis(validTill));
  const today = new Date(now);
  // calendar days between today and the last valid day (valid till 8 Nov, seen on 1 Nov = 7 days)
  const days = Math.round(
    (new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000,
  );
  if (days <= 0) return 'Expires today';
  if (days === 1) return 'Expires tomorrow';
  return `Expires in ${days} days`;
}

/* ------------------------------------------------------------------ notifications */

function notifDoc(userId: string, me: Me, type: SubNotificationType, sub: Pick<SubCommunity, 'id' | 'name' | 'parentCommunityId'>, title: string, message: string, extra: Record<string, any> = {}) {
  return {
    userId,
    actorId: me.uid,
    actorName: me.name,
    actorUsername: me.username || '',
    actorAvatar: me.avatar || '',
    type,
    title: title.slice(0, 120),
    message: message.slice(0, 300),
    targetId: sub.id,
    data: { subId: sub.id, subName: sub.name.slice(0, 80), parentCommunityId: sub.parentCommunityId, ...extra },
    read: false,
    createdAt: new Date().toISOString(),
  };
}

/** Notify every active member except me who hasn't muted this sub-community. */
export async function notifyMembers(sub: SubCommunity, me: Me, type: SubNotificationType, title: string, message: string) {
  const s = await getDocs(query(collection(db, 'subCommunities', sub.id, 'subMembers'), where('status', '==', 'active'), limit(500)));
  const targets = s.docs.map((d) => d.data() as SubMember).filter((m) => m.uid !== me.uid && !m.notificationsMuted);
  // one write per recipient (the rule checks each recipient's membership; a batch would hit the
  // per-request lookup limit). Chat pings reuse one doc per sub per recipient so they don't pile up.
  for (let i = 0; i < targets.length; i += 25) {
    await Promise.all(
      targets.slice(i, i + 25).map((m) => {
        const ref = type === 'sub_message' ? doc(db, 'notifications', `subchat_${sub.id}_${m.uid}`) : doc(collection(db, 'notifications'));
        return setDoc(ref, notifDoc(m.uid, me, type, sub, title, message)).catch((e) => console.warn('notify', m.uid, e?.code || e));
      }),
    );
  }
  return targets.length;
}
