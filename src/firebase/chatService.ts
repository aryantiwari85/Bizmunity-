/**
 * v3 Direct messages (1-to-1). Data model is group-ready:
 *   chats/{chatId}                     type 'direct' today ('group' can be added later with random ids)
 *   chats/{chatId}/messages/{msgId}
 * Direct chat ids are deterministic: dm_<uidA>_<uidB> with the two uids sorted, so a pair
 * can only ever have one chat and the security rules can check the id.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  limitToLast,
  onSnapshot,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  writeBatch,
  endBefore,
  Timestamp,
  Unsubscribe,
  deleteField,
} from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL, UploadTask } from 'firebase/storage';
import { db, auth, storage } from './config';
import { Chat, ChatMessage, MessageType, UserProfile } from '../types/bizmunity';
import { compressImageToBlob } from '../utils/imageCompressor';

export const PAGE_SIZE = 30;
export const MAX_TEXT = 2000;

export function directChatId(a: string, b: string): string {
  return a < b ? `dm_${a}_${b}` : `dm_${b}_${a}`;
}

export function otherParticipant(chat: Chat, me: string): string {
  return chat.participants.find((p) => p !== me) || me;
}

export function tsToMillis(v: any): number {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return new Date(v).getTime() || 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return 0;
}

/** True when the chat should show for `me` in Requests (someone asked to message me). */
export function isIncomingRequest(chat: Chat, me: string): boolean {
  return chat.isRequest && chat.requestStatus === 'pending' && chat.requestFrom !== me;
}

/** Photos & videos are allowed only in a normal chat or after the request was accepted. */
export function isMediaUnlocked(chat: Pick<Chat, 'requestStatus'> | null | undefined): boolean {
  const st = (chat?.requestStatus as string) || 'none';
  return st === 'none' || st === 'accepted';
}
export const MEDIA_LOCKED_NOTE = 'Photos & videos unlock after they accept your request';

/** Hidden for me after "Delete chat" until a newer message arrives. */
export function isHiddenForMe(chat: Chat, me: string): boolean {
  const del = tsToMillis(chat.deletedFor?.[me]);
  if (!del) return false;
  return tsToMillis(chat.lastMessageAt) <= del;
}

async function isAcceptedFollower(followerId: string, targetId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'followers', `${followerId}_${targetId}`));
    if (!snap.exists()) return false;
    return (snap.data().status || 'accepted') === 'accepted';
  } catch {
    return false;
  }
}

function profileInfo(p: Partial<UserProfile> | null | undefined, uid: string) {
  return {
    name: p?.name || 'Bizmunity Member',
    username: p?.username || '',
    avatar: p?.avatar || '',
    isBusiness: p?.accountType === 'business' || (p?.createdCommunitiesCount || 0) > 0,
  };
}

/**
 * Opens (or creates) the direct chat with another user.
 * Lands in their Requests unless they already follow me or I am their approved follower.
 */
export async function getOrCreateDirectChat(
  me: UserProfile,
  other: UserProfile
): Promise<string> {
  const myUid = me.uid || me.id;
  const otherUid = other.uid || other.id;
  if (!myUid || !otherUid || myUid === otherUid) throw new Error('Cannot start this chat.');
  const chatId = directChatId(myUid, otherUid);
  const chatRef = doc(db, 'chats', chatId);

  let existing: any = null;
  try {
    const snap = await getDoc(chatRef);
    existing = snap.exists() ? snap.data() : null;
  } catch {
    existing = null; // not a participant yet -> doc does not exist
  }
  if (existing) return chatId;

  const [iFollowThem, theyFollowMe] = await Promise.all([
    isAcceptedFollower(myUid, otherUid),
    isAcceptedFollower(otherUid, myUid),
  ]);
  const isRequest = !(iFollowThem || theyFollowMe);
  const participants = [myUid, otherUid].sort();

  await setDoc(chatRef, {
    type: 'direct',
    participants,
    participantInfo: {
      [myUid]: profileInfo(me, myUid),
      [otherUid]: profileInfo(other, otherUid),
    },
    lastMessage: null,
    lastMessageAt: serverTimestamp(),
    unreadCount: { [myUid]: 0, [otherUid]: 0 },
    isRequest,
    requestStatus: isRequest ? 'pending' : 'none',
    requestFrom: isRequest ? myUid : null,
    mutedBy: [],
    createdBy: myUid,
    createdAt: serverTimestamp(),
  });
  return chatId;
}

export function subscribeMyChats(uid: string, cb: (chats: Chat[]) => void, onError?: (e: Error) => void): Unsubscribe {
  if (!uid) {
    cb([]);
    return () => {};
  }
  const q = query(
    collection(db, 'chats'),
    where('participants', 'array-contains', uid),
    orderBy('lastMessageAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data({ serverTimestamps: 'estimate' }) as any) } as Chat))),
    (err) => {
      console.warn('chats subscription failed', err);
      onError?.(err);
      cb([]);
    }
  );
}

/** Unread badge: unread messages in Primary chats + pending requests sent to me. Muted chats don't count. */
export function countUnread(chats: Chat[], uid: string): number {
  let n = 0;
  for (const c of chats) {
    if (isHiddenForMe(c, uid)) continue;
    if ((c.mutedBy || []).includes(uid)) continue;
    if (isIncomingRequest(c, uid)) {
      n += 1;
      continue;
    }
    if (c.isRequest && c.requestStatus === 'declined') continue;
    n += c.unreadCount?.[uid] || 0;
  }
  return n;
}

export function subscribeChat(chatId: string, cb: (chat: Chat | null) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'chats', chatId),
    (snap) => cb(snap.exists() ? ({ id: snap.id, ...(snap.data() as any) } as Chat) : null),
    () => cb(null)
  );
}

/** Live window of the newest PAGE_SIZE messages. */
export function subscribeLatestMessages(
  chatId: string,
  cb: (msgs: ChatMessage[], hasPendingWrites: Set<string>) => void,
  onError?: (e: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('createdAt', 'asc'), limitToLast(PAGE_SIZE));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const pending = new Set<string>();
      const list = snap.docs.map((d) => {
        if (d.metadata.hasPendingWrites) pending.add(d.id);
        return { id: d.id, ...(d.data({ serverTimestamps: 'estimate' }) as any) } as ChatMessage;
      });
      cb(list, pending);
    },
    (err) => onError?.(err)
  );
}

/** Older page, for "load older on scroll up". */
export async function loadOlderMessages(chatId: string, before: ChatMessage): Promise<ChatMessage[]> {
  const beforeTs = before.createdAt instanceof Timestamp ? before.createdAt : Timestamp.fromMillis(tsToMillis(before.createdAt));
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'asc'),
    endBefore(beforeTs),
    limitToLast(PAGE_SIZE)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as ChatMessage));
}

function previewText(type: MessageType, text?: string): string {
  switch (type) {
    case 'image':
      return '📷 Photo';
    case 'post':
      return '📝 Shared a post';
    case 'community':
      return '👥 Shared a community';
    case 'invite':
      return '✉️ Community invite';
    default:
      return (text || '').slice(0, 120);
  }
}

export interface SendMessageInput {
  type: MessageType;
  text?: string;
  mediaUrl?: string;
  mediaWidth?: number;
  mediaHeight?: number;
  sharedPost?: ChatMessage['sharedPost'];
  sharedCommunity?: ChatMessage['sharedCommunity'];
  replyTo?: ChatMessage['replyTo'];
  invite?: { communityId: string; code: string };
}

/**
 * Sends a message and updates the chat summary in one atomic batch.
 * v3.2.1: anyone can message anyone (public or private) with text. While the chat is still a
 * pending request, photos/videos are locked until the recipient accepts; the security rules
 * enforce the same on the server. (`recipientIsPrivate` is kept for callers; no longer used.)
 */
export async function sendMessage(chat: Chat, input: SendMessageInput, opts?: { recipientIsPrivate?: boolean; messageId?: string }) {
  const me = auth.currentUser?.uid;
  if (!me) throw new Error('Please sign in.');
  const other = otherParticipant(chat, me);
  const text = (input.text || '').slice(0, MAX_TEXT);
  if (input.type === 'text' && !text.trim()) return;

  if (input.mediaUrl || input.type === 'image') {
    if (!isMediaUnlocked(chat)) throw new Error(MEDIA_LOCKED_NOTE);
  }
  const msgRef = opts?.messageId
    ? doc(db, 'chats', chat.id, 'messages', opts.messageId)
    : doc(collection(db, 'chats', chat.id, 'messages'));

  const message: Record<string, any> = {
    senderId: me,
    type: input.type,
    text,
    createdAt: serverTimestamp(),
    seenBy: [me],
    reactions: {},
    deletedFor: [],
    isUnsent: false,
  };
  if (input.mediaUrl) message.mediaUrl = input.mediaUrl;
  if (input.mediaWidth) message.mediaWidth = input.mediaWidth;
  if (input.mediaHeight) message.mediaHeight = input.mediaHeight;
  if (input.sharedPost) message.sharedPost = input.sharedPost;
  if (input.sharedCommunity) message.sharedCommunity = input.sharedCommunity;
  if (input.replyTo) message.replyTo = input.replyTo;
  if (input.invite) message.invite = input.invite;

  const batch = writeBatch(db);
  batch.set(msgRef, message);
  batch.update(doc(db, 'chats', chat.id), {
    lastMessage: { text: previewText(input.type, text), senderId: me, type: input.type, createdAt: serverTimestamp() },
    lastMessageAt: serverTimestamp(),
    [`unreadCount.${other}`]: increment(1),
    [`typing.${me}`]: deleteField(),
  });
  await batch.commit();
  return msgRef.id;
}

/** The other person's profile for the chat header. Throws (quietly) when the rules refuse it, i.e. they blocked me. */
export async function getChatPeerProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as unknown as UserProfile) : null;
}

export function newMessageId(chatId: string): string {
  return doc(collection(db, 'chats', chatId, 'messages')).id;
}

/** Marks the chat read by me: unread -> 0, lastReadAt, and seenBy on the latest messages. */
const readAttempts = new Map<string, string>();
export async function markChatRead(chat: Chat, latest: ChatMessage[]) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  // One attempt per (latest message, unread count): a refused or pending write must not loop.
  const sig = `${latest[latest.length - 1]?.id || ''}:${chat.unreadCount?.[me] || 0}`;
  if (readAttempts.get(chat.id) === sig) return;
  readAttempts.set(chat.id, sig);
  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chat.id), {
    [`unreadCount.${me}`]: 0,
    [`lastReadAt.${me}`]: serverTimestamp(),
    [`lastDeliveredAt.${me}`]: serverTimestamp(),
  });
  latest
    .filter((m) => m.senderId !== me && !(m.seenBy || []).includes(me) && !m.isUnsent)
    .slice(-20)
    .forEach((m) => batch.update(doc(db, 'chats', chat.id, 'messages', m.id), { seenBy: arrayUnion(me) }));
  await batch.commit().catch((e) => console.warn('markChatRead', e));
}

/** Inbox saw a newer message: record delivery so the sender sees "Delivered". */
// Last lastMessageAt we already acknowledged per chat. Without it, our own pending write
// re-fires the chats listener before the server answers and this loops (found in the e2e run).
const deliveredMarked = new Map<string, number>();
export async function markDelivered(chats: Chat[], me: string) {
  const stale = chats.filter((c) => {
    const at = tsToMillis(c.lastMessageAt);
    return (
      c.lastMessage &&
      c.lastMessage.senderId !== me &&
      at > tsToMillis(c.lastDeliveredAt?.[me]) &&
      at > (deliveredMarked.get(c.id) || 0)
    );
  });
  if (stale.length === 0) return;
  stale.forEach((c) => deliveredMarked.set(c.id, tsToMillis(c.lastMessageAt)));
  const batch = writeBatch(db);
  stale.slice(0, 20).forEach((c) => batch.update(doc(db, 'chats', c.id), { [`lastDeliveredAt.${me}`]: serverTimestamp() }));
  await batch.commit().catch(() => {});
}

let lastTypingWrite = 0;
export async function setTyping(chatId: string, typing: boolean) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  const now = Date.now();
  if (typing && now - lastTypingWrite < 3000) return;
  lastTypingWrite = typing ? now : 0;
  await updateDoc(doc(db, 'chats', chatId), {
    [`typing.${me}`]: typing ? serverTimestamp() : deleteField(),
  }).catch(() => {});
}

export async function reactToMessage(chatId: string, msg: ChatMessage, emoji: string | null) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await updateDoc(doc(db, 'chats', chatId, 'messages', msg.id), {
    [`reactions.${me}`]: emoji ? emoji : deleteField(),
  });
}

/** Unsend for everyone (sender only): content is wiped, a placeholder stays. */
export async function unsendMessage(chatId: string, msg: ChatMessage) {
  await updateDoc(doc(db, 'chats', chatId, 'messages', msg.id), {
    isUnsent: true,
    text: '',
    mediaUrl: deleteField(),
    sharedPost: deleteField(),
    sharedCommunity: deleteField(),
    replyTo: deleteField(),
    reactions: {},
  });
  // If it was the chat's latest message, the inbox preview must not keep showing it.
  try {
    const chatSnap = await getDoc(doc(db, 'chats', chatId));
    const last = chatSnap.data()?.lastMessage;
    if (last && last.senderId === msg.senderId && tsToMillis(last.createdAt) === tsToMillis(msg.createdAt)) {
      await updateDoc(doc(db, 'chats', chatId), { lastMessage: { ...last, text: 'Message unsent', type: 'text' } });
    }
  } catch {
    /* preview stays; the message itself is unsent */
  }
}

/** Delete for me only. */
export async function deleteMessageForMe(chatId: string, msg: ChatMessage) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await updateDoc(doc(db, 'chats', chatId, 'messages', msg.id), { deletedFor: arrayUnion(me) });
}

export async function setChatMuted(chatId: string, muted: boolean) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await updateDoc(doc(db, 'chats', chatId), { mutedBy: muted ? arrayUnion(me) : arrayRemove(me) });
}

/** Delete chat (for me): hides history up to now. */
export async function deleteChatForMe(chatId: string) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await updateDoc(doc(db, 'chats', chatId), {
    [`deletedFor.${me}`]: serverTimestamp(),
    [`unreadCount.${me}`]: 0,
  });
}

export async function respondToRequest(chatId: string, accept: boolean) {
  await updateDoc(doc(db, 'chats', chatId), accept ? { requestStatus: 'accepted', isRequest: false } : { requestStatus: 'declined' });
}

export async function reportUser(targetType: 'user' | 'chat' | 'message' | 'post', targetId: string, reason: string, extra?: Record<string, any>) {
  const me = auth.currentUser?.uid;
  if (!me) return;
  await setDoc(doc(collection(db, 'reports')), {
    reporterId: me,
    targetType,
    targetId,
    reason: reason.slice(0, 500),
    ...(extra || {}),
    createdAt: serverTimestamp(),
  });
}

/**
 * Uploads a chat photo: compressed on the phone (max 1600px), then Firebase Storage with progress.
 * If Storage is not enabled yet, a smaller inline image is stored instead so chat still works.
 */
export function uploadChatImage(
  chatId: string,
  messageId: string,
  file: File,
  onProgress: (pct: number) => void
): { promise: Promise<{ url: string; width: number; height: number }>; cancel: () => void } {
  let task: UploadTask | null = null;
  let cancelled = false;
  const promise = (async () => {
    const { blob, width, height } = await compressImageToBlob(file, 1600, 0.82);
    if (cancelled) throw new Error('cancelled');
    try {
      const storageRef = ref(storage, `chats/${chatId}/${messageId}.jpg`);
      task = uploadBytesResumable(storageRef, blob, { contentType: 'image/jpeg' });
      await new Promise<void>((resolve, reject) => {
        task!.on('state_changed', (s) => onProgress(Math.round((s.bytesTransferred / s.totalBytes) * 100)), reject, () => resolve());
      });
      const url = await getDownloadURL(task.snapshot.ref);
      return { url, width, height };
    } catch (err: any) {
      if (cancelled || err?.code === 'storage/canceled') throw new Error('cancelled');
      console.warn('Storage upload failed, using inline image', err);
      const small = await compressImageToBlob(file, 900, 0.7);
      const dataUrl = await blobToDataUrl(small.blob);
      onProgress(100);
      return { url: dataUrl, width: small.width, height: small.height };
    }
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      task?.cancel();
    },
  };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}
